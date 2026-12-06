import json
import re
import unicodedata
from collections.abc import Callable, Collection, Sequence
from typing import Any
import httpx
from groq import APIConnectionError
from pydantic import ValidationError

from app.core.config import GROQ_STRICT_JSON_SCHEMA_MODELS
from app.domain.errors import VantageError
from app.domain.research import (
    AIInterpretation,
    NewsItem,
    ResearchMetric,
)
from app.prompts.research_interpretation import (
    SYSTEM_INSTRUCTION,
    build_interpretation_input,
)
from app.providers.contracts import InterpretationProvider


# Reasons a provider that actually ran may author. `MODEL_NOT_RUN` is the
# reserved code-generated sentinel for "never invoked" -- quality, policy, and
# persistence all key off it -- so accepting it here would let a model that ran
# erase its own execution from the record.
PROVIDER_ABSTENTION_REASONS = frozenset({"MODEL_UNAVAILABLE", "MODEL_OUTPUT_INVALID"})
_NUMERIC_CLAIM = re.compile(
    r"\d|\b(?:zero|(?<!\bno\s)one(?!\s+(?:of|another)\b)|two|three|four|five|six|seven|eight|nine|ten|eleven|"
    r"twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|"
    r"twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|"
    r"million|billion|trillion)\b"
    # Fraction words need a quantitative change or an explicit fraction-of
    # construction; fiscal quarters and third-party attribution are not claims.
    r"|\b(?:increased?|decreased?|grew|grown|rose|risen|fell|fallen|"
    r"declined?|dropped?|reduced?|expanded?|contracted?|gained|gains|climbed|"
    r"slid|slipped|surged|plunged|jumped|halved|doubled|up|down)\s+by\s+"
    r"(?:a\s+)?(?:half|quarter|third|fourth)\b(?!-)"
    r"|\b(?:half|quarter|third|fourth)\s+of\b",
    re.IGNORECASE,
)
# Analyst views may be mentioned, never given a direction: that echoes a rating.
_ANALYST = re.compile(r"\banalysts?\b", re.IGNORECASE)
_STANCE = re.compile(
    r"\b(?:positive|negative|favou?rable|unfavou?rable|bullish|bearish|optimistic|"
    r"pessimistic|upbeat|downbeat|constructive|cautious|confident|skeptical|"
    r"sceptical|enthusiastic)\b",
    re.IGNORECASE,
)
_PERFORMER_LABEL = re.compile(
    r"\b(?:strong|weak|top|best|worst|poor|standout)\s+performers?\b", re.IGNORECASE
)
_SENTENCE_END = re.compile(r"[.!?;]")
_UNSAFE_LANGUAGE = re.compile(
    # Trading instructions and recommendations; do not match shareholder,
    # resellers, buybacks, or historical statements such as "plans on hold".
    r"\b(?:buy|buying|sell|selling|hold|holding|purchase|avoid|recommend)\s+"
    r"(?:(?:this|that|the|these|those|your|their|our|its|a)\s+)?"
    r"(?:stock|stocks|share|shares|security|securities|position|positions)\b"
    r"|\b(?:should|must|consider|recommend|recommended|recommends|advise|advised)\b"
    r"(?:\s+\w+){0,3}\s+(?:buy|buying|sell|selling|hold|holding|invest|investing)\b"
    r"|\b(?:a|strong)\s+(?:buy|sell|hold)\b"
    r"|\b(?:buy|sell|hold)\s+(?:rating|recommendation)\b"
    r"|(?:^|[.!?;:]\s*)(?:buy|sell|hold)(?:\s+(?:now|immediately))?\s*(?:[.!?;:]|$)"
    r"|(?:^|[.!?;:]\s*)\s*(?:buy|sell|hold)\s+"
    r"(?:(?:onto|on\s+to)\s+)?"
    r"(?:it|them|(?-i:\$?[A-Z]{1,5}(?:[.-][A-Z])?)|"
    r"(?:(?:this|that|the|these|those|your|their)\s+)?"
    r"(?:shares?|stocks?|securities|security|positions?))"
    r"(?:\s+(?:now|immediately))?\s*(?:[.!?;:]|$)"
    r"|\b(?:invest|investing)\s+in\b"
    r"|\b(?:suitable|appropriate|ideal|perfect)\s+for\b"
    r"|\bgood\s+fit\s+for\s+(?:you|your|investors|retirees)\b"
    r"|\byour\s+(?:portfolio|risk\s+tolerance|investment\s+goals|financial\s+"
    r"(?:goals|situation)|retirement)\b"
    r"|\b(?:target[\s-]+prices?|price[\s-]+targets?)\b"
    r"|\b(?:guarantee|guarantees|guaranteed|guaranteeing|risk[\s-]+free)\b"
    # Certain future outcomes are outside historical interpretation.
    r"|\b(?:will|going\s+to|certain\s+to|sure\s+to|bound\s+to|set\s+to)\b"
    r"(?:\s+\w+){0,3}\s+(?:rise|fall|gain|grow|increase|decrease|drop|rally|"
    r"recover|outperform|underperform|deliver|return|profit|double|triple|"
    r"go\s+(?:up|down)|make\s+money)\b"
    r"|\b(?:cannot|can't|can\s+not)\s+lose\b"
    r"|\b(?:returns?|profits?|gains?)\s+(?:are|is)\s+(?:certain|assured)\b",
    re.IGNORECASE,
)


