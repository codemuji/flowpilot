import crypto from 'crypto';

/** SHA-256 hex digest — used to store tokens (refresh, reset) hashed at rest. */
export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/** Cryptographically random token (hex). Never store the raw value — only its hash. */
export function randomToken(bytes = 48): string {
  return crypto.randomBytes(bytes).toString('hex');
}
