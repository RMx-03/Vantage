"""Merge and de-duplicate news from several providers into one snapshot."""

import re
from collections.abc import Sequence
from datetime import date, timedelta
from urllib.parse import urlparse, urlunparse
from zoneinfo import ZoneInfo

from app.domain.research import (
    ComponentQuality,
    EvidenceDetails,
    FilingsSnapshot,
    NewsItem,
    NewsSnapshot,
)
from app.domain.urls import normalize_url

_TITLE_WINDOW = timedelta(hours=24)
_NY = ZoneInfo("America/New_York")
_NON_ALNUM = re.compile(r"[^a-z0-9]+")

EVIDENCE_FILING_LIMIT = 10
EVIDENCE_INSIDER_LIMIT = 10
_MAX_TAGGED_SYMBOLS = 3
_MIN_NAME_LENGTH = 3

_STATE_MARKER = re.compile(r"\s*/[A-Za-z]{2}/?\s*$")
_SUFFIXES = (
    "inc",
    "incorporated",
    "corp",
    "corporation",
    "co",
    "company",
    "ltd",
    "limited",
    "plc",
    "llc",
    "lp",
    "nv",
    "sa",
    "ag",
    "se",
)
_SUFFIX = re.compile(
    r"(?:[\s,]+&)?[\s,]+(?:"
    + "|".join(r"\.?".join(suffix) for suffix in _SUFFIXES)
    + r")\.?\s*$",
    re.IGNORECASE,
)


def canonical_url(url: str | None) -> str | None:
    """`normalize_url`, plus a dropped leading ``www.`` on the host."""
    normalized = normalize_url(url)
    if normalized is None:
        return None
    parsed = urlparse(normalized)
    host = parsed.netloc.removeprefix("www.")
    if not host:
        return None
    return urlunparse(parsed._replace(netloc=host))


def normalize_title(title: str) -> str:
    return _NON_ALNUM.sub(" ", title.lower()).strip()


def _providers_of(item: NewsItem) -> list[str]:
    if item.details is not None and item.details.providers:
        return list(item.details.providers)
    return [item.provider]


def _dedupe(snapshots: Sequence[NewsSnapshot]) -> list[NewsItem]:
    walk: list[tuple[NewsItem, int, int]] = []
    position = 0
    for index, snapshot in enumerate(snapshots):
        if snapshot.quality == ComponentQuality.FAILED:
            continue
        for item in snapshot.items:
            walk.append((item, index, position))
            position += 1
    walk.sort(
        key=lambda t: (
            t[0].event_time is None,
            t[0].event_time.timestamp() if t[0].event_time else 0.0,
            t[1],
            t[2],
        )
    )
    # A story matches an earlier kept item with the same canonical URL, or the same
    # normalized title within _TITLE_WINDOW when both are dated. Keys are computed
    # once per item and looked up, so the full provider pool merges in linear time.
    kept: list[NewsItem] = []
    by_url: dict[str, int] = {}
    by_title: dict[str, list[int]] = {}
    for item, _index, _pos in walk:
        url = canonical_url(item.url)
        # A title with no ASCII alphanumerics normalises to "": never a match.
        title = normalize_title(item.title) if item.event_time is not None else ""
        matches = [by_url[url]] if url is not None and url in by_url else []
        if title:
            matches += [
                i
                for i in by_title.get(title, [])
                if abs(item.event_time - kept[i].event_time) <= _TITLE_WINDOW  # type: ignore[operator]
            ]
        if matches:
            i = min(matches)
            existing = kept[i]
            union = _providers_of(existing)
            union.extend(p for p in _providers_of(item) if p not in union)
            details = (existing.details or EvidenceDetails()).model_copy(
                update={"providers": union}
            )
            kept[i] = existing.model_copy(update={"details": details})
            continue
        kept.append(item)
        if url is not None:
            by_url.setdefault(url, len(kept) - 1)
        if title:
            by_title.setdefault(title, []).append(len(kept) - 1)
    return kept