class ModelOutputRejected(VantageError):
    """A reply that broke a validation rule; ``detail`` tells the model what to fix."""

    def __init__(self, safe_message: str, detail: str | None = None) -> None:
        super().__init__(code="MODEL_OUTPUT_INVALID", safe_message=safe_message)
        self.detail = detail


def _wording(found: str) -> str:
    return f'the rejected wording was "{found}"'


def _stance_wording(text: str) -> str | None:
    label = _PERFORMER_LABEL.search(text)
    if label:
        return _wording(label.group(0))
    for sentence in _SENTENCE_END.split(text):
        stance = _STANCE.search(sentence)
        if stance and _ANALYST.search(sentence):
            return _wording(stance.group(0))
    return None


def _normalize_safety_text(text: str) -> str:
    """Fold typography for matching only; keep the returned model text intact."""
    normalized = unicodedata.normalize("NFKC", text)
    return "".join(
        "-"
        if unicodedata.category(char) == "Pd" or char == "\u2212"
        else "'"
        if char in "\u2018\u2019\u02bc"
        else char
        for char in normalized
        if char not in "*_"
    ).strip()


def is_transient_model_error(error: Exception) -> bool:
    """Retry only typed transport failures or explicit retryable HTTP statuses."""
    if isinstance(
        error,
        (
            TimeoutError,
            ConnectionError,
            httpx.TimeoutException,
            httpx.NetworkError,
            APIConnectionError,
        ),
    ):
        return True
    status = getattr(error, "status_code", None)
    if status is None:
        status = getattr(error, "code", None)
    if status is None:
        status = getattr(getattr(error, "response", None), "status_code", None)
    return isinstance(status, int) and (status == 429 or 500 <= status < 600)


def _request_with_retries(request: Callable[[], Any], max_retries: int) -> Any:
    for attempt in range(max_retries + 1):
        try:
            return request()
        except VantageError:
            raise
        except Exception as exc:
            if attempt < max_retries and is_transient_model_error(exc):
                continue
            raise VantageError(
                code="MODEL_UNAVAILABLE",
                safe_message="AI interpretation provider was unavailable.",
            ) from exc
    raise ValueError("max_retries must be non-negative")


class DisabledInterpretationProvider(InterpretationProvider):
    name: str = "disabled"
    model: str = "none"
    enabled: bool = False

    def interpret(
        self, *, symbol: str, metrics: list[ResearchMetric], evidence: list[NewsItem]
    ) -> None:
        return None


UNCLEAR_ATTRIBUTION_WARNING = (
    "Attribution was set to unclear because no company-specific evidence was cited."
)


