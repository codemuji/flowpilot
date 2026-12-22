# RECORDING.md — Demo script (~3 min)

Record at 1080p, browser zoom 100%, logged-out state first. Speak one line per screen — calm, no filler.

**Accounts** (all password `DemoPass123!` unless noted):
- Reviewer: `demo-pro@flowpilot.app` (Pro — billing, scheduled runs, AI all visible)
- Admin: `admin@flowpilot.app` / `AdminPass123!`

Live URL: https://frontend-eta-ashy-78.vercel.app
(Backend may cold-start ~30–60s on first hit — open the site a minute before recording.)

---

## 0:00–0:20 — Landing + signup

- **Screen:** homepage → click **Sign up**
- **Say:** "FlowPilot audits websites on a schedule and turns the report into AI suggestions. Free tier: one site, daily audits. Let me sign up."
- Fill name/email/`password123` → submit → lands on dashboard.

## 0:20–0:50 — Billing: upgrade via mock checkout

- **Screen:** dashboard → **Billing** → click **Switch to Pro** → **Pay $9**
- **Say:** "Plans are enforced server-side. Upgrade goes through a mock checkout — the Pay button fires an HMAC-signed webhook through the same verify-and-dedupe pipeline a real gateway uses. Watch the plan flip to Pro."
- Point at usage stats: 10 sites, hourly audits, AI on.

## 0:50–1:30 — Add a real website + manual audit

- **Screen:** **Websites** → paste `https://www.iana.org` (or any real site) → **Add site** → click **Audit now**
- **Say:** "Adding a site validates the URL, blocks private IPs — SSRF protection — and probes that it actually responds. The audit runs async in the background: homepage plus internal pages, robots.txt, SEO, accessibility, performance checks, then a weighted score."
- Let the score appear (~10–20s). Click the site → show **category bars + issues**.

## 1:30–2:00 — Scheduled run + AI suggestions

- **Screen:** still on website detail — scroll to **AI suggestions** and **Run history**
- **Say:** "Audits also run on a schedule — one Agenda scanner job every minute claims due sites, Business plans first, with atomic locks so two workers can't double-run. Each run is idempotent on a runKey, so a crash-retry can't duplicate it. AI reads only the structured report — never raw HTML — with a rule-based fallback if the model is down. Suggestions are generated once and stored."
- If a scheduled run hasn't appeared yet, say: "The Business demo account has a site due every 15 minutes — this badge shows trigger: scheduled vs manual."

## 2:00–2:30 — Admin panel

- **Screen:** log out → log in as `admin@flowpilot.app` / `AdminPass123!` → **Admin** in nav
- **Say:** "Admins see every user with plan, site count, and status. Disabling an account revokes all refresh tokens immediately — it blocks login and refresh, not just the UI. Normal users get a 403 from the API itself."
- Optionally toggle a demo user off/on.

## 2:30–3:00 — Close

- **Screen:** back to dashboard or landing
- **Say:** "That's FlowPilot — subscription SaaS, scheduled audits, idempotent webhooks and jobs, AI with fallback, role-based admin. Repo, decisions log, and security notes are on GitHub. Thanks."

---

**If something breaks live:** Render cold start — wait ~60s and retry; AI shows "rule-based fallback" badge if Gemini key/quota fails (by design); scheduled run timing depends on the 1-min scanner tick.
