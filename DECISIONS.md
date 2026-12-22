# DECISIONS.md — FlowPilot

Every meaningful choice, mock, and trade-off. Format: **what / why / trade-off / alternative rejected**.

---

## Step 1 — Scaffold & architecture

### Monorepo: `frontend/` + `backend/` in one repo
- **What:** Single GitHub repo; Next.js app in `frontend/`, Express API in `backend/`.
- **Why:** Assignment is one deliverable; one repo = one CI pipeline, one place reviewers look. Vercel/Render both support a root-directory setting.
- **Trade-off:** No shared TypeScript types package — we duplicate small interfaces or keep API contracts simple JSON. Acceptable at this scale.
- **Rejected:** Two repos (more CI/config overhead), Turborepo/Nx (over-engineering for 2 apps).

### TypeScript everywhere, strict mode (frontend AND backend)
- **What:** Backend is TypeScript compiled with `tsc` (strict: true); frontend is Next.js + TS. Dev runs via `tsx watch`, production via `node dist/server.js`.
- **Why:** Single language across the stack; strict mode catches a whole class of bugs; easier to share plan-limit/API types later. Also the answer I want to give if asked "why TypeScript on the backend too".
- **Trade-off:** A build step on Render (`npm run build` → `tsc`) vs plain `node`. Small, standard.
- **Rejected:** JavaScript backend (faster to write, but weaker contracts for a graded assessment).

### Backend: Express + Mongoose (not NestJS/Fastify)
- **What:** Plain Express with `routes → (later) services → models` layering, TypeScript source.
- **Why:** Assignment specifies "layered routes → services → data". Express is what the stack asks for and easiest to explain line-by-line.
- **Trade-off:** Manual validation/error handling instead of NestJS decorators/guards. More boilerplate, but transparent.
- **Rejected:** NestJS (steeper learning curve for a 1.5y dev, more magic), Fastify (fine, but Express is the named stack).

### MongoDB Atlas M0 for BOTH local dev and production
- **What:** One Atlas free cluster; local `.env` points at it with a `flowpilot-dev` DB name, Render uses `flowpilot` (prod).
- **Why:** No local MongoDB install needed; single source of truth; Atlas M0 is free forever.
- **Trade-off:** Local dev has ~50-150ms network latency per query vs localhost. Fine for this app.
- **Rejected:** `mongodb-memory-server` (flaky on Windows/OneDrive, extra dep), local mongod (install friction for reviewers).

