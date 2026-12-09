import { describe, expect, it } from "vitest";
import type { ResearchRun } from "../types/research";
import {
  msAbstained,
  msFailed,
  msInsufficient,
  msReviewRunV3,
  msRunning,
  msftInformationalRunV3,
} from "./fixtures";
import { msPriceBarsRaw } from "./priceBars";

describe("real-run fixtures", () => {
  it("type-check as ResearchRun", () => {
    const all = [
      msReviewRunV3,
      msftInformationalRunV3,
      msInsufficient,
      msAbstained,
      msRunning,
      msFailed,
    ] satisfies ResearchRun[];
    expect(all.map((r) => r.symbol)).toEqual([
      "MS",
      "MSFT",
      "MS",
      "MS",
      "MS",
      "MS",
    ]);
  });

  it("derives each state like the mockup", () => {
    expect(msReviewRunV3.research_status).toBe("review");
    expect(msftInformationalRunV3.research_status).toBe("informational");
    expect(msInsufficient.research_status).toBe("insufficient_data");
    expect(msInsufficient.reasons.map((r) => r.code)).toEqual([
      "INSUFFICIENT_PRICE_HISTORY",
    ]);
    expect(msAbstained.interpretation?.abstained).toBe(true);
    expect(msRunning.workflow_status).toBe("running");
    expect(msRunning.research_status).toBeNull();
    expect(msFailed.error_code).toBe("MARKET_DATA_PROVIDER_FAILED");
    expect(msFailed.metrics).toEqual([]);
  });

  it("exposes the raw MS price bars", () => {
    expect(msPriceBarsRaw.dates.length).toBe(msPriceBarsRaw.close.length);
  });
});
