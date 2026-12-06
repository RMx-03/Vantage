from datetime import UTC, datetime, timedelta

from app.domain.research import (
    ComponentQuality,
    EvidenceDetails,
    NewsItem,
    NewsSnapshot,
)
from app.services.evidence import canonical_url, merge_news, normalize_title

T0 = datetime(2026, 11, 13, 12, 0, tzinfo=UTC)


def _item(
    provider: str,
    title: str,
    *,
    evidence_id: str | None = None,
    url: str | None = None,
    event_time: datetime | None = T0,
    tagged: list[str] | None = None,
) -> NewsItem:
    return NewsItem(
        evidence_id=evidence_id or f"{provider}-{title}",
        provider=provider,
        title=title,
        url=url,
        event_time=event_time,
        retrieved_at=T0,
        details=EvidenceDetails(providers=[provider], tagged_symbols=tagged or []),
    )


def _snap(
    provider: str,
    items: list[NewsItem],
    *,
    quality: ComponentQuality | None = None,
    error_code: str | None = None,
    retrieved_at: datetime = T0,
    coverage_start: datetime | None = None,
    coverage_end: datetime | None = None,
) -> NewsSnapshot:
    return NewsSnapshot(
        symbol="AAPL",
        items=items,
        provider=provider,
        retrieved_at=retrieved_at,
        coverage_start=coverage_start,
        coverage_end=coverage_end,
        quality=quality
        or (ComponentQuality.FRESH if items else ComponentQuality.MISSING),
        error_code=error_code,
    )


def _failed(provider: str) -> NewsSnapshot:
    return _snap(
        provider,
        [],
        quality=ComponentQuality.FAILED,
        error_code="NEWS_PROVIDER_FAILED",
    )


def test_canonical_url_rules() -> None:
    assert (
        canonical_url("HTTPS://WWW.Example.com/a/b/?utm_source=x&b=2&a=1#frag")
        == "https://example.com/a/b?a=1&b=2"
    )
    assert canonical_url("https://example.com/") == "https://example.com"
    assert canonical_url(None) is None
    assert canonical_url("javascript:alert(1)") is None


def test_normalize_title() -> None:
    assert normalize_title("  Apple's  Q4: Beat!! ") == "apple s q4 beat"


def test_one_snapshot_keeps_its_header_and_is_capped() -> None:
    items = _hourly("alpaca", 15, T0)
    snap = _snap(
        "alpaca",
        items,
        quality=ComponentQuality.PARTIAL,
        error_code="SOME_CODE",
        coverage_start=T0 - timedelta(days=7),
        coverage_end=T0 + timedelta(days=1),
    )
    merged = merge_news([snap], symbol="AAPL", limit=10)
    assert len(merged.items) == 10
    assert merged.model_dump(exclude={"items"}) == snap.model_dump(exclude={"items"})


def test_same_canonical_url_merges_and_unions_providers() -> None:
    a = _snap(
        "alpaca",
        [_item("alpaca", "One", url="https://www.x.com/s/", tagged=["AAPL"])],
    )
    f = _snap(
        "finnhub",
        [
            _item(
                "finnhub", "Other", url="https://x.com/s?utm_source=z", tagged=["MSFT"]
            )
        ],
    )
    merged = merge_news([a, f], symbol="AAPL", limit=10)
    assert len(merged.items) == 1
    kept = merged.items[0]
    assert kept.provider == "alpaca"
    assert kept.details is not None
    assert kept.details.providers == ["alpaca", "finnhub"]
    assert kept.details.tagged_symbols == ["AAPL"]
    # inputs are not mutated
    assert a.items[0].details is not None
    assert a.items[0].details.providers == ["alpaca"]


def test_same_title_three_hours_apart_merges_keeping_earlier() -> None:
    early = T0 - timedelta(hours=3)
    a = _snap("alpaca", [_item("alpaca", "Big News!", event_time=T0)])
    f = _snap("finnhub", [_item("finnhub", "big news", event_time=early)])
    merged = merge_news([a, f], symbol="AAPL", limit=10)
    assert len(merged.items) == 1
    assert merged.items[0].event_time == early
    assert merged.items[0].provider == "finnhub"
    assert merged.items[0].details is not None
    assert merged.items[0].details.providers == ["finnhub", "alpaca"]


