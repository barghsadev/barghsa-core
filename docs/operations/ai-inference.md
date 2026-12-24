# AI inference process

Production Compose runs `ai-inference` separately from the API and background worker. The process listens on port 9091 inside the Compose network; do not publish that port. The API calls `http://ai-inference:9091/complete` with a shared internal secret. The request contains prompts and model identity, but no provider API token. The AI process reads and decrypts the current model credential from PostgreSQL before calling the provider.

Staging uses the same private service in `deploy/staging/compose.yml`, with its own 384 MiB memory limit and five-connection database pool. Runtime initialization adds a random internal secret to an existing private environment file without rotating other credentials. Releases stop inference during migrations, wait for its private readiness before replacing the API, and restore its previous app image on rollback. Core readiness has no dependency on the inference service.

Set `AI_INFERENCE_SHARED_SECRET` to the same random value of at least 32 characters for the API and AI process (`openssl rand -hex 32` is suitable). Set `AI_MODEL_ENCRYPTION_KEY` in the AI process to the same value used by the API, and provide `AI_MODEL_BASE_URL_ALLOWLIST` when private provider hosts are intentionally permitted. Compose sets `AI_INFERENCE_URL` for the API and starts the AI process automatically. The single-container deployment generates an internal secret when none is supplied and starts both processes on localhost. Local `pnpm dev` also starts both worker processes; set the shared secret and localhost URL in `.env`.

The API's FIFO gate admits 10 AI requests per process and waits up to 30 seconds by default. `AI_INFERENCE_MAX_CONCURRENCY`, `AI_INFERENCE_QUEUE_TIMEOUT_MS`, and `AI_INFERENCE_MAX_PENDING` tune it. The AI process separately rejects work above its active-call limit, using `AI_INFERENCE_MAX_CONCURRENCY`. The process-local API queue does not coordinate FIFO order across API replicas.

Customer knowledge allows five questions per minute per account and active
profile, with three concurrent customer questions across API replicas sharing
the database. The linked Telegram assistant applies its own five-per-minute
limit to the account and linked profile. Test chat allows ten questions per
minute per staff account. Agent policies can apply a lower limit before
inference. Monthly model budgets can cap both tokens and USD cost. The first
inference in a new UTC month resets their counters. [Approved AI budget design](../../kanban/epics/05-notifications-documents-ai.md).

Check `GET /health/ready` on the private AI port for its database connectivity and active-call saturation. Staff with `admin:ai:models` can use `GET /api/ai/health` for queue and circuit state. Core `/api/health/ready` stays independent of the AI process. If the AI process is unavailable, agent chat returns `AI_INFERENCE_UNAVAILABLE` (503); budget and circuit state are not charged as a provider failure.

Set `AI_INFERENCE_URL` to `http://ai-inference:9091` in Compose or `http://127.0.0.1:9091` in the single-container deployment. Local development also supports loopback workers on unprivileged ports. Use an origin alone. The API validates this destination before sending prompts, worker credentials or readiness probes. Configure provider proxies inside the AI process. The API rejects redirects on both completion and health requests. It caps the decoded completion response at 256 KiB and health and saturation responses at 4 KiB before parsing them. The 32,000-character reply limit still applies after decoding.

The private API scrape exposes completion duration and count by model and
outcome. It counts each admitted inference-worker attempt, including recovery
probes. The token counter uses only usage reported by a completion provider.
The monthly spend gauge uses the current UTC month's charges for models with
configured budgets. An older ledger period reads as zero until the existing
lazy reset runs on inference. Read concurrency, queue depth, saturation and
admission rejections alongside those metrics. The labels contain model IDs
and fixed categories.

Import `deploy/monitoring/grafana-ai-usage-dashboard.json` into private Grafana
and select the Prometheus data source that scrapes the API. The cost panel sums
each replica's increase in committed USD charges over the preceding UTC day.
Budget denials and rolled-back calls add no charge. Provider-reported tokens and
completion errors have separate panels. Models without a configured budget have
no charge series. Scrape gaps and process exits can leave cost samples incomplete.
Use the budget ledger and provider billing to reconcile charges.

Use the AI chat switch in `/admin/maintenance` to pause new customer, public, staff and Telegram questions before inference. The customer AI page shows the configured notice and support link. Telegram linking stays available. A paused Telegram question records `maintenance_active` without generating or sending an answer. Core readiness, support and the isolated admin model test stay available.

The public `/support` guide uses the assigned `website_chatbot` agent through `GET /api/public/knowledge/availability` and `POST /api/public/knowledge/questions`. It omits cookies and sends only the question. It stores no conversation, uses no customer profile or business tools, and retrieves only published public knowledge. Authenticated requests that include cookies still require the normal CSRF protection. The durable quota allows five questions per minute per HMAC of the trusted request IP; each API process admits at most two concurrent public questions. This process-local cap does not reserve global capacity across replicas. Public questions use the existing policy, budget and private inference boundaries, recheck the assignment and source publication before returning, and audit with null account, profile and session identifiers. Refreshing availability never replays a question; a failed question requires an explicit retry.

The staff guide on `/admin/agents` consumes the assigned `staff_chatbot` through `/api/staff/knowledge/availability` and `/api/staff/knowledge/questions`. It requires staff operating context and the existing `admin:ai:agents` permission, sends current session/CSRF proof, and retrieves only published staff/public knowledge. The API checks current account, role grants, session deadlines, revocation, CSRF and operating context before inference and before returning, with short transactions that do not span provider calls. Five questions per minute are charged to the staff account across sessions, independently of the public quota. Audit identifies the real staff user/session and fixed slot with no customer profile. The guide clears its visible questions and answers after permission denial. It provides no customer record tools or write actions; those launch requirements remain subject to their recorded scope decision.
