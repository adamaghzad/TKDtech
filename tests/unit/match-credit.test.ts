import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { evaluateMatchCredit, signMatchCredit, type MatchCreditPayload } from '../../packages/licensing/src/match-credit';

const pair = generateKeyPairSync('ed25519');
const signing = { keyId: 'TKD-TEST-CREDITS', privateKeyPem: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
const verification = { keyId: signing.keyId, publicKeyPem: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString() };
const now = Date.parse('2026-10-01T00:00:00.000Z');
function payload(): MatchCreditPayload { return { version: 1, keyId: signing.keyId, grantId: randomUUID(), deviceCode: 'TKD-1111-2222-3333-4444-5555', quantity: 100, issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + 365 * 86_400_000).toISOString() }; }

describe('signed offline match credit grants', () => {
  it('signs a device-bound credit grant', () => {
    const grant = payload(); const token = signMatchCredit(grant, signing);
    expect(token.startsWith('tkdc1.')).toBe(true);
    expect(evaluateMatchCredit(token, verification, grant.deviceCode, now)).toEqual({ status: 'VALID', payload: grant });
  });
  it('rejects tampering and a different installation', () => {
    const grant = payload(); const token = signMatchCredit(grant, signing);
    const [prefix, , signature] = token.split('.');
    const changed = Buffer.from(JSON.stringify({ ...grant, quantity: 1000 })).toString('base64url');
    expect(evaluateMatchCredit(`${prefix}.${changed}.${signature}`, verification, grant.deviceCode, now).status).toBe('INVALID_SIGNATURE');
    expect(evaluateMatchCredit(token, verification, 'TKD-9999-2222-3333-4444-5555', now).status).toBe('DEVICE_MISMATCH');
  });
  it('enforces issue and expiry dates', () => {
    const grant = payload(); const token = signMatchCredit(grant, signing);
    expect(evaluateMatchCredit(token, verification, grant.deviceCode, now - 1).status).toBe('NOT_YET_VALID');
    expect(evaluateMatchCredit(token, verification, grant.deviceCode, Date.parse(grant.expiresAt!)).status).toBe('EXPIRED');
  });
  it('accepts an explicitly non-expiring signed grant after many years', () => {
    const grant = { ...payload(), expiresAt: null }; const token = signMatchCredit(grant, signing);
    expect(evaluateMatchCredit(token, verification, grant.deviceCode, Date.parse('2090-01-01T00:00:00Z'))).toEqual({ status: 'VALID', payload: grant });
  });
  it('rejects malformed, zero, and reversed grants', () => {
    const grant = payload();
    expect(evaluateMatchCredit('tkdc1.bad.bad', verification, grant.deviceCode, now).status).toBe('MALFORMED');
    expect(() => signMatchCredit({ ...grant, quantity: 0 }, signing)).toThrow();
    expect(() => signMatchCredit({ ...grant, expiresAt: grant.issuedAt }, signing)).toThrow();
  });
});
