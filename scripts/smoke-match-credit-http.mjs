import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, cpSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verify, generateKeyPairSync } from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';

// A throwaway copy with a generated key: never alter the shipping verification key.
const project=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root=mkdtempSync(path.join(tmpdir(),'tkd-credit-http-'));const node=process.execPath;
for (const item of ['apps/local-server/src','packages','tsconfig.json','package.json']) cpSync(path.join(project,item),path.join(root,item),{recursive:true});
symlinkSync(path.join(project,'node_modules'),path.join(root,'node_modules'),'dir');
const pair=generateKeyPairSync('ed25519');const privatePem=pair.privateKey.export({type:'pkcs8',format:'pem'}).toString();const publicPem=pair.publicKey.export({type:'spki',format:'pem'}).toString();
writeFileSync(path.join(root,'test-private.pem'),privatePem,{mode:0o600});writeFileSync(path.join(root,'test-public.pem'),publicPem);
const delivery=path.join(root,'apps/local-server/src/licensing/delivery.ts');let source=readFileSync(delivery,'utf8');const original='this.verificationKey = options.verificationKey ?? productionLicenseKey;';
if(!source.includes(original))throw Error('Test-only key injection point missing');
source=source.replace(original,`this.verificationKey = options.verificationKey ?? { keyId: 'TKD-HTTP-TEST-ONLY', publicKeyPem: ${JSON.stringify(publicPem)} };`);writeFileSync(delivery,source);

const port=await new Promise(resolve=>{const s=createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const base=`http://127.0.0.1:${port}`;let proc;
async function start(enabled){
 proc=spawn(node,[`${root}/node_modules/tsx/dist/cli.mjs`,`${root}/apps/local-server/src/index.ts`],{cwd:root,env:{...process.env,PORT:String(port),TKD_DATABASE_PATH:`${root}/stage.sqlite`,TKD_LICENSE_PRIVATE_KEY:`${root}/test-private.pem`,TKD_MATCH_CREDIT_ISSUANCE_ENABLED:enabled?'true':'false',SEED_DEVELOPMENT:'true',ALLOW_DEMO_LOGIN:'true',TKD_MODE:'LOCAL',NODE_ENV:'test'},stdio:['ignore','pipe','pipe']});
 let log='';await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Server did not start: '+log.slice(-1500))),15000);proc.stdout.on('data',c=>{log+=c;if(log.includes('local server listening')){clearTimeout(timeout);resolve();}});proc.stderr.on('data',c=>{log+=c;});proc.once('exit',(code)=>{clearTimeout(timeout);reject(Error('Server exited early '+code+': '+log.slice(-1500)));});});
}
async function stop(){if(!proc||proc.exitCode!==null)return;proc.kill('SIGTERM');await once(proc,'exit');}
async function call(route,{cookie,body,key,method}={}){const h={};if(cookie)h.Cookie=cookie;if(body!==undefined)h['Content-Type']='application/json';if(key)h['Idempotency-Key']=key;const response=await fetch(base+route,{method:method||(body===undefined?'GET':'POST'),headers:h,body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();return {status:response.status,body:value,cookie:response.headers.get('set-cookie')?.split(';')[0],cache:response.headers.get('cache-control')};}
const order={clientName:'Test Club',deviceCode:'TKD-0000-1111-2222-3333-4444',pack:'100',paymentReference:'TEST-REF-001',paymentConfirmed:true};
try {
 await start(false);
 assert.equal((await call('/api/v1/admin/match-credit-orders')).status,401);
 let adminLogin=await call('/api/v1/auth/demo',{body:{}});assert.equal(adminLogin.status,200);const admin=adminLogin.cookie;
 let disabled=await call('/api/v1/admin/match-credit-orders',{cookie:admin,body:order,key:'test-request-001'});assert.equal(disabled.status,503);assert.equal(disabled.body.error.code,'CREDIT_ISSUANCE_DISABLED');
 let registration=await call('/api/v1/auth/register',{body:{name:'Test Organization',fullName:'Non Owner',email:'nonowner@example.test',password:'isolated-test-password'}});assert.equal(registration.status,201);const nonOwner=registration.cookie;
 assert.equal((await call('/api/v1/admin/match-credit-orders',{cookie:nonOwner})).status,403);
 await stop();await start(true);
 adminLogin=await call('/api/v1/auth/demo',{body:{}});const session=adminLogin.cookie;
 assert.equal((await call('/api/v1/admin/match-credit-orders',{cookie:session,body:{...order,paymentConfirmed:false},key:'test-request-001'})).status,400);
 const first=await call('/api/v1/admin/match-credit-orders',{cookie:session,body:order,key:'test-request-001'});assert.equal(first.status,201);assert.equal(first.cache,'no-store');assert.equal(first.body.data.quantity,100);assert.equal(first.body.data.expiresAt,null);
 const token=first.body.data.token;const [prefix,encoded,signature]=token.split('.');assert.equal(prefix,'tkdc1');assert.equal(verify(null,Buffer.from(`${prefix}.${encoded}`),readFileSync(`${root}/test-public.pem`),Buffer.from(signature,'base64url')),true);
 const payload=JSON.parse(Buffer.from(encoded,'base64url'));assert.equal(payload.deviceCode,order.deviceCode);assert.equal(payload.quantity,100);assert.equal(payload.expiresAt,null);
 const retry=await call('/api/v1/admin/match-credit-orders',{cookie:session,body:order,key:'test-request-001'});assert.equal(retry.status,201);assert.equal(retry.body.data.token,token);assert.equal(retry.body.data.duplicate,true);
 const duplicate=await call('/api/v1/admin/match-credit-orders',{cookie:session,body:order,key:'test-request-002'});assert.equal(duplicate.status,409);assert.equal(duplicate.body.error.code,'CREDIT_PAYMENT_ALREADY_RECORDED');
 const id=first.body.data.orderId;assert.equal((await call(`/api/v1/admin/match-credit-orders/${id}`,{cookie:nonOwner})).status,403);
 await stop();await start(true);adminLogin=await call('/api/v1/auth/demo',{body:{}});
 const persisted=await call(`/api/v1/admin/match-credit-orders/${id}`,{cookie:adminLogin.cookie});assert.equal(persisted.status,200);assert.equal(persisted.body.data.token,token);assert.equal(persisted.body.data.expiresAt,null);
 console.log('PASS: actual HTTP routes, access control, disabled-by-default, payment confirmation, test-key signature, retry, duplicate payment and SQLite restart persistence.');
 console.log('Scope: isolated local test with generated test-only signing key and fixture database; no real customer or payment used.');
} finally {await stop();rmSync(root,{recursive:true,force:true});}
