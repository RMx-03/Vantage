from datetime import UTC, date, datetime, timedelta
import pytest

from app.domain.research import (
    AIInterpretation,
    ComponentQuality,
    DailyBar,
    FilingsSnapshot,
    FundamentalsSnapshot,
    MacroObservation,
    MacroSnapshot,
    MarketSnapshot,
    ModelQuality,
    NewsItem,
    NewsSnapshot,
    OverallQuality,
    PolicyCheck,
    PriceCrossCheckSnapshot,
    Reason,
    ResearchMetric,
    ResearchStatus,
    RoleQuality,
)
from app.services.checks import checks_behind_status
from app.services.policy import (
    REASON_ORDER,
    PolicyResult,
    apply_policy,
    assess_quality,
    order_reasons,
)
from app.services.run_inputs import RunInputs


@pytest.fixture
def valid_market() -> MarketSnapshot:
    session = date(2026, 9, 11)
    bars = [
        DailyBar(
            symbol="AAPL",
            session_date=session - timedelta(days=21 - i),
            open=150.0,
            high=155.0,
            low=149.0,
            close=152.0,
            adjusted_close=152.0,
            volume=1_000_000,
            currency="USD",
            provider="fixture",
            retrieved_at=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
            adjustment_state="split_adjusted",
        )
        for i in range(21)
    ]
    return MarketSnapshot(
        symbol="AAPL",
        bars=bars,
        provider="fixture",
        retrieved_at=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
        as_of=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
        latest_completed_session=bars[-1].session_date,
        content_hash="a" * 64,
        quality=ComponentQuality.FRESH,
    )


@pytest.fixture
def stale_market(valid_market: MarketSnapshot) -> MarketSnapshot:
    return MarketSnapshot(
        symbol="AAPL",
        bars=valid_market.bars[:-1],
        provider="fixture",
        retrieved_at=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
        as_of=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
        latest_completed_session=valid_market.bars[-1].session_date,
        content_hash="a" * 64,
        quality=ComponentQuality.STALE,
    )


@pytest.fixture
def missing_news() -> NewsSnapshot:
    return NewsSnapshot(
        symbol="AAPL",
        items=[],
        provider="fixture",
        retrieved_at=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
        quality=ComponentQuality.MISSING,
    )


@pytest.fixture
def healthy_news() -> NewsSnapshot:
    items = [
        NewsItem(
            evidence_id="news-1",
            provider="fixture",
            publisher="Reuters",
            title="Apple announces new product line",
            url="https://example.com/news1",
            event_time=datetime(2026, 9, 11, 15, 0, tzinfo=UTC),
            retrieved_at=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
            content_hash="b" * 64,
        ),
        NewsItem(
            evidence_id="news-2",
            provider="fixture",
            publisher="Bloomberg",
            title="Supply chain checks positive for tech",
            url="https://example.com/news2",
            event_time=datetime(2026, 9, 11, 16, 0, tzinfo=UTC),
            retrieved_at=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
            content_hash="c" * 64,
        ),
    ]
    return NewsSnapshot(
        symbol="AAPL",
        items=items,
        provider="fixture",
        retrieved_at=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
        coverage_start=datetime(2026, 9, 10, 0, 0, tzinfo=UTC),
        coverage_end=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
        quality=ComponentQuality.FRESH,
    )


@pytest.fixture
def healthy_model() -> AIInterpretation:
    return AIInterpretation(
        sentiment_label="positive",
        sentiment_score=0.45,
        summary="Recent news reflects solid demand and operational execution.",
        evidence_ids=["news-1", "news-2"],
        warnings=[],
        abstained=False,
    )


def model_failure(code: str = "MODEL_OUTPUT_INVALID") -> AIInterpretation:
    return AIInterpretation(
        sentiment_label="unavailable",
        sentiment_score=None,
        summary="Automated interpretation was unavailable for this research session.",
        evidence_ids=[],
        warnings=["Model interpretation failed: " + code],
        abstained=True,
        abstention_reason=code,
    )


def test_model_failure_is_review_not_neutral(
    valid_market: MarketSnapshot, missing_news: NewsSnapshot
) -> None:
    result = apply_policy(
        valid_market,
        missing_news,
        model_failure("MODEL_OUTPUT_INVALID"),
        metrics=[],
    )
    assert result.research_status == ResearchStatus.REVIEW
    assert result.data_quality.model == ModelQuality.FAILED
    assert "MODEL_OUTPUT_INVALID" in [r.code for r in result.reasons]
    assert result.interpretation.sentiment_score is None


