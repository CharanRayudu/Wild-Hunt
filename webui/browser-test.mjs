/**
 * MOCKED-API browser smoke & visual test (distinct from browser-live-test.mjs).
 * Verifies Overview non-zero integrity states, pagination truncation badges,
 * two-pane Review Workbench validation, structured Settings model selector
 * with colon model IDs, responsive desktop & tablet layouts, and zero console errors.
 * Usage: npm run build && (npx vite preview --port 4173 --host 127.0.0.1 &) && node browser-test.mjs
 */
import { chromium } from "playwright-core";
import { existsSync, mkdirSync } from "node:fs";

const base = process.argv[2] || "http://localhost:4173";
const eng = "11111111-1111-1111-1111-111111111111";
const obs1 = "22222222-2222-2222-2222-222222222221";
const obs2 = "22222222-2222-2222-2222-222222222222";
const c1 = "33333333-3333-3333-3333-333333333331";
const c2 = "33333333-3333-3333-3333-333333333332";
const J = (o) => ({ json: o });

const fixtures = {
  health: { status: "ok" },
  session: { actor: "rev-1", role: "independent_reviewer", deployed_engine: "deterministic-offline" },
  engagements: {
    items: [
      { id: eng, fixture_id: "fixture-webapp-v1", status: "authorized", policy_revision: 2, owner: "owner-1" },
      { id: "11111111-1111-1111-1111-111111111112", fixture_id: "fixture-api-v2", status: "authorized", policy_revision: 1, owner: "owner-1" },
    ],
    total: 75, limit: 25, offset: 0, has_more: true, truncated: true,
  },
  status: {
    engagement_id: eng,
    observations: 2,
    claims: [
      { id: c1, status: "unreviewed", requirement: "ASVS-4.1.1", revision: 1, observation_ids: [obs1], uncertainty: "heuristic marker match", source: "ai_service", model_version: "offline-classifier-0.1" },
      { id: c2, status: "unreviewed", requirement: "ASVS-7.4.1", revision: 1, observation_ids: [obs2], uncertainty: "error exposure marker", source: "ai_service", model_version: "offline-classifier-0.1" },
    ],
    runs: [],
    knowledge_by_status: [["approved", 1]],
  },
  observations: {
    items: [
      { id: obs1, source_id: "fixture-webapp-v1", digest: "a".repeat(64), sanitization_status: "quarantined", summary: "500 stack trace SQL syntax error" },
      { id: obs2, source_id: "fixture-webapp-v1", digest: "b".repeat(64), sanitization_status: "quarantined", summary: "debug=true response header exposed" },
    ],
    total: 2, limit: 50, offset: 0, has_more: false, truncated: false,
  },
  report: {
    engagement_id: eng,
    assessment_status: "incomplete_coverage",
    publication: "publishable",
    confirmed_findings: [],
    withheld_findings: [],
    coverage: [{ requirement_id: "r1", req_code: "ASVS-4.1.1", status: "assessed", reason: "examined; no issue observed" }],
    limitations: "Black-box observed behavior only; unassessed and excluded items are disclosed.",
  },
};

const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser = await chromium.launch({
  ...(process.env.BROWSER_EXE ? { executablePath: process.env.BROWSER_EXE }
    : existsSync(edgePath) ? { executablePath: edgePath } : {}),
  headless: true,
});

const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.addInitScript(() => sessionStorage.setItem("horse.token", "mock-token"));

