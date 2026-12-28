/**
 * Browser-based supervision test (Phase 5A closure).
 * Launches a real browser (Edge via playwright-core; or Chromium with
 * BROWSER_CHANNEL unset and an installed Playwright chromium), intercepts
 * the HORSE API with fixtures, and drives the supervision UI:
 * load status/report, run offline analysis panel, knowledge panel,
 * review workbench presence. Saves a screenshot as evidence.
 * Usage: npm run build && node browser-test.mjs [baseUrl]
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const base = process.argv[2] || "http://localhost:4173";
const eng = "11111111-1111-1111-1111-111111111111";
const fixtures = {
  status: { engagement_id: eng, observations: 2, claims: [{ id: "c1", status: "unreviewed", requirement: "ASVS-1", revision: 1 }], runs: [], knowledge_by_status: [["approved", 1]] },
  report: { engagement_id: eng, assessment_status: "complete", confirmed_findings: [], withheld_findings: [], coverage: [{ requirement_id: "r1", status: "assessed", reason: "examined; no issue observed" }], limitations: "fixture" },
  analysis: { runs: [], interpretations: [] },
  knowledge: [{ id: "k1", title: "Probe guidance", version: 1, approval_status: "approved", source_refs: [] }],
};

const browser = await chromium.launch({
  executablePath: "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  headless: true,
});
const page = await browser.newPage();
await page.route("**/engagements/*/status", (r) => r.fulfill({ json: fixtures.status }));
await page.route("**/reports/*", (r) => r.fulfill({ json: fixtures.report }));
await page.route("**/engagements/*/analysis", (r) =>
  r.fulfill({ json: r.request().method() === "POST" ? { analysis_run_id: "a1", status: "completed" } : fixtures.analysis }));
await page.route("**/engagements/*/knowledge", (r) => r.fulfill({ json: fixtures.knowledge }));
await page.route("**/llm/providers", (r) => r.fulfill({ json: {
  providers: [{ name: "openai-compatible", kind: "openai", base_url: "http://fixture/v1", api_key_configured: true, models: ["fixture-model-a"], discovery: "live" }],
  selected: null, deployed_default: "deterministic-offline", note: "keys stay on the server" } }));

const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(base, { waitUntil: "networkidle" });
await page.getByLabel("Engagement ID").first().fill(eng);
await page.getByRole("button", { name: "Load status & report" }).click();
await page.getByText("Coverage ledger (unknown/excluded stay visible)").waitFor();
await page.getByRole("button", { name: "Run offline analysis" }).click();
await page.getByRole("button", { name: "Approved knowledge (provenance)" }).click();
await page.getByRole("button", { name: "Detect providers & models" }).click();
await page.locator("option", { hasText: "fixture-model-a" }).waitFor({ state: "attached" });
const reviewVisible = await page.getByRole("heading", { name: "Review workbench" }).isVisible();
const llmVisible = await page.getByRole("heading", { name: "LLM provider (experimental, optional)" }).isVisible();
if (!llmVisible) errors.push("llm panel not visible");
const knowledgeVisible = await page.getByRole("heading", { name: "Offline analysis & knowledge (Phase 5A)" }).isVisible();
mkdirSync("browser-test-results", { recursive: true });
await page.screenshot({ path: "browser-test-results/supervision.png", fullPage: true });
await browser.close();
if (!reviewVisible || !knowledgeVisible || errors.length) {
  console.error(JSON.stringify({ reviewVisible, knowledgeVisible, errors }));
  process.exit(1);
}
console.log(JSON.stringify({ ok: true, reviewVisible, knowledgeVisible, screenshot: "browser-test-results/supervision.png" }));
