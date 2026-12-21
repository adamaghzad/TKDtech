import { sign, verify } from 'node:crypto';
import { z } from 'zod';
import { installationCodeSchema, normalizeInstallationCode, type LicenseSigningKey, type LicenseVerificationKey } from './index';

// A credit grant is a separate signed document, not a desktop license.
// Storage, replay protection and consumption must be implemented separately.
const timestamp = z.string().datetime({ offset: true });
export const matchCreditPayloadSchema = z.object({
  version: z.literal(1),
  keyId: z.string().regex(/^TKD-[A-Z0-9-]{6,80}$/),
  grantId: z.string().uuid(),
  deviceCode: installationCodeSchema,
  quantity: z.number().int().min(1).max(1_000_000),
  issuedAt: timestamp,
  expiresAt: timestamp.nullable(),
}).strict().superRefine((payload, ctx) => {
  if (payload.expiresAt !== null && Date.parse(payload.expiresAt) <= Date.parse(payload.issuedAt)) {
    ctx.addIssue({ code: 'custom', path: ['expiresAt'], message: 'Expiry must follow issuance.' });
  }
});
export type MatchCreditPayload = z.infer<typeof matchCreditPayloadSchema>;
export type MatchCreditEvaluation =
  | { status: 'VALID'; payload: MatchCreditPayload }
  | { status: 'MALFORMED' | 'WRONG_KEY' | 'INVALID_SIGNATURE' | 'DEVICE_MISMATCH' | 'NOT_YET_VALID' | 'EXPIRED' };

export function signMatchCredit(input: MatchCreditPayload, key: LicenseSigningKey): string {
  const payload = matchCreditPayloadSchema.parse(input);
  if (payload.keyId !== key.keyId) throw new Error('Credit payload and signing key identifiers differ.');
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  // Domain-separate grants from licenses signed with the same key.
  const signature = sign(null, Buffer.from(`tkdc1.${encoded}`, 'ascii'), key.privateKeyPem).toString('base64url');
  return `tkdc1.${encoded}.${signature}`;
}

export function evaluateMatchCredit(input: string, key: LicenseVerificationKey, expectedDeviceCode: string, now = Date.now()): MatchCreditEvaluation {
  const token = input.replace(/^\uFEFF/, '').trim();
  if (!token || token.length > 16_384) return { status: 'MALFORMED' };
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'tkdc1' || !parts[1] || !parts[2] || !/^[A-Za-z0-9_-]+$/.test(parts[1]) || !/^[A-Za-z0-9_-]+$/.test(parts[2])) return { status: 'MALFORMED' };
  const bytes = Buffer.from(parts[1], 'base64url');
  const signature = Buffer.from(parts[2], 'base64url');
  if (bytes.length > 8192 || bytes.toString('base64url') !== parts[1] || signature.length !== 64 || signature.toString('base64url') !== parts[2]) return { status: 'MALFORMED' };
  let payload: MatchCreditPayload;
  try { payload = matchCreditPayloadSchema.parse(JSON.parse(bytes.toString('utf8'))); } catch { return { status: 'MALFORMED' }; }
  if (payload.keyId !== key.keyId) return { status: 'WRONG_KEY' };
  if (!verify(null, Buffer.from(`tkdc1.${parts[1]}`, 'ascii'), key.publicKeyPem, signature)) return { status: 'INVALID_SIGNATURE' };
  if (payload.deviceCode !== normalizeInstallationCode(expectedDeviceCode)) return { status: 'DEVICE_MISMATCH' };
  if (now < Date.parse(payload.issuedAt)) return { status: 'NOT_YET_VALID' };
  if (payload.expiresAt !== null && now >= Date.parse(payload.expiresAt)) return { status: 'EXPIRED' };
  return { status: 'VALID', payload };
}