def test_same_title_thirty_hours_apart_does_not_merge() -> None:
    a = _snap("alpaca", [_item("alpaca", "Same", event_time=T0)])
    f = _snap(
        "finnhub", [_item("finnhub", "Same", event_time=T0 - timedelta(hours=30))]
    )
    assert len(merge_news([a, f], symbol="AAPL", limit=10).items) == 2


def test_same_title_without_event_time_does_not_merge() -> None:
    a = _snap("alpaca", [_item("alpaca", "Same", event_time=None)])
    f = _snap("finnhub", [_item("finnhub", "Same", event_time=None)])
    assert len(merge_news([a, f], symbol="AAPL", limit=10).items) == 2


def test_tie_goes_to_earlier_snapshot() -> None:
    a = _snap("alpaca", [_item("alpaca", "T", url="https://x.com/s")])
    f = _snap("finnhub", [_item("finnhub", "T", url="https://x.com/s")])
    merged = merge_news([f, a], symbol="AAPL", limit=10)
    assert merged.items[0].provider == "finnhub"
    assert merged.items[0].details is not None
    assert merged.items[0].details.providers == ["finnhub", "alpaca"]


def test_dedup_does_not_depend_on_pairwise_order() -> None:
    # A and C share a URL; B shares a title with C only. All one story each
    # way round, with the earliest item kept.
    a = _item("alpaca", "Alpha", url="https://x.com/s", event_time=T0)
    b = _item("finnhub", "Gamma", event_time=T0 + timedelta(hours=1))
    c = _item(
        "tiingo",
        "Gamma",
        url="https://x.com/s?utm_medium=m",
        event_time=T0 + timedelta(hours=2),
    )
    merged = merge_news(
        [_snap("alpaca", [a]), _snap("finnhub", [b]), _snap("tiingo", [c])],
        symbol="AAPL",
        limit=10,
    )
    assert [i.provider for i in merged.items] == ["finnhub", "alpaca"]
    assert merged.items[1].details is not None
    assert merged.items[1].details.providers == ["alpaca", "tiingo"]
    assert merged.items[0].details is not None
    assert merged.items[0].details.providers == ["finnhub"]


def test_ordering_and_limit() -> None:
    items = [
        _item("a", "n", evidence_id="z", event_time=None),
        _item("a", "o", evidence_id="b", event_time=T0),
        _item("a", "p", evidence_id="a", event_time=T0),
        _item("a", "q", evidence_id="c", event_time=T0 + timedelta(hours=1)),
    ]
    merged = merge_news([_snap("a", items), _snap("b", [])], symbol="AAPL", limit=3)
    assert [i.evidence_id for i in merged.items] == ["c", "a", "b"]


def test_header_fields_and_coverage() -> None:
    a = _snap(
        "alpaca",
        [_item("alpaca", "A")],
        retrieved_at=T0,
        coverage_start=T0 - timedelta(days=7),
        coverage_end=T0,
    )
    f = _snap(
        "finnhub",
        [_item("finnhub", "B", event_time=T0 - timedelta(days=1))],
        retrieved_at=T0 + timedelta(seconds=5),
        coverage_start=T0 - timedelta(days=5),
        coverage_end=T0 + timedelta(hours=1),
    )
    merged = merge_news([a, f], symbol="AAPL", limit=10)
    assert merged.provider == "alpaca,finnhub"
    assert merged.symbol == "AAPL"
    assert merged.retrieved_at == T0 + timedelta(seconds=5)
    assert merged.coverage_start == T0 - timedelta(days=7)
    assert merged.coverage_end == T0 + timedelta(hours=1)


def test_coverage_ignores_none_values() -> None:
    a = _snap("alpaca", [_item("alpaca", "A")])
    f = _snap("finnhub", [], coverage_start=T0, coverage_end=T0)
    merged = merge_news([a, f], symbol="AAPL", limit=10)
    assert merged.coverage_start == T0
    assert merged.coverage_end == T0


