import type { SqliteDatabase } from '../persistence/database';
import { HttpError } from '../http';
import { evaluateMatchCredit } from '../../../../packages/licensing/src/match-credit';
import type { LicenseVerificationKey } from '../../../../packages/licensing/src/index';

export interface CreditBalance { grantId: string; quantity: number; spent: number; remaining: number; expiresAt: string }

/** Persistence primitive only. The caller must enforce active license and authorization. */
export class MatchCreditStore {
  constructor(private readonly db: SqliteDatabase, private readonly key: LicenseVerificationKey, private readonly deviceCode: string, private readonly now: () => number = Date.now) {}

  importGrant(token: string): CreditBalance {
    const evaluation = evaluateMatchCredit(token, this.key, this.deviceCode, this.now());
    if (evaluation.status !== 'VALID') throw new HttpError(400, 'CREDIT_INVALID', `Credit grant rejected: ${evaluation.status}.`);
    const grant = evaluation.payload;
    const inserted = this.db.prepare('INSERT OR IGNORE INTO match_credit_grants(grant_id,device_code,quantity,issued_at,expires_at,imported_at) VALUES(?,?,?,?,?,?)')
      .run(grant.grantId, grant.deviceCode, grant.quantity, grant.issuedAt, grant.expiresAt, new Date(this.now()).toISOString());
    if (inserted.changes !== 1) throw new HttpError(409, 'CREDIT_ALREADY_IMPORTED', 'This credit grant has already been imported.');
    return { grantId: grant.grantId, quantity: grant.quantity, spent: 0, remaining: grant.quantity, expiresAt: grant.expiresAt };
  }

  balances(): CreditBalance[] {
    const rows = this.db.prepare(`SELECT g.grant_id AS grantId, g.quantity, g.expires_at AS expiresAt, COUNT(s.match_id) AS spent
      FROM match_credit_grants g LEFT JOIN match_credit_spends s ON s.grant_id=g.grant_id
      WHERE g.device_code=? AND julianday(g.expires_at)>julianday(?)
      GROUP BY g.grant_id ORDER BY julianday(g.expires_at),julianday(g.issued_at),g.grant_id`)
      .all(this.deviceCode, new Date(this.now()).toISOString()) as Array<{grantId:string;quantity:number;expiresAt:string;spent:number}>;
    return rows.map(row => ({ ...row, remaining: Math.max(0, row.quantity - row.spent) }));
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