def test_stale_prices_are_blocking(
    stale_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    result = apply_policy(stale_market, healthy_news, healthy_model, metrics=[])
    assert result.research_status == ResearchStatus.INSUFFICIENT_DATA
    assert result.data_quality.overall == OverallQuality.INSUFFICIENT
    assert result.reasons[0].code == "STALE_PRICE_DATA"
    assert result.reasons[0].severity == "blocking"


def test_bar_after_latest_completed_session_is_blocking(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    future_market = valid_market.model_copy(
        update={
            "latest_completed_session": valid_market.bars[-1].session_date
            - timedelta(days=1)
        }
    )
    result = apply_policy(future_market, healthy_news, healthy_model, metrics=[])
    assert result.research_status == ResearchStatus.INSUFFICIENT_DATA
    assert result.data_quality.prices == ComponentQuality.STALE
    assert "STALE_PRICE_DATA" in [reason.code for reason in result.reasons]


def test_model_not_run_is_not_reported_as_model_failure(
    stale_market: MarketSnapshot, healthy_news: NewsSnapshot
) -> None:
    interpretation = AIInterpretation(
        sentiment_label="unavailable",
        summary="Automated interpretation was not run because price data was inadequate.",
        abstained=True,
        abstention_reason="MODEL_NOT_RUN",
    )
    result = apply_policy(stale_market, healthy_news, interpretation, metrics=[])
    assert result.data_quality.model == ModelQuality.NOT_RUN
    assert "MODEL_UNAVAILABLE" not in [reason.code for reason in result.reasons]
    assert "MODEL_OUTPUT_INVALID" not in [reason.code for reason in result.reasons]


def test_invalid_price_series_has_one_specific_blocking_reason(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
) -> None:
    invalid_market = valid_market.model_copy(
        update={
            "quality": ComponentQuality.FAILED,
            "error_code": "INVALID_PRICE_SERIES",
        }
    )
    interpretation = AIInterpretation(
        sentiment_label="unavailable",
        summary="Automated interpretation was not run because price data was invalid.",
        abstained=True,
        abstention_reason="MODEL_NOT_RUN",
    )
    result = apply_policy(invalid_market, healthy_news, interpretation, metrics=[])
    blocking_codes = [
        reason.code for reason in result.reasons if reason.severity == "blocking"
    ]
    assert blocking_codes == ["INVALID_PRICE_SERIES"]


def test_market_provider_failure_has_one_explicit_blocking_reason(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    failed_market = valid_market.model_copy(
        update={
            "quality": ComponentQuality.FAILED,
            "error_code": "MARKET_DATA_PROVIDER_FAILED",
        }
    )

    result = apply_policy(failed_market, healthy_news, healthy_model, metrics=[])

    assert result.research_status == ResearchStatus.INSUFFICIENT_DATA
    assert _codes(result, "blocking") == ["MARKET_DATA_PROVIDER_FAILED"]
    assert _codes(result, "warning") == []


def test_news_provider_failure_is_an_explicit_degraded_warning(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    failed_news = healthy_news.model_copy(
        update={
            "quality": ComponentQuality.FAILED,
            "error_code": "NEWS_PROVIDER_FAILED",
        }
    )

    result = apply_policy(valid_market, failed_news, healthy_model, metrics=[])

    assert result.research_status == ResearchStatus.REVIEW
    assert result.data_quality.news == ComponentQuality.FAILED
    assert _codes(result, "warning") == ["NEWS_PROVIDER_FAILED"]
    assert _codes(result, "blocking") == []


def test_partial_news_is_an_explicit_degraded_warning(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    partial_news = healthy_news.model_copy(update={"quality": ComponentQuality.PARTIAL})

    result = apply_policy(valid_market, partial_news, healthy_model, metrics=[])

    assert result.research_status == ResearchStatus.REVIEW
    assert result.data_quality.news == ComponentQuality.PARTIAL
    assert _codes(result, "warning") == ["PARTIAL_NEWS_COVERAGE"]
    assert _codes(result, "blocking") == []


def test_stale_news_degrades_overall_quality(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    stale_news = healthy_news.model_copy(update={"quality": ComponentQuality.STALE})

    result = apply_policy(valid_market, stale_news, healthy_model, metrics=[])

    assert result.research_status == ResearchStatus.REVIEW
    assert result.data_quality.news == ComponentQuality.STALE
    assert result.data_quality.overall == OverallQuality.DEGRADED


def test_model_warning_degrades_quality_without_discarding_interpretation(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    warned_model = healthy_model.model_copy(
        update={"warnings": ["Interpretation confidence is limited."]}
    )

    result = apply_policy(valid_market, healthy_news, warned_model, metrics=[])

    assert result.research_status == ResearchStatus.REVIEW
    assert result.data_quality.model == ModelQuality.DEGRADED
    assert result.warnings == ["Interpretation confidence is limited."]


def test_healthy_run_is_informational(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    result = apply_policy(valid_market, healthy_news, healthy_model, metrics=[])
    assert result.research_status == ResearchStatus.INFORMATIONAL
    assert result.data_quality.overall == OverallQuality.SUFFICIENT
    assert result.data_quality.prices == ComponentQuality.FRESH
    assert result.data_quality.news == ComponentQuality.FRESH
    assert result.data_quality.model == ModelQuality.HEALTHY


@pytest.mark.parametrize(
    "provider_quality",
    [
        ComponentQuality.PARTIAL,
        ComponentQuality.STALE,
        ComponentQuality.MISSING,
        ComponentQuality.FAILED,
    ],
)
def test_market_provider_quality_is_never_upgraded(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
    provider_quality: ComponentQuality,
) -> None:
    market = valid_market.model_copy(update={"quality": provider_quality})

    quality = assess_quality(market, healthy_news, healthy_model)

    assert quality.prices == provider_quality
    assert quality.overall == (
        OverallQuality.DEGRADED
        if provider_quality == ComponentQuality.PARTIAL
        else OverallQuality.INSUFFICIENT
    )


def test_elevated_volatility_triggers_review(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    high_vol_metric = ResearchMetric(
        key="annualized_volatility_20",
        label="20-session annualized volatility",
        value=0.55,
        unit="ratio",
        window_sessions=20,
        as_of=datetime(2026, 9, 11, 20, 0, tzinfo=UTC),
        calculation_version="eod-metrics-v1",
        quality=ComponentQuality.FRESH,
    )
    result = apply_policy(
        valid_market, healthy_news, healthy_model, metrics=[high_vol_metric]
    )
    assert result.research_status == ResearchStatus.REVIEW
    assert "ELEVATED_VOLATILITY" in [r.code for r in result.reasons]


def test_negative_sentiment_triggers_review(
    valid_market: MarketSnapshot, healthy_news: NewsSnapshot
) -> None:
    negative_model = AIInterpretation(
        sentiment_label="negative",
        sentiment_score=-0.65,
        summary="Headlines reflect severe regulatory and litigation headwinds.",
        evidence_ids=["news-1"],
        warnings=[],
        abstained=False,
    )
    result = apply_policy(valid_market, healthy_news, negative_model, metrics=[])
    assert result.research_status == ResearchStatus.REVIEW
    [reason] = [r for r in result.reasons if r.code == "NEGATIVE_NEWS_SENTIMENT"]
    assert reason.threshold is None  # the label decides, not a limit on the score


@pytest.mark.parametrize("score", [-0.05, -0.1, -0.15, 0.0, 0.1])
def test_mixed_news_is_not_negative_whatever_its_score(
    valid_market: MarketSnapshot, healthy_news: NewsSnapshot, score: float
) -> None:
    mixed = AIInterpretation(
        sentiment_label="mixed",
        sentiment_score=score,
        summary="Headlines point both ways.",
        evidence_ids=["news-1"],
    )
    result = apply_policy(valid_market, healthy_news, mixed, metrics=[])
    assert result.research_status == ResearchStatus.INFORMATIONAL
    assert result.reasons and all(r.severity == "info" for r in result.reasons)


def test_reason_ordering_places_blocking_before_warning_and_follows_registry_index() -> (
    None
):
    reasons = [
        Reason(
            code="ELEVATED_VOLATILITY",
            label="Elevated Volatility",
            severity="warning",
            description="d",
        ),
        Reason(
            code="STALE_PRICE_DATA",
            label="Stale Price Data",
            severity="blocking",
            description="d",
        ),
        Reason(
            code="MODEL_OUTPUT_INVALID",
            label="Model Output Invalid",
            severity="warning",
            description="d",
        ),
        Reason(
            code="MARKET_DATA_PROVIDER_FAILED",
            label="Market Provider Failed",
            severity="blocking",
            description="d",
        ),
    ]
    ordered = order_reasons(reasons)
    assert [r.code for r in ordered] == [
        "MARKET_DATA_PROVIDER_FAILED",
        "STALE_PRICE_DATA",
        "MODEL_OUTPUT_INVALID",
        "ELEVATED_VOLATILITY",
    ]


# ---- policy v2: quality and reasons for the optional data roles ----

_NOW = datetime(2026, 9, 11, 20, 0, tzinfo=UTC)


def _ctx(market: MarketSnapshot) -> MarketSnapshot:
    return market.model_copy(
        update={"context_bars": {"SPY": market.bars, "XLK": market.bars}}
    )


def _filings(**kw: object) -> FilingsSnapshot:
    base: dict[str, object] = {
        "symbol": "AAPL",
        "items": [],
        "provider": "sec",
        "retrieved_at": _NOW,
        "quality": ComponentQuality.FRESH,
        "sic_code": "3571",
    }
    base.update(kw)
    return FilingsSnapshot(**base)  # type: ignore[arg-type]


def _funds(**kw: object) -> FundamentalsSnapshot:
    base: dict[str, object] = {
        "symbol": "AAPL",
        "provider": "sec",
        "retrieved_at": _NOW,
        "quality": ComponentQuality.FRESH,
    }
    base.update(kw)
    return FundamentalsSnapshot(**base)  # type: ignore[arg-type]


def _macro(**kw: object) -> MacroSnapshot:
    base: dict[str, object] = {
        "provider": "fred",
        "retrieved_at": _NOW,
        "quality": ComponentQuality.FRESH,
    }
    base.update(kw)
    return MacroSnapshot(**base)  # type: ignore[arg-type]


def _crosscheck(**kw: object) -> PriceCrossCheckSnapshot:
    base: dict[str, object] = {
        "symbol": "AAPL",
        "provider": "tiingo",
        "retrieved_at": _NOW,
        "quality": ComponentQuality.FRESH,
    }
    base.update(kw)
    return PriceCrossCheckSnapshot(**base)  # type: ignore[arg-type]


def _configured(**kw: object) -> RunInputs:
    base: dict[str, object] = {
        "filings": _filings(),
        "fundamentals": _funds(),
        "macro": _macro(),
        "crosscheck": _crosscheck(),
        "sector_etf": "XLK",
        "not_configured": frozenset(),
    }
    base.update(kw)
    return RunInputs(**base)  # type: ignore[arg-type]


def _deviation(value: float) -> ResearchMetric:
    return ResearchMetric(
        key="price_crosscheck_max_deviation",
        label="gap",
        value=value,
        unit="ratio",
        window_sessions=None,
        as_of=_NOW,
        calculation_version="eod-metrics-v3",
        quality=ComponentQuality.FRESH,
    )


def _run(
    market: MarketSnapshot,
    news: NewsSnapshot,
    model: AIInterpretation,
    inputs: RunInputs,
    metrics: list[ResearchMetric] | None = None,
) -> PolicyResult:
    return apply_policy(_ctx(market), news, model, metrics or [], inputs)


def _codes(result: PolicyResult, severity: str) -> list[str]:
    return [r.code for r in result.reasons if r.severity == severity]


def test_every_role_not_configured_gives_four_info_reasons(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    result = _run(valid_market, healthy_news, healthy_model, RunInputs())
    not_configured = [r for r in result.reasons if r.code == "PROVIDER_NOT_CONFIGURED"]
    assert len(not_configured) == 4
    assert all(r.severity == "info" and r.metric_keys for r in not_configured)
    assert all(r.policy_version == "research-policy-v4" for r in result.reasons)
    assert result.data_quality.filings == RoleQuality.NOT_CONFIGURED
    assert result.data_quality.crosscheck == RoleQuality.NOT_CONFIGURED
    assert result.data_quality.overall == OverallQuality.SUFFICIENT
    assert result.research_status == ResearchStatus.INFORMATIONAL


def test_edgar_failure_is_one_warning_and_review(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    inputs = _configured(
        filings=None,
        fundamentals=None,
        failed={
            "filings": "SEC_PROVIDER_FAILED",
            "fundamentals": "SEC_PROVIDER_FAILED",
        },
    )
    result = _run(valid_market, healthy_news, healthy_model, inputs)
    assert result.data_quality.filings == RoleQuality.FAILED
    assert result.data_quality.fundamentals == RoleQuality.FAILED
    assert _codes(result, "warning") == ["FILINGS_PROVIDER_FAILED"]
    assert result.data_quality.overall == OverallQuality.DEGRADED
    assert result.research_status == ResearchStatus.REVIEW
    assert "SECTOR_UNMAPPED" not in _codes(result, "info")


@pytest.mark.parametrize(
    ("inputs", "code"),
    [
        (
            _configured(
                filings=_filings(
                    quality=ComponentQuality.MISSING, error_code="NO_SEC_FILER_RECORD"
                )
            ),
            "NO_SEC_FILER_RECORD",
        ),
        (_configured(sector_etf=None), "SECTOR_UNMAPPED"),
        (
            _configured(
                fundamentals=_funds(
                    quality=ComponentQuality.MISSING,
                    error_code="FUNDAMENTALS_UNAVAILABLE",
                )
            ),
            "FUNDAMENTALS_UNAVAILABLE",
        ),
        (
            _configured(
                macro=_macro(
                    observations=[
                        MacroObservation(
                            series_id="DGS10",
                            value=4.0,
                            observation_date=date(2026, 8, 1),
                            quality=ComponentQuality.STALE,
                        )
                    ]
                )
            ),
            "MACRO_DATA_STALE",
        ),
        (
            _configured(macro=None, failed={"macro": "MACRO_PROVIDER_FAILED"}),
            "MACRO_PROVIDER_FAILED",
        ),
        (
            _configured(crosscheck=_crosscheck(quality=ComponentQuality.MISSING)),
            "PRICE_CROSSCHECK_UNAVAILABLE",
        ),
    ],
)
def test_expected_gaps_are_info_only(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
    inputs: RunInputs,
    code: str,
) -> None:
    result = _run(valid_market, healthy_news, healthy_model, inputs)
    assert code in _codes(result, "info")
    assert _codes(result, "warning") == []
    assert result.research_status == ResearchStatus.INFORMATIONAL


def test_missing_sic_code_on_a_usable_filer_explains_the_sector_gap(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    inputs = _configured(sector_etf=None, filings=_filings(sic_code=None))
    result = _run(valid_market, healthy_news, healthy_model, inputs)
    reason = next(r for r in result.reasons if r.code == "SECTOR_UNMAPPED")
    assert reason.severity == "info"
    assert reason.metric_keys == ["excess_return_20_vs_sector"]
    assert "No SEC industry code" in reason.description


@pytest.mark.parametrize(
    "filings",
    [
        _filings(
            sic_code=None,
            quality=ComponentQuality.MISSING,
            error_code="NO_SEC_FILER_RECORD",
        ),
        None,
    ],
)
def test_missing_sic_code_stays_quiet_when_another_reason_explains_it(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
    filings: FilingsSnapshot | None,
) -> None:
    failed = {} if filings is not None else {"filings": "SEC_PROVIDER_FAILED"}
    inputs = _configured(sector_etf=None, filings=filings, failed=failed)
    result = _run(valid_market, healthy_news, healthy_model, inputs)
    assert "SECTOR_UNMAPPED" not in [r.code for r in result.reasons]
    unconfigured = _configured(
        sector_etf=None, filings=None, not_configured=frozenset({"filings"})
    )
    result = _run(valid_market, healthy_news, healthy_model, unconfigured)
    assert "SECTOR_UNMAPPED" not in [r.code for r in result.reasons]


def test_fundamentals_only_failure_is_worded_for_fundamentals(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    inputs = _configured(
        fundamentals=None, failed={"fundamentals": "FILINGS_PROVIDER_FAILED"}
    )
    result = _run(valid_market, healthy_news, healthy_model, inputs)
    reason = next(r for r in result.reasons if r.code == "FILINGS_PROVIDER_FAILED")
    assert reason.severity == "warning"
    assert reason.description == (
        "SEC EDGAR fundamentals could not be retrieved; fundamentals metrics "
        "are unavailable."
    )
    assert reason.metric_keys == ["revenue_growth_fy_yoy", "net_margin_fy"]


def test_both_edgar_roles_failing_keeps_the_combined_wording(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    inputs = _configured(
        filings=None,
        fundamentals=None,
        failed={"filings": "X", "fundamentals": "X"},
    )
    result = _run(valid_market, healthy_news, healthy_model, inputs)
    reason = next(r for r in result.reasons if r.code == "FILINGS_PROVIDER_FAILED")
    assert reason.description == (
        "SEC EDGAR data could not be retrieved; filing and fundamentals "
        "metrics are unavailable."
    )
    assert reason.metric_keys == [
        "filing_count_30d",
        "insider_filing_count_90d",
        "revenue_growth_fy_yoy",
        "net_margin_fy",
    ]


def test_empty_merged_news_still_reports_a_failed_provider(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    partial_empty = healthy_news.model_copy(
        update={"items": [], "quality": ComponentQuality.PARTIAL}
    )
    result = apply_policy(valid_market, partial_empty, healthy_model, [], None)
    codes = [r.code for r in result.reasons]
    assert "NO_RECENT_NEWS" in codes
    assert codes.count("PARTIAL_NEWS_COVERAGE") == 1


def _relative(key: str, value: float | None) -> ResearchMetric:
    return ResearchMetric(
        key=key,
        label=key,
        value=value,
        unit="ratio",
        window_sessions=20,
        as_of=_NOW,
        calculation_version="eod-metrics-v3",
        quality=(
            ComponentQuality.FRESH if value is not None else ComponentQuality.MISSING
        ),
    )


def test_context_bars_present_but_unaligned_is_explained(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    metrics = [
        _relative("excess_return_5_vs_spy", None),
        _relative("excess_return_20_vs_spy", None),
        _relative("excess_return_20_vs_sector", 0.01),
    ]
    result = _run(valid_market, healthy_news, healthy_model, _configured(), metrics)
    reason = next(r for r in result.reasons if r.code == "CONTEXT_BARS_UNAVAILABLE")
    assert reason.metric_keys == ["excess_return_5_vs_spy", "excess_return_20_vs_spy"]


def test_context_bars_reason_absent_when_relative_metrics_have_values(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    metrics = [
        _relative("excess_return_5_vs_spy", 0.01),
        _relative("excess_return_20_vs_spy", 0.01),
        _relative("excess_return_20_vs_sector", 0.01),
    ]
    result = _run(valid_market, healthy_news, healthy_model, _configured(), metrics)
    assert "CONTEXT_BARS_UNAVAILABLE" not in [r.code for r in result.reasons]


def test_spy_run_does_not_report_its_own_benchmark_as_missing(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    spy_market = valid_market.model_copy(update={"symbol": "SPY"})
    result = apply_policy(
        spy_market,
        healthy_news,
        healthy_model,
        [],
        _configured(sector_etf=None),
    )
    assert "CONTEXT_BARS_UNAVAILABLE" not in [r.code for r in result.reasons]


def test_crosscheck_gap_of_1_2_percent_is_a_warning(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    result = _run(
        valid_market,
        healthy_news,
        healthy_model,
        _configured(),
        [_deviation(0.012)],
    )
    reason = next(r for r in result.reasons if r.code == "PRICE_SOURCES_DISAGREE")
    assert reason.severity == "warning"
    assert reason.threshold == 0.01
    assert result.research_status == ResearchStatus.REVIEW


def test_crosscheck_gap_of_exactly_1_percent_has_no_reason(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    result = _run(
        valid_market, healthy_news, healthy_model, _configured(), [_deviation(0.01)]
    )
    assert "PRICE_SOURCES_DISAGREE" not in [r.code for r in result.reasons]
    assert result.research_status == ResearchStatus.INFORMATIONAL


def test_missing_context_bars_with_usable_market_is_one_info_reason(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    result = apply_policy(valid_market, healthy_news, healthy_model, [], _configured())
    matches = [r for r in result.reasons if r.code == "CONTEXT_BARS_UNAVAILABLE"]
    assert len(matches) == 1
    assert matches[0].severity == "info"
    assert result.research_status == ResearchStatus.INFORMATIONAL


def test_context_bars_reason_absent_when_market_is_not_usable(
    stale_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    result = apply_policy(stale_market, healthy_news, healthy_model, [], RunInputs())
    assert "CONTEXT_BARS_UNAVAILABLE" not in [r.code for r in result.reasons]


def test_v2_reasons_are_ordered_by_severity_then_registry(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    inputs = _configured(
        filings=None,
        fundamentals=None,
        macro=None,
        failed={"filings": "X", "fundamentals": "X", "macro": "X"},
    )
    result = apply_policy(
        valid_market,
        healthy_news.model_copy(update={"quality": ComponentQuality.PARTIAL}),
        healthy_model,
        [_deviation(0.02)],
        inputs,
    )
    sev = {"blocking": 0, "warning": 1, "info": 2}
    keys = [(sev[r.severity], REASON_ORDER[r.code]) for r in result.reasons]
    assert keys == sorted(keys)
    codes = [r.code for r in result.reasons]
    assert codes.index("PARTIAL_NEWS_COVERAGE") < codes.index("FILINGS_PROVIDER_FAILED")
    assert codes.index("FILINGS_PROVIDER_FAILED") < codes.index("MACRO_PROVIDER_FAILED")
    assert (
        REASON_ORDER["MODEL_OUTPUT_INVALID"] < REASON_ORDER["PROVIDER_NOT_CONFIGURED"]
    )
    assert (
        REASON_ORDER["CONTEXT_BARS_UNAVAILABLE"] < REASON_ORDER["ELEVATED_VOLATILITY"]
    )


def _gap(key: str, value: float | None) -> ResearchMetric:
    return ResearchMetric(
        key=key,
        label=key,
        value=value,
        unit="ratio",
        window_sessions=None,
        as_of=_NOW,
        calculation_version="eod-metrics-v3",
        quality=ComponentQuality.FRESH
        if value is not None
        else ComponentQuality.MISSING,
    )


def test_partial_macro_lists_only_the_missing_macro_metrics(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    inputs = _configured(macro=_macro(quality=ComponentQuality.PARTIAL))
    metrics = [
        _gap("us10y_yield", 4.1),
        _gap("fed_funds_rate", None),
        _gap("yield_curve_10y_2y", 0.3),
        _gap("vix_close", None),
    ]

    result = _run(valid_market, healthy_news, healthy_model, inputs, metrics)

    reason = next(r for r in result.reasons if r.code == "MACRO_DATA_PARTIAL")
    assert reason.severity == "info"
    assert reason.metric_keys == ["fed_funds_rate", "vix_close"]
    assert reason.description == (
        "Some macro series had no recent value; those macro metrics are unavailable."
    )
    assert _codes(result, "warning") == []
    assert result.research_status == ResearchStatus.INFORMATIONAL


def test_partial_fundamentals_lists_only_the_missing_metrics(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    inputs = _configured(fundamentals=_funds(quality=ComponentQuality.PARTIAL))
    metrics = [_gap("revenue_growth_fy_yoy", 0.05), _gap("net_margin_fy", None)]

    result = _run(valid_market, healthy_news, healthy_model, inputs, metrics)

    reason = next(r for r in result.reasons if r.code == "FUNDAMENTALS_PARTIAL")
    assert reason.severity == "info"
    assert reason.metric_keys == ["net_margin_fy"]
    assert reason.description == (
        "Part of the latest annual SEC data was unavailable; the affected "
        "fundamentals metrics are unavailable."
    )
    assert _codes(result, "warning") == []
    assert result.research_status == ResearchStatus.INFORMATIONAL


def test_stale_fundamentals_add_an_info_reason_naming_the_fiscal_year(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    stale = _funds(
        quality=ComponentQuality.STALE, fiscal_year=2014, period_end=date(2014, 12, 31)
    )
    metrics = [_gap("revenue_growth_fy_yoy", 0.05), _gap("net_margin_fy", 0.1)]

    result = _run(
        valid_market,
        healthy_news,
        healthy_model,
        _configured(fundamentals=stale),
        metrics,
    )

    reason = next(r for r in result.reasons if r.code == "FUNDAMENTALS_STALE")
    assert reason.severity == "info"
    assert reason.metric_keys == ["revenue_growth_fy_yoy", "net_margin_fy"]
    assert reason.description == (
        "The latest annual SEC data found is for the fiscal year ending 2014-12-31, "
        "more than 18 months before this run; fundamentals metrics describe that year."
    )
    assert "FUNDAMENTALS_PARTIAL" not in [r.code for r in result.reasons]
    assert _codes(result, "warning") == []
    assert result.research_status == ResearchStatus.INFORMATIONAL


def test_stale_and_partial_fundamentals_explain_both(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    stale = _funds(
        quality=ComponentQuality.STALE, fiscal_year=2014, period_end=date(2014, 12, 31)
    )
    metrics = [_gap("revenue_growth_fy_yoy", None), _gap("net_margin_fy", 0.1)]

    result = _run(
        valid_market,
        healthy_news,
        healthy_model,
        _configured(fundamentals=stale),
        metrics,
    )

    codes = [r.code for r in result.reasons]
    assert codes.index("FUNDAMENTALS_PARTIAL") < codes.index("FUNDAMENTALS_STALE")
    partial = next(r for r in result.reasons if r.code == "FUNDAMENTALS_PARTIAL")
    assert partial.metric_keys == ["revenue_growth_fy_yoy"]


def test_complete_macro_and_fundamentals_add_no_partial_reasons(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    result = _run(valid_market, healthy_news, healthy_model, _configured())
    codes = [r.code for r in result.reasons]
    assert "MACRO_DATA_PARTIAL" not in codes
    assert "FUNDAMENTALS_PARTIAL" not in codes


# ---- the checks shown behind a status ----


def _metric(key: str, value: float | None) -> ResearchMetric:
    return _deviation(0.0).model_copy(update={"key": key, "value": value})


def _checks(
    result: PolicyResult, policy_version: str = "research-policy-v4"
) -> dict[str, PolicyCheck]:
    checks = checks_behind_status(
        reasons=result.reasons,
        metrics=result.metrics,
        quality=result.data_quality,
        interpretation=result.interpretation,
        as_of=_NOW,
        policy_version=policy_version,
    )
    return {check.key: check for check in checks}


_FULL = [
    _metric("price_observation_count", 21),
    _metric("annualized_volatility_20", 0.3007),
    _metric("price_crosscheck_max_deviation", 0.00004),
]


def test_a_clean_run_says_what_was_checked_and_when_each_is_flagged(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    checks = _checks(
        _run(valid_market, healthy_news, healthy_model, _configured(), _FULL)
    )
    assert [(c.label, c.state, c.finding) for c in checks.values()] == [
        ("Price data", "clear", "21 sessions, up to Sep 11, 2026"),
        ("Volatility", "clear", "30.07%"),
        ("Price sources", "clear", "Largest difference 0.00%"),
        ("News tone", "clear", "Positive (0.45)"),
        ("Other data", "clear", "News, filings, fundamentals and macro loaded"),
    ]
    assert checks["volatility"].rule == "Flagged at 40% or more"
    assert (checks["volatility"].value, checks["volatility"].threshold) == (0.3007, 0.4)
    assert checks["price_sources"].rule == "Flagged above a 1% difference"
    assert checks["news_tone"].rule == "Flagged if the AI reads it as negative"
    assert not any(c.reason_codes for c in checks.values())


def test_a_flagged_check_names_its_reasons(
    valid_market: MarketSnapshot, healthy_news: NewsSnapshot
) -> None:
    result = _run(
        valid_market,
        healthy_news,
        model_failure(),
        _configured(fundamentals=_funds(error_code="FUNDAMENTALS_UNAVAILABLE")),
        [_metric("annualized_volatility_20", 0.4), _deviation(0.012)],
    )
    checks = _checks(result)
    assert {k: (c.state, c.reason_codes) for k, c in checks.items()} == {
        "prices": ("clear", []),
        "volatility": ("flagged", ["ELEVATED_VOLATILITY"]),
        "price_sources": ("flagged", ["PRICE_SOURCES_DISAGREE"]),
        "news_tone": ("flagged", ["MODEL_OUTPUT_INVALID"]),
        # An expected gap is told, but does not change the status.
        "other_data": ("clear", ["FUNDAMENTALS_UNAVAILABLE"]),
    }


def test_what_was_not_looked_at_is_not_called_clear(
    valid_market: MarketSnapshot, healthy_news: NewsSnapshot
) -> None:
    not_run = model_failure().model_copy(update={"abstention_reason": "MODEL_NOT_RUN"})
    checks = _checks(_run(valid_market, healthy_news, not_run, RunInputs()))
    assert {k: c.state for k, c in checks.items()} == {
        "prices": "clear",
        "volatility": "not_checked",
        "price_sources": "not_checked",
        "news_tone": "not_checked",
        "other_data": "clear",
    }
    # Nothing stored, nothing claimed: never the usual count.
    assert checks["prices"].finding.startswith("Session count unavailable")
    assert checks["volatility"].finding == "Unavailable"
    assert checks["price_sources"].finding == "Second price source not set up"
    assert checks["news_tone"].finding == "The AI did not run"
    assert checks["other_data"].finding == (
        "News loaded; filings not set up, fundamentals not set up, macro not set up"
    )


def test_an_older_run_is_described_by_the_rules_it_was_made_under(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    healthy_model: AIInterpretation,
) -> None:
    result = _run(valid_market, healthy_news, healthy_model, _configured(), _FULL)
    # As a v1 run is stored: no optional roles, and a score that was flagged below zero.
    before_roles = result.model_copy(
        update={
            "data_quality": result.data_quality.model_copy(
                update=dict.fromkeys(
                    ("filings", "fundamentals", "macro", "crosscheck"), None
                )
            ),
            "interpretation": healthy_model.model_copy(
                update={"sentiment_label": "mixed", "sentiment_score": -0.1}
            ),
            "reasons": [
                Reason(
                    code="NEGATIVE_NEWS_SENTIMENT",
                    label="Negative News Sentiment",
                    severity="warning",
                    description="d",
                )
            ],
        }
    )
    checks = _checks(before_roles, "research-policy-v1")
    assert "price_sources" not in checks
    assert checks["other_data"].finding == "News loaded"
    # The stored verdict stands, under the rule of its time.
    assert checks["news_tone"].state == "flagged"
    assert checks["news_tone"].rule == "Flagged if the AI's score was below 0"


@pytest.mark.parametrize("market_case", ["fresh", "partial", "stale", "failed"])
@pytest.mark.parametrize("news_case", ["fresh", "partial", "stale", "missing"])
@pytest.mark.parametrize("model_case", ["healthy", "warned", "negative", "invalid"])
@pytest.mark.parametrize("filings_ok", [True, False])
@pytest.mark.parametrize("volatility", [0.2, 0.4])
def test_a_run_is_informational_exactly_when_no_check_is_flagged(
    valid_market: MarketSnapshot,
    healthy_news: NewsSnapshot,
    missing_news: NewsSnapshot,
    healthy_model: AIInterpretation,
    market_case: str,
    news_case: str,
    model_case: str,
    filings_ok: bool,
    volatility: float,
) -> None:
    market = valid_market.model_copy(update={"quality": ComponentQuality(market_case)})
    news = (
        missing_news
        if news_case == "missing"
        else healthy_news.model_copy(update={"quality": ComponentQuality(news_case)})
    )
    model = {
        "healthy": healthy_model,
        "warned": healthy_model.model_copy(update={"warnings": ["Thin coverage."]}),
        "negative": healthy_model.model_copy(update={"sentiment_label": "negative"}),
        "invalid": model_failure(),
    }[model_case]
    inputs = (
        _configured()
        if filings_ok
        else _configured(filings=None, failed={"filings": "SEC_DOWN"})
    )
    result = _run(
        market, news, model, inputs, [_metric("annualized_volatility_20", volatility)]
    )
    flagged = [c for c in _checks(result).values() if c.state == "flagged"]
    assert (result.research_status == ResearchStatus.INFORMATIONAL) == (not flagged)
