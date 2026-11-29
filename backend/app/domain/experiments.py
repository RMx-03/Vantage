"""Research Workbench experiment contracts (ADR-0008).

An experiment is a research-only simulation of one allowlisted template over a
user-chosen list of US equities. Nothing here is advice or an order.
"""

import hashlib
import json
from datetime import date, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import Field, field_validator, model_validator

from app.domain.research import ResearchStatus, StrictModel, Symbol, WorkflowStatus

MAX_SYMBOLS = 50
MAX_CANDIDATES = 12
MAX_TOP_K = 10
MAX_RANGE_DAYS = 3653  # ten calendar years, leap days included

SURVIVORSHIP_LABEL = "Exploratory: list chosen today, survivorship bias possible"


class BuyAndHoldParams(StrictModel):
    template: Literal["buy_and_hold"] = "buy_and_hold"


# The models below are the stored shape: only what the engine needs to run.
# Today's limits live on the New* subclasses that request bodies use, so a saved
# experiment still reads after a limit tightens.


class SmaCrossoverParams(StrictModel):
    template: Literal["sma_crossover"] = "sma_crossover"
    fast: int = Field(ge=1)
    slow: int = Field(ge=2)

    @model_validator(mode="after")
    def fast_below_slow(self) -> Self:
        if self.fast >= self.slow:
            raise ValueError("fast must be shorter than slow")
        return self


class MomentumTopKParams(StrictModel):
    template: Literal["momentum_top_k"] = "momentum_top_k"
    lookback: Literal[126, 252]
    skip: Literal[21] = 21
    k: int = Field(ge=1)


StrategyParams = Annotated[
    BuyAndHoldParams | SmaCrossoverParams | MomentumTopKParams,
    Field(discriminator="template"),
]


def _upper(value: object) -> object:
    return value.strip().upper() if isinstance(value, str) else value


class ExperimentSpec(StrictModel):
    question: str = Field(min_length=1)
    hypothesis: str = ""
    notes: str = ""
    symbols: list[Symbol] = Field(min_length=1)
    benchmark: Symbol = "SPY"
    start: date
    end: date | None = None
    strategy: StrategyParams
    cost_bps: float = Field(default=10, ge=0)
    candidates: list[StrategyParams] = Field(default_factory=list)

    @field_validator("symbols", mode="before")
    @classmethod
    def normalize_symbols(cls, value: object) -> object:
        return [_upper(v) for v in value] if isinstance(value, list) else value

    @field_validator("benchmark", mode="before")
    @classmethod
    def normalize_benchmark(cls, value: object) -> object:
        return _upper(value)

    @model_validator(mode="after")
    def check_consistency(self) -> Self:
        if len(set(self.symbols)) != len(self.symbols):
            raise ValueError("symbols must be unique")
        if self.end is not None:
            if self.start >= self.end:
                raise ValueError("start must be before end")
        for params in (self.strategy, *self.candidates):
            if params.template != self.strategy.template:
                raise ValueError("candidates must use the strategy's template")
            if isinstance(params, MomentumTopKParams) and params.k > len(self.symbols):
                raise ValueError("k cannot exceed the number of symbols")
        return self

    def spec_hash(self) -> str:
        canonical = json.dumps(
            self.model_dump(mode="json"), sort_keys=True, separators=(",", ":")
        )
        return hashlib.sha256(canonical.encode()).hexdigest()


class NewSmaCrossoverParams(SmaCrossoverParams):
    fast: int = Field(ge=5, le=100)
    slow: int = Field(ge=20, le=250)


class NewMomentumTopKParams(MomentumTopKParams):
    k: int = Field(ge=1, le=MAX_TOP_K)


NewStrategyParams = Annotated[
    BuyAndHoldParams | NewSmaCrossoverParams | NewMomentumTopKParams,
    Field(discriminator="template"),
]


