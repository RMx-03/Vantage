import base64
from dataclasses import dataclass
from datetime import UTC, datetime
import json
from typing import Any, Literal, cast
from uuid import UUID, uuid4

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.orm import selectinload

from app.db.models import ResearchRunRow, ResearchSnapshotRow, ResearchSourceRow
from app.db.session import SessionFactory
from app.domain.errors import (
    RUN_ALREADY_FINALIZED,
    RUN_ALREADY_FINALIZED_MESSAGE,
    VantageError,
)
from app.domain.research import (
    AIInterpretation,
    CompletedRun,
    ComponentQuality,
    DataQuality,
    EvidenceDetails,
    EvidenceSource,
    FundamentalsSnapshot,
    MacroSnapshot,
    MarketSnapshot,
    ModelInfo,
    ModelQuality,
    NewestRun,
    NewsSnapshot,
    PriceCrossCheckSnapshot,
    OverallQuality,
    PolicyCheck,
    PriceWindow,
    ProviderRecord,
    Reason,
    ResearchMetric,
    ResearchRun,
    ResearchRunPage,
    ResearchStatus,
    ResearchSymbol,
    SnapshotProvenance,
    VersionInfo,
    WorkflowStatus,
    build_price_window,
)
from app.domain.urls import safe_stored_url
from app.services.checks import checks_behind_status
from app.services.snapshots import combined_snapshot_hash


# The returns a symbol list shows.
_LISTED_RETURNS = {
    "return_1_session",
    "return_5_sessions",
    "return_20_sessions",
    "excess_return_20_vs_spy",
}


def _last_close(price_bars: list[Any] | None) -> float | None:
    if not price_bars:
        return None
    close: float = max(price_bars, key=lambda b: b["session_date"])["adjusted_close"]
    return close


@dataclass(frozen=True)
class RunningResearchRun:
    id: int
    public_id: UUID
    user_id: UUID
    symbol: str
    workflow_status: str
    created_at: datetime
    started_at: datetime

    @property
    def run_id(self) -> UUID:
        return self.public_id


