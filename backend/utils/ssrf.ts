import dns from 'dns/promises';
import net from 'net';
import { badRequest } from './httpError';

/**
 * SSRF guard: users supply URLs we fetch server-side, so we must refuse
 * anything that resolves to a private/loopback/link-local address.
 * Covers IPv4 + IPv6. (DNS-rebinding between check and fetch is a known
 * residual risk — acceptable for this scope; a production crawler would
 * pin the resolved IP.)
 */
function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) // CGNAT
    );
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80')
    );
  }
  return true; // unparseable → treat as unsafe
}

/** Throws badRequest if the URL is malformed, non-http(s), or private. */
export async function assertPublicHttpUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw badRequest('Invalid URL format');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw badRequest('Only http:// and https:// URLs are allowed');
  }
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw badRequest('Private/internal hosts are not allowed');
  }

  // DNS resolution catches domains pointing at private IPs
  let addresses: { address: string }[];
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw badRequest(`Domain "${host}" could not be resolved — it may not exist`);
  }
  for (const { address } of addresses) {
    if (isPrivateIp(address)) {
      throw badRequest('URLs resolving to private/internal addresses are not allowed');
    }
  }
  return url;
}