def test_all_failed_is_failed() -> None:
    merged = merge_news(
        [_failed("alpaca"), _failed("finnhub")], symbol="AAPL", limit=10
    )
    assert merged.quality == ComponentQuality.FAILED
    assert merged.error_code == "NEWS_PROVIDER_FAILED"
    assert merged.items == []
    assert merged.provider == "alpaca,finnhub"


def test_some_failed_is_partial_without_error_code() -> None:
    # An error code would make quality.py read the whole news role as failed.
    ok = _snap("finnhub", [_item("finnhub", "A")])
    merged = merge_news([_failed("alpaca"), ok], symbol="AAPL", limit=10)
    assert merged.quality == ComponentQuality.PARTIAL
    assert merged.error_code is None
    assert merged.provider == "alpaca,finnhub"
    assert len(merged.items) == 1


def test_any_partial_success_is_partial() -> None:
    a = _snap("alpaca", [_item("alpaca", "A")], quality=ComponentQuality.PARTIAL)
    f = _snap("finnhub", [_item("finnhub", "B")])
    merged = merge_news([a, f], symbol="AAPL", limit=10)
    assert merged.quality == ComponentQuality.PARTIAL
    assert merged.error_code is None


def test_all_missing_is_missing() -> None:
    merged = merge_news(
        [_snap("alpaca", []), _snap("finnhub", [])], symbol="AAPL", limit=10
    )
    assert merged.quality == ComponentQuality.MISSING
    assert merged.error_code is None


def test_fresh_otherwise() -> None:
    a = _snap("alpaca", [_item("alpaca", "A")])
    f = _snap("finnhub", [])
    merged = merge_news([a, f], symbol="AAPL", limit=10)
    assert merged.quality == ComponentQuality.FRESH


def test_non_latin_titles_without_urls_do_not_merge() -> None:
    a = _item("alpaca", "苹果发布新产品", url=None, event_time=T0)
    f = _item(
        "finnhub", "特斯拉交付量上升", url=None, event_time=T0 + timedelta(hours=1)
    )
    merged = merge_news(
        [_snap("alpaca", [a]), _snap("finnhub", [f])], symbol="AAPL", limit=10
    )
    assert len(merged.items) == 2


def _hourly(provider: str, count: int, start: datetime) -> list[NewsItem]:
    return [
        _item(provider, f"{provider} {n}", event_time=start + timedelta(hours=n))
        for n in range(count)
    ]


def test_cap_shares_slots_between_providers() -> None:
    # Live Finnhub news is often all newer than Alpaca's; newest-first alone
    # would fill every slot from one provider.
    older = _snap("alpaca", _hourly("alpaca", 5, T0 - timedelta(days=2)))
    newer = _snap("finnhub", _hourly("finnhub", 5, T0))
    merged = merge_news([older, newer], symbol="AAPL", limit=4)
    assert [i.evidence_id for i in merged.items] == [
        "finnhub-finnhub 4",
        "finnhub-finnhub 3",
        "alpaca-alpaca 4",
        "alpaca-alpaca 3",
    ]


def test_cap_fills_from_the_other_provider_when_one_runs_short() -> None:
    short = _snap("alpaca", _hourly("alpaca", 1, T0 - timedelta(days=2)))
    full = _snap("finnhub", _hourly("finnhub", 5, T0))
    merged = merge_news([short, full], symbol="AAPL", limit=4)
    assert [i.provider for i in merged.items] == ["finnhub"] * 3 + ["alpaca"]


def _day(provider: str, count: int, day: datetime, prefix: str = "") -> list[NewsItem]:
    return [
        _item(
            provider,
            f"{prefix}{provider} {day:%m-%d} {n}",
            event_time=day + timedelta(minutes=n),
        )
        for n in range(count)
    ]


def test_a_busy_last_day_leaves_slots_for_earlier_days() -> None:
    # Production: MSFT's 10 kept items all came from 2026-11-27 in a 7-day window.
    busy = _day("finnhub", 12, T0)
    earlier = _day("finnhub", 3, T0 - timedelta(days=1)) + _day(
        "finnhub", 2, T0 - timedelta(days=3)
    )
    merged = merge_news([_snap("finnhub", busy + earlier)], symbol="AAPL", limit=10)

    days = [i.event_time.date() for i in merged.items if i.event_time]
    assert days.count(T0.date()) == 5
    assert days.count((T0 - timedelta(days=1)).date()) == 3
    assert days.count((T0 - timedelta(days=3)).date()) == 2
    assert days == sorted(days, reverse=True)


