import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionAndEngagementProvider } from "../lib/auth";
import { OverviewPage } from "./OverviewPage";
import { api } from "../lib/api";
import { ApiError } from "../lib/types";

function renderOverview() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SessionAndEngagementProvider>
        <MemoryRouter>
          <OverviewPage />
        </MemoryRouter>
      </SessionAndEngagementProvider>
    </QueryClientProvider>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

describe("OverviewPage integrity (Finding 01)", () => {
  it("renders em-dash rather than zero when no engagement is selected", async () => {
    vi.spyOn(api, "engagements").mockResolvedValue({
      items: [{ id: "e1", fixture_id: "fx-1", status: "authorized", policy_revision: 1, owner: "owner-1" }],
      total: 1, limit: 50, offset: 0, has_more: false, truncated: false,
    });
    renderOverview();
    await waitFor(() => expect(screen.getByLabelText(/Authorized engagements: 1/)).toBeInTheDocument());
    expect(screen.getByLabelText(/Confirmed findings \(selected\): — \(Select an engagement\)/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Awaiting review \(selected\): — \(Select an engagement\)/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Withheld from publication: — \(Select an engagement\)/)).toBeInTheDocument();
  });

  it("renders em-dash while report is loading and on denied/failed responses", async () => {
    sessionStorage.setItem("horse.engagement", "e1");
    vi.spyOn(api, "engagements").mockResolvedValue({
      items: [{ id: "e1", fixture_id: "fx-1", status: "authorized", policy_revision: 1, owner: "owner-1" }],
      total: 1, limit: 50, offset: 0, has_more: false, truncated: false,
    });
    vi.spyOn(api, "status").mockReturnValue(new Promise(() => {}));
    vi.spyOn(api, "report").mockRejectedValue(new ApiError(403, "not an engagement member"));

    renderOverview();
    await waitFor(() => expect(screen.getByLabelText(/Confirmed findings \(selected\): — \(Access denied\)/)).toBeInTheDocument());
    expect(screen.getByLabelText(/Awaiting review \(selected\): — \(Awaiting status\)/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Withheld from publication: — \(Access denied\)/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Permission denied");
  });

  it("renders explicit verified zero only when report succeeds with zero findings", async () => {
    sessionStorage.setItem("horse.engagement", "e1");
    vi.spyOn(api, "engagements").mockResolvedValue({
      items: [{ id: "e1", fixture_id: "fx-1", status: "authorized", policy_revision: 1, owner: "owner-1" }],
      total: 1, limit: 50, offset: 0, has_more: false, truncated: false,
    });
    vi.spyOn(api, "status").mockResolvedValue({
      engagement_id: "e1", observations: 2, claims: [], runs: [], knowledge_by_status: [],
    });
    vi.spyOn(api, "report").mockResolvedValue({
      engagement_id: "e1", assessment_status: "complete", publication: "publishable",
      confirmed_findings: [], withheld_findings: [], coverage: [], limitations: "none",
    });

    renderOverview();
    await waitFor(() =>
      expect(screen.getByLabelText(/Confirmed findings \(selected\): 0 \(Verified zero confirmed findings\)/)).toBeInTheDocument()
    );
    expect(screen.getByLabelText(/Awaiting review \(selected\): 0 \(No pending provisional claims\)/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Withheld from publication: 0 \(No withheld findings\)/)).toBeInTheDocument();
  });
});
