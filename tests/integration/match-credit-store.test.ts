import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../../apps/local-server/src/persistence/database';
import { MatchCreditStore } from '../../apps/local-server/src/licensing/match-credit-store';
import { signMatchCredit } from '../../packages/licensing/src/match-credit';
const keys = generateKeyPairSync('ed25519');
const signing = { keyId:'TKD-TEST-CREDIT',privateKeyPem:keys.privateKey.export({type:'pkcs8',format:'pem'}).toString() };
const verify = { keyId:signing.keyId,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'}).toString() };
const device='TKD-1111-2222-3333-4444-5555'; const now=Date.parse('2026-10-01T00:00:00.000Z');
function grant(quantity:number, days:number) { return signMatchCredit({version:1,keyId:signing.keyId,grantId:randomUUID(),deviceCode:device,quantity,issuedAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+days*86400000).toISOString()},signing); }
describe('credit grant persistence',()=>{
 it('rejects double imports, spends the earliest expiring grant and cannot spend a match twice',()=>{
  const db=openDatabase(':memory:'); try { const store=new MatchCreditStore(db,verify,device,()=>now);const a=grant(1,20),b=grant(1,3); store.importGrant(a); const soon=store.importGrant(b);expect(()=>store.importGrant(a)).toThrow(/already/);const match=randomUUID();store.spendForFirstStart(match);expect(store.balances().find(x=>x.grantId===soon.grantId)?.remaining).toBe(0);expect(()=>store.spendForFirstStart(match)).toThrow(/already/);store.spendForFirstStart(randomUUID());expect(()=>store.spendForFirstStart(randomUUID())).toThrow(/remain/); } finally {db.close();}
 });
 it('uses signed quantities and expiry rather than editable database columns',()=>{
  const db=openDatabase(':memory:'); try {const store=new MatchCreditStore(db,verify,device,()=>now);const imported=store.importGrant(grant(1,20));db.prepare('UPDATE match_credit_grants SET quantity=9999, expires_at=? WHERE grant_id=?').run('2099-01-01T00:00:00.000Z',imported.grantId);expect(store.balances()[0]).toMatchObject({quantity:1,remaining:1,expiresAt:imported.expiresAt});db.prepare('UPDATE match_credit_grants SET signed_token=? WHERE grant_id=?').run('invalid',imported.grantId);expect(store.balances()).toEqual([]);} finally {db.close();}
 });
 it('spends time-limited credits before non-expiring credits and keeps the latter across years',()=>{
  const db=openDatabase(':memory:'); try {let clock=now;const store=new MatchCreditStore(db,verify,device,()=>clock);const permanent=store.importGrant(signMatchCredit({version:1,keyId:signing.keyId,grantId:randomUUID(),deviceCode:device,quantity:2,issuedAt:new Date(now-1000).toISOString(),expiresAt:null},signing));const temporary=store.importGrant(grant(1,3));store.spendForFirstStart(randomUUID());expect(store.balances().find(x=>x.grantId===temporary.grantId)?.remaining).toBe(0);expect(store.balances().find(x=>x.grantId===permanent.grantId)).toMatchObject({remaining:2,expiresAt:null});clock=Date.parse('2090-01-01T00:00:00Z');expect(store.balances()).toMatchObject([{grantId:permanent.grantId,remaining:2,expiresAt:null}]);} finally {db.close();}
 });
 it('retains consumption after restarting the store and stops accepting expired grants',()=>{
  const db=openDatabase(':memory:'); try {let clock=now;const token=grant(2,3);const first=new MatchCreditStore(db,verify,device,()=>clock);first.importGrant(token);first.spendForFirstStart(randomUUID());const restarted=new MatchCreditStore(db,verify,device,()=>clock);expect(restarted.balances()[0]?.remaining).toBe(1);clock=now+3*86400000;expect(restarted.balances()).toEqual([]);expect(()=>restarted.spendForFirstStart(randomUUID())).toThrow(/remain/);} finally {db.close();}
 });
 it('rolls back a spend when the enclosing match transaction fails',()=>{
  const db=openDatabase(':memory:'); try {const store=new MatchCreditStore(db,verify,device,()=>now);store.importGrant(grant(1,20));expect(()=>db.transaction(()=>{store.spendForFirstStart(randomUUID());throw new Error('failure');})()).toThrow('failure');expect(store.balances()[0]?.remaining).toBe(1);} finally {db.close();}
 });
});
