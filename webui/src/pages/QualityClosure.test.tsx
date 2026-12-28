import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionAndEngagementProvider, useEngagement } from "../lib/auth";
import { LoginPage } from "./LoginPage";
import { ReviewPage } from "./ReviewPage";
import { SettingsPage } from "./SettingsPage";
import { api } from "../lib/api";
import { ApiError } from "../lib/types";

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

function EngInspector() {
  const { engagementId } = useEngagement();
  return <div data-testid="eng-id">{engagementId ?? "NONE"}</div>;
}

describe("LoginPage and session lifecycle (Finding 03)", () => {
  it("distinguishes backend unreachable from credential rejection", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(api, "session").mockRejectedValueOnce(new ApiError(0, "Backend service is unreachable."));
    render(
      <QueryClientProvider client={qc}>
        <SessionAndEngagementProvider>
          <MemoryRouter initialEntries={["/login"]}>
            <Routes><Route path="/login" element={<LoginPage />} /></Routes>
          </MemoryRouter>
        </SessionAndEngagementProvider>
      </QueryClientProvider>
    );
    fireEvent.change(screen.getByLabelText(/Access token/), { target: { value: "some-token" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveAttribute("data-error-kind", "offline");
    expect(alert).toHaveTextContent(/Backend service is unreachable/);

    vi.spyOn(api, "session").mockRejectedValueOnce(new ApiError(403, "invalid bearer token"));
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveAttribute("data-error-kind", "denied"));
    expect(screen.getByRole("alert")).toHaveTextContent(/Credential rejected/);
  });

  it("clears stale engagement context when identity changes on login", async () => {
    sessionStorage.setItem("horse.actor", "rev-1");
    sessionStorage.setItem("horse.engagement", "stale-eng-123");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(api, "session").mockResolvedValue({ actor: "sup-2", role: "supervisor", deployed_engine: "deterministic-offline" });

    render(
      <QueryClientProvider client={qc}>
        <SessionAndEngagementProvider>
          <MemoryRouter initialEntries={["/login"]}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/" element={<EngInspector />} />
            </Routes>
          </MemoryRouter>
        </SessionAndEngagementProvider>
      </QueryClientProvider>
    );
    fireEvent.change(screen.getByLabelText(/Access token/), { target: { value: "sup-2-token" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByTestId("eng-id")).toHaveTextContent("NONE"));
    expect(sessionStorage.getItem("horse.engagement")).toBeNull();
  });
});

describe("ReviewPage workbench (Finding 02)", () => {
  const setupReview = (role: string) => {
    sessionStorage.setItem("horse.token", "tok");
    sessionStorage.setItem("horse.engagement", "e1");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(api, "session").mockResolvedValue({ actor: "u1", role, deployed_engine: "deterministic-offline" });
    vi.spyOn(api, "status").mockResolvedValue({
      engagement_id: "e1",
      observations: 2,
      claims: [
        { id: "claim-11111111-1111", status: "unreviewed", requirement: "ASVS-1", revision: 1, observation_ids: ["obs-1"] },
        { id: "claim-22222222-2222", status: "unreviewed", requirement: "ASVS-2", revision: 1, observation_ids: ["obs-2"] },
      ],
      runs: [],
      knowledge_by_status: [],
    });
    vi.spyOn(api, "redacted").mockImplementation(async (oid) => ({
      id: oid, source_id: "fixture-1", digest: "a".repeat(64), summary: `Summary for ${oid}`,
      sanitization_status: "quarantined", artifact_ref: `vault://e1/${oid}`, fixture_revision: "v1",
      suite_version: "1", created_at: new Date().toISOString(), content: "[redacted]",
      integrity_status: "verified", integrity_verified: true, evidence_disposition: "available",
      disposition_reason: null, associated_claims: [],
    }));
    vi.spyOn(api, "claimReviews").mockResolvedValue({ claim_id: "claim-11111111-1111", reviews: [] });
    return render(
      <QueryClientProvider client={qc}>
        <SessionAndEngagementProvider>
          <MemoryRouter><ReviewPage /></MemoryRouter>
        </SessionAndEngagementProvider>
      </QueryClientProvider>
    );
  };

  it("keeps rationales per-claim and rejects empty rationale without substituting placeholder text", async () => {
    const reviewSpy = vi.spyOn(api, "review").mockResolvedValue({});
    setupReview("independent_reviewer");

    await waitFor(() => expect(screen.getByText(/Summary for obs-1/)).toBeInTheDocument());
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.getByText(/Inspecting revision 1/)).toBeInTheDocument();

    // Clicking Confirm with empty rationale must show validation error and NOT submit.
    fireEvent.click(screen.getByRole("button", { name: /Confirm finding/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Explicit human rationale is required/);
    expect(reviewSpy).not.toHaveBeenCalled();

    // Draft rationale on Claim 1 must not bleed into Claim 2.
    fireEvent.change(screen.getByLabelText("Review rationale"), { target: { value: "Claim 1 specific rationale" } });
    fireEvent.click(screen.getByRole("option", { name: /ASVS-2/ }));
    await waitFor(() => expect(screen.getByText(/Summary for obs-2/)).toBeInTheDocument());
    expect(screen.getByLabelText("Review rationale")).toHaveValue("");

    // Returning to Claim 1 preserves its draft and submits verbatim.
    fireEvent.click(screen.getByRole("option", { name: /ASVS-1/ }));
    expect(screen.getByLabelText("Review rationale")).toHaveValue("Claim 1 specific rationale");
    fireEvent.click(screen.getByRole("button", { name: /Confirm finding/ }));
    await waitFor(() => expect(reviewSpy).toHaveBeenCalledWith("claim-11111111-1111", "confirmed", "Claim 1 specific rationale", 1));
  });

  it("blocks adjudication when the inspected claim revision is no longer current", async () => {
    const reviewSpy = vi.spyOn(api, "review").mockResolvedValue({});
    sessionStorage.setItem("horse.token", "tok");
    sessionStorage.setItem("horse.engagement", "e1");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(api, "session").mockResolvedValue({ actor: "u1", role: "independent_reviewer", deployed_engine: "deterministic-offline" });
    const statusSpy = vi.spyOn(api, "status").mockResolvedValue({
      engagement_id: "e1",
      observations: 1,
      claims: [{ id: "claim-11111111-1111", status: "unreviewed", requirement: "ASVS-1", revision: 1, observation_ids: ["obs-1"] }],
      runs: [],
      knowledge_by_status: [],
    });
    vi.spyOn(api, "redacted").mockResolvedValue({
      id: "obs-1", source_id: "fixture-1", digest: "a".repeat(64), summary: "Summary for obs-1",
      sanitization_status: "quarantined", artifact_ref: "vault://e1/obs-1", fixture_revision: "v1",
      suite_version: "1", created_at: new Date().toISOString(), content: "[redacted]",
      integrity_status: "verified", integrity_verified: true, evidence_disposition: "available",
      disposition_reason: null, associated_claims: [],
    });
    vi.spyOn(api, "claimReviews").mockResolvedValue({ claim_id: "claim-11111111-1111", reviews: [] });
    render(
      <QueryClientProvider client={qc}>
        <SessionAndEngagementProvider>
          <MemoryRouter><ReviewPage /></MemoryRouter>
        </SessionAndEngagementProvider>
      </QueryClientProvider>
    );
    await waitFor(() => expect(screen.getByText(/Inspecting revision 1/)).toBeInTheDocument());
    statusSpy.mockResolvedValue({
      engagement_id: "e1",
      observations: 1,
      claims: [{ id: "claim-11111111-1111", status: "confirmed", requirement: "ASVS-1", revision: 2, observation_ids: ["obs-1"] }],
      runs: [],
      knowledge_by_status: [],
    });
    await qc.invalidateQueries({ queryKey: ["status", "e1"] });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/current revision 2/));
    expect(screen.getByRole("button", { name: /Confirm finding/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Review rationale"), { target: { value: "Claim 1 specific rationale" } });
    fireEvent.click(screen.getByRole("button", { name: /Re-inspect current revision/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Confirm finding/ })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: /Confirm finding/ }));
    await waitFor(() => expect(reviewSpy).toHaveBeenCalledWith("claim-11111111-1111", "confirmed", "Claim 1 specific rationale", 2));
  });

  it("disables adjudication controls with role notice for non-reviewer principals", async () => {
    setupReview("supervisor");
    await waitFor(() => expect(screen.getByText(/Read-only mode for role/)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Confirm finding/ })).toBeDisabled();
  });
});

describe("SettingsPage structured model selector (Finding 05)", () => {
  it("preserves model identifiers containing colons verbatim", async () => {
    sessionStorage.setItem("horse.token", "tok");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(api, "session").mockResolvedValue({ actor: "sup-1", role: "supervisor", deployed_engine: "deterministic-offline" });
    vi.spyOn(api, "llmProviders").mockResolvedValue({
      providers: [
        { name: "ollama", kind: "ollama", base_url: "http://127.0.0.1:11434", api_key_configured: false, models: ["llama3.1:8b-instruct:q4_K_M"], discovery: "live" },
      ],
      selected: null,
      deployed_default: "deterministic-offline",
      note: "keys stay on server",
    });
    const selSpy = vi.spyOn(api, "llmSelection").mockResolvedValue({});

    render(
      <QueryClientProvider client={qc}>
        <SessionAndEngagementProvider>
          <MemoryRouter><SettingsPage /></MemoryRouter>
        </SessionAndEngagementProvider>
      </QueryClientProvider>
    );

    const select = await screen.findByLabelText("Experimental provider and model");
    fireEvent.change(select, { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Save experimental selection" }));
    await waitFor(() =>
      expect(selSpy).toHaveBeenCalledWith({ provider: "ollama", model: "llama3.1:8b-instruct:q4_K_M" })
    );
  });
});
