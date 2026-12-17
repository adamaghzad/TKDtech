import type { SqliteDatabase } from '../persistence/database';
import { HttpError } from '../http';
import { evaluateMatchCredit } from '../../../../packages/licensing/src/match-credit';
import type { LicenseVerificationKey } from '../../../../packages/licensing/src/index';

export interface CreditBalance { grantId: string; quantity: number; spent: number; remaining: number; expiresAt: string | null }

// SQLite's original schema requires an expiry value; the signed null remains authoritative.
export const NO_CREDIT_EXPIRY_STORAGE = '9999-12-31T23:59:59.999Z';

/** Persistence primitive only. The caller must enforce active license and authorization. */
export class MatchCreditStore {
  constructor(private readonly db: SqliteDatabase, private readonly key: LicenseVerificationKey, private readonly deviceCode: string, private readonly now: () => number = Date.now) {}

  importGrant(token: string): CreditBalance {
    const evaluation = evaluateMatchCredit(token, this.key, this.deviceCode, this.now());
    if (evaluation.status !== 'VALID') throw new HttpError(400, 'CREDIT_INVALID', `Credit grant rejected: ${evaluation.status}.`);
    const grant = evaluation.payload;
    const inserted = this.db.prepare('INSERT OR IGNORE INTO match_credit_grants(grant_id,device_code,quantity,issued_at,expires_at,imported_at,signed_token) VALUES(?,?,?,?,?,?,?) ON CONFLICT(grant_id) DO UPDATE SET signed_token=excluded.signed_token WHERE match_credit_grants.signed_token IS NULL')
      .run(grant.grantId, grant.deviceCode, grant.quantity, grant.issuedAt, grant.expiresAt ?? NO_CREDIT_EXPIRY_STORAGE, new Date(this.now()).toISOString(), token);
    if (inserted.changes !== 1) throw new HttpError(409, 'CREDIT_ALREADY_IMPORTED', 'This credit grant has already been imported.');
    return this.balances().find(item => item.grantId === grant.grantId)!;
  }

  balances(): CreditBalance[] {
    const rows = this.db.prepare(`SELECT g.grant_id AS grantId, g.signed_token AS signedToken, COUNT(s.match_id) AS spent
      FROM match_credit_grants g LEFT JOIN match_credit_spends s ON s.grant_id=g.grant_id
      GROUP BY g.grant_id`).all() as Array<{grantId:string;signedToken:string|null;spent:number}>;
    return rows.flatMap(row => {
      if (!row.signedToken) return [];
      const verified = evaluateMatchCredit(row.signedToken, this.key, this.deviceCode, this.now());
      if (verified.status !== 'VALID' || verified.payload.grantId !== row.grantId) return [];
      const { quantity, expiresAt, issuedAt } = verified.payload;
      return [{ grantId: row.grantId, quantity, spent: row.spent, remaining: Math.max(0, quantity - row.spent), expiresAt, issuedAt }];
    }).sort((a, b) => (a.expiresAt === null ? Number.POSITIVE_INFINITY : Date.parse(a.expiresAt)) - (b.expiresAt === null ? Number.POSITIVE_INFINITY : Date.parse(b.expiresAt)) || Date.parse(a.issuedAt) - Date.parse(b.issuedAt) || a.grantId.localeCompare(b.grantId))
      .map(({ issuedAt: _issuedAt, ...balance }) => balance);
  }

  /** Must execute inside the same transaction as first match start; no network calls. */
  spendForFirstStart(matchId: string): void {
    const existing = this.db.prepare('SELECT match_id FROM match_credit_spends WHERE match_id=?').get(matchId);
    if (existing) throw new HttpError(409, 'CREDIT_MATCH_ALREADY_CHARGED', 'A credit was already charged for this match.');
    const grant = this.balances().find(item => item.remaining > 0);
    if (!grant) throw new HttpError(403, 'CREDIT_EXHAUSTED', 'No valid match credits remain.');
    this.db.prepare('INSERT INTO match_credit_spends(match_id,grant_id,spent_at) VALUES(?,?,?)').run(matchId, grant.grantId, new Date(this.now()).toISOString());
  }
}