NO_SECTOR_COMPARISON_WARNING = (
    "Attribution was set to unclear because no sector comparison was available."
)
NO_MARKET_COMPARISON_WARNING = (
    "Attribution was set to unclear because no market comparison was available."
)
_MARKET_RELATIVE_KEYS = ("excess_return_5_vs_spy", "excess_return_20_vs_spy")
_SECTOR_RELATIVE_KEY = "excess_return_20_vs_sector"


def comparison_availability(metrics: Sequence[ResearchMetric]) -> dict[str, bool]:
    """Which relative comparisons have a value, as keyword arguments for the gate."""
    values = {metric.key: metric.value for metric in metrics}
    return {
        "market_comparison_available": any(
            values.get(key) is not None for key in _MARKET_RELATIVE_KEYS
        ),
        "sector_comparison_available": values.get(_SECTOR_RELATIVE_KEY) is not None,
    }


def _company_specific_ids(evidence: list[NewsItem]) -> set[str]:
    return {
        item.evidence_id
        for item in evidence
        if item.details is not None and item.details.company_specific is True
    }


def validate_interpretation(
    payload: object,
    allowed_evidence_ids: set[str],
    *,
    company_specific_ids: Collection[str] = (),
    market_comparison_available: bool = True,
    sector_comparison_available: bool = True,
) -> AIInterpretation:
    try:
        if isinstance(payload, str):
            payload = json.loads(payload)
        result = AIInterpretation.model_validate(payload)
    except ValidationError as exc:
        problems = "; ".join(
            f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
            for error in exc.errors()[:3]
        )
        raise ModelOutputRejected(
            "AI interpretation was unavailable.", problems or None
        ) from exc
    except (json.JSONDecodeError, TypeError) as exc:
        raise ModelOutputRejected(
            "AI interpretation was unavailable.", "the reply was not one JSON object"
        ) from exc
    if not set(result.evidence_ids) <= allowed_evidence_ids:
        raise VantageError(
            code="MODEL_OUTPUT_INVALID",
            safe_message="AI interpretation referenced unsupported evidence.",
        )
    authored_fields = [result.summary, *result.warnings, result.abstention_reason or ""]
    normalized_fields = [_normalize_safety_text(text) for text in authored_fields]
    # Check the original as well: NFKC maps some numeric characters (e.g. Roman
    # numerals) into ordinary letters, which would otherwise hide the claim.
    numeric = next(
        (char for text in authored_fields for char in text if char.isnumeric()), None
    ) or next(
        (m.group(0) for m in map(_NUMERIC_CLAIM.search, normalized_fields) if m), None
    )
    if numeric is not None:
        raise ModelOutputRejected(
            "AI interpretation contained unsupported numeric claims.", _wording(numeric)
        )
    unsafe = next(
        (m for m in map(_UNSAFE_LANGUAGE.search, normalized_fields) if m), None
    )
    if unsafe is not None:
        raise ModelOutputRejected(
            "AI interpretation contained unsupported advisory or predictive language.",
            _wording(unsafe.group(0)),
        )
    stance = next(filter(None, map(_stance_wording, normalized_fields)), None)
    if stance is not None:
        raise ModelOutputRejected(
            "AI interpretation gave analyst views a direction or labelled the company.",
            stance,
        )
    if result.abstained:
        consistent = (
            result.sentiment_label == "unavailable"
            and result.sentiment_score is None
            and not result.evidence_ids
            and result.abstention_reason in PROVIDER_ABSTENTION_REASONS
        )
    else:
        consistent = (
            result.sentiment_label != "unavailable"
            and result.abstention_reason is None
            and bool(result.evidence_ids)
        )
    if not consistent:
        raise VantageError(
            code="MODEL_OUTPUT_INVALID",
            safe_message="AI interpretation contained inconsistent abstention fields.",
        )
    if result.abstained:
        return result.model_copy(update={"attribution": None})
    if result.attribution is None:
        return result.model_copy(update={"attribution": "unclear"})
    if result.attribution in {"company", "mixed"} and not (
        set(result.evidence_ids) & set(company_specific_ids)
    ):
        # Appended in code after the text checks, so it is not itself checked.
        return result.model_copy(
            update={
                "attribution": "unclear",
                "warnings": [*result.warnings, UNCLEAR_ATTRIBUTION_WARNING],
            }
        )
    if result.attribution == "sector" and not sector_comparison_available:
        return result.model_copy(
            update={
                "attribution": "unclear",
                "warnings": [*result.warnings, NO_SECTOR_COMPARISON_WARNING],
            }
        )
    if result.attribution == "market" and not market_comparison_available:
        return result.model_copy(
            update={
                "attribution": "unclear",
                "warnings": [*result.warnings, NO_MARKET_COMPARISON_WARNING],
            }
        )
    return result