def _newest_first(item: NewsItem) -> tuple[bool, float, str]:
    return (
        item.event_time is None,
        -(item.event_time.timestamp()) if item.event_time else 0.0,
        item.evidence_id,
    )


def _interleave(queues: list[list[NewsItem]]) -> list[NewsItem]:
    """One item from each queue in turn; a queue that runs out leaves its turns."""
    order: list[NewsItem] = []
    while any(queues):
        for queue in queues:
            if queue:
                order.append(queue.pop(0))
    return order


def _provider_turns(items: list[NewsItem]) -> list[NewsItem]:
    """Providers take turns, so one whose news is all newer cannot take every slot."""
    queues: dict[str, list[NewsItem]] = {}
    for item in items:
        queues.setdefault(item.provider, []).append(item)
    return _interleave(list(queues.values()))


def _day_turns(items: list[NewsItem]) -> list[NewsItem]:
    """New York days take turns, newest first, so one busy day cannot take every slot.

    Undated items come after every dated one."""
    days: dict[date, list[NewsItem]] = {}
    undated: list[NewsItem] = []
    for item in items:
        if item.event_time is None:
            undated.append(item)
        else:
            days.setdefault(item.event_time.astimezone(_NY).date(), []).append(item)
    dated = _interleave([_provider_turns(day) for day in days.values()])
    return dated + _provider_turns(undated)


def _select(
    items: list[NewsItem], *, limit: int, symbol: str, company_name: str | None
) -> list[NewsItem]:
    """Company-specific items first, then the rest; each group spread across days."""
    flagged = [_with_company_flag(i, symbol, company_name) for i in items]
    company = [i for i in flagged if i.details and i.details.company_specific]
    generic = [i for i in flagged if not (i.details and i.details.company_specific)]
    picked = (_day_turns(company) + _day_turns(generic))[: max(limit, 0)]
    return sorted(picked, key=_newest_first)


def merge_news(
    snapshots: Sequence[NewsSnapshot],
    *,
    symbol: str,
    limit: int,
    company_name: str | None = None,
) -> NewsSnapshot:
    if len(snapshots) == 1:
        only = snapshots[0]
        items = sorted(only.items, key=_newest_first)
        return only.model_copy(
            update={
                "items": _select(
                    items, limit=limit, symbol=symbol, company_name=company_name
                )
            }
        )

    items = sorted(_dedupe(snapshots), key=_newest_first)

    succeeded = [s for s in snapshots if s.quality != ComponentQuality.FAILED]
    failed_count = len(snapshots) - len(succeeded)
    error_code: str | None = None
    if not succeeded:
        quality = ComponentQuality.FAILED
        error_code = "NEWS_PROVIDER_FAILED"
    elif failed_count:
        # No error code: quality.py reads any news error code as FAILED. Policy v1
        # derives PARTIAL_NEWS_COVERAGE from the partial quality.
        quality = ComponentQuality.PARTIAL
    elif any(s.quality == ComponentQuality.PARTIAL for s in succeeded):
        quality = ComponentQuality.PARTIAL
    elif all(s.quality == ComponentQuality.MISSING for s in succeeded):
        quality = ComponentQuality.MISSING
    else:
        quality = ComponentQuality.FRESH

    starts = [s.coverage_start for s in snapshots if s.coverage_start is not None]
    ends = [s.coverage_end for s in snapshots if s.coverage_end is not None]
    return NewsSnapshot(
        symbol=symbol,
        items=_select(items, limit=limit, symbol=symbol, company_name=company_name),
        provider=",".join(s.provider for s in snapshots),
        retrieved_at=max(s.retrieved_at for s in snapshots),
        coverage_start=min(starts) if starts else None,
        coverage_end=max(ends) if ends else None,
        quality=quality,
        error_code=error_code,
    )


def company_search_name(name: str | None) -> str | None:
    """The EDGAR name without a state marker or trailing legal suffixes."""
    if name is None:
        return None
    result = _STATE_MARKER.sub("", name).strip(" ,")
    while True:
        stripped = _SUFFIX.sub("", result).strip(" ,")
        if stripped == result:
            break
        result = stripped
    result = result.strip(" ,&")
    return result if len(result) >= _MIN_NAME_LENGTH else None


