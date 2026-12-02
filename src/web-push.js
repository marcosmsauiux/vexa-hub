import crypto from 'node:crypto';
import { all, one, run } from './db.js';
import { encryptJson, decryptJson } from './secret-store.js';

function b64url(input){return Buffer.from(input).toString('base64url');}
function b64urlJson(obj){return b64url(Buffer.from(JSON.stringify(obj),'utf8'));}
function endpointHash(endpoint){return crypto.createHash('sha256').update(String(endpoint||'')).digest('hex');}

function vapidConfig(){
  const publicKey=String(process.env.VEXA_VAPID_PUBLIC_KEY||'').trim();
  const privateB64=String(process.env.VEXA_VAPID_PRIVATE_JWK_B64||'').trim();
  const subject=String(process.env.VEXA_VAPID_SUBJECT||'').trim();
  if(!publicKey||!privateB64||!subject)throw new Error('Web Push não configurado. Execute o configurador seguro para gerar as chaves VAPID fora do código.');
  let privateJwk; try{privateJwk=JSON.parse(Buffer.from(privateB64,'base64url').toString('utf8'));}catch{throw new Error('VEXA_VAPID_PRIVATE_JWK_B64 inválida.');}
  return {publicKey,privateJwk,subject};
}

export function assertPushConfig(){const c=vapidConfig();const raw=Buffer.from(c.publicKey,'base64url');if(raw.length!==65||raw[0]!==4)throw new Error('VEXA_VAPID_PUBLIC_KEY inválida.');return true;}
export function getVapidPublicKey(){return vapidConfig().publicKey;}

function hkdfExtract(salt,ikm){return crypto.createHmac('sha256',salt).update(ikm).digest();}
function hkdfExpand(prk,info,length){
  let t=Buffer.alloc(0),out=Buffer.alloc(0),counter=1;
  while(out.length<length){t=crypto.createHmac('sha256',prk).update(Buffer.concat([t,info,Buffer.from([counter++])])).digest();out=Buffer.concat([out,t]);}
  return out.subarray(0,length);
}

function encryptPayload(subscription,payload){
  const clientPublic=Buffer.from(String(subscription?.keys?.p256dh||''),'base64url');
  const authSecret=Buffer.from(String(subscription?.keys?.auth||''),'base64url');
  if(clientPublic.length!==65||clientPublic[0]!==4||authSecret.length<16)throw new Error('Assinatura Push inválida.');
  const ecdh=crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const serverPublic=ecdh.getPublicKey(null,'uncompressed');
  const sharedSecret=ecdh.computeSecret(clientPublic);
  const prkKey=hkdfExtract(authSecret,sharedSecret);
  const keyInfo=Buffer.concat([Buffer.from('WebPush: info\0','utf8'),clientPublic,serverPublic]);
  const ikm=hkdfExpand(prkKey,keyInfo,32);
  const salt=crypto.randomBytes(16);
  const prk=hkdfExtract(salt,ikm);
  const cek=hkdfExpand(prk,Buffer.from('Content-Encoding: aes128gcm\0','utf8'),16);
  const nonce=hkdfExpand(prk,Buffer.from('Content-Encoding: nonce\0','utf8'),12);
  const plain=Buffer.concat([Buffer.from(JSON.stringify(payload),'utf8'),Buffer.from([2])]);
  const cipher=crypto.createCipheriv('aes-128-gcm',cek,nonce);
  const encrypted=Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
  const recordSize=Math.max(4096,encrypted.length+1);
  const rs=Buffer.alloc(4);rs.writeUInt32BE(recordSize,0);
  return Buffer.concat([salt,rs,Buffer.from([serverPublic.length]),serverPublic,encrypted]);
}

function vapidAuthorization(endpoint){
  const c=vapidConfig(); const aud=new URL(endpoint).origin; const now=Math.floor(Date.now()/1000);
  const header=b64urlJson({typ:'JWT',alg:'ES256'}); const body=b64urlJson({aud,exp:now+12*3600,sub:c.subject});
  const signingInput=`${header}.${body}`;
  const key=crypto.createPrivateKey({key:c.privateJwk,format:'jwk'});
  const sig=crypto.sign('sha256',Buffer.from(signingInput),{key,dsaEncoding:'ieee-p1363'});
  return `vapid t=${signingInput}.${b64url(sig)}, k=${c.publicKey}`;
}

async function sendOne(subscription,payload){
  const endpoint=String(subscription?.endpoint||''); if(!/^https:\/\//i.test(endpoint))throw new Error('Endpoint Push inválido.');
  const body=encryptPayload(subscription,payload);
  const response=await fetch(endpoint,{method:'POST',headers:{TTL:'120','Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream','Authorization':vapidAuthorization(endpoint),'Urgency':'normal'},body,signal:AbortSignal.timeout(15000)});
  if(!response.ok){const text=await response.text().catch(()=> '');const error=Object.assign(new Error(`Push respondeu ${response.status}${text?`: ${text.slice(0,180)}`:''}`),{status:response.status});throw error;}
  return true;
}

export function savePushSubscription(userId,subscription,deviceLabel=''){
  const endpoint=String(subscription?.endpoint||'').trim(); if(!endpoint||!subscription?.keys?.p256dh||!subscription?.keys?.auth)throw new Error('Assinatura Push incompleta.');
  const hash=endpointHash(endpoint); const enc=encryptJson(subscription,`push:${hash}`);
  const existing=one('SELECT id FROM push_subscriptions WHERE endpoint_hash=?',[hash]);
  if(existing)run('UPDATE push_subscriptions SET user_id=?,subscription_enc=?,device_label=?,updated_at=CURRENT_TIMESTAMP,last_error=NULL WHERE id=?',[String(userId||'admin'),enc,String(deviceLabel||'').slice(0,120),existing.id]);
  else run('INSERT INTO push_subscriptions(user_id,endpoint_hash,subscription_enc,device_label) VALUES (?,?,?,?)',[String(userId||'admin'),hash,enc,String(deviceLabel||'').slice(0,120)]);
  return {ok:true,endpoint_hash:hash};
}

export function removePushSubscription(endpoint){const hash=endpointHash(endpoint);run('DELETE FROM push_subscriptions WHERE endpoint_hash=?',[hash]);return {ok:true};}
export function pushSubscriptionCount(userId='admin'){return Number(one('SELECT COUNT(*) AS total FROM push_subscriptions WHERE user_id=?',[userId])?.total||0);}

export async function sendPushToAll(payload,userId='admin'){
  const rows=all('SELECT * FROM push_subscriptions WHERE user_id=?',[userId]); const results=[];
  for(const row of rows){
    try{
      const sub=decryptJson(row.subscription_enc,`push:${row.endpoint_hash}`); await sendOne(sub,payload);
      run('UPDATE push_subscriptions SET last_success_at=CURRENT_TIMESTAMP,last_error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?',[row.id]); results.push({id:row.id,ok:true});
    }catch(e){
      if([404,410].includes(Number(e.status)))run('DELETE FROM push_subscriptions WHERE id=?',[row.id]);
      else run('UPDATE push_subscriptions SET last_error=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[String(e.message||e).slice(0,500),row.id]);
      results.push({id:row.id,ok:false,error:String(e.message||e)});
    }
  }
  return results;
}