class ResearchRunRepository:
    def create_running(
        self,
        user_id: UUID,
        symbol: str,
        versions: VersionInfo,
        trace_id: str | None = None,
    ) -> RunningResearchRun:
        now = datetime.now(UTC)
        normalized_symbol = symbol.strip().upper()
        with SessionFactory() as session:
            with session.begin():
                row = ResearchRunRow(
                    public_id=uuid4(),
                    user_id=user_id,
                    symbol=normalized_symbol,
                    workflow_status=WorkflowStatus.RUNNING.value,
                    research_status=None,
                    created_at=now,
                    started_at=now,
                    completed_at=None,
                    as_of=None,
                    reasons=[],
                    metrics=[],
                    data_quality=None,
                    warnings=[],
                    summary=None,
                    response_schema_version=versions.response_schema,
                    workflow_version=versions.workflow,
                    metrics_version=versions.metrics,
                    policy_version=versions.policy,
                    code_version=versions.code,
                    trace_id=trace_id,
                )
                session.add(row)
                session.flush()
                return RunningResearchRun(
                    id=row.id,
                    public_id=row.public_id,
                    user_id=row.user_id,
                    symbol=row.symbol,
                    workflow_status=row.workflow_status,
                    created_at=row.created_at,
                    started_at=row.started_at,
                )

    def save_snapshot(
        self,
        internal_id: int,
        user_id: UUID,
        snapshot: MarketSnapshot,
        news: NewsSnapshot,
        sources: list[EvidenceSource],
        *,
        providers: list[ProviderRecord] | None = None,
        fundamentals: FundamentalsSnapshot | None = None,
        macro: MacroSnapshot | None = None,
        crosscheck: PriceCrossCheckSnapshot | None = None,
    ) -> str:
        with SessionFactory() as session:
            with session.begin():
                run = session.scalars(
                    select(ResearchRunRow)
                    .where(
                        ResearchRunRow.id == internal_id,
                        ResearchRunRow.user_id == user_id,
                    )
                    .with_for_update()
                ).first()
                if run is None:
                    raise VantageError(
                        code="RUN_NOT_FOUND",
                        safe_message="Research run not found.",
                    )
                if run.workflow_status != WorkflowStatus.RUNNING.value:
                    raise VantageError(
                        code=RUN_ALREADY_FINALIZED,
                        safe_message=RUN_ALREADY_FINALIZED_MESSAGE,
                    )

                if snapshot.bars:
                    window_start = datetime.combine(
                        snapshot.bars[0].session_date,
                        datetime.min.time(),
                        tzinfo=UTC,
                    )
                    window_end = datetime.combine(
                        snapshot.bars[-1].session_date,
                        datetime.max.time(),
                        tzinfo=UTC,
                    )
                else:
                    window_start = snapshot.as_of
                    window_end = snapshot.as_of

                if window_end < window_start:
                    window_end = window_start

                quality_dict: dict[str, Any] = {
                    "prices": snapshot.quality.value,
                    "volume": snapshot.volume_quality.value,
                    "market_error_code": snapshot.error_code,
                    "market_missing_value_count": snapshot.missing_value_count,
                    "market_duplicate_session_count": snapshot.duplicate_session_count,
                    "news": news.quality.value,
                }
                content_hash = combined_snapshot_hash(
                    snapshot,
                    news,
                    evidence=sources,
                    fundamentals=fundamentals,
                    macro=macro,
                    crosscheck=crosscheck,
                )

                snapshot_row = ResearchSnapshotRow(
                    public_id=uuid4(),
                    run_id=internal_id,
                    user_id=run.user_id,
                    symbol=snapshot.symbol,
                    market_provider=snapshot.provider,
                    window_start=window_start,
                    window_end=window_end,
                    as_of=snapshot.as_of,
                    retrieved_at=snapshot.retrieved_at,
                    content_hash=content_hash,
                    market_content_hash=snapshot.content_hash,
                    news_provider=news.provider,
                    news_retrieved_at=news.retrieved_at,
                    news_coverage_start=news.coverage_start,
                    news_coverage_end=news.coverage_end,
                    news_quality=news.quality.value,
                    news_error_code=news.error_code,
                    price_bars=[bar.model_dump(mode="json") for bar in snapshot.bars],
                    quality=quality_dict,
                    providers=(
                        [p.model_dump(mode="json") for p in providers]
                        if providers is not None
                        else None
                    ),
                    context_bars=(
                        {
                            key: [bar.model_dump(mode="json") for bar in bars]
                            for key, bars in snapshot.context_bars.items()
                        }
                        or None
                    ),
                    fundamentals=(
                        fundamentals.model_dump(mode="json")
                        if fundamentals is not None
                        else None
                    ),
                    macro=macro.model_dump(mode="json") if macro is not None else None,
                    crosscheck=(
                        crosscheck.model_dump(mode="json")
                        if crosscheck is not None
                        else None
                    ),
                )
                session.add(snapshot_row)
                session.flush()

                for s in sources:
                    source_row = ResearchSourceRow(
                        snapshot_id=snapshot_row.id,
                        evidence_id=s.evidence_id,
                        source_type=s.source_type,
                        summary=s.summary,
                        details=(
                            s.details.model_dump(mode="json")
                            if s.details is not None
                            else None
                        ),
                        provider=s.provider,
                        publisher=s.publisher,
                        title=s.title,
                        url=s.url,
                        event_time=s.event_time,
                        retrieved_at=s.retrieved_at,
                        content_hash=s.content_hash,
                    )
                    session.add(source_row)
                return content_hash

    def finalize_success(
        self,
        *,
        internal_id: int,
        user_id: UUID,
        research_status: ResearchStatus,
        as_of: datetime,
        reasons: list[Reason],
        metrics: list[ResearchMetric],
        data_quality: DataQuality,
        warnings: list[str],
        summary: str,
        model_info: ModelInfo | None = None,
        interpretation: AIInterpretation | None = None,
    ) -> ResearchRun:
        with SessionFactory() as session:
            with session.begin():
                stmt = (
                    select(ResearchRunRow)
                    .options(
                        selectinload(ResearchRunRow.snapshot).selectinload(
                            ResearchSnapshotRow.sources
                        )
                    )
                    .where(
                        ResearchRunRow.id == internal_id,
                        ResearchRunRow.user_id == user_id,
                    )
                    .with_for_update()
                )
                row = session.scalars(stmt).first()
                if row is None:
                    raise VantageError(
                        code="RUN_NOT_FOUND",
                        safe_message="Research run not found.",
                    )
                if row.workflow_status != WorkflowStatus.RUNNING.value:
                    raise VantageError(
                        code=RUN_ALREADY_FINALIZED,
                        safe_message=RUN_ALREADY_FINALIZED_MESSAGE,
                    )

                row.workflow_status = WorkflowStatus.SUCCEEDED.value
                row.research_status = research_status.value
                row.completed_at = datetime.now(UTC)
                row.as_of = as_of
                row.reasons = [r.model_dump(mode="json") for r in reasons]
                row.metrics = [m.model_dump(mode="json") for m in metrics]
                row.data_quality = data_quality.model_dump(mode="json")
                row.warnings = warnings
                row.summary = summary
                row.interpretation = (
                    interpretation.model_dump(mode="json")
                    if interpretation is not None
                    else None
                )
                if model_info is not None:
                    row.model_provider = model_info.provider
                    row.model_name = model_info.model
                    row.prompt_version = model_info.prompt_version
                session.flush()
                return self._row_to_domain(row)

    def finalize_failure(
        self,
        *,
        internal_id: int,
        user_id: UUID,
        error_code: str,
        error_message_safe: str,
    ) -> ResearchRun:
        with SessionFactory() as session:
            with session.begin():
                stmt = (
                    select(ResearchRunRow)
                    .options(
                        selectinload(ResearchRunRow.snapshot).selectinload(
                            ResearchSnapshotRow.sources
                        )
                    )
                    .where(
                        ResearchRunRow.id == internal_id,
                        ResearchRunRow.user_id == user_id,
                    )
                    .with_for_update()
                )
                row = session.scalars(stmt).first()
                if row is None:
                    raise VantageError(
                        code="RUN_NOT_FOUND",
                        safe_message="Research run not found.",
                    )
                if row.workflow_status != WorkflowStatus.RUNNING.value:
                    raise VantageError(
                        code=RUN_ALREADY_FINALIZED,
                        safe_message=RUN_ALREADY_FINALIZED_MESSAGE,
                    )

                row.workflow_status = WorkflowStatus.FAILED.value
                row.research_status = ResearchStatus.FAILED.value
                row.completed_at = datetime.now(UTC)
                row.error_code = error_code
                row.error_message_safe = error_message_safe
                session.flush()
                return self._row_to_domain(row)

    def list_stale_running(
        self,
        *,
        started_before: datetime,
        user_id: UUID | None = None,
    ) -> list[UUID]:
        with SessionFactory() as session:
            stmt = select(ResearchRunRow.public_id).where(
                ResearchRunRow.workflow_status == WorkflowStatus.RUNNING.value,
                ResearchRunRow.started_at < started_before,
            )
            if user_id is not None:
                stmt = stmt.where(ResearchRunRow.user_id == user_id)
            return list(session.scalars(stmt.order_by(ResearchRunRow.id)).all())

    def fail_if_running(
        self,
        *,
        public_id: UUID,
        error_code: str,
        error_message_safe: str,
        now: datetime,
    ) -> bool:
        """Fail a run only if it is still running, in one atomic UPDATE."""
        with SessionFactory() as session:
            with session.begin():
                result = session.execute(
                    update(ResearchRunRow)
                    .where(
                        ResearchRunRow.public_id == public_id,
                        ResearchRunRow.workflow_status == WorkflowStatus.RUNNING.value,
                    )
                    .values(
                        workflow_status=WorkflowStatus.FAILED.value,
                        research_status=ResearchStatus.FAILED.value,
                        completed_at=now,
                        error_code=error_code,
                        error_message_safe=error_message_safe,
                    )
                )
                return bool(result.rowcount)  # type: ignore[attr-defined]

    def get_owned(
        self,
        user_id: UUID,
        public_id: UUID,
    ) -> ResearchRun | None:
        with SessionFactory() as session:
            stmt = (
                select(ResearchRunRow)
                .options(
                    selectinload(ResearchRunRow.snapshot).selectinload(
                        ResearchSnapshotRow.sources
                    )
                )
                .where(
                    ResearchRunRow.public_id == public_id,
                    ResearchRunRow.user_id == user_id,
                )
            )
            row = session.scalars(stmt).first()
            if row is None:
                return None
            return self._row_to_domain(row)

    def get_price_window_owned(
        self, *, user_id: UUID, public_id: UUID
    ) -> PriceWindow | None | Literal["no_snapshot"]:
        """None: no such run for this owner. "no_snapshot": owned, but not a
        succeeded run with stored bars. A running or failed run can already hold
        a snapshot, but without metrics its context statuses would be wrong."""
        with SessionFactory() as session:
            row = session.scalars(
                select(ResearchRunRow)
                .options(selectinload(ResearchRunRow.snapshot))
                .where(
                    ResearchRunRow.public_id == public_id,
                    ResearchRunRow.user_id == user_id,
                )
            ).first()
            if row is None:
                return None
            snap = row.snapshot
            if (
                row.workflow_status != WorkflowStatus.SUCCEEDED.value
                or snap is None
                or not snap.price_bars
            ):
                return "no_snapshot"
            return build_price_window(
                row.public_id,
                row.symbol,
                snap.price_bars,
                snap.context_bars,
                quality=snap.quality,
                metrics=row.metrics,
            )

    def list_owned(
        self,
        user_id: UUID,
        limit: int = 10,
        before: str | None = None,
        symbol_prefix: str | None = None,
    ) -> ResearchRunPage:
        capped_limit = min(max(1, limit), 50)
        cursor_public_id: UUID | None = None
        decoded_created_at: datetime | None = None
        if before is not None:
            try:
                decoded_bytes = base64.urlsafe_b64decode(before.encode("utf-8"))
                payload = json.loads(decoded_bytes.decode("utf-8"))
                decoded_created_at = datetime.fromisoformat(payload["created_at"])
                cursor_public_id = UUID(str(payload["public_id"]))
            except Exception as exc:
                raise VantageError(
                    code="INVALID_CURSOR",
                    safe_message="The history cursor is invalid.",
                ) from exc

        with SessionFactory() as session:
            cursor_filter = None
            if cursor_public_id is not None and decoded_created_at is not None:
                cursor_row = session.execute(
                    select(ResearchRunRow.id, ResearchRunRow.created_at).where(
                        ResearchRunRow.user_id == user_id,
                        ResearchRunRow.public_id == cursor_public_id,
                    )
                ).one_or_none()
                if cursor_row is None or cursor_row.created_at != decoded_created_at:
                    raise VantageError(
                        code="INVALID_CURSOR",
                        safe_message="The history cursor is invalid.",
                    )
                cursor_filter = or_(
                    ResearchRunRow.created_at < cursor_row.created_at,
                    and_(
                        ResearchRunRow.created_at == cursor_row.created_at,
                        ResearchRunRow.id < cursor_row.id,
                    ),
                )

            stmt = (
                select(ResearchRunRow)
                .options(
                    selectinload(ResearchRunRow.snapshot).selectinload(
                        ResearchSnapshotRow.sources
                    )
                )
                .where(ResearchRunRow.user_id == user_id)
            )
            if cursor_filter is not None:
                stmt = stmt.where(cursor_filter)
            if symbol_prefix is not None:
                stmt = stmt.where(
                    ResearchRunRow.symbol.startswith(
                        symbol_prefix.upper(), autoescape=True
                    )
                )
            stmt = stmt.order_by(
                ResearchRunRow.created_at.desc(),
                ResearchRunRow.id.desc(),
            ).limit(capped_limit + 1)
            rows = list(session.scalars(stmt).all())

        has_more = len(rows) > capped_limit
        page_rows = rows[:capped_limit]

        next_cursor = None
        if has_more and page_rows:
            last_row = page_rows[-1]
            cursor_payload = json.dumps(
                {
                    "created_at": last_row.created_at.isoformat(),
                    "public_id": str(last_row.public_id),
                }
            )
            next_cursor = base64.urlsafe_b64encode(
                cursor_payload.encode("utf-8")
            ).decode("utf-8")

        items = [self._row_to_domain(r) for r in page_rows]
        return ResearchRunPage(items=items, next_cursor=next_cursor)

    def list_symbols_owned(self, user_id: UUID) -> list[ResearchSymbol]:
        """Every symbol the owner has researched, the most recently run first."""
        run = ResearchRunRow
        latest = (run.symbol, run.created_at.desc(), run.id.desc())
        with SessionFactory() as session:
            newest = session.execute(
                select(
                    run.id,
                    run.symbol,
                    run.public_id,
                    run.created_at,
                    run.workflow_status,
                    func.count().over(partition_by=run.symbol).label("run_count"),
                )
                .where(run.user_id == user_id)
                .distinct(run.symbol)
                .order_by(*latest)
            ).all()
            succeeded = session.execute(
                select(
                    run.symbol,
                    run.public_id,
                    run.as_of,
                    run.research_status,
                    run.metrics,
                    run.data_quality,
                    ResearchSnapshotRow.price_bars,
                )
                .outerjoin(ResearchSnapshotRow, ResearchSnapshotRow.run_id == run.id)
                .where(
                    run.user_id == user_id,
                    run.workflow_status == WorkflowStatus.SUCCEEDED.value,
                )
                .distinct(run.symbol)
                .order_by(*latest)
            ).all()
        completed = {
            row.symbol: CompletedRun(
                run_id=row.public_id,
                as_of=row.as_of,
                research_status=(
                    ResearchStatus(row.research_status) if row.research_status else None
                ),
                last_close=_last_close(row.price_bars),
                price_quality=(row.data_quality or {}).get("prices"),
                returns=[
                    ResearchMetric.model_validate(m)
                    for m in row.metrics
                    if m["key"] in _LISTED_RETURNS
                ],
            )
            for row in succeeded
        }
        return [
            ResearchSymbol(
                symbol=row.symbol,
                run_count=row.run_count,
                newest=NewestRun(
                    run_id=row.public_id,
                    created_at=row.created_at,
                    workflow_status=WorkflowStatus(row.workflow_status),
                ),
                completed=completed.get(row.symbol),
            )
            for row in sorted(newest, key=lambda r: (r.created_at, r.id), reverse=True)
        ]

    def _row_to_domain(self, row: ResearchRunRow) -> ResearchRun:
        sources: list[EvidenceSource] = []
        if row.snapshot is not None and row.snapshot.sources:
            for s in row.snapshot.sources:
                sources.append(
                    EvidenceSource(
                        evidence_id=s.evidence_id,
                        provider=s.provider,
                        publisher=s.publisher if s.publisher else None,
                        title=s.title,
                        # Rows written before the provider gained a scheme
                        # allowlist can still hold a hostile URL. The same
                        # allowlist rejects it on the way out. An accepted URL
                        # is served exactly as stored: the run is immutable and
                        # its published content_hash covers those bytes.
                        url=safe_stored_url(s.url),
                        event_time=s.event_time,
                        retrieved_at=s.retrieved_at,
                        content_hash=s.content_hash if s.content_hash else None,
                        source_type=cast(Any, s.source_type),
                        summary=s.summary,
                        details=(
                            EvidenceDetails.model_validate(s.details)
                            if s.details is not None
                            else None
                        ),
                    )
                )

        model_info: ModelInfo | None = None
        if row.model_provider and row.model_name and row.prompt_version:
            failure_code: str | None = None
            for r in row.reasons or []:
                code = (
                    r.get("code") if isinstance(r, dict) else getattr(r, "code", None)
                )
                if code in ("MODEL_UNAVAILABLE", "MODEL_OUTPUT_INVALID"):
                    failure_code = code
                    break
            model_info = ModelInfo(
                provider=row.model_provider,
                model=row.model_name,
                prompt_version=row.prompt_version,
                failure_code=failure_code,
            )

        data_quality: DataQuality | None = None
        if row.data_quality is not None:
            data_quality = DataQuality.model_validate(row.data_quality)

        interpretation: AIInterpretation | None = None
        if row.interpretation is not None:
            interpretation = AIInterpretation.model_validate(row.interpretation)

        snapshot: SnapshotProvenance | None = None
        if row.snapshot is not None:
            snapshot = SnapshotProvenance(
                snapshot_id=row.snapshot.public_id,
                content_hash=row.snapshot.content_hash,
                market_provider=row.snapshot.market_provider,
                market_content_hash=row.snapshot.market_content_hash,
                market_as_of=row.snapshot.as_of,
                market_retrieved_at=row.snapshot.retrieved_at,
                window_start=row.snapshot.window_start,
                window_end=row.snapshot.window_end,
                news_provider=row.snapshot.news_provider,
                news_retrieved_at=row.snapshot.news_retrieved_at,
                news_coverage_start=row.snapshot.news_coverage_start,
                news_coverage_end=row.snapshot.news_coverage_end,
                news_quality=ComponentQuality(row.snapshot.news_quality),
                providers=(
                    [ProviderRecord.model_validate(p) for p in row.snapshot.providers]
                    if row.snapshot.providers is not None
                    else None
                ),
            )

        last_close: float | None = None
        if (
            row.workflow_status == WorkflowStatus.SUCCEEDED.value
            and row.snapshot is not None
        ):
            last_close = _last_close(row.snapshot.price_bars)

        reasons = [Reason.model_validate(r) for r in row.reasons]
        metrics = [ResearchMetric.model_validate(m) for m in row.metrics]
        checks: list[PolicyCheck] = []
        if (
            row.workflow_status == WorkflowStatus.SUCCEEDED.value
            and data_quality is not None
        ):
            checks = checks_behind_status(
                reasons=reasons,
                metrics=metrics,
                quality=data_quality,
                interpretation=interpretation,
                as_of=row.as_of,
                policy_version=row.policy_version,
            )

        return ResearchRun(
            run_id=row.public_id,
            symbol=cast(Any, row.symbol),
            created_at=row.created_at,
            completed_at=row.completed_at,
            as_of=row.as_of,
            workflow_status=WorkflowStatus(row.workflow_status),
            research_status=(
                ResearchStatus(row.research_status) if row.research_status else None
            ),
            summary=row.summary,
            reasons=reasons,
            metrics=metrics,
            data_quality=data_quality,
            sources=sources,
            warnings=list(row.warnings or []),
            model_info=model_info,
            interpretation=interpretation,
            snapshot=snapshot,
            versions=VersionInfo(
                response_schema=row.response_schema_version,
                workflow=row.workflow_version,
                metrics=row.metrics_version,
                policy=row.policy_version,
                code=row.code_version,
            ),
            error_code=row.error_code,
            error_message_safe=row.error_message_safe,
            last_close=last_close,
            checks=checks,
        )
