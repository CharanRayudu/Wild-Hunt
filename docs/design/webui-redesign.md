# WebUI Product Redesign & Quality Closure — IA, API Contracts, Limitations

## Information architecture
Shell (collapsible sidebar + topbar) with dedicated route modules under `webui/src/pages/`:
- `/login` (`LoginPage.tsx`)
- `/` Overview (`OverviewPage.tsx`)
- `/engagements` (`EngagementsPage.tsx`)
- `/scope` (`ScopePage.tsx`)
- `/findings` (`FindingsPage.tsx`)
- `/evidence` (`EvidencePage.tsx`)
- `/review` (`ReviewPage.tsx`)
- `/knowledge` (`KnowledgePage.tsx`)
- `/reports` (`ReportsPage.tsx`)
- `/audit` (`AuditPage.tsx`)
- `/settings` (`SettingsPage.tsx`)

Engagement context is selected from authorized records (scoped to `sessionStorage` and cleared whenever principal identity changes or on logout). Raw JSON exists only in collapsible debug views.

## API contracts (all enforced under existing server-side authorization)
| Endpoint | Purpose & Closure Guarantees |
|---|---|
| `GET /session` | Authenticated actor + role + deployed engine |
| `GET /engagements/list?limit=&offset=` | Paginated authorized engagements returning `{ items, total, limit, offset, has_more, truncated }` |
| `GET /engagements/{id}/observations?limit=&offset=` | Paginated observation metadata with explicit `total` and `truncated` indicators |
| `GET /observations/{id}/redacted?engagement_id=` | Granular integrity status (`verified`, `unavailable`, `integrity_failure`, `expired`) plus `integrity_verified`, artifact ref, digest, disposition, associated claims. `verification_pending` is a client state while retrieval is in flight. |
| `POST /claims/{id}/reviews` | Independent adjudication. Requires `decision`, trimmed `rationale` of at least 8 characters, and `expected_revision` matching the claim revision the reviewer inspected. Missing/short rationale → 422. Stale `expected_revision` → 409. |
| `GET /engagements/{id}/scope` | Structured scope objects including `policy_revision` and `expires_at` |
| `GET /engagements/{id}/coverage-list` | Coverage records joined to `req_code` |
| `GET /engagements/{id}/status` | Claims enriched with `observation_ids`, `uncertainty`, `alternative_explanation`, `source`, `model_version` |
| `GET /claims/{id}/reviews` | Immutable review history (redacted for non-export roles, engagement-guarded) |
| `GET /audit?limit=&offset=` | Oversight-only paginated audit events with explicit `total` and `truncated` metadata |
| `GET /reports/{id}` | Report findings include human-readable `req_code` alongside `requirement_id`; SARIF downloaded via authenticated fetch |

## Quality & integrity closure (Findings 01–06)
1. **Overview reporting integrity (Finding 01 — P0):** `MetricCard` + `stateFromQuery` distinguish `no_engagement`, `loading`, `denied`, `offline`, `error`, and `ready`. Every non-ready state renders `—` with an explicit status caption; `0` renders only when the backend returns verified zero records.
2. **Evidence-centered review workbench (Finding 02 — P1):** Two-pane workspace (review queue + selected claim detail) showing supporting observations with live vault-integrity verification, immutable review history, per-claim rationale state (never shared across claims, never auto-filled with placeholder text), and role-aware controls (`independent_reviewer` only, server-enforced). The same minimum 8-character rationale rule is enforced by the review service for WebUI, TUI, CLI, and API clients. Submission includes the inspected `expected_revision`; a later concurrent change is shown as a revision mismatch and must be re-inspected.
3. **Session lifecycle (Finding 03 — P1):** Login distinguishes backend unavailability (`offline`) from credential rejection (`401`/`403`) and `5xx` server errors; `/session` invalidation or unauthenticated API errors trigger centralized logout with notice; switching identities clears stale engagement selection and query cache.
4. **Pagination & completeness (Finding 04 — P1):** `PaginationBar` displays exact `start–end` of `total` and warns explicitly whenever additional records exist beyond the bounded page size.
5. **Structured model selection (Finding 05 — P2):** `SettingsPage` stores `{ provider, model }` as structured values selected by option index (never `split(":")`), preserving model IDs with colons (e.g., `llama3.1:8b-instruct:q4_K_M`) verbatim.
6. **Modular organization (Finding 06 — P2):** Replaced monolithic `pages.tsx` with one module per route plus shared `PageHeader`, `PaginationBar`, `MetricCard`, `permissions.ts`, and `status.ts`.

## Test suites (clearly distinguished)
- **Unit & component (`npm test` / Vitest):** 12 tests covering Overview integrity states, Login offline vs denied, identity-change engagement clearing, Review rationale validation & per-claim isolation & role gating, Settings colon model preservation, and PaginationBar truncation vs completeness.
- **Mocked-API browser (`browser-test.mjs`):** Headless Chromium/Edge smoke test against Vite preview with mocked `/api/*` routes. Runs in CI (`webui-mock-acceptance`).
- **Live-backend browser (`browser-live-test.mjs`):** Headless Chromium/Edge acceptance test against a real `horse-server` + fresh PostgreSQL serving the built WebUI same-origin with isolated per-run fixtures. Runs in CI (`webui-live-acceptance`) and uploads desktop & tablet screenshots.

## Remaining limitations (explicit)
- **Browser-held bearer credential (pilot boundary):** The WebUI currently stores the principal's bearer token in `sessionStorage` and sends `Authorization: Bearer`. That is acceptable for a controlled pilot on trusted operator workstations, but enterprise deployment requires an IdP-backed server-managed session using `HttpOnly`, `Secure`, `SameSite=Strict` cookies with server-side revocation and idle/absolute expiry (so JavaScript cannot read the credential).
- **Enterprise identity qualification (production backlog, Finding 05):** Centralized identity management, session expiration, revocation, secure session storage, credential rotation, organization-level isolation, and security-relevant session auditing remain deferred. The controlled-pilot principal file/JSON configuration is not an enterprise IdP.
- **Local shadcn-style primitives:** UI primitives follow shadcn/ui conventions implemented locally on Tailwind CSS rather than vendoring Radix UI code-generated components for dialogs/selects.
- **Page-local filtering (Finding 04):** `DataTable` search filters the currently loaded page. The interface states this next to the search field. Global search and server-side sorting remain a later scalability requirement and are not claimed.
- **Knowledge & scope creation UI:** Governance approval/revocation and independent claim review are interactive in the WebUI; creating new engagements, scope policies, and knowledge proposals remains API/CLI-driven by design in the pilot.
