"""The checks behind a run's research status, told from what the run stored.

The stored reasons and quality decide whether a check is flagged, so this never
judges a run again and always agrees with its status, whatever policy made it.
"""

from collections.abc import Sequence
from datetime import UTC, datetime

from app.domain.research import (
    AIInterpretation,
    ComponentQuality,
    DataQuality,
    ModelQuality,
    PolicyCheck,
    Reason,
    ResearchMetric,
    RoleQuality,
)
from app.services.metrics import ROLE_METRIC_KEYS
from app.services.policy import CROSSCHECK_THRESHOLD, VOLATILITY_THRESHOLD

_CHECK_OF_REASON = {
    "MARKET_DATA_PROVIDER_FAILED": "prices",
    "INVALID_PRICE_SERIES": "prices",
    "STALE_PRICE_DATA": "prices",
    "INSUFFICIENT_PRICE_HISTORY": "prices",
    "ELEVATED_VOLATILITY": "volatility",
    "PRICE_SOURCES_DISAGREE": "price_sources",
    "PRICE_CROSSCHECK_UNAVAILABLE": "price_sources",
    "NEGATIVE_NEWS_SENTIMENT": "news_tone",
    "MODEL_UNAVAILABLE": "news_tone",
    "MODEL_OUTPUT_INVALID": "news_tone",
}
# These flagged any score below zero, whatever the AI's label.
_SCORE_RULE_POLICIES = {
    "research-policy-v1",
    "research-policy-v2",
    "research-policy-v3",
}
_GAP_WORDS = {
    "partial": "partly available",
    "stale": "out of date",
    "missing": "not found",
    "failed": "failed to load",
    "not_configured": "not set up",
}


def _check_of(reason: Reason) -> str:
    # One code for every role: only its metrics say which role it is about.
    if set(reason.metric_keys) & set(ROLE_METRIC_KEYS["crosscheck"]):
        return "price_sources"
    return _CHECK_OF_REASON.get(reason.code, "other_data")


def _roles_finding(roles: dict[str, str]) -> str:
    loaded = [role for role, quality in roles.items() if quality == "fresh"]
    gaps = [f"{r} {_GAP_WORDS[q]}" for r, q in roles.items() if q != "fresh"]
    parts = []
    if loaded:
        names = " and ".join(filter(None, [", ".join(loaded[:-1]), loaded[-1]]))
        parts.append(f"{names} loaded")
    if gaps:
        parts.append(", ".join(gaps))
    text = "; ".join(parts)
    return text[0].upper() + text[1:]


def checks_behind_status(
    *,
    reasons: Sequence[Reason],
    metrics: Sequence[ResearchMetric],
    quality: DataQuality,
    interpretation: AIInterpretation | None,
    as_of: datetime | None,
    policy_version: str,
) -> list[PolicyCheck]:
    values = {m.key: m.value for m in metrics}
    by_check: dict[str, list[Reason]] = {}
    for reason in reasons:
        by_check.setdefault(_check_of(reason), []).append(reason)

    def check(
        key: str,
        label: str,
        finding: str,
        rule: str,
        *,
        degraded: bool = False,
        checked: bool = True,
        value: float | None = None,
        threshold: float | None = None,
    ) -> PolicyCheck:
        own = by_check.get(key, [])
        flagged = degraded or any(r.severity != "info" for r in own)
        return PolicyCheck.model_validate(
            {
                "key": key,
                "label": label,
                "state": "flagged"
                if flagged
                else "clear"
                if checked
                else "not_checked",
                "finding": finding,
                "rule": rule,
                "reason_codes": [r.code for r in own],
                "value": value,
                "threshold": threshold,
            }
        )

    sessions = values.get("price_observation_count")
    prices = (
        "Session count unavailable" if sessions is None else f"{sessions:.0f} sessions"
    )
    if as_of is not None:
        day = as_of.astimezone(UTC)
        prices += f", up to {day:%b} {day.day}, {day.year}"
    checks = [
        check(
            "prices",
            "Price data",
            prices,
            "Flagged if missing, invalid or out of date",
            degraded=quality.prices != ComponentQuality.FRESH,
        )
    ]

    volatility = values.get("annualized_volatility_20")
    checks.append(
        check(
            "volatility",
            "Volatility",
            "Unavailable" if volatility is None else f"{volatility:.2%}",
            f"Flagged at {VOLATILITY_THRESHOLD:.0%} or more",
            checked=volatility is not None,
            value=volatility,
            threshold=VOLATILITY_THRESHOLD,
        )
    )

    # Null on runs made before the second price source existed.
    if quality.crosscheck is not None:
        gap = values.get("price_crosscheck_max_deviation")
        state = _GAP_WORDS.get(quality.crosscheck.value, "gave no comparison")
        checks.append(
            check(
                "price_sources",
                "Price sources",
                f"Second price source {state}"
                if gap is None
                else f"Largest difference {gap:.2%}",
                f"Flagged above a {CROSSCHECK_THRESHOLD:.0%} difference",
                checked=gap is not None,
            )
        )

    not_run = quality.model == ModelQuality.NOT_RUN
    if not_run or interpretation is None:
        tone = "The AI did not run"
    elif interpretation.sentiment_label == "unavailable":
        tone = "The AI gave no usable reading"
    else:
        tone = interpretation.sentiment_label.capitalize()
        if interpretation.sentiment_score is not None:
            tone += f" ({interpretation.sentiment_score:.2f})"
        if quality.model == ModelQuality.DEGRADED:
            tone += ", with a warning from the AI"
    checks.append(
        check(
            "news_tone",
            "News tone",
            tone,
            "Flagged if the AI's score was below 0"
            if policy_version in _SCORE_RULE_POLICIES
            else "Flagged if the AI reads it as negative",
            degraded=quality.model in (ModelQuality.DEGRADED, ModelQuality.FAILED),
            checked=not not_run and interpretation is not None,
        )
    )

    roles = {
        role: state.value
        for role, state in (
            ("news", quality.news),
            ("filings", quality.filings),
            ("fundamentals", quality.fundamentals),
            ("macro", quality.macro),
        )
        if state is not None
    }
    checks.append(
        check(
            "other_data",
            "Other data",
            _roles_finding(roles),
            "Flagged if news is incomplete"
            + (" or filings fail to load" if quality.filings is not None else ""),
            degraded=quality.news != ComponentQuality.FRESH
            or quality.filings == RoleQuality.FAILED,
        )
    )
    return checks