class NewExperimentSpec(ExperimentSpec):
    """A spec submitted today: the stored shape under the current limits."""

    question: str = Field(min_length=1, max_length=500)
    hypothesis: str = Field(default="", max_length=1000)
    notes: str = Field(default="", max_length=4000)
    symbols: list[Symbol] = Field(min_length=1, max_length=MAX_SYMBOLS)
    strategy: NewStrategyParams
    cost_bps: float = Field(default=10, ge=0, le=100)
    # list is invariant, but every New* params model is its stored model.
    candidates: list[NewStrategyParams] = Field(  # type: ignore[assignment]
        default_factory=list, max_length=MAX_CANDIDATES
    )

    @model_validator(mode="after")
    def within_ten_years(self) -> Self:
        if self.end is not None and (self.end - self.start).days > MAX_RANGE_DAYS:
            raise ValueError("the date range is limited to ten years")
        return self


class Finding(StrictModel):
    code: str
    message: str
    symbol: str | None = None
    count: int | None = None


class SimulationMetrics(StrictModel):
    """Deterministic metrics (backtest-metrics-v1). Sharpe uses a 0% risk-free rate."""

    sessions: int
    total_return: float
    cagr: float | None
    volatility: float | None
    sharpe: float | None
    sharpe_note: str | None = None
    max_drawdown: float
    max_drawdown_start: date | None = None
    max_drawdown_end: date | None = None
    turnover: float  # two-sided traded notional / average NAV, whole period
    costs: float  # total costs / starting NAV
    exposure: float  # average invested fraction of NAV


class SimulationSeries(StrictModel):
    dates: list[date]
    nav: list[float]
    gross_nav: list[float]
    benchmark_nav: list[float] | None = None


class SimulatedTrade(StrictModel):
    session: date
    symbol: str
    shares: float
    price: float
    notional: float  # signed: positive buys, negative sells


class CostStress(StrictModel):
    multiplier: float
    cost_bps: float
    metrics: SimulationMetrics


class CandidateTrial(StrictModel):
    index: int
    params: StrategyParams
    status: Literal["succeeded", "failed", "not_run"]
    error: str | None = None


class WalkForwardWindow(StrictModel):
    train_start: date
    train_end: date
    test_start: date
    test_end: date
    selected: int | None
    train_sharpe: float | None


class WalkForwardResult(StrictModel):
    status: Literal["complete", "insufficient_data"]
    windows: list[WalkForwardWindow]
    trials: list[CandidateTrial]
    trial_count: int
    oos_metrics: SimulationMetrics | None = None
    oos_series: SimulationSeries | None = None


class ExperimentResult(StrictModel):
    research_status: ResearchStatus
    label: str = SURVIVORSHIP_LABEL
    engine_version: str
    metrics_version: str
    metrics: SimulationMetrics | None = None
    benchmark_metrics: SimulationMetrics | None = None
    series: SimulationSeries | None = None
    trades: list[SimulatedTrade] = Field(default_factory=list)  # the first fills only
    trade_count: int | None = None  # every fill the simulation made
    cost_stress: list[CostStress] = Field(default_factory=list)
    walk_forward: WalkForwardResult | None = None
    findings: list[Finding] = Field(default_factory=list)
    result_hash: str = ""


class ExperimentPlan(StrictModel):
    end: date
    fetch_start: date
    sessions: int
    warmup_sessions: int
    windows: int
    candidates: int
    engine_invocations: int
    warnings: list[str]


class ExperimentRecord(StrictModel):
    """A saved experiment as its owner sees it; frozen inputs are read separately."""

    id: UUID
    status: WorkflowStatus
    research_status: ResearchStatus | None
    error_code: str | None = None
    error_message: str | None = None
    created_at: datetime
    started_at: datetime
    completed_at: datetime | None = None
    spec: ExperimentSpec
    spec_hash: str
    inputs_hash: str | None = None
    inputs_bytes: int = 0
    result: ExperimentResult | None = None
    versions: dict[str, str]
    replay_of: UUID | None = None
    label: str = SURVIVORSHIP_LABEL


class ExperimentSummary(StrictModel):
    id: UUID
    status: WorkflowStatus
    research_status: ResearchStatus | None
    created_at: datetime
    question: str
    template: str
    symbols: list[str]
    start: date
    end: date | None
    replay_of: UUID | None = None
