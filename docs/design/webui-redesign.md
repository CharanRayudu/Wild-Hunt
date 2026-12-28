# WebUI Product Redesign — IA, API Gaps, Component Structure

## Information architecture
Shell (collapsible sidebar + topbar) with routes:
`/login`, `/` Overview, `/engagements`, `/scope`, `/findings`,
`/evidence`, `/review`, `/knowledge`, `/reports`, `/audit`, `/settings`.
Engagement context is selected from authorized records (never typed
UUIDs in normal flow) and shared across pages. Raw JSON exists only in
detail/debug views.

## API gaps identified before implementation (all closed under existing
server-side authorization; no backend redesign)
| Gap | Why the UI needs it | Added endpoint |
|---|---|---|
| No engagement list | Home/engagement pages cannot discover authorized records | `GET /engagements` (member/oversight filtered) |
| No session identity | Topbar must show who is authenticated | `GET /session` (actor + role from server credential) |
| No evidence list per engagement | Evidence page only had counts | `GET /engagements/{id}/observations` (metadata only) |
| No coverage list | Scope page needs requirement-level status | `GET /engagements/{id}/coverage` (joined to req codes) |

Existing endpoints reused as-is: status (claims/runs/knowledge counts),
scope, reports (+SARIF), artifact/redacted, review, knowledge lifecycle,
analysis, consistency, audit (oversight), LLM providers/selection, health.

## Connectivity strategy (the `Failed to fetch` root cause)
The old client called an absolute cross-origin URL with no proxy and no
CORS, and embedded the API base at build time. Fixed by:
- Dev/preview: Vite proxy `/api -> http://127.0.0.1:8000`.
- Pilot: same-origin deployment — the Axum server serves the built WebUI
  (`HORSE_WEBUI_DIR`) alongside the API.
- Session: user pastes their issued token at login; it is kept in
  `sessionStorage`, sent as `Authorization: Bearer`, and never baked
  into the build. Server authorization remains the only authority.

## Component structure
`src/lib` (typed API client, auth context, query keys), `src/components/ui`
(shadcn-style Button/Card/Badge/Input/Table primitives on Tailwind),
`src/components` (state views, badges, detail panels), `src/pages`
(one file per route). TanStack Query for server state, TanStack Table
for record lists, React Router, Lucide icons, Inter + JetBrains Mono.

## Known limitations (honest)
- Component system follows shadcn/ui conventions implemented locally in
  this repo (Radix-based upstream code generation was not vendored).
- Browser tests: mocked-fixture suite retained and updated; a live
  backend browser suite covers login/review with a real token.
  Playwright browser download is not yet part of CI (Edge channel is
  used locally); CI runs unit/component tests + build + backend gates.
