# LLM Provider Configuration (experimental)

## Where each value goes
| Setting | Where | Example |
|---|---|---|
| Provider | **Server** environment | `HORSE_LLM_PROVIDER=openai|anthropic|ollama|openai-compatible` |
| API endpoint | **Server** environment | `HORSE_LLM_BASE_URL=http://127.0.0.1:11434` or an OpenAI-compatible `/v1` URL |
| API key | **Server** secret store / environment only | `HORSE_LLM_API_KEY=...` or `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` |
| Model | Server preselect **or WebUI selection** | `HORSE_LLM_MODEL=...`, or pick in the WebUI from detected options |

Keys are never entered in, stored in, or returned to the browser. The WebUI
panel shows `key configured: yes/no` only (verified: the key string does
not appear in `GET /llm/providers` responses).

## Autodetection (how the options are given)
`GET /llm/providers` (authenticated) builds candidates from server-side
signals: a configured custom base URL, provider API keys present in the
environment, and a local Ollama host. For each candidate it probes model
discovery with a 2s timeout (`GET /models` for OpenAI-compatible and
Anthropic, `GET /api/tags` for Ollama). Discovery outcomes are explicit:
`live` (models returned), `fallback` (`HORSE_LLM_MODELS` list), or
`unavailable`. `deterministic-offline` is always present and is the
deployed default. `POST /llm/selection` (supervisor/security_architect,
audited) records a provider/model choice for experimental evaluation;
restart resets it unless preselected by environment.

## Status boundary
LLM-backed *generation* is not enabled in the controlled pilot. The
selection exists so experimental evaluation (priority: measured
effectiveness on offline fixtures) can be configured and reproduced.
Measured fixture results from the reference evaluator must not be
reported as deployed LLM capability.