def test_days_are_new_york_dates() -> None:
    # 03:00 UTC on the 14th is still the 13th in New York: one day, not two.
    late = _item("a", "late", event_time=datetime(2026, 11, 14, 3, 0, tzinfo=UTC))
    same_day = _day("a", 3, T0)
    other_day = _day("a", 1, T0 - timedelta(days=2))
    merged = merge_news(
        [_snap("a", [late, *same_day, *other_day])], symbol="AAPL", limit=2
    )
    assert [i.title for i in merged.items] == ["late", other_day[0].title]


def test_company_specific_items_take_slots_first() -> None:
    generic = _day("finnhub", 10, T0, prefix="Sector update ")
    company = [
        _item(
            "alpaca",
            f"Apple files report {n}",
            event_time=T0 - timedelta(days=2, hours=n),
            tagged=["AAPL"],
        )
        for n in range(3)
    ]
    merged = merge_news(
        [_snap("alpaca", company), _snap("finnhub", generic)],
        symbol="AAPL",
        limit=10,
        company_name="Apple Inc.",
    )

    kept = {i.evidence_id for i in merged.items}
    assert {i.evidence_id for i in company} <= kept
    assert len(merged.items) == 10
    flags = {
        i.evidence_id: i.details.company_specific for i in merged.items if i.details
    }
    assert sum(flags.values()) == 3


def test_company_name_counts_without_the_ticker() -> None:
    named = _item(
        "finnhub", "Microsoft expands data centers", event_time=T0, tagged=["MSFT"]
    )
    other = _item("finnhub", "Chip stocks rise", event_time=T0, tagged=["MSFT"])
    merged = merge_news(
        [_snap("finnhub", [named, other])],
        symbol="MSFT",
        limit=10,
        company_name="MICROSOFT CORP",
    )
    flags = {i.title: i.details.company_specific for i in merged.items if i.details}
    assert flags == {"Microsoft expands data centers": True, "Chip stocks rise": False}


def test_more_company_items_than_slots_still_take_provider_turns() -> None:
    def company(provider: str, hours: int) -> list[NewsItem]:
        return [
            _item(
                provider,
                f"AAPL {provider} {n}",
                event_time=T0 - timedelta(hours=hours + n),
                tagged=["AAPL"],
            )
            for n in range(4)
        ]

    merged = merge_news(
        [
            _snap("alpaca", company("alpaca", 48)),
            _snap("finnhub", company("finnhub", 0)),
        ],
        symbol="AAPL",
        limit=4,
    )
    assert sorted(i.provider for i in merged.items) == ["alpaca"] * 2 + ["finnhub"] * 2


def test_a_busy_day_of_company_news_leaves_slots_for_earlier_days() -> None:
    # Production 2026-12-06: MS and MSFT kept 10 company items, all from Dec 3-4.
    def company(provider: str, count: int, day: datetime) -> list[NewsItem]:
        return [
            _item(
                provider,
                f"AAPL {provider} {day:%m-%d} {n}",
                event_time=day + timedelta(minutes=n),
                tagged=["AAPL"],
            )
            for n in range(count)
        ]

    busy = company("finnhub", 8, T0) + company("alpaca", 8, T0)
    earlier = company("alpaca", 2, T0 - timedelta(days=2)) + company(
        "finnhub", 2, T0 - timedelta(days=4)
    )
    merged = merge_news(
        [
            _snap("alpaca", busy[8:] + earlier[:2]),
            _snap("finnhub", busy[:8] + earlier[2:]),
        ],
        symbol="AAPL",
        limit=10,
    )

    days = [i.event_time.date() for i in merged.items if i.event_time]
    assert days.count((T0 - timedelta(days=2)).date()) == 2
    assert days.count((T0 - timedelta(days=4)).date()) == 2
    busiest = [i.provider for i in merged.items if i.event_time.date() == T0.date()]
    assert sorted(busiest) == ["alpaca"] * 3 + ["finnhub"] * 3
    assert days == sorted(days, reverse=True)
