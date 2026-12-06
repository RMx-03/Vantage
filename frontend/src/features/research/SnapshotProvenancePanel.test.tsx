import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import SnapshotProvenancePanel from "./SnapshotProvenancePanel";
import {
  informationalRun,
  informationalRunV3,
  keylessRunV3,
} from "../../test/fixtures";

describe("SnapshotProvenancePanel", () => {
  it("lists providers by role and keeps the existing fields", () => {
    render(<SnapshotProvenancePanel snapshot={informationalRunV3.snapshot} />);

    const list = screen.getByRole("list", { name: "Providers by role" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(6);
    expect(within(list).getByText("tiingo")).toBeVisible();
    expect(screen.getByText("Snapshot content hash")).toBeVisible();
  });

  it('shows "none" for a role without a provider and "not configured" for its quality', () => {
    render(<SnapshotProvenancePanel snapshot={keylessRunV3.snapshot} />);

    const list = screen.getByRole("list", { name: "Providers by role" });
    expect(within(list).getAllByText("none")).toHaveLength(4);
    expect(within(list).getAllByText("not configured")).toHaveLength(4);
  });

  it("shows the error code when a provider record carries one", () => {
    const snapshot = {
      ...informationalRunV3.snapshot!,
      providers: [
        {
          role: "macro" as const,
          provider: "fred",
          retrieved_at: null,
          quality: "failed" as const,
          error_code: "PROVIDER_TIMEOUT",
          content_hash: null,
        },
      ],
    };
    render(<SnapshotProvenancePanel snapshot={snapshot} />);

    expect(screen.getByText("PROVIDER_TIMEOUT")).toBeVisible();
  });

  it("renders no provider list for a v2 run", () => {
    render(<SnapshotProvenancePanel snapshot={informationalRun.snapshot} />);

    expect(screen.queryByText("Providers by role")).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows the date span of the news items the run kept, next to the searched window", () => {
    const news = (id: string, eventTime: string | null) => ({
      evidence_id: id,
      provider: "finnhub",
      title: id,
      event_time: eventTime,
      retrieved_at: "2026-11-28T00:00:00Z",
      source_type: "news" as const,
    });
    render(
      <SnapshotProvenancePanel
        snapshot={informationalRunV3.snapshot}
        newsSources={[
          news("b", "2026-11-27T14:00:00Z"),
          news("a", "2026-11-26T15:00:00Z"),
          news("undated", null),
        ]}
      />,
    );

    expect(screen.getByText("News items dated")).toBeVisible();
    expect(
      screen.getByText("2026-11-26T15:00:00.000Z → 2026-11-27T14:00:00.000Z"),
    ).toBeVisible();
  });

  it("says when the run kept no dated news items", () => {
    render(
      <SnapshotProvenancePanel
        snapshot={informationalRunV3.snapshot}
        newsSources={[]}
      />,
    );

    expect(screen.getByText("No dated news items")).toBeVisible();
  });
});
