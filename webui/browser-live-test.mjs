/**
 * Live-backend browser acceptance test (not mocked).
 * Requires: horse-server on HORSE_TEST_API (default 127.0.0.1:8000) with
 * principals sup-1/owner-1/suite-1/ai-1/rev-1 and tokens below, and the
 * WebUI preview on HORSE_TEST_WEB (default localhost:4173) proxying /api.
 * Seeds a real engagement + claim through the API, then performs the
 * human review in the browser with the reviewer token.
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const API = process.env.HORSE_TEST_API || "http://127.0.0.1:8000";
const WEB = process.env.HORSE_TEST_WEB || "http://localhost:4173";
const T = {
  sup: process.env.HORSE_TEST_SUP_TOKEN || "dev-sup-token-long-1234",
  owner: process.env.HORSE_TEST_OWNER_TOKEN || "dev-owner-token-long-1234",
  suite: process.env.HORSE_TEST_SUITE_TOKEN || "dev-suite-token-long-1234",
  ai: process.env.HORSE_TEST_AI_TOKEN || "dev-ai-token-long-12345",
  rev: process.env.HORSE_TEST_REV_TOKEN || "dev-rev-token-long-12345",
};
async function call(method, path, token, body) {
  const r = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}: ${await r.text()}`);
  return r.json();
}
const fixture = `live-browser-${Date.now()}`;
const eng = await call("POST", "/engagements", T.sup, { fixture_id: fixture });
for (const [actor, role] of [["owner-1", "application_owner"], ["suite-1", "approved_test_service"], ["ai-1", "ai_service"]]) {
  await call("POST", `/engagements/${eng.id}/members`, T.sup, { actor, engagement_role: role });
}
await call("POST", `/engagements/${eng.id}/scope`, T.owner, { name: fixture, disposition: "included", reason: "live browser fixture" });
const req = await call("POST", `/engagements/${eng.id}/requirements`, T.sup, { req_code: "ASVS-LIVE" });
const obs = await call("POST", "/observations", T.suite, { engagement_id: eng.id, source_id: fixture, content: "500 stack trace SQL syntax in live fixture", summary: "stack trace" });
await call("POST", "/claims", T.ai, { engagement_id: eng.id, requirement_id: req.id, observation_ids: [obs.id] });

const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXE || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", headless: true });
const page = await browser.newPage();
const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("response", (r) => { if (r.status() >= 400) consoleErrors.push(`${r.status()} ${r.url()}`); });
page.on("pageerror", (e) => consoleErrors.push(String(e)));
await page.goto(WEB, { waitUntil: "networkidle" });
await page.getByLabel(/Access token/).fill(T.rev);
await page.getByRole("button", { name: "Sign in" }).click();
await page.getByRole("link", { name: "Engagements" }).click();
await page.getByText(fixture).waitFor();
await page.getByText(fixture).click();
await page.getByRole("link", { name: "Review Workbench" }).click();
await page.getByLabel(/Review rationale/).fill("Evidence sufficient in live browser test");
await page.getByRole("button", { name: /Confirm/ }).first().click();
await page.getByText("Decision recorded.").waitFor();
await page.getByRole("link", { name: "Findings" }).click();
await page.getByText("Confirmed (reviewer-adjudicated, integrity-verified)").waitFor();
mkdirSync("browser-test-results", { recursive: true });
await page.screenshot({ path: "browser-test-results/live-desktop.png", fullPage: true });
await browser.close();
if (consoleErrors.length) { console.error(JSON.stringify({ consoleErrors })); process.exit(1); }
console.log(JSON.stringify({ ok: true, engagement: eng.id, fixture, screenshot: "browser-test-results/live-desktop.png" }));
