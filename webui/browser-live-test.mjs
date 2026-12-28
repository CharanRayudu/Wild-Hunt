/**
 * LIVE-BACKEND browser acceptance test (NOT mocked).
 * Uses isolated per-run fixtures against a real horse-server + PostgreSQL.
 * Verifies:
 *  - Backend connectivity and login rejection vs authenticated login
 *  - Overview honest non-zero states before/after engagement selection
 *  - Paginated engagement & observation completeness indicators
 *  - Evidence detail panel with real vault integrity verification
 *  - Two-pane Independent Review Workbench: rationale validation, per-claim
 *    isolation, supporting evidence, live review submission & review history
 *  - Findings accurate reporting (traceable confirmed finding)
 *  - Knowledge approval governance
 *  - Identity switch (reviewer -> operator): stale engagement context cleared
 *    and role-aware navigation / read-only controls enforced
 *  - Desktop (1280x800) and tablet (834x1112) rendered screenshots
 *  - Zero console / uncaught page errors
 */
import { chromium } from "playwright-core";
import { existsSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";

const API = process.env.HORSE_TEST_API || "http://127.0.0.1:8000";
const WEB = process.env.HORSE_TEST_WEB || "http://localhost:4173";
const T = {
  sup: process.env.HORSE_TEST_SUP_TOKEN || "dev-sup-token-long-1234",
  owner: process.env.HORSE_TEST_OWNER_TOKEN || "dev-owner-token-long-1234",
  suite: process.env.HORSE_TEST_SUITE_TOKEN || "dev-suite-token-long-1234",
  ai: process.env.HORSE_TEST_AI_TOKEN || "dev-ai-token-long-12345",
  rev: process.env.HORSE_TEST_REV_TOKEN || "dev-rev-token-long-12345",
  op: process.env.HORSE_TEST_OP_TOKEN || "dev-op-token-long-123456",
};

async function call(method, path, token, body) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}: ${await r.text()}`);
  return r.json();
}

// Isolated per-run fixture so prior DB contents cannot contaminate assertions.
const tag = randomBytes(4).toString("hex");
const fixture = `live-closure-${tag}`;
const eng = await call("POST", "/engagements", T.sup, { fixture_id: fixture });
for (const [actor, role] of [
  ["owner-1", "application_owner"],
  ["suite-1", "approved_test_service"],
  ["ai-1", "ai_service"],
  ["op-1", "operator"],
]) {
  await call("POST", `/engagements/${eng.id}/members`, T.sup, { actor, engagement_role: role });
}
await call("POST", `/engagements/${eng.id}/scope`, T.owner, { name: fixture, disposition: "included", reason: "isolated live browser fixture" });
const req1 = await call("POST", `/engagements/${eng.id}/requirements`, T.sup, { req_code: "ASVS-LIVE-1" });
const req2 = await call("POST", `/engagements/${eng.id}/requirements`, T.sup, { req_code: "ASVS-LIVE-2" });
const obs1 = await call("POST", "/observations", T.suite, {
  engagement_id: eng.id, source_id: fixture,
  content: "GET /debug -> 500 Internal Error: stack trace with SQL syntax details",
  summary: "500 stack trace SQL syntax disclosure",
});
const obs2 = await call("POST", "/observations", T.suite, {
  engagement_id: eng.id, source_id: fixture,
  content: "GET /status -> 200 OK debug=true header exposed",
  summary: "debug=true header exposed",
});
await call("POST", "/claims", T.ai, {
  engagement_id: eng.id, requirement_id: req1.id, observation_ids: [obs1.id],
  uncertainty: "heuristic marker match; requires reviewer verification",
  alternative_explanation: "staging debug error handler",
  model_version: "offline-classifier-0.1",
});
await call("POST", "/claims", T.ai, {
  engagement_id: eng.id, requirement_id: req2.id, observation_ids: [obs2.id],
  uncertainty: "configuration header marker",
  model_version: "offline-classifier-0.1",
});
await call("POST", `/engagements/${eng.id}/knowledge`, T.ai, {
  title: `Fixture guidance ${tag}`,
  body: "Approved probe guidance for live browser verification",
  provenance_type: "observation",
  source_refs: [obs1.id],
});

const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser = await chromium.launch({
  ...(process.env.BROWSER_EXE ? { executablePath: process.env.BROWSER_EXE }
    : existsSync(edgePath) ? { executablePath: edgePath } : {}),
  headless: true,
});

const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const consoleErrors = [];
let allowExpectedAuthFailure = true;
page.on("console", (m) => {
  if (m.type() === "error") {
    if (allowExpectedAuthFailure && m.text().includes("403")) return;
    consoleErrors.push(m.text());
  }
});
page.on("pageerror", (e) => consoleErrors.push(String(e)));
page.on("response", (r) => {
  if (r.status() >= 400) {
    if (allowExpectedAuthFailure && r.status() === 403 && r.url().includes("/session")) return;
    consoleErrors.push(`HTTP ${r.status()} ${r.url()}`);
  }
});

const nav = page.getByLabel("Primary");
// 1. Login rejection vs authenticated login
await page.goto(WEB, { waitUntil: "networkidle" });
await page.getByLabel(/Access token/).fill("definitely-invalid-token");
await page.getByRole("button", { name: "Sign in" }).click();
await page.getByText(/Credential rejected by the server/).waitFor();

allowExpectedAuthFailure = false;
await page.getByLabel(/Access token/).fill(T.rev);
await page.getByRole("button", { name: "Sign in" }).click();
await page.getByText(/rev-1 · independent_reviewer/).waitFor();

// 2. Overview honest state before engagement selection (must show em-dash, not 0)
await page.getByLabel(/Confirmed findings \(selected\): — \(Select an engagement\)/).waitFor();

// 3. Engagements paginated list & selection
await nav.getByRole("link", { name: "Engagements" }).click();
await page.getByText(fixture).waitFor();
await page.getByText(fixture).click();
await page.getByLabel(/Confirmed findings \(selected\): 0 \(Verified zero confirmed findings\)/).waitFor();
await page.getByLabel(/Awaiting review \(selected\): 2/).waitFor();

// 4. Evidence page & live vault integrity check
await nav.getByRole("link", { name: "Evidence" }).click();
await page.getByText(/Showing all 2 of 2 observations \(complete\)/).waitFor();
await page.getByText("500 stack trace SQL syntax disclosure").click();
await page.getByText("Verified", { exact: true }).waitFor();
await page.getByText(/currently loaded page only/).waitFor();

// 5. Two-pane Independent Review Workbench: validation, per-claim rationale, adjudication, history
await nav.getByRole("link", { name: "Review Workbench" }).click();
await page.getByText("Verified", { exact: true }).first().waitFor();
await page.getByText(/Inspecting revision 1/).waitFor();
// Empty rationale must fail validation and not submit
await page.getByRole("button", { name: /Confirm finding/ }).click();
await page.getByText(/Explicit human rationale is required/).waitFor();
// Draft rationale on Claim 1 must not bleed into Claim 2
await page.getByLabel("Review rationale").fill("Verified vault evidence establishes error disclosure on ASVS-LIVE-1");
await page.getByRole("option", { name: /ASVS-LIVE-2/ }).click();
const c2Val = await page.getByLabel("Review rationale").inputValue();
if (c2Val !== "") throw new Error(`rationale leaked across claims: ${c2Val}`);
// Return to Claim 1, confirm, verify review history appears
await page.getByRole("option", { name: /ASVS-LIVE-1/ }).click();
await page.getByRole("button", { name: /Confirm finding/ }).click();
await page.getByText(/Decision recorded \(confirmed\)/).waitFor();
await page.getByText(/Verified vault evidence establishes error disclosure/).waitFor();

mkdirSync("browser-test-results", { recursive: true });
await page.screenshot({ path: "browser-test-results/live-review-desktop.png", fullPage: true });
await page.setViewportSize({ width: 834, height: 1112 });
await page.screenshot({ path: "browser-test-results/live-review-tablet.png", fullPage: true });
await page.setViewportSize({ width: 1280, height: 800 });

// 6. Findings accurate reporting
await nav.getByRole("link", { name: "Findings" }).click();
await page.getByText("Confirmed (reviewer-adjudicated, integrity-verified)").waitFor();
await page.getByText("Traceable").waitFor();
await page.screenshot({ path: "browser-test-results/live-findings-desktop.png", fullPage: true });

// 7. Knowledge governance approval
await nav.getByRole("link", { name: "Knowledge" }).click();
await page.getByText(`Fixture guidance ${tag}`).click();
await page.getByRole("button", { name: "Approve proposal" }).click();
await page.getByText("Knowledge item approved.").waitFor();

// 8. Identity switch -> clears stale engagement & enforces role-aware UI
await page.getByRole("button", { name: /Sign out/ }).click();
await page.getByLabel(/Access token/).fill(T.op);
await page.getByRole("button", { name: "Sign in" }).click();
await page.getByText(/op-1 · operator/).waitFor();
await page.getByText("No engagement selected").first().waitFor();

// Role-aware Audit History (no 403 network error fired; explicit role-restricted view)
await nav.getByRole("link", { name: /Audit History/ }).click();
await page.getByText("Audit History is restricted by role").waitFor();

// Select engagement as operator -> Review Workbench must be read-only
await nav.getByRole("link", { name: "Engagements" }).click();
await page.getByText(fixture).click();
await nav.getByRole("link", { name: "Review Workbench" }).click();
await page.getByText(/Read-only mode for role/).waitFor();
const confirmDisabled = await page.getByRole("button", { name: /Confirm finding/ }).isDisabled();
if (!confirmDisabled) throw new Error("Confirm button should be disabled for operator role");

// Check no horizontal overflow on desktop & tablet
for (const vp of [{ width: 1280, height: 800 }, { width: 834, height: 1112 }]) {
  await page.setViewportSize(vp);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  if (overflow) throw new Error(`Horizontal overflow detected at ${vp.width}x${vp.height}`);
}

await browser.close();
if (consoleErrors.length) {
  console.error(JSON.stringify({ consoleErrors }));
  process.exit(1);
}
console.log(JSON.stringify({
  ok: true,
  suite: "live-backend",
  engagement: eng.id,
  fixture,
  screenshots: [
    "browser-test-results/live-review-desktop.png",
    "browser-test-results/live-review-tablet.png",
    "browser-test-results/live-findings-desktop.png",
  ],
}));