await page.route("**/api/health", (r) => r.fulfill(J(fixtures.health)));
await page.route("**/api/session", (r) => r.fulfill(J(fixtures.session)));
await page.route("**/api/engagements/list*", (r) => r.fulfill(J(fixtures.engagements)));
await page.route("**/api/engagements/*/status", (r) => r.fulfill(J(fixtures.status)));
await page.route("**/api/engagements/*/observations*", (r) => r.fulfill(J(fixtures.observations)));
await page.route("**/api/reports/*", (r) => r.fulfill(J(fixtures.report)));
await page.route("**/api/engagements/*/scope", (r) => r.fulfill(J({
  engagement_id: eng,
  items: [{ id: "s1", name: "fixture-webapp-v1", disposition: "included", reason: "owner approved", policy_revision: 2, expires_at: null }],
})));
await page.route("**/api/engagements/*/coverage-list", (r) => r.fulfill(J(fixtures.report.coverage)));
await page.route("**/api/observations/*/redacted*", (r) => {
  const isFirst = r.request().url().includes(obs1);
  return r.fulfill(J({
    id: isFirst ? obs1 : obs2,
    source_id: "fixture-webapp-v1",
    digest: (isFirst ? "a" : "b").repeat(64),
    summary: isFirst ? "500 stack trace SQL syntax error" : "debug=true response header exposed",
    sanitization_status: "quarantined",
    artifact_ref: `vault://${eng}/${isFirst ? "a" : "b"}`,
    fixture_revision: "v1",
    suite_version: "pilot-1",
    created_at: new Date().toISOString(),
    content: "[redacted]",
    integrity_status: "verified",
    integrity_verified: true,
    evidence_disposition: "available",
    disposition_reason: null,
    associated_claims: [{ id: isFirst ? c1 : c2, status: "unreviewed", requirement: isFirst ? "ASVS-4.1.1" : "ASVS-7.4.1", revision: 1 }],
  }));
});
await page.route("**/api/claims/*/reviews", (r) => r.fulfill(J({ claim_id: c1, reviews: [] })));
await page.route("**/api/llm/providers", (r) => r.fulfill(J({
  providers: [
    { name: "deterministic-offline", kind: "builtin", base_url: "", api_key_configured: false, models: ["marker-heuristic-0.1"], discovery: "builtin" },
    { name: "ollama", kind: "ollama", base_url: "http://127.0.0.1:11434", api_key_configured: false, models: ["llama3.1:8b-instruct:q4_K_M"], discovery: "live" },
  ],
  selected: null,
  deployed_default: "deterministic-offline",
  note: "API keys remain on the server.",
})));

const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(String(e)));

const nav = page.getByLabel("Primary");
await page.goto(base, { waitUntil: "networkidle" });
// Before selecting an engagement, metrics must render em-dash, never 0.
await page.getByLabel(/Confirmed findings \(selected\): — \(Select an engagement\)/).waitFor();

await nav.getByRole("link", { name: "Engagements" }).click();
await page.getByText(/73 additional engagements not shown/).waitFor();
await page.getByText("fixture-webapp-v1").click();
await page.getByLabel(/Confirmed findings \(selected\): 0 \(Verified zero confirmed findings\)/).waitFor();

mkdirSync("browser-test-results", { recursive: true });
await page.screenshot({ path: "browser-test-results/mock-overview-desktop.png", fullPage: true });

await nav.getByRole("link", { name: "Evidence" }).click();
await page.getByText(/Search filters the currently loaded page only, not the full authorized observation dataset/).waitFor();
await nav.getByRole("link", { name: "Review Workbench" }).click();
await page.getByText("Verified", { exact: true }).first().waitFor();
await page.getByText(/Inspecting revision 1/).waitFor();
await page.getByRole("button", { name: /Confirm finding/ }).click();
await page.getByText(/Explicit human rationale is required/).waitFor();
await page.screenshot({ path: "browser-test-results/mock-review-desktop.png", fullPage: true });

await page.setViewportSize({ width: 834, height: 1112 });
await page.screenshot({ path: "browser-test-results/mock-review-tablet.png", fullPage: true });

await page.setViewportSize({ width: 1280, height: 800 });
await nav.getByRole("link", { name: "Settings" }).click();
await page.locator("option", { hasText: "llama3.1:8b-instruct:q4_K_M" }).waitFor({ state: "attached" });
await page.screenshot({ path: "browser-test-results/mock-settings-desktop.png", fullPage: true });

await browser.close();
if (consoleErrors.length) {
  console.error(JSON.stringify({ consoleErrors }));
  process.exit(1);
}
console.log(JSON.stringify({
  ok: true,
  suite: "mocked-api",
  screenshots: [
    "browser-test-results/mock-overview-desktop.png",
    "browser-test-results/mock-review-desktop.png",
    "browser-test-results/mock-review-tablet.png",
    "browser-test-results/mock-settings-desktop.png",
  ],
}));
