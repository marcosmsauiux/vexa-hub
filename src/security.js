import crypto from 'node:crypto';
import { one, run } from './db.js';

const COOKIE_NAME = 'zc_session';
const DEFAULT_SESSION_HOURS = 24 * 7;
const loginAttempts = new Map();

function secretBuffer(name, minBytes = 32) {
  const raw = String(process.env[name] || '').trim();
  if (!raw) throw new Error(`${name} ausente.`);
  const candidates = [];
  try { candidates.push(Buffer.from(raw, 'base64url')); } catch {}
  try { candidates.push(Buffer.from(raw, 'base64')); } catch {}
  candidates.push(Buffer.from(raw, 'utf8'));
  const value = candidates.find(b => b.length >= minBytes);
  if (!value) throw new Error(`${name} precisa ter pelo menos ${minBytes} bytes.`);
  return value;
}

function sessionSecret() { return secretBuffer('VEXA_SESSION_SECRET', 32); }
function tokenHash(token) { return crypto.createHmac('sha256', sessionSecret()).update(String(token)).digest('hex'); }
function ipHash(ip) { return crypto.createHmac('sha256', sessionSecret()).update(String(ip || '')).digest('hex'); }
function clientIp(req) { return String(req.ip || req.socket?.remoteAddress || ''); }

