/**
 * Mocked-API browser smoke test for the redesigned workspace.
 * Real Edge via playwright-core (BROWSER_EXE override supported).
 * Usage: npm run build && npm run preview, then node browser-test.mjs [baseUrl]
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const base = process.argv[2] || "http://localhost:4173";
const eng = "11111111-1111-1111-1111-111111111111";
const J = (o) => ({ json: o });
const fixtures = {
  health: { status: "ok" },
  session: { actor: "sup-1", role: "supervisor", deployed_engine: "deterministic-offline" },
  engagements: [{ id: eng, fixture_id: "fixture-webapp-v1", status: "authorized", policy_revision: 2, owner: "owner-1" }],
  status: { engagement_id: eng, observations: 2, claims: [{ id: "c1", status: "unreviewed", requirement: "ASVS-1", revision: 1 }], runs: [], knowledge_by_status: [["approved", 1]] },
  report: { engagement_id: eng, assessment_status: "complete", publication: "publishable", confirmed_findings: [], withheld_findings: [], coverage: [{ requirement_id: "r1", req_code: "ASVS-1", status: "assessed", reason: "examined; no issue observed" }], limitations: "fixture limitations" },
};

import { existsSync } from "node:fs";
const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser = await chromium.launch({
  ...(process.env.BROWSER_EXE ? { executablePath: process.env.BROWSER_EXE }
    : existsSync(edgePath) ? { executablePath: edgePath } : {}),
  headless: true,
});
const page = await browser.newPage();
await page.addInitScript(() => sessionStorage.setItem("horse.token", "test-token"));
await page.route("**/api/health", (r) => r.fulfill(J(fixtures.health)));
await page.route("**/api/session", (r) => r.fulfill(J(fixtures.session)));
await page.route("**/api/engagements/list", (r) => r.fulfill(J(fixtures.engagements)));
await page.route("**/api/engagements/*/status", (r) => r.fulfill(J(fixtures.status)));
await page.route("**/api/reports/*", (r) => r.fulfill(J(fixtures.report)));
await page.route("**/api/engagements/*/scope", (r) => r.fulfill(J({ items: [{ id: "s1", name: "fixture-webapp-v1", disposition: "included", reason: "owner approved" }] })));
await page.route("**/api/engagements/*/coverage-list", (r) => r.fulfill(J(fixtures.report.coverage)));
await page.route("**/api/llm/providers", (r) => r.fulfill(J({ providers: [{ name: "openai-compatible", kind: "openai", base_url: "http://fixture/v1", api_key_configured: true, models: ["fixture-model-a"], discovery: "live" }], selected: null, deployed_default: "deterministic-offline", note: "keys stay on the server" })));

const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(String(e)));
await page.goto(base, { waitUntil: "networkidle" });
await page.getByRole("link", { name: "Engagements" }).click();
await page.getByText("fixture-webapp-v1").waitFor();
await page.getByText("fixture-webapp-v1").click();
await page.getByText("Confirmed findings (selected)").waitFor();
await page.getByRole("link", { name: "Review Workbench" }).click();
await page.getByRole("heading", { name: "Independent Review Workbench" }).waitFor();
await page.getByRole("link", { name: "Settings" }).click();
await page.locator("option", { hasText: "fixture-model-a" }).waitFor({ state: "attached" });
mkdirSync("browser-test-results", { recursive: true });
await page.screenshot({ path: "browser-test-results/desktop.png", fullPage: true });
await page.setViewportSize({ width: 834, height: 1112 });
await page.screenshot({ path: "browser-test-results/tablet.png", fullPage: true });
await browser.close();
if (consoleErrors.length) { console.error(JSON.stringify({ consoleErrors })); process.exit(1); }
console.log(JSON.stringify({ ok: true, screenshots: ["browser-test-results/desktop.png", "browser-test-results/tablet.png"] }));
