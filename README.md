# FlowPilot

Website audits on autopilot — a subscription SaaS (MERN): users add their live site, background jobs audit it on a schedule, and an AI model turns the report into actionable suggestions.

> **Status:** Work in progress — built as a 9-step incremental assessment. Auth, billing, audit engine, jobs, AI, and dashboard are landing step by step. See [DECISIONS.md](./DECISIONS.md) for every architectural choice and trade-off.

## Live deployment

| Piece | URL |
|---|---|
| Frontend (Vercel) | https://frontend-eta-ashy-78.vercel.app |
| Backend API (Render) | https://flowpilot-api-oylg.onrender.com |
| Health check | `GET https://flowpilot-api-oylg.onrender.com/api/health` |

> **Note:** the backend runs on Render's free tier and sleeps after ~15 min of inactivity. The first request after idle takes ~30–60s (cold start) — subsequent requests are fast.

## Stack

- **Frontend:** Next.js (App Router) + TypeScript + Tailwind → Vercel
- **Backend:** Node.js + Express + TypeScript (strict) → Render
- **Database:** MongoDB Atlas M0 + Mongoose (same cluster for dev & prod, separate DB names)
- **Background jobs:** Agenda (Mongo-backed, no Redis)
- **AI:** Gemini free tier behind a provider interface, deterministic fallback
- **Billing:** Mock payment provider with HMAC-signed, idempotent webhooks (interface allows Razorpay/Stripe later)
- **Auth:** bcrypt + JWT access/refresh rotation, httpOnly cookie refresh tokens

## Repository layout

```
frontend/   Next.js app (Vercel root directory)
backend/    Express API (Render root directory)
DECISIONS.md  all architecture decisions, mocks, trade-offs
```

## Local development

*Full setup guide lands in Step 8 — for now:*

```bash
cd backend && npm install && npm run dev   # API on :5000 (needs backend/.env)
cd frontend && npm install && npm run dev  # web on :3000 (needs frontend/.env.local)
```

Env templates: `backend/.env.example`, `frontend/.env.example`.

## Test account

*Seeded reviewer account lands in Step 8.*