export function assertSecurityConfig() {
  sessionSecret();
  if (!String(process.env.VEXA_ADMIN_PASSWORD_HASH || '').startsWith('scrypt$')) throw new Error('VEXA_ADMIN_PASSWORD_HASH ausente ou inválido. Execute o configurador seguro.');
  const production = process.env.NODE_ENV === 'production';
  if (production) {
    const origin = String(process.env.PUBLIC_ORIGIN || '').trim();
    if (!/^https:\/\//i.test(origin)) throw new Error('Em produção, PUBLIC_ORIGIN precisa usar HTTPS.');
    if (String(process.env.TRUST_PROXY || '') !== '1') throw new Error('Em produção, TRUST_PROXY=1 é obrigatório atrás do proxy HTTPS.');
  }
  return true;
}

function parseScryptHash(encoded) {
  const parts = String(encoded || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [, n, r, p, salt64, hash64] = parts;
  return { N:Number(n), r:Number(r), p:Number(p), salt:Buffer.from(salt64,'base64url'), hash:Buffer.from(hash64,'base64url') };
}

export function hashPassword(password) {
  const text = String(password || '');
  if (text.length < 12) throw new Error('A senha administrativa precisa ter pelo menos 12 caracteres.');
  const N=16384,r=8,p=1,salt=crypto.randomBytes(16);
  const derived=crypto.scryptSync(text,salt,32,{N,r,p,maxmem:64*1024*1024});
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export function verifyPassword(password, encoded = process.env.VEXA_ADMIN_PASSWORD_HASH) {
  const parsed = parseScryptHash(encoded);
  if (!parsed) return false;
  let derived;
  try { derived=crypto.scryptSync(String(password||''),parsed.salt,parsed.hash.length,{N:parsed.N,r:parsed.r,p:parsed.p,maxmem:64*1024*1024}); }
  catch { return false; }
  return derived.length===parsed.hash.length && crypto.timingSafeEqual(derived,parsed.hash);
}

function cookieValue(req,name) {
  const raw=String(req.headers.cookie||'');
  for(const part of raw.split(';')){
    const i=part.indexOf('='); if(i<0)continue;
    const k=part.slice(0,i).trim(); if(k!==name)continue;
    try{return decodeURIComponent(part.slice(i+1).trim());}catch{return part.slice(i+1).trim();}
  }
  return '';
}

function cookieOptions(req,maxAgeSec) {
  const secure = process.env.NODE_ENV==='production' || req.secure || String(req.headers['x-forwarded-proto']||'').split(',')[0].trim()==='https';
  const attrs=[`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${Math.max(0,Math.floor(maxAgeSec))}`];
  if(secure)attrs.push('Secure');
  return attrs;
}

function setCookie(res,req,token,maxAgeSec){
  const attrs=cookieOptions(req,maxAgeSec); attrs[0]=`${COOKIE_NAME}=${encodeURIComponent(token)}`; res.setHeader('Set-Cookie',attrs.join('; '));
}
function clearCookie(res,req){res.setHeader('Set-Cookie',cookieOptions(req,0).join('; '));}

function cleanupAttempts(now=Date.now()){
  for(const [key,v] of loginAttempts){if(now-v.first>15*60*1000)loginAttempts.delete(key);}
}
function loginRateState(req){
  cleanupAttempts(); const key=ipHash(clientIp(req)); const state=loginAttempts.get(key)||{count:0,first:Date.now(),blockedUntil:0}; return {key,state};
}
export function canAttemptLogin(req){const {state}=loginRateState(req);return Date.now()>=Number(state.blockedUntil||0);}
function registerFailedLogin(req){
  const {key,state}=loginRateState(req); state.count+=1; if(state.count>=5)state.blockedUntil=Date.now()+15*60*1000; loginAttempts.set(key,state);
  run('INSERT INTO security_events(event_type,user_id,ip_hash,details_json) VALUES (?,?,?,?)',['login_failed','admin',key,JSON.stringify({count:state.count})]);
}
function registerSuccessfulLogin(req){const {key}=loginRateState(req);loginAttempts.delete(key);run('INSERT INTO security_events(event_type,user_id,ip_hash,details_json) VALUES (?,?,?,?)',['login_success','admin',key,'{}']);}

export function createLoginSession(req,res,password){
  if(!canAttemptLogin(req))return {ok:false,status:429,message:'Muitas tentativas de login. Aguarde 15 minutos e tente novamente.'};
  if(!verifyPassword(password)){registerFailedLogin(req);return {ok:false,status:401,message:'Senha inválida.'};}
  const token=crypto.randomBytes(32).toString('base64url');
  const csrf=crypto.randomBytes(24).toString('base64url');
  const hours=Math.max(1,Math.min(24*30,Number(process.env.SESSION_HOURS||DEFAULT_SESSION_HOURS)||DEFAULT_SESSION_HOURS));
  const expires=new Date(Date.now()+hours*3600*1000).toISOString();
  run('DELETE FROM admin_sessions WHERE expires_at < ?',[new Date().toISOString()]);
  run('INSERT INTO admin_sessions(token_hash,csrf_token,user_id,ip_hash,user_agent,expires_at) VALUES (?,?,?,?,?,?)',[tokenHash(token),csrf,'admin',ipHash(clientIp(req)),String(req.headers['user-agent']||'').slice(0,500),expires]);
  setCookie(res,req,token,hours*3600); registerSuccessfulLogin(req);
  return {ok:true,user:{id:'admin',name:'Administrador'},csrf_token:csrf,expires_at:expires};
}

export function destroyLoginSession(req,res){
  const token=cookieValue(req,COOKIE_NAME); if(token)run('DELETE FROM admin_sessions WHERE token_hash=?',[tokenHash(token)]); clearCookie(res,req);
}

export function authMiddleware(req,res,next){
  const token=cookieValue(req,COOKIE_NAME);
  if(!token)return res.status(401).json({ok:false,message:'Autenticação necessária.'});
  const session=one('SELECT * FROM admin_sessions WHERE token_hash=?',[tokenHash(token)]);
  if(!session || Date.parse(session.expires_at)<=Date.now()){
    if(session)run('DELETE FROM admin_sessions WHERE id=?',[session.id]); clearCookie(res,req); return res.status(401).json({ok:false,message:'Sessão expirada.'});
  }
  req.auth={user_id:session.user_id,csrf_token:session.csrf_token,session_id:session.id,expires_at:session.expires_at};
  if(!session.last_seen_at || Date.now()-Date.parse(session.last_seen_at)>60000)run('UPDATE admin_sessions SET last_seen_at=CURRENT_TIMESTAMP WHERE id=?',[session.id]);
  next();
}

export function csrfMiddleware(req,res,next){
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const token=String(req.headers['x-csrf-token']||'');
  const expected=String(req.auth?.csrf_token||'');
  if(!token||!expected||token.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(token),Buffer.from(expected)))return res.status(403).json({ok:false,message:'Token CSRF inválido. Atualize o VEXA e tente novamente.'});
  next();
}


export function originGuard(req,res,next){
  if(process.env.NODE_ENV!=='production'||['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const expected=String(process.env.PUBLIC_ORIGIN||'').replace(/\/$/,'');
  const origin=String(req.headers.origin||'').replace(/\/$/,'');
  if(!origin||origin!==expected){
    try{run('INSERT INTO security_events(event_type,user_id,ip_hash,details_json) VALUES (?,?,?,?)',['origin_blocked',req.auth?.user_id||null,ipHash(clientIp(req)),JSON.stringify({origin:origin||null})]);}catch{}
    return res.status(403).json({ok:false,message:'Origem da requisição não autorizada.'});
  }
  next();
}
export function authState(req){return {ok:true,user:{id:req.auth?.user_id||'admin',name:'Administrador'},csrf_token:req.auth?.csrf_token||'',expires_at:req.auth?.expires_at||''};}

export function securityHeaders(req,res,next){
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy','same-origin');
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  if(process.env.NODE_ENV==='production')res.setHeader('Strict-Transport-Security','max-age=31536000; includeSubDomains');
  next();
}