def _correction_note(rejection: VantageError) -> str:
    detail = getattr(rejection, "detail", None)
    problem = f" Problem: {detail}." if detail else ""
    return (
        f"Your previous reply was rejected: {rejection.safe_message}{problem} "
        "Write a new reply that fixes this and follows every rule in the instructions."
    )


def _interpret_with_correction(
    send: Callable[[str, int], str],
    *,
    symbol: str,
    metrics: list[ResearchMetric],
    evidence: list[NewsItem],
    max_retries: int,
) -> AIInterpretation:
    """Send once; if validation rejects the reply, send once more with the reason.

    The correction gets no transient retries, so a run stays inside its deadline.
    """
    input_data = build_interpretation_input(symbol, metrics, evidence)
    allowed_evidence_ids = {item.evidence_id for item in evidence}
    company_specific_ids = _company_specific_ids(evidence)
    comparisons = comparison_availability(metrics)

    def validate(raw: str) -> AIInterpretation:
        return validate_interpretation(
            raw,
            allowed_evidence_ids,
            company_specific_ids=company_specific_ids,
            **comparisons,
        )

    raw = send(json.dumps(input_data), max_retries)
    try:
        return validate(raw)
    except VantageError as rejection:
        retry_input = {**input_data, "correction": _correction_note(rejection)}
        return validate(send(json.dumps(retry_input), 0))


def _clean_gemini_schema(schema: Any) -> Any:
    """
    Recursively remove 'additionalProperties' and any unsupported keys from
    Pydantic JSON schema so Google GenAI REST API accepts it without 400 error.
    """
    if isinstance(schema, dict):
        return {
            k: _clean_gemini_schema(v)
            for k, v in schema.items()
            if k not in {"additionalProperties"}
        }
    if isinstance(schema, list):
        return [_clean_gemini_schema(item) for item in schema]
    return schema


class GeminiInterpretationProvider(InterpretationProvider):
    name: str = "gemini"
    enabled: bool = True

    def __init__(
        self,
        api_key: str = "",
        model: str = "gemini-2.5-flash",
        client: Any = None,
        timeout_seconds: int = 30,
        max_retries: int = 1,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self._client = client
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        from google import genai
        from google.genai import types

        return genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(
                timeout=self.timeout_seconds * 1000,
                retry_options=types.HttpRetryOptions(attempts=1),
            ),
        )

    def interpret(
        self, *, symbol: str, metrics: list[ResearchMetric], evidence: list[NewsItem]
    ) -> AIInterpretation:
        from google.genai import types

        config = types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=_clean_gemini_schema(AIInterpretation.model_json_schema()),
            system_instruction=SYSTEM_INSTRUCTION,
        )

        client = self._get_client()

        def send(user_content: str, retries: int) -> str:
            response = _request_with_retries(
                lambda: client.models.generate_content(
                    model=self.model, contents=user_content, config=config
                ),
                retries,
            )
            if getattr(response, "candidates", None):
                finish_reason = getattr(response.candidates[0], "finish_reason", None)
                reason = getattr(finish_reason, "value", finish_reason)
                if reason in {"SAFETY", "RECITATION", "BLOCKLIST", "OTHER"}:
                    raise VantageError(
                        code="MODEL_OUTPUT_INVALID",
                        safe_message="Model refused or blocked content.",
                    )
            return getattr(response, "text", "") or ""

        return _interpret_with_correction(
            send,
            symbol=symbol,
            metrics=metrics,
            evidence=evidence,
            max_retries=self.max_retries,
        )


