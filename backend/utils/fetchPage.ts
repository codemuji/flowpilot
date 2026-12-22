/**
 * Safe outbound fetch for the audit crawler:
 * - timeout on every request (AbortController)
 * - response size cap (we only need HTML, not binaries)
 * - identifies itself with a clear User-Agent
 */
export const USER_AGENT = 'FlowPilotBot/1.0 (+https://flowpilot.app; website audit)';
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024; // 2MB — plenty for HTML

export interface FetchResult {
  ok: boolean;
  status: number | null;
  body: string;
  responseTimeMs: number;
  finalUrl: string;
  error?: string;
}

export async function fetchPage(url: string, timeoutMs = TIMEOUT_MS): Promise<FetchResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
    });
    const responseTimeMs = Date.now() - started;

    // Cap the body: read as text but bail early if content-length is huge
    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_BYTES) {
      return { ok: false, status: res.status, body: '', responseTimeMs, finalUrl: res.url, error: 'Response too large' };
    }
    const body = (await res.text()).slice(0, MAX_BYTES);
    return { ok: true, status: res.status, body, responseTimeMs, finalUrl: res.url };
  } catch (err) {
    const responseTimeMs = Date.now() - started;
    const message = err instanceof Error ? err.message : 'Fetch failed';
    // Node's fetch hides the real socket/DNS error in err.cause
    // (e.g. ENOTFOUND, ECONNREFUSED) — surface its code for retry
    // classification upstream.
    const causeCode = (err as { cause?: { code?: string } })?.cause?.code;
    const detail = causeCode ? `${causeCode}: ${message}` : message;
    return {
      ok: false,
      status: null,
      body: '',
      responseTimeMs,
      finalUrl: url,
      error: message.includes('abort') ? `Timeout after ${timeoutMs}ms` : detail,
    };
  } finally {
    clearTimeout(timer);
  }
}