def _share_class(symbol: str) -> str:
    return symbol.strip().upper().replace("-", ".")


def _whole(pattern: str, flags: int = 0) -> re.Pattern[str]:
    return re.compile(rf"(?<![A-Za-z0-9])(?:{pattern})(?![A-Za-z0-9])", flags)


def _mentions_ticker(text: str, symbol: str) -> bool:
    ticker = symbol.strip().upper()
    if len(ticker) < 2:
        return False
    forms = {ticker, ticker.replace(".", "-"), ticker.replace("-", ".")}
    return (
        _whole("|".join(re.escape(f) for f in sorted(forms))).search(text) is not None
    )


def _mentions_name(text: str, name: str) -> bool:
    return _whole(re.escape(name), re.IGNORECASE).search(text) is not None


def _names_company(text: str, symbol: str, search_name: str | None) -> bool:
    return _mentions_ticker(text, symbol) or (
        search_name is not None and _mentions_name(text, search_name)
    )


def is_company_specific(
    item: NewsItem, *, symbol: str, company_name: str | None
) -> bool:
    """Whether an evidence item is about the company itself, decided in code.

    News must name the company in its headline: summaries mention others in passing.
    """
    if item.source_type in ("filing", "insider_transaction"):
        return True
    if item.details is None:
        return False
    tagged = [_share_class(t) for t in item.details.tagged_symbols]
    if (
        not 1 <= len(tagged) <= _MAX_TAGGED_SYMBOLS
        or _share_class(symbol) not in tagged
    ):
        return False
    search_name = company_search_name(company_name)
    if _names_company(item.title, symbol, search_name):
        return True
    # Headlines shorten the legal name ("Meta" for "Meta Platforms"), so its first word
    # counts when the summary confirms which company it is.
    short_name = search_name.split()[0] if search_name else ""
    return (
        len(short_name) >= _MIN_NAME_LENGTH
        and _mentions_name(item.title, short_name)
        and _names_company(item.summary or "", symbol, search_name)
    )


def usable_company_name(filings: FilingsSnapshot | None) -> str | None:
    if filings is None or filings.quality in (
        ComponentQuality.FAILED,
        ComponentQuality.MISSING,
    ):
        return None
    return filings.company_name


def _with_company_flag(
    item: NewsItem, symbol: str, company_name: str | None
) -> NewsItem:
    value = is_company_specific(item, symbol=symbol, company_name=company_name)
    details = (item.details or EvidenceDetails()).model_copy(
        update={"company_specific": value}
    )
    return item.model_copy(update={"details": details})


def _recency_key(item: NewsItem) -> tuple[bool, float, str]:
    return (
        item.event_time is None,
        -(item.event_time.timestamp()) if item.event_time else 0.0,
        item.evidence_id,
    )


def assemble_evidence(
    news: NewsSnapshot, filings: FilingsSnapshot | None, *, symbol: str
) -> list[NewsItem]:
    """One evidence list: merged news, recent filings and recent insider filings."""
    company_name = usable_company_name(filings)
    selected: list[NewsItem] = list(news.items)
    if filings is not None and filings.quality not in (
        ComponentQuality.FAILED,
        ComponentQuality.MISSING,
    ):
        filing_items = sorted(
            (i for i in filings.items if i.source_type == "filing"), key=_recency_key
        )
        insider_items = sorted(
            (
                i
                for i in filings.items
                if i.source_type == "insider_transaction"
                and not (i.details and i.details.parse_state == "not_fetched")
            ),
            key=_recency_key,
        )
        selected += filing_items[:EVIDENCE_FILING_LIMIT]
        selected += insider_items[:EVIDENCE_INSIDER_LIMIT]

    flagged = [_with_company_flag(i, symbol, company_name) for i in selected]
    flagged.sort(key=_recency_key)
    return flagged
