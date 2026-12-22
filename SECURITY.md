# SECURITY.md — FlowPilot

## Measures taken

### Authentication & sessions
- Passwords hashed with **bcrypt** (cost 10); never stored or logged in plaintext.
- **Access tokens**: JWT, 15-min TTL, kept **in memory** in the frontend — never localStorage, so XSS can't steal a long-lived token.
- **Refresh tokens**: 7-day, `httpOnly` + `Secure` + `SameSite=None` cookie (prod) scoped to `Path=/api/auth`; `SameSite=Lax` locally. Stored in DB **only as SHA-256 hashes** — a DB leak yields no usable tokens.
- **Rotation + reuse detection**: every refresh rotates the token and records `replacedByTokenHash`. Presenting an already-rotated token revokes the **entire token family** — token theft becomes a detectable, self-limiting event.
- Logout revokes the token; password reset revokes **all** sessions.
- Password-reset tokens: random 32-byte, SHA-256 hashed, single-use, 30-min expiry.
- **Disabled accounts**: admin disable revokes all refresh tokens immediately and blocks both login and refresh.
- Login errors are identical for unknown email vs wrong password (no user enumeration); forgot-password always returns OK.
- **Rate limiting**: `express-rate-limit` on signup/login/forgot/reset (20 req/15min per IP). `trust proxy = 1` on Render so the real client IP is used.

### Audit crawler (SSRF)
- `assertPublicHttpUrl`: http(s) only; blocks localhost, `.internal`, and private/loopback/CGNAT/link-local IPs (IPv4 + IPv6) after DNS resolution.
- Fetch timeouts (10s), 2MB body cap, clear `FlowPilotBot` User-Agent, robots.txt respected.

### Billing webhooks
- HMAC-SHA256 signature over the **raw body**, verified with `timing-safe` comparison before parsing.
- **Idempotent application**: `ProcessedEvent` unique `eventId` — duplicate deliveries are acknowledged without re-applying state.

### Authorization
- All billable/owned resources checked server-side: plan limits (`assertCanAddWebsite`, `assertAiAllowed`), per-user ownership on every website/run route, `requireAdmin` on admin routes. UI hiding is cosmetic only.
- AI suggestions: plan gate enforced in the service layer; model output validated item-by-item (malformed dropped, `issueIndex` must reference a real report issue); only structured report JSON is sent — never raw HTML.

### Transport & headers
- Helmet security headers; CORS locked to an exact origin allowlist with `credentials: true` (never `*`); cookies `Secure` in production.

## Known gaps (accepted for this assessment)

- **Mock billing provider** — no real payment processing; webhook signature scheme mirrors Stripe/Razorpay but no PCI scope.
- **Mock email** — reset links logged to console / returned in non-production only; no deliverability.
- **Rate limiting is in-memory** — per-instance; a Redis store is the scale answer.
- **SSRF residual**: DNS-rebinding (resolve-then-fetch TOCTOU) is not fully mitigated — production would pin the resolved IP.
- **Free-tier hosting**: Render sleeps (cold starts), Atlas M0 shared limits, no WAF/DDoS protection beyond platform defaults.
- **No CSRF token on cookie-auth endpoints** — mitigated by `SameSite` cookie policy + JSON content-type requirements; a state-changing GET would be needed to exploit, and none exist.
- **Access tokens remain valid up to 15 min after disable** — refresh is blocked immediately, bounding the window.
- `nodemon`/`minimatch` dev-only advisories (moderate) — not shipped to production.
