"""One registry that builds every provider role from settings.

Later stages add providers by registering factories; nothing else in the
research path needs to know which implementation serves a role.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from typing import Literal

from app.core.config import Settings
from app.domain.errors import VantageError
from app.providers.alpaca import (
    HISTORY_FIRST_SESSION,
    AlpacaMarketProvider,
    AlpacaNewsProvider,
)
from app.providers.contracts import (
    HistoryProvider,
    FilingsProvider,
    FundamentalsProvider,
    InterpretationProvider,
    MacroProvider,
    MarketDataProvider,
    NewsProvider,
    PriceCrossCheckProvider,
)
from app.providers.edgar_company import EdgarCompanyProvider
from app.providers.finnhub import FinnhubNewsProvider
from app.providers.fred import FredMacroProvider
from app.providers.fixture_provider import FixtureProvider
from app.providers.llm import (
    DisabledInterpretationProvider,
    GeminiInterpretationProvider,
    GroqInterpretationProvider,
    OllamaInterpretationProvider,
)
from app.providers.tiingo import TiingoCrossCheckProvider
from app.repositories.provider_cache import PostgresProviderCache

logger = logging.getLogger(__name__)

ProviderRole = Literal["market", "news", "filings", "macro", "crosscheck", "llm"]
ProviderFactory = Callable[[Settings], object | None]

# Roles where the literal name "none" turns the role off.
_OPTIONAL_ROLES: frozenset[str] = frozenset({"filings", "macro", "crosscheck"})


class ProviderRegistry:
    def __init__(self) -> None:
        self._factories: dict[tuple[str, str], ProviderFactory] = {}

    def register(self, role: ProviderRole, name: str, factory: ProviderFactory) -> None:
        key = (role, name)
        if key in self._factories:
            raise ValueError(f"Provider already registered for {role}: {name}")
        self._factories[key] = factory

    def names(self, role: ProviderRole) -> tuple[str, ...]:
        return tuple(sorted(n for r, n in self._factories if r == role))

    def build(self, role: ProviderRole, name: str, settings: Settings) -> object | None:
        if role in _OPTIONAL_ROLES and name == "none":
            return None
        factory = self._factories.get((role, name))
        if factory is None:
            message = (
                "The configured AI interpretation provider is unsupported."
                if role == "llm"
                else f"The configured {role} data provider is unsupported."
            )
            raise VantageError(code="CONFIG_ERROR", safe_message=message)
        return factory(settings)


@dataclass(frozen=True)
class ProviderSet:
    market: MarketDataProvider | None
    news: tuple[NewsProvider, ...]
    filings: FilingsProvider | None
    fundamentals: FundamentalsProvider | None
    macro: MacroProvider | None
    crosscheck: PriceCrossCheckProvider | None
    llm: InterpretationProvider
    not_configured: tuple[str, ...]


def _fixture(_: Settings) -> object:
    return FixtureProvider()


def _usable_secret(value: str | None) -> str | None:
    """Strip a credential; None when empty or outside printable ASCII.

    A non-ASCII value would make the httpx client constructor raise, and surrounding
    whitespace makes h11 reject the header with text that echoes the value.
    """
    if value is None:
        return None
    stripped = value.strip()
    if not stripped or any(not 0x20 <= ord(ch) <= 0x7E for ch in stripped):
        return None
    return stripped


def _credentials(role: str, name: str, *values: str | None) -> tuple[str, ...] | None:
    """All values usable, or None. Never logs a value or its length."""
    usable = [_usable_secret(v) for v in values]
    if all(v is not None for v in usable):
        return tuple(v for v in usable if v is not None)
    if any(values):
        logger.warning("provider_credential_unusable role=%s name=%s", role, name)
    return None


def _alpaca_market(s: Settings) -> object | None:
    creds = _credentials(
        "market", "alpaca", s.ALPACA_API_KEY_ID, s.ALPACA_API_SECRET_KEY
    )
    if creds is None:
        return None
    return AlpacaMarketProvider(
        creds[0], creds[1], timeout_seconds=float(s.PROVIDER_TIMEOUT_SECONDS)
    )


def _alpaca_news(s: Settings) -> object | None:
    creds = _credentials("news", "alpaca", s.ALPACA_API_KEY_ID, s.ALPACA_API_SECRET_KEY)
    if creds is None:
        return None
    return AlpacaNewsProvider(
        creds[0], creds[1], timeout_seconds=float(s.PROVIDER_TIMEOUT_SECONDS)
    )


def _finnhub_news(s: Settings) -> object | None:
    creds = _credentials("news", "finnhub", s.FINNHUB_API_KEY)
    if creds is None:
        return None
    return FinnhubNewsProvider(
        creds[0], timeout_seconds=float(s.PROVIDER_TIMEOUT_SECONDS)
    )


def _edgar(s: Settings) -> object | None:
    creds = _credentials("filings", "edgar", s.SEC_USER_AGENT)
    if creds is None:
        return None
    return EdgarCompanyProvider(
        creds[0],
        PostgresProviderCache(),
        timeout_seconds=float(s.PROVIDER_TIMEOUT_SECONDS),
    )


def _fred(s: Settings) -> object | None:
    creds = _credentials("macro", "fred", s.FRED_API_KEY)
    if creds is None:
        return None
    return FredMacroProvider(
        creds[0],
        PostgresProviderCache(),
        timeout_seconds=float(s.PROVIDER_TIMEOUT_SECONDS),
    )


def _tiingo(s: Settings) -> object | None:
    creds = _credentials("crosscheck", "tiingo", s.TIINGO_API_KEY)
    if creds is None:
        return None
    return TiingoCrossCheckProvider(
        creds[0], timeout_seconds=float(s.PROVIDER_TIMEOUT_SECONDS)
    )


def history_provider(market: object | None) -> HistoryProvider | None:
    """The configured market provider, when it can serve simulation history."""
    return market if isinstance(market, HistoryProvider) else None


def history_first_session(market: str) -> date | None:
    """The earliest session a market provider's daily history covers, if bounded.

    Read by name so a plan preview never builds a provider.
    """
    return HISTORY_FIRST_SESSION if market == "alpaca" else None


@lru_cache(maxsize=1)
def default_registry() -> ProviderRegistry:
    registry = ProviderRegistry()
    registry.register("market", "alpaca", _alpaca_market)
    registry.register("news", "alpaca", _alpaca_news)
    registry.register("news", "finnhub", _finnhub_news)
    registry.register("filings", "edgar", _edgar)
    registry.register("macro", "fred", _fred)
    registry.register("crosscheck", "tiingo", _tiingo)
    registry.register("market", "fixture", _fixture)
    registry.register("news", "fixture", _fixture)
    registry.register("filings", "fixture", _fixture)
    registry.register("macro", "fixture", _fixture)
    registry.register("llm", "disabled", lambda s: DisabledInterpretationProvider())
    registry.register(
        "llm",
        "gemini",
        lambda s: GeminiInterpretationProvider(
            api_key=s.GEMINI_API_KEY,
            model=s.GEMINI_MODEL,
            timeout_seconds=s.LLM_TIMEOUT_SECONDS,
            max_retries=s.LLM_MAX_RETRIES,
        ),
    )
    registry.register(
        "llm",
        "groq",
        lambda s: GroqInterpretationProvider(
            api_key=s.GROQ_API_KEY,
            model=s.GROQ_MODEL,
            json_schema_models=s.GROQ_JSON_SCHEMA_MODELS,
            timeout_seconds=s.LLM_TIMEOUT_SECONDS,
            max_retries=s.LLM_MAX_RETRIES,
        ),
    )
    registry.register(
        "llm",
        "ollama",
        lambda s: OllamaInterpretationProvider(
            base_url=s.OLLAMA_BASE_URL,
            model=s.OLLAMA_MODEL,
            timeout_seconds=s.LLM_TIMEOUT_SECONDS,
            max_retries=s.LLM_MAX_RETRIES,
        ),
    )
    return registry


def build_interpretation_provider(
    settings: Settings, registry: ProviderRegistry | None = None
) -> InterpretationProvider:
    reg = registry or default_registry()
    provider = reg.build("llm", settings.LLM_PROVIDER.lower().strip(), settings)
    if provider is None:
        raise VantageError(
            code="CONFIG_ERROR",
            safe_message="The configured AI interpretation provider is unsupported.",
        )
    return provider  # type: ignore[return-value]


def build_providers(
    settings: Settings, registry: ProviderRegistry | None = None
) -> ProviderSet:
    reg = registry or default_registry()
    market = reg.build("market", settings.MARKET_PROVIDER, settings)
    news = tuple(
        provider
        for name in settings.NEWS_PROVIDERS
        if (provider := reg.build("news", name, settings)) is not None
    )
    filings = reg.build("filings", settings.FILINGS_PROVIDER, settings)
    macro = reg.build("macro", settings.MACRO_PROVIDER, settings)
    crosscheck = reg.build("crosscheck", settings.PRICE_CROSSCHECK_PROVIDER, settings)
    fundamentals = (
        filings if callable(getattr(filings, "fetch_fundamentals", None)) else None
    )
    llm = build_interpretation_provider(settings, reg)

    not_configured = tuple(
        role
        for role, built in (
            ("market", market),
            ("news", news or None),
            ("filings", filings),
            ("fundamentals", fundamentals),
            ("macro", macro),
            ("crosscheck", crosscheck),
        )
        if built is None
    )
    return ProviderSet(
        market=market,  # type: ignore[arg-type]
        news=news,  # type: ignore[arg-type]
        filings=filings,  # type: ignore[arg-type]
        fundamentals=fundamentals,  # type: ignore[arg-type]
        macro=macro,  # type: ignore[arg-type]
        crosscheck=crosscheck,  # type: ignore[arg-type]
        llm=llm,
        not_configured=not_configured,
    )