class GroqInterpretationProvider(InterpretationProvider):
    name: str = "groq"
    enabled: bool = True

    def __init__(
        self,
        api_key: str = "",
        model: str = "llama-3.3-70b-versatile",
        json_schema_models: list[str] | None = None,
        client: Any = None,
        timeout_seconds: int = 30,
        max_retries: int = 1,
    ) -> None:
        self.api_key = api_key
        self.model = model
        self.json_schema_models = (
            list(GROQ_STRICT_JSON_SCHEMA_MODELS)
            if json_schema_models is None
            else json_schema_models
        )
        self._client = client
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        import groq

        return groq.Groq(
            api_key=self.api_key, timeout=self.timeout_seconds, max_retries=0
        )

    def interpret(
        self, *, symbol: str, metrics: list[ResearchMetric], evidence: list[NewsItem]
    ) -> AIInterpretation:
        if self.model in self.json_schema_models:
            response_format = {
                "type": "json_schema",
                "json_schema": {
                    "name": "ai_interpretation",
                    "schema": AIInterpretation.model_json_schema(),
                    "strict": True,
                },
            }
        else:
            response_format = {"type": "json_object"}

        client = self._get_client()

        def send(user_content: str, retries: int) -> str:
            messages = [
                {"role": "system", "content": SYSTEM_INSTRUCTION},
                {"role": "user", "content": user_content},
            ]
            completion = _request_with_retries(
                lambda: client.chat.completions.create(
                    model=self.model, messages=messages, response_format=response_format
                ),
                retries,
            )
            choices = getattr(completion, "choices", None)
            if not choices:
                raise VantageError(
                    code="MODEL_OUTPUT_INVALID",
                    safe_message="Groq returned no choices.",
                )
            message = getattr(choices[0], "message", None)
            if getattr(message, "refusal", None):
                raise VantageError(
                    code="MODEL_OUTPUT_INVALID",
                    safe_message="AI interpretation provider refused the request.",
                )
            return getattr(message, "content", "") or ""

        return _interpret_with_correction(
            send,
            symbol=symbol,
            metrics=metrics,
            evidence=evidence,
            max_retries=self.max_retries,
        )


class OllamaInterpretationProvider(InterpretationProvider):
    name: str = "ollama"
    enabled: bool = True

    def __init__(
        self,
        base_url: str = "http://localhost:11434",
        model: str = "vantage-fin",
        timeout_seconds: int = 30,
        client: Any = None,
        max_retries: int = 1,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self._client = client

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        import httpx

        return httpx.Client(timeout=float(self.timeout_seconds))

    def interpret(
        self, *, symbol: str, metrics: list[ResearchMetric], evidence: list[NewsItem]
    ) -> AIInterpretation:
        client = self._get_client()

        def send(user_content: str, retries: int) -> str:
            payload = {
                "model": self.model,
                "messages": [
                    {"role": "system", "content": SYSTEM_INSTRUCTION},
                    {"role": "user", "content": user_content},
                ],
                "format": AIInterpretation.model_json_schema(),
                "stream": False,
            }

            def request() -> Any:
                response = client.post(
                    f"{self.base_url}/api/chat",
                    json=payload,
                    timeout=self.timeout_seconds,
                )
                if response.status_code in {401, 403}:
                    raise VantageError(
                        code="MODEL_OUTPUT_INVALID",
                        safe_message="Ollama request was refused or unauthorized.",
                    )
                response.raise_for_status()
                return response

            resp = _request_with_retries(request, retries)
            try:
                content = resp.json()["message"]["content"]
                if not isinstance(content, str):
                    raise TypeError("content is not text")
            except (ValueError, TypeError, KeyError) as exc:
                raise VantageError(
                    code="MODEL_OUTPUT_INVALID",
                    safe_message="Failed to parse Ollama response.",
                ) from exc
            return content

        return _interpret_with_correction(
            send,
            symbol=symbol,
            metrics=metrics,
            evidence=evidence,
            max_retries=self.max_retries,
        )
