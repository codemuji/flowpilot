# FlowPilot

Website audits on autopilot — a subscription SaaS (MERN): users add their live site, scheduled background jobs audit it on their plan's cadence, and an AI model turns the structured report into actionable suggestions.

> Built as a 9-step incremental assessment. See [DECISIONS.md](./DECISIONS.md) for every architectural choice and trade-off, [SECURITY.md](./SECURITY.md) for security measures and known gaps, and [RECORDING.md](./RECORDING.md) for the demo script.

## Live deployment

| Piece | URL |
|---|---|
| Frontend (Vercel) | https://frontend-eta-ashy-78.vercel.app |
| Backend API (Render) | https://flowpilot-api-oylg.onrender.com |
| Health check | `GET https://flowpilot-api-oylg.onrender.com/api/health` |

> **Note:** the backend runs on Render's free tier and sleeps after ~15 min of inactivity. The first request after idle takes ~30–60s (cold start) — subsequent requests are fast. Scheduled audits resume automatically on wake (no catch-up storm — see DECISIONS.md).

## Stack

- **Frontend:** Next.js 16 (App Router) + TypeScript + Tailwind → Vercel
- **Backend:** Node.js + Express + TypeScript (strict, NodeNext) → Render
- **Database:** MongoDB Atlas M0 + Mongoose (same cluster for dev & prod, separate DB names)
- **Background jobs:** Agenda (Mongo-backed, no Redis) — one 1-minute scanner job
- **AI:** Gemini free tier behind a provider interface, deterministic rule-based fallback
- **Billing:** Mock payment provider with HMAC-SHA256-signed, idempotent webhooks
- **Auth:** bcrypt + JWT access (15m) / refresh (7d, httpOnly cookie, rotation + reuse detection)

## Repository layout

```
frontend/    Next.js app (Vercel root directory)
backend/     Express API (Render root directory)
  config/    plan definitions (single source of truth for limits)
  providers/ swappable backends: billing, mailer, ai
  services/  auth, billing, website, audit/, ai, scheduler
  scripts/   seed.ts (idempotent demo data)
  tests/     vitest suites (run against flowpilot-test DB)
.github/     CI workflow (install, lint, tests, build)
DECISIONS.md  all architecture decisions, mocks, trade-offs
SECURITY.md   security measures + known gaps
RECORDING.md  demo video script
```

## Run locally (< 10 min)

### Prerequisites

- Node.js 20+ (developed on 24)
- A MongoDB Atlas M0 cluster (free) — or any MongoDB URI
- Optional: a Gemini API key from [Google AI Studio](https://aistudio.google.com) (free, no card) — AI suggestions fall back to rule-based without it

### Setup

```bash
# 1. Clone
git clone https://github.com/codemuji/flowpilot.git && cd flowpilot

# 2. Backend env — copy template and fill in values
cp backend/.env.example backend/.env
#    Required: MONGODB_URI, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, MOCK_WEBHOOK_SECRET
#    Optional: GEMINI_API_KEY, GEMINI_MODEL

# 3. Frontend env
cp frontend/.env.example frontend/.env.local
#    NEXT_PUBLIC_API_URL=http://localhost:5000

# 4. Install + run
cd backend && npm install && npm run dev      # API on :5000
cd ../frontend && npm install && npm run dev  # web on :3000
```

### Environment variables

| Variable | Where | Purpose | Example |
|---|---|---|---|
| `MONGODB_URI` | backend | Atlas connection string | `mongodb+srv://user:pass@cluster.mongodb.net/flowpilot-dev` |
| `PORT` | backend | API port (Render sets it) | `5000` |
| `CORS_ORIGIN` | backend | Comma-separated allowed origins; Vercel preview URLs (`*-codemuji.vercel.app`) are always allowed | `http://localhost:3000,https://frontend-….vercel.app` |
| `JWT_ACCESS_SECRET` | backend | Signs 15-min access tokens | random 48+ chars |
| `JWT_REFRESH_SECRET` | backend | Reserved for refresh-token HMAC | random 48+ chars |
| `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` | backend | Token lifetimes | `15m` / `7d` |
| `MOCK_WEBHOOK_SECRET` | backend | HMAC key for billing webhook signatures | random 48+ chars |
| `APP_URL` | backend | Base URL for password-reset links | `http://localhost:3000` |
| `GEMINI_API_KEY` | backend | Enables real AI suggestions | `AIza…` (optional) |
| `GEMINI_MODEL` | backend | Gemini model name | `gemini-3.6-flash` |
| `ENABLE_SCHEDULER` | backend | `false` disables Agenda jobs (tests/scripts) | `true` |
| `NEXT_PUBLIC_API_URL` | frontend | Backend base URL | `http://localhost:5000` |

### Seed demo data

```bash
cd backend && npm run seed
```

Idempotent — safe to re-run. Creates:

| Account | Password | Plan | Contents |
|---|---|---|---|
| `admin@flowpilot.app` | `AdminPass123!` | — | admin role, sees `/admin` panel |
| `demo-free@flowpilot.app` | `DemoPass123!` | Free | 1 site, daily audits, no AI |
| `demo-pro@flowpilot.app` | `DemoPass123!` | Pro | **reviewer account** — 2 sites pre-audited with scores + AI suggestions, 1 site due ~70s |
| `demo-business@flowpilot.app` | `DemoPass123!` | Business | 1 site due ~70s (priority queue, 15-min cadence) |

Seed also runs two real audits for the Pro account (~1 min). To seed the production DB, run with the prod `MONGODB_URI` from Render env vars.

### Test payment (mock billing)

There is no real gateway. On `/billing`, click **Switch to Pro/Business → Pay $X** — it builds a `payment.succeeded` event, signs it with HMAC-SHA256, and pushes it through the same verify→dedupe→apply pipeline a real webhook would use. Cancel drops you to Free immediately (documented choice).

### Tests

```bash
cd backend && npm test    # vitest — needs MONGODB_URI (uses flowpilot-test DB)
cd frontend && npm run lint && npm run build
```

CI runs the same on every push (`.github/workflows/ci.yml`) with a MongoDB service container.