### JWT: short-lived access token + rotating refresh token in httpOnly cookie (planned, Step 2)
- **What:** Access token ~15min kept **in memory** on the frontend. Refresh token ~7d delivered as an **httpOnly + Secure + SameSite=Lax cookie**, rotated on every use, stored **hashed** on the user doc, revoked on logout.
- **Why:** Rotation + reuse detection is an explicit requirement. httpOnly cookie means JS (and XSS) can never read the refresh token — the main reason not to use localStorage (documented in SECURITY.md). Access token in memory limits exposure window.
- **Trade-off:** Cookie auth needs `credentials: 'include'` + CORS `credentials: true` and same-site-aware deployment (Vercel→Render is cross-site → SameSite=None;Secure may be needed — will verify on deploy). Extra DB write per refresh. Negligible.
- **Rejected:** Refresh token in localStorage (XSS steals it), single long-lived JWT (fails "revocable" requirement), sessions-only (assignment asks for JWT).
- **SameSite=None note:** frontend (vercel.app) and API (onrender.com) are different *sites*, so the refresh cookie needs `SameSite=None; Secure` in production or browsers silently drop it on cross-site requests. Local dev uses `SameSite=Lax` (no Secure needed on http://localhost). Env-based via `NODE_ENV`, verified on the live deployment.
- **Rate limiting:** `express-rate-limit` (in-memory, per-IP, 20 req/15min) on signup/login/forgot/reset only — not on `/refresh` (legit frequent use) or `/logout`. Trade-off: in-memory is per-instance; single Render instance makes that fine. At scale → Redis-backed store.
- **Admin stub:** `GET /api/admin/users` (requireAuth + requireAdmin) exists now to prove role enforcement; full admin panel in Step 8.

### Background jobs: Agenda (Mongo-backed) — IMPLEMENTED (Step 5)
- **What:** Agenda stores jobs in MongoDB; no Redis. ONE recurring scanner job (`scan-due-audits`, every 1 minute) — NOT one cron job per website. The scanner queries due sites (`status:'active' AND nextRunAt <= now`, lock free/expired), orders Business-plan-first then oldest-due, atomically claims up to 3 (`findOneAndUpdate` setting `lockedUntil = now+5min`), and executes audits with bounded parallelism (module counter, single Render instance).
- **Idempotency:** every scheduled run gets `runKey = websiteId:scheduledFor` (the `nextRunAt` value that made it due — NOT execution time). Unique+sparse index on `AuditRun.runKey` + `findOneAndUpdate` upsert → crash+retry of the same slot can never create a second run document. Manual runs carry no runKey (field absent → sparse index skips them).
- **Scheduling math:** interval comes from the owner's CURRENT plan at scan time (`PLANS[plan].auditIntervalMinutes`). On finish: `nextRunAt = scheduledFor + interval`; if that's still past (server slept through slots) → `nextRunAt = now + interval`. **No catch-up storm** — missed slots are skipped, never replayed. On plan change, `rescheduleUserAudits` recomputes `nextRunAt = now + newInterval` for all active sites so the new cadence applies promptly.
- **Retries:** transient failures only (timeout, socket errors, fetch failures, 5xx-ish) — max 3 attempts, linear backoff + jitter; `attempts` + `error` recorded on the run. Permanent failures (DNS ENOTFOUND/EAI_AGAIN, 4xx, SSRF-blocked, validation) fail immediately. `fetchPage` surfaces `err.cause.code` so ENOTFOUND etc. are classifiable. A failed audit never crashes the scanner (`Promise.allSettled`).
- **Render free-tier honesty:** Render sleeps after ~15min idle → the scanner doesn't run while asleep, so `nextRunAt` values fall into the past. On wake, the next 1-minute tick picks up ALL overdue sites in ONE scan each (ordered by plan) — no burst of catch-up runs, just normal due-scanning. First audit after a cold start may be ~1min late; documented trade-off of free tier.
- **Lifecycle:** scheduler starts only after `connectDB()` succeeds, gated by `ENABLE_SCHEDULER !== 'false'`, `agenda.stop()` on SIGTERM/SIGINT. `scripts/seed.ts` (`npm run seed`) creates demo users per plan; the Business demo site's `nextRunAt` is ~70s out so reviewers see a real scheduled run.
- **Manual audits:** `triggerAudit` unchanged — creates a run with `trigger:'manual'`, no runKey, never touches `nextRunAt`. Run history shows `trigger: 'schedule' | 'manual'`.
- **Why Agenda over BullMQ/node-cron:** assignment names Agenda; Mongo-backed = zero new infra; jobs survive restarts. node-cron loses jobs on restart (fails "every run recorded" reliability).
- **Rejected:** per-website cron jobs (N agenda jobs, N queries/min — doesn't scale, harder to prioritize), BullMQ+Redis (extra free-tier account + failure mode), catch-up replay of missed slots (audit storms on wake).

### Payments: mock billing provider behind a clean interface — IMPLEMENTED (Step 3)
- **What:** `providers/billing.ts` defines `BillingProvider` (`createCheckout`, `verifySignature`, `parseEvent`). `MockProvider` creates `CheckoutSession` docs and signs webhook payloads with `HMAC-SHA256(body, MOCK_WEBHOOK_SECRET)` in `X-Flowpilot-Signature`. `POST /api/billing/webhook` verifies the signature over the **raw body** (captured via `express.json` verify hook), then `billing.service.handleEvent` applies it.
- **Fake pay button:** `POST /api/billing/checkout/:id/pay` builds a `payment.succeeded` event, signs it, and pushes it through the *same* verify→dedupe→apply pipeline as the real webhook — so the demo exercises real signature verification and idempotency, not a shortcut.
- **Idempotency:** `ProcessedEvent` collection with unique `eventId`; duplicate delivery → `{duplicate:true}`, no re-apply. State changes only happen on first delivery.
- **Events handled:** `payment.succeeded` (activate/upgrade plan, 30-day period), `subscription.changed` (plan switch), `subscription.canceled` (revert to free + apply limits), `payment.failed` (mark `past_due`, keep plan — grace semantics).
- **Cancel = immediate downgrade:** `subscription.canceled` drops the user to Free *now*, not at period end. Deliberate mock simplification — a real gateway would use `cancel_at_period_end` and keep paid limits until the period expires. Documented so it's a choice, not an accident.
- **Plan limits:** `config/plans.ts` is the single source of truth (Free: 1 site/daily/no-AI; Pro: 10/hourly/AI; Business: unlimited/15min/AI+priority). `assertCanAddWebsite`/`assertAiAllowed` enforce server-side; UI is cosmetic only.
- **Downgrade:** `applyPlanLimits` keeps the OLDEST N active websites within the new limit and sets the rest `status:'paused'` — data retained, resumes on upgrade, nothing deleted.
- **Why:** the graded skills are webhook signature verification + idempotent sync + server-side limits — all real here. Razorpay/Stripe slot in as a new `BillingProvider` without touching subscription logic.
- **Rejected:** client-side price IDs / trusting frontend plan claims (trivially bypassed), storing raw webhook bodies for replay (signature + event-id dedupe is enough).

### AI suggestions: Gemini behind AiProvider, rule-based fallback — IMPLEMENTED (Step 6)
- **What:** `providers/ai.ts` — `AiProvider` interface; `GeminiProvider` (generativelanguage API, `GEMINI_API_KEY`/`GEMINI_MODEL`, 20s timeout, `responseMimeType: application/json`, temp 0.3) and `RuleBasedProvider` (deterministic suggestions built from the report's own issues). `services/ai.service.ts` runs after every successful audit inside `executeAuditRun` — generate-once, result stored on `run.suggestions`.
- **Input = structured report JSON only:** `buildAiInput` sends `{overallScore, categoryScores, robotsTxt, sitemap, pagesCrawled, issues[≤20×300chars]}` — never raw HTML, never page text, hard-capped at 8KB. Cheaper tokens, no page content leaves our system, and a malicious page title can't smuggle prompt-injection instructions (strings are treated as data; the prompt says so explicitly).
- **Untrusted output:** model returns JSON array of `{category,title,detail,priority,issueIndex}`; `validateSuggestions` drops anything malformed — bad category, empty/overlong strings, invalid priority, or `issueIndex` outside the real issues array. Invented problems can't reach the UI.
- **Plan gate is server-side:** `generateSuggestionsForRun` checks `PLANS[plan].aiSuggestions` before touching a provider — Free users get `status:'failed', reason:'plan_required'` even on a direct service call. UI hiding is cosmetic.
- **Failure isolation:** audit success is saved BEFORE suggestions run; AI errors can never change the audit outcome. Status lifecycle on the run: `pending → ready` (source `ai`, model name recorded) / `fallback` (source `rule-based`) / `failed`. Transient AI errors (timeout, 429, 5xx, network) retry ONCE with backoff+jitter; malformed/empty output skips retry and falls straight to rule-based. Missing key → rule-based immediately.
- **Generate once:** `ready`/`fallback` status short-circuits — viewing the report again never re-calls the model (cost + consistency).
- **Trade-off:** suggestions are generated eagerly at audit completion, adding ~1–20s to the run when AI is configured. Lazy-on-first-view would save cost for never-viewed runs but complicates "generate once" caching; eager is simpler and the run doc is self-contained for the UI.
- **Rejected:** sending raw HTML (token cost + privacy + injection surface), Vercel AI SDK / Gemini SDK (extra deps for one POST call — raw fetch is enough), trusting model JSON (validated instead).

### Email: mocked behind a Mailer interface
- **What:** `providers/mailer.ts` interface (`sendPasswordReset(to, token)`). Dev implementation logs the reset link to the API console AND returns it in a clearly-labelled `demoResetLink` field in the forgot-password response (demo only, documented). Production swaps in Resend/SMTP behind the same interface.
- **Why:** Password reset must exist and be testable end-to-end; no paid service allowed. Reset token itself is real: random 32-byte, SHA-256 hashed in DB, single-use, 30-minute expiry.
- **Rejected:** Returning the token itself (would be a real security hole if copied to prod — we return a *link* only in non-production, gated by `NODE_ENV !== 'production'`).

### AI: Gemini free tier behind an AiProvider interface, deterministic fallback
- **What:** `providers/ai.ts` interface (`getSuggestions(reportJson)`). Gemini implementation activates when `GEMINI_API_KEY` is set; otherwise (or on API failure/rate-limit) a deterministic rule-based fallback generates suggestions from the report's own issues — same output shape, feature never breaks.
- **Why:** Real AI in the demo when the key exists; mock keeps CI/local/reviewers-without-key working. Only the structured report JSON is sent — never raw HTML (assignment requirement, also cheaper/safer).
- **Trade-off:** Fallback suggestions are template-y, not "intelligent" — acceptable; labelled in UI as fallback only if needed.
- **Rejected:** Sending raw HTML (huge tokens, leaks page content), hard dependency on key (blocks dev/CI).

### Build tooling: NodeNext + pinned TypeScript; build deps in `dependencies`
- **What:** `module`/`moduleResolution: "NodeNext"` with CommonJS output (no `"type": "module"` in package.json). `typescript` pinned exactly to `5.7.2`. **Every `@types/*` package and `typescript` live in `dependencies`** — never devDependencies.
- **Why:** Render's npm resolved a newer TypeScript via the `^` range where legacy `moduleResolution: "node"` (node10) is removed → build failed with TS5108. NodeNext matches Node.js runtime semantics and is the forward-compatible choice. Exact pin makes local/CI/Render compile identically. Build deps must be in `dependencies` because Render sets `NODE_ENV=production` → `npm install` skips devDependencies → `tsc` would have no `@types/*`.
- **Trade-off:** `@types/*` and `typescript` ship in the production `node_modules` (unused at runtime). Cost is a few MB — irrelevant vs. a broken deploy.
- **Rule (learned twice on Render):** Render sets `NODE_ENV=production` → `npm install` skips devDependencies → any package `tsc` needs at build time MUST be in `dependencies`. This bit us twice: first `@types/node|express|cors`, then `@types/jsonwebtoken|cookie-parser`. Blanket rule now: **all `@types/*` in dependencies**. Verified with `npm ci --omit=dev && npm run build` before pushing.
- **Rejected:** Full ESM migration (`"type": "module"`) — would force explicit `.js` extensions on every relative import; unnecessary churn in a 3-day build. `moduleResolution: "Bundler"` — meant for bundlers, not `tsc`→`node dist/` output.

### Deployment: Vercel (frontend) + Render free (backend) — LIVE
- **What:** Frontend on Vercel (root dir `frontend/`), backend on Render free web service (root dir `backend/`, build `npm install && npm run build`, start `npm start`), MongoDB Atlas M0. `NEXT_PUBLIC_API_URL` on Vercel points at the Render API; `CORS_ORIGIN` on Render allowlists the Vercel origin + `http://localhost:3000`.
- **Live URLs:** Frontend https://frontend-eta-ashy-78.vercel.app · API https://flowpilot-api-oylg.onrender.com · `GET /api/health` verified returning `db:"connected"`.
- **Secrets:** Production JWT access/refresh/webhook secrets are strong random values, distinct per purpose — never reused across concerns.
- **Trade-off:** Render free tier sleeps after ~15min idle → first request takes ~30–60s cold start. Acceptable for a demo/assessment; `/api/health` exists partly so cold starts are diagnosable. Documented in README.
- **Rejected:** Railway/Fly (also free-ish but Render is named in stack and simplest GitHub-connected deploy).

### PageSpeed/Core Web Vitals: mocked
- **What:** Audit report includes a `performance` category populated by a mock Lighthouse-style estimate (derived from response time + page size), clearly labelled.
- **Why:** Real PSI API needs a Google API key + is slow/rate-limited; assignment marks it optional.
- **Rejected:** Real PageSpeed Insights API (key needed, quota, latency in job).

### Scoring: own simple rubric (details in Step 4)
- **What:** Category scores (technical, SEO, accessibility, performance) each 0–100 from weighted checks; overall = weighted average. Fully deterministic, unit-tested.
- **Why:** Assignment wants "simple scoring logic of our own, described in DECISIONS.md" — a transparent rubric is more defensible than an opaque formula.
- **Rejected:** Lighthouse scores only (doesn't cover SEO/content checks we make ourselves).

---

### Plan limits & downgrade: server-side enforcement, never delete data — IMPLEMENTED (Step 3)
- **What:** `assertCanAddWebsite`/`assertAiAllowed` in `billing.service` check the user's plan on every billable action — UI limits are cosmetic only. On downgrade (plan change, cancel, failed payment cascade): existing websites/data are kept, sites beyond the new limit are **paused** (audits stop, data retained), new creates above the limit are rejected with `PLAN_LIMIT`. Nothing is deleted.
- **Why:** Assignment requires server-side enforcement even via direct API calls, and the PDF's "pause all but the oldest website" rule. Keeping data respects users and is defensible in review.
- **Rejected:** Deleting excess sites on downgrade (data loss, hostile UX), UI-only enforcement (trivially bypassed — the exact thing graders test).

### Website audit engine — IMPLEMENTED (Step 4)
- **What:** `services/audit/` — `fetchPage` (10s timeout, 2MB cap, clear UA), `crawler` (robots.txt parser, sitemap probe, internal-link sampler), `checks` (Cheerio per-page extraction), `scoring` (weighted rubric), `audit.service` (orchestration + `executeAuditRun` which never throws — failures persist on the run).
- **Crawl scope:** homepage + up to 5 same-host internal links sampled from homepage anchors; robots.txt Disallow respected for our bot; sequential fetches (polite).
- **Checks:** HTTPS, status, response time, page size, title + meta description, H1/headings, image alt coverage, internal link count, robots.txt, sitemap.xml, JSON-LD/microdata.
- **Scoring (ours, documented):** technical 25% (HTTPS/status/reachability), SEO 30% (title/meta/H1/robots/sitemap/structured data), accessibility 20% (alt-text coverage), performance 25% (**mock** CWV estimate from response time + size — real Lighthouse/PSI out of scope). Overall = weighted mean 0–100.
- **SSRF guard:** `assertPublicHttpUrl` — http(s) only, blocks localhost/.internal, DNS-resolves and rejects private/loopback/CGNAT/link-local IPs (v4+v6). Residual DNS-rebinding risk noted; production would pin resolved IP.
- **URL validation:** normalize (prepend https:// when no scheme), DNS must resolve (made-up domains fail), live probe must get an HTTP response.
- **Failure handling:** unreachable homepage → AuditRun `failed` with reason; site returning HTTP errors still produces a scored report.
- **Manual trigger (interim):** `POST /api/websites/:id/audit` creates a `queued` run and executes via `setImmediate` — response returns immediately, work is async. Step 5 replaces this with durable Agenda jobs + retries.
- **Rejected:** Puppeteer/headless browsing (heavy, slow, unnecessary for HTML checks), Lighthouse API (needs key + quota; mocked instead), BFS crawling (scope creep — homepage + 5 links per assignment).

### Scope freeze
- **What:** No features beyond the assignment PDF. Ideas get logged here as future work instead of built.
- **Why:** 3-day deadline; polish/correctness of listed features beats extras.

### Admin panel, account disable, seed, CI — IMPLEMENTED (Step 8)
- **Admin:** `GET /api/admin/users` returns email/role/plan/site-count/disabled (aggregated in one query round); `PATCH /api/admin/users/:id {isDisabled}` toggles. Disabling revokes **all** refresh tokens immediately AND is enforced in `login` + `rotateRefreshToken` — access tokens live ≤15min more, refresh can never mint new ones. Self-disable blocked. `/admin` page is admin-role-gated client-side AND server-side (`requireAdmin`).
- **Seed:** `scripts/seed.ts` idempotent — upserts for users/subscriptions/sites; audits run only when a site lacks a successful run. Reviewer account `demo-pro@flowpilot.app` is **Pro** so billing + scheduled runs + AI suggestions are all visible in one login; 2 sites pre-audited with real scores, 1 due ~70s out. Credentials from documented defaults in README, no personal passwords.
- **CI:** GitHub Actions — backend job uses a `mongo:7` service container so DB tests genuinely run (not skipped); frontend job lints + builds. Green on `main`.

### Final pass — built vs skipped, hardest trade-offs, scaling

**Built:** auth (rotation + reuse detection), subscription billing (mock provider, HMAC webhook, idempotent `ProcessedEvent`), plan limits server-side, website CRUD + SSRF guard, audit engine (crawler/checks/scoring), Agenda scanner (atomic claims, runKey idempotency, no-catch-up, retry classification), AI suggestions (Gemini + rule-based fallback, generate-once, output validation), dashboard (all screens, states, optimistic UI, 401→refresh→redirect), admin panel, seed, CI, docs.

**Skipped (deliberate):** real payment gateway (mock provider behind interface — graded skills are signature verify + idempotent sync, all real), real email (Mailer interface, demo link non-prod only), real PageSpeed/Lighthouse (mock CWV estimate — assignment marks optional), password-change-while-logged-in UI, email verification, 2FA, i18n, e2e tests (vitest covers service+API level), multi-instance scheduler locking (single Render instance; documented).

**3 hardest trade-offs:**
1. **Scanner vs per-website cron** — one 1-min job scales to N sites free; cost is ≤1min pickup latency. Per-site cron would've been N agenda jobs + N queries/min.
2. **runKey idempotency vs simplicity** — `websiteId:scheduledFor` unique sparse index means crash+retry can never duplicate a run doc, but manual runs are exempt (no key) so they *can* double-fire if a user spam-clicks — accepted, they're user-initiated and cheap to dedupe later.
3. **In-memory access tokens vs httpOnly for both** — access token in memory means XSS can't steal it, but every API call needs the Bearer header and expiry means a refresh round-trip. Chosen over localStorage (XSS-readable) per spec.

**How the graded pieces work:** webhook idempotency = `ProcessedEvent` unique `eventId` inserted before apply; duplicate → `{duplicate:true}` no-op. Refresh rotation = old token revoked + `replacedByTokenHash` set; reuse → whole family revoked. Webhook sync = signed raw-body event → verify → dedupe → apply → `Subscription` doc → `applyPlanLimits` + `rescheduleUserAudits`.

**Scaling to 10k users:** first bottleneck = the single Node process (audit fetches are I/O-bound and fine, but CPU-bound Cheerio parsing + one scanner instance cap 3 parallel audits). Fix order: (1) horizontal API replicas + Redis rate-limit store, (2) move audit execution to a worker queue (Agenda already supports multiple job processors / separate worker process), (3) Atlas M0 → M10 + indexes on `nextRunAt`/`runKey` (already indexed), (4) CDN/cache for frontend. The `nextRunAt` due-scan query is already indexed-friendly.

**AI assistance disclosure:** AI pair-programming assisted with implementation velocity; architecture, trade-offs, and all decisions in this file are mine.

## Open items / TODO decisions
- Resolved: refresh cookie uses `SameSite=None; Secure` in production (verified live — cross-site Vercel→Render works). `SameSite=Lax` locally.
