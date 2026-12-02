import './runtime-env.js';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { all, one, run, getConfig, setConfig } from './db.js';
import { wpGet, wpPost, wpUpload, getWpConfigSafe, listWpConfigsSafe, hasWpConnection, wpPostType } from './wp-client.js';
import { slackAuthTest, slackHistory, slackReplies, slackUserInfo, slackListItemInfo, slackListDownloadStart, slackListDownloadGet, slackDownloadJson, getSlackConfigSafe } from './slack-client.js';
import { encryptSecret } from './secret-store.js';
import { securityHeaders, originGuard, authMiddleware, csrfMiddleware, createLoginSession, destroyLoginSession, authState } from './security.js';
import { getVapidPublicKey, savePushSubscription, removePushSubscription, pushSubscriptionCount, sendPushToAll } from './web-push.js';
import { DEMAND_STOPWORDS, decodeHtmlText, normalizeDemandText, demandTokens, tokenSimilarity } from './services/demand-text.js';
import { classifyDemandType, inferSeason, scoreScopeCandidates } from './services/demand-classifier.js';



export const app = express();
if(String(process.env.TRUST_PROXY||'')==='1')app.set('trust proxy',1);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../public');
const mediaStagingDir = path.resolve(__dirname, '../data/media-staging');
fs.mkdirSync(mediaStagingDir, { recursive: true });
const MEDIA_FIELDS = new Set(['imagem_de_capa','imagem-1','imagem-2','imagem-3']);
const MEDIA_MIMES = new Set(['image/jpeg','image/png','image/webp']);
function stagedPath(name){ const safe=path.basename(String(name||'')); return path.join(mediaStagingDir,safe); }
function removeFile(file){ try{ if(file && fs.existsSync(file)) fs.unlinkSync(file); }catch{} }
function attachmentId(v){ const n=Number.parseInt(String(v??'0'),10); return Number.isInteger(n)&&n>0?n:0; }
function mediaLabel(m){ if(!m)return 'Sem imagem'; return `#${m.id||''} ${m.filename||m.title||''}`.trim(); }

app.disable('x-powered-by');
app.use(securityHeaders);
app.use(express.json({ limit: '2mb' }));
app.use(express.static(publicDir, { extensions: ['html'], etag:true, maxAge: process.env.NODE_ENV==='production'?'1h':0 }));

app.get('/api/health', (_req, res) => res.json({ ok:true, service:'vexa-hub', version:'0.17.0', database:'sqlite/sql.js', security:'enabled', pwa:true, multi_site:true }));
app.use('/api',originGuard);
app.post('/api/auth/login',(req,res)=>{const result=createLoginSession(req,res,req.body?.password);if(!result.ok)return res.status(result.status||401).json(result);res.json(result);});
app.use('/api',authMiddleware);
app.use('/api',csrfMiddleware);
app.get('/api/auth/me',(req,res)=>res.json(authState(req)));
app.post('/api/auth/logout',(req,res)=>{destroyLoginSession(req,res);res.json({ok:true});});

app.get('/api/dashboard', (_req, res) => {
  const stats = one(`SELECT SUM(CASE WHEN status='new' THEN 1 ELSE 0 END) AS new_demands,
    SUM(CASE WHEN status IN ('confirm_scope','confirm','review','waiting_wp') THEN 1 ELSE 0 END) AS in_review, COUNT(*) AS total_demands FROM demands`) || {};
  res.json({ ...stats, companies:one('SELECT COUNT(*) AS total FROM companies WHERE active=1')?.total||0, destinations:one('SELECT COUNT(*) AS total FROM destinations WHERE active=1')?.total||0 });
});
app.get('/api/structure', (_req,res) => res.json({
  companies:all('SELECT code,name FROM companies WHERE active=1 ORDER BY name'),
  destinations:all('SELECT code,company_code,name FROM destinations WHERE active=1 ORDER BY name'),
  seasons:all('SELECT destination_code,code,name,enabled FROM seasons ORDER BY destination_code,name')
}));


function parseSlackChannels(){
  const raw=getConfig('slack_channels_json','[]');
  try{
    const arr=JSON.parse(raw);
    if(!Array.isArray(arr)) return [];
    return arr.map(x=>{
      const destinationCode=String(x?.destination_code||'').trim();
      const mode=String(x?.mode||x?.scope||(destinationCode?'destination':'mixed')).trim()==='mixed'?'mixed':'destination';
      return {id:String(x?.id||'').trim(),name:String(x?.name||'').trim(),mode,destination_code:mode==='mixed'?'':destinationCode};
    }).filter(x=>x.id&&(x.mode==='mixed'||x.destination_code));
  }catch{return [];}
}
function slackSettingsSafe(){return {...getSlackConfigSafe(),channels:parseSlackChannels(),last_sync_at:getConfig('slack_last_sync_at','')};}
app.get('/api/config/slack',(_req,res)=>res.json(slackSettingsSafe()));
app.post('/api/config/slack',(req,res)=>{
  const token=String(req.body?.bot_token||'').trim();
  const targetUserId=String(req.body?.target_user_id||'').trim();
  const lookback=Math.min(30,Math.max(1,Number(req.body?.lookback_days||7)||7));
  const channels=Array.isArray(req.body?.channels)?req.body.channels:[];
  const clean=channels.map(x=>{
    const mode=String(x?.mode||x?.scope||'destination').trim()==='mixed'?'mixed':'destination';
    return {id:String(x?.id||'').trim(),name:String(x?.name||'').trim(),mode,destination_code:mode==='mixed'?'':String(x?.destination_code||'').trim()};
  }).filter(x=>x.id&&(x.mode==='mixed'||x.destination_code));
  if(token) setConfig('slack_bot_token_enc',encryptSecret(token,'slack:bot_token'));
  if(!getConfig('slack_bot_token_enc','')) return res.status(400).json({ok:false,message:'Informe o Bot Token do Slack.'});
  if(!/^[UW][A-Z0-9]+$/i.test(targetUserId)) return res.status(400).json({ok:false,message:'Informe o ID do usuário do Slack que deve ser mencionado, por exemplo U012ABCDEF.'});
  const validDest=new Set(all('SELECT code FROM destinations WHERE active=1').map(x=>String(x.code)));
  for(const c of clean){
    if(!/^[CDG][A-Z0-9]+$/i.test(c.id)) return res.status(400).json({ok:false,message:`ID de canal inválido: ${c.id}`});
    if(c.mode!=='mixed'&&!validDest.has(c.destination_code)) return res.status(400).json({ok:false,message:`Operação inválida para o canal ${c.id}.`});
  }
  setConfig('slack_target_user_id',targetUserId);
  setConfig('slack_lookback_days',String(lookback));
  setConfig('slack_channels_json',JSON.stringify(clean));
  res.json({ok:true,...slackSettingsSafe()});
});
app.get('/api/slack/health',async(_req,res,next)=>{try{const auth=await slackAuthTest();res.json({ok:true,team:auth.team,user:auth.user,team_id:auth.team_id,user_id:auth.user_id,...slackSettingsSafe()});}catch(e){next(e);}});

/**
 * Nome que representa o destinatario das mencoes no Slack.
 *
 * Vem da configuracao em vez de estar escrito no codigo, para a aplicacao nao
 * carregar o nome de uma pessoa especifica.
 */
function operatorMention(){ return String(getConfig('slack_target_display_name','operador')||'operador'); }

/** Remove a mencao ao operador do inicio da linha, com a pontuacao que a segue. */
function stripOperatorMention(line){
  const mention='@'+operatorMention();
  let t=String(line||'').trim();
  if(t.toLowerCase().startsWith(mention.toLowerCase())) t=t.slice(mention.length);
  while(t.length && (',:- '+String.fromCharCode(9)).includes(t[0])) t=t.slice(1);
  return t.trim();
}
function slackPlainText(value,targetUserId=''){
  return decodeHtmlText(String(value||''))
    .replace(new RegExp(`<@${String(targetUserId).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}>`,'g'),'@'+operatorMention())
    .replace(/<#[A-Z0-9]+\|([^>]+)>/gi,'#$1')
    .replace(/<([^>|]+)\|([^>]+)>/g,'$2')
    .replace(/<([^>]+)>/g,'$1')
    .trim();
}
function slackDemandTitle(text){
  const lines=slackPlainText(text,getConfig('slack_target_user_id','')).split(/\r?\n/).map(x=>stripOperatorMention(x)).filter(Boolean);
  return String(lines[0]||'Demanda do Slack').slice(0,160);
}
async function slackDisplayName(userId){
  if(!userId) return 'Slack';
  const cached=one('SELECT display_name,real_name FROM slack_user_cache WHERE user_id=?',[userId]);
  if(cached) return cached.display_name||cached.real_name||userId;
  try{
    const info=await slackUserInfo(userId); const u=info.user||{};
    const display=String(u.profile?.display_name||u.profile?.real_name||u.real_name||u.name||userId);
    run(`INSERT INTO slack_user_cache(user_id,display_name,real_name,updated_at) VALUES (?,?,?,CURRENT_TIMESTAMP)
         ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,real_name=excluded.real_name,updated_at=CURRENT_TIMESTAMP`,[userId,display,String(u.profile?.real_name||u.real_name||'')]);
    return display;
  }catch{return userId;}
}
async function slackTextWithNames(value,targetUserId=''){
  let plain=slackPlainText(value,targetUserId);
  const matches=[...plain.matchAll(/@?([UW][A-Z0-9]{8,})\b/g)];
  if(!matches.length)return plain;
  const ids=[...new Set(matches.map(m=>String(m[1]||'').trim()).filter(Boolean))];
  const names=new Map();
  for(const id of ids){
    if(targetUserId&&id===String(targetUserId))names.set(id,operatorMention());
    else names.set(id,await slackDisplayName(id));
  }
  return plain.replace(/@?([UW][A-Z0-9]{8,})\b/g,(full,id)=>{
    const name=names.get(String(id))||String(id);
    return full.startsWith('@')?`@${name}`:name;
  });
}
async function collectSlackRoots(channel,oldest){
  const messages=[]; let cursor=''; let pages=0;
  do{
    const page=await slackHistory(channel,{oldest,limit:100,cursor});
    messages.push(...(page.messages||[])); cursor=String(page.response_metadata?.next_cursor||''); pages++;
  }while(cursor && pages<5);
  const roots=new Map();
  for(const msg of messages){
    const rootTs=String(msg.thread_ts||msg.ts||''); if(!rootTs) continue;
    const prev=roots.get(rootTs);
    if(!prev || String(msg.ts)===rootTs) roots.set(rootTs,msg);
  }
  return roots;
}
async function fetchSlackThread(channelId,rootTs,rootHint=null){
  try{
    const data=await slackReplies(channelId,rootTs,{limit:100});
    const arr=(data.messages||[]).filter(m=>m?.ts).sort((a,b)=>Number(a.ts)-Number(b.ts));
    if(arr.length) return arr;
  }catch(e){
    if(e.status===429) throw e;
  }
  return rootHint?[rootHint]:[];
}
function slackMessageValid(msg){ return !msg?.subtype || ['thread_broadcast'].includes(String(msg.subtype)); }
function slackMessageMentions(msg,mention){ return slackMessageValid(msg)&&String(msg?.text||'').includes(mention); }
/**
 * Ranqueia os destinos possíveis para uma demanda.
 *
 * Esta função só busca os dados: a memória de operação, a memória de tour e
 * os destinos ativos. A decisão de pontuação vive em services/demand-classifier,
 * que é puro e testável, e pode ser trocado por outra implementação sem
 * mexer em quem chama.
 */
function scopeCandidatesForText(text,companyCode=''){
  const scopeMemory=all('SELECT destination_code,alias_text,normalized_text,confirmations FROM scope_match_memory ORDER BY confirmations DESC,last_confirmed_at DESC LIMIT 500');
  const tourMemory=all('SELECT destination_code,alias_text,normalized_text,confirmations FROM tour_match_memory WHERE destination_code IS NOT NULL ORDER BY confirmations DESC,last_confirmed_at DESC LIMIT 800');
  const destinations=companyCode
    ?all('SELECT d.code,d.name,d.company_code,d.match_terms,d.weak_match_terms,c.name AS company_name FROM destinations d JOIN companies c ON c.code=d.company_code WHERE d.active=1 AND d.company_code=?',[companyCode])
    :all('SELECT d.code,d.name,d.company_code,d.match_terms,d.weak_match_terms,c.name AS company_name FROM destinations d JOIN companies c ON c.code=d.company_code WHERE d.active=1');
  return scoreScopeCandidates({text,destinations,scopeMemory,tourMemory});
}
function learnDemandScope(demand,destinationCode){
  const dest=one('SELECT d.code,d.company_code FROM destinations d WHERE d.code=? AND d.active=1',[destinationCode]); if(!dest)return null;
  const normalized=demandMemoryNormalized(demand); if(!normalized)return null;
  const alias=demandAliasText(demand);
  run(`INSERT INTO scope_match_memory(destination_code,company_code,alias_text,normalized_text,confirmations,created_at,last_confirmed_at) VALUES (?,?,?,?,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
       ON CONFLICT(destination_code,normalized_text) DO UPDATE SET company_code=excluded.company_code,alias_text=excluded.alias_text,confirmations=scope_match_memory.confirmations+1,last_confirmed_at=CURRENT_TIMESTAMP`,[dest.code,dest.company_code,alias,normalized]);
  return {destination_code:dest.code,company_code:dest.company_code,alias};
}
function unlearnDemandScope(demand,destinationCode){
  const normalized=demandMemoryNormalized(demand); if(!normalized||!destinationCode)return;
  const row=one('SELECT id,confirmations FROM scope_match_memory WHERE destination_code=? AND normalized_text=?',[destinationCode,normalized]); if(!row)return;
  if(Number(row.confirmations||1)>1)run('UPDATE scope_match_memory SET confirmations=confirmations-1,last_confirmed_at=CURRENT_TIMESTAMP WHERE id=?',[row.id]);
  else run('DELETE FROM scope_match_memory WHERE id=?',[row.id]);
}
async function composeSlackThreadBody(messages,targetUserId){
  if(!messages.length)return '';
  const parts=[];
  for(let i=0;i<messages.length;i++){
    const m=messages[i]; if(!slackMessageValid(m))continue;
    const name=await slackDisplayName(String(m.user||'')); const plain=await slackTextWithNames(m.text,targetUserId); if(!plain)continue;
    parts.push(i===0?`Mensagem original · ${name}:\n${plain}`:`Comentário · ${name}:\n${plain}`);
  }
  return parts.join('\n\n');
}
async function saveSlackThreadMessages(demandId,channelId,rootTs,messages,mention){
  for(let i=0;i<messages.length;i++){
    const m=messages[i]; if(!slackMessageValid(m))continue;
    const requester=String(m._requester||'').trim()||await slackDisplayName(String(m.user||'')); const plain=await slackTextWithNames(m.text,getConfig('slack_target_user_id',''));
    run(`INSERT INTO slack_demand_message_links(demand_id,channel_id,root_ts,message_ts,user_id,requester,text,is_root,mentioned_target)
         VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(demand_id,channel_id,message_ts) DO UPDATE SET requester=excluded.requester,text=excluded.text,mentioned_target=excluded.mentioned_target`,
        [demandId,channelId,rootTs,String(m.ts),String(m.user||''),requester,plain,String(m.ts)===String(rootTs)?1:0,String(m.text||'').includes(mention)?1:0]);
  }
}

function richTextPlain(node){
  if(node===null||node===undefined)return '';
  if(typeof node==='string')return node;
  if(Array.isArray(node))return node.map(richTextPlain).filter(Boolean).join('\n');
  if(typeof node!=='object')return String(node);
  if(typeof node.text==='string')return node.text;
  if(typeof node.url==='string'&&node.type==='link')return node.url;
  if(Array.isArray(node.elements))return node.elements.map(richTextPlain).filter(Boolean).join(node.type==='rich_text_section'?'':'\n');
  return '';
}
function extractSlackListRefs(messages){
  const refs=[]; const seen=new Set();
  const add=(listId,recordId)=>{
    const l=String(listId||'').trim(),r=String(recordId||'').trim();
    if(!/^F[A-Z0-9]+$/i.test(l)||!/^Rec[A-Z0-9]+$/i.test(r))return;
    const key=`${l}:${r}`; if(seen.has(key))return; seen.add(key); refs.push({list_id:l,record_id:r});
  };
  const walk=node=>{
    if(!node)return;
    if(Array.isArray(node)){for(const x of node)walk(x);return;}
    if(typeof node!=='object')return;
    if(node.list_record&&typeof node.list_record==='object') add(node.list_record.list_id,node.list_record.row_id||node.list_record.record_id||node.list_record.id);
    if(node.list_id&&(node.record_id||node.row_id)) add(node.list_id,node.record_id||node.row_id);
    for(const value of Object.values(node)) walk(value);
  };
  walk(messages||[]);
  const blob=JSON.stringify(messages||[]);
  const urlRe=/\/lists\/(?:[A-Z0-9]+\/)?(F[A-Z0-9]+)[^"'<>\s]*?(?:record_id|record|row_id)=(Rec[A-Z0-9]+)/gi;
  let m; while((m=urlRe.exec(blob)))add(m[1],m[2]);
  const jsonRe=/"list_id"\s*:\s*"(F[A-Z0-9]+)"[\s\S]{0,800}?"(?:record_id|row_id)"\s*:\s*"(Rec[A-Z0-9]+)"/gi;
  while((m=jsonRe.exec(blob)))add(m[1],m[2]);
  return refs;
}
function listFieldValue(field,schema){
  if(!field)return '';
  if(typeof field.text==='string'&&field.text.trim())return field.text.trim();
  const choiceMap=new Map((schema?.options?.choices||[]).map(x=>[String(x.value),String(x.label||x.value)]));
  if(Array.isArray(field.select)&&field.select.length)return field.select.map(v=>choiceMap.get(String(v))||String(v)).join(', ');
  if(Array.isArray(field.date)&&field.date.length)return field.date.join(', ');
  if(Array.isArray(field.user)&&field.user.length)return field.user.join(', ');
  if(Array.isArray(field.channel)&&field.channel.length)return field.channel.join(', ');
  if(Array.isArray(field.email)&&field.email.length)return field.email.join(', ');
  if(Array.isArray(field.phone)&&field.phone.length)return field.phone.join(', ');
  if(Array.isArray(field.number)&&field.number.length)return field.number.join(', ');
  if(Array.isArray(field.checkbox)&&field.checkbox.length)return field.checkbox[0]?'Sim':'Não';
  if(Array.isArray(field.rich_text)&&field.rich_text.length)return richTextPlain(field.rich_text).trim();
  if(Array.isArray(field.link)&&field.link.length)return field.link.map(x=>x.displayName||x.originalUrl||'').filter(Boolean).join(', ');
  if(field.value!==undefined&&field.value!==null)return String(field.value);
  return '';
}
/**
 * Casa um termo como palavra inteira em texto ja normalizado.
 *
 * Normalizado quer dizer minusculo, alfanumerico e separado por espaco unico,
 * entao envolver as pontas em espaco compara termo inteiro sem regex.
 */
/**
 * Devolve a temporada quando o destino opera uma so.
 *
 * Alguns destinos funcionam o ano inteiro e tem uma unica temporada cadastrada;
 * nesse caso nao faz sentido inferir do texto. Antes era um destino cravado no
 * codigo; agora sai do cadastro.
 */
function singleSeasonFor(destinationCode){
  if(!destinationCode) return '';
  const rows=all('SELECT code FROM seasons WHERE destination_code=? AND enabled=1',[destinationCode]);
  return rows.length===1 ? String(rows[0].code||'') : '';
}
function containsWholeTerm(text,term){ return term ? (' ' + text + ' ').includes(' ' + term + ' ') : false; }
function normalizeFieldName(v){return normalizeDemandText(String(v||'')).replace(/\s+/g,' ').trim();}
function messageRefFromSlackUrl(value){
  const raw=String(value||'').trim(); if(!raw)return null;
  try{
    const u=new URL(raw);
    const m=u.pathname.match(/\/archives\/([CDG][A-Z0-9]+)\/p(\d{10,})/i); if(!m)return null;
    const digits=m[2]; const ts=digits.length>10?`${digits.slice(0,-6)}.${digits.slice(-6)}`:digits;
    const threadRaw=String(u.searchParams.get('thread_ts')||u.searchParams.get('thread')||'').trim();
    return {channel_id:m[1],ts,thread_ts:threadRaw||ts,source:'url'};
  }catch{return null;}
}
function extractSlackMessageRefs(node){
  const out=[],seen=new Set(),visited=new Set();
  const add=(channelId,ts,threadTs='',source='object')=>{
    const c=String(channelId||'').trim(),t=String(ts||'').trim(),rt=String(threadTs||t).trim();
    if(!/^[CDG][A-Z0-9]+$/i.test(c)||!/^\d+(?:\.\d+)?$/.test(rt||t))return;
    const key=`${c}:${rt||t}`; if(seen.has(key))return; seen.add(key); out.push({channel_id:c,ts:t||rt,thread_ts:rt||t,source});
  };
  const walk=(value,path='',depth=0)=>{
    if(depth>12||value===null||value===undefined)return;
    if(typeof value==='string'){
      const ref=messageRefFromSlackUrl(value); if(ref)add(ref.channel_id,ref.ts,ref.thread_ts,`${path||'url'}`);
      return;
    }
    if(typeof value!=='object'||visited.has(value))return; visited.add(value);
    if(Array.isArray(value)){value.forEach((x,i)=>walk(x,`${path}[${i}]`,depth+1));return;}
    const channelId=String(value.channel_id||value.channel||'').trim();
    const ts=String(value.ts||value.message_ts||value.timestamp||'').trim();
    const threadTs=String(value.thread_ts||value.root_ts||value.parent_ts||'').trim();
    if(channelId&&(ts||threadTs))add(channelId,ts||threadTs,threadTs||ts,path||'object');
    for(const [k,v] of Object.entries(value)) walk(v,path?`${path}.${k}`:k,depth+1);
  };
  walk(node);
  return out;
}
function listContextFromInfo(info,ref){
  const schema=info?.list?.list_metadata?.schema||[];
  const byId=new Map(schema.map(x=>[String(x.id),x]));
  const byKey=new Map(schema.map(x=>[String(x.key),x]));
  const record=info?.record||info?.item||{}; const fields={},userFields={};
  for(const f of (record.fields||[])){
    const sc=byId.get(String(f.column_id||''))||byKey.get(String(f.key||''))||{};
    const name=String(sc.name||sc.key||f.key||f.column_id||'Campo');
    fields[name]=listFieldValue(f,sc);
    if(Array.isArray(f.user)&&f.user.length) userFields[name]=f.user.map(String).filter(Boolean);
  }
  const primary= schema.find(x=>x.is_primary_column);
  const primaryName=primary?String(primary.name||primary.key):'';
  const primaryTitle=primaryName&&fields[primaryName]?fields[primaryName]:'';
  const messageRefs=extractSlackMessageRefs(info);
  return {list_id:ref.list_id,record_id:ref.record_id,list_title:String(info?.list?.title||info?.list?.name||''),primary_title:primaryTitle,fields,user_fields:userFields,display_fields:{...fields},message_refs:messageRefs,raw:{list_id:ref.list_id,record_id:ref.record_id,fields:{...fields},_message_refs:messageRefs}};
}
async function resolveListUserFields(context){
  if(!context)return context;
  const display={...(context.fields||{})};
  for(const [fieldName,ids] of Object.entries(context.user_fields||{})){
    const names=[];
    for(const id of ids){const name=await slackDisplayName(String(id||''));if(name&&!names.includes(name))names.push(name);}
    if(names.length)display[fieldName]=names.join(', ');
  }
  context.display_fields=display;
  context.raw={list_id:context.list_id,record_id:context.record_id,fields:display,_message_refs:Array.isArray(context.message_refs)?context.message_refs:[]};
  return context;
}
async function slackListContext(messages,warnings){
  const refs=extractSlackListRefs(messages); if(!refs.length)return null;
  const ref=refs[0];
  try{return resolveListUserFields(listContextFromInfo(await slackListItemInfo(ref.list_id,ref.record_id),ref));}catch(e){
    const code=e.slack_error||e.details?.error||'';
    if(code==='missing_scope') warnings.push('A demanda veio de uma Slack List, mas o app ainda não tem a permissão lists:read. O VEXA usou a mensagem/thread como fallback.');
    else warnings.push(`Não foi possível ler os campos estruturados da Slack List: ${e.message}`);
    return {list_id:ref.list_id,record_id:ref.record_id,list_title:'',primary_title:'',fields:{},raw:null,unavailable:true};
  }
}
function listUsersByField(context,names){
  if(!context?.fields)return [];
  const wanted=new Set(names.map(normalizeFieldName)); const out=[];
  for(const [k,v] of Object.entries(context.fields)){
    if(!wanted.has(normalizeFieldName(k)))continue;
    for(const id of String(v||'').split(/[,;|\n\s]+/).map(x=>x.trim()).filter(x=>/^[UW][A-Z0-9]+$/i.test(x))){if(!out.includes(id))out.push(id);}
  }
  return out;
}
function listAssignsUser(context,userId){return listUsersByField(context,['Responsável','Responsavel','Assignee','Owner']).includes(String(userId||''));}
async function requesterFromList(context,fallbackUserId){
  const users=listUsersByField(context,['Solicitante','Requester','Requested by']);
  if(!users.length)return slackDisplayName(String(fallbackUserId||''));
  const names=[]; for(const id of users.slice(0,5))names.push(await slackDisplayName(id)); return names.join(', ');
}
/**
 * Le o campo "Empresa" da Slack List e devolve os codigos de operadora que ele
 * cita, comparando com os termos de reconhecimento gravados no banco.
 */
function listCompanies(context){
  if(!context?.fields)return [];
  const entry=Object.entries(context.fields).find(([k])=>normalizeFieldName(k)==='empresa');
  if(!entry||!entry[1])return [];
  const parts=String(entry[1]).split(/[,;|\n]+/).map(x=>normalizeFieldName(x)).filter(Boolean);
  const companies=all('SELECT code,match_terms FROM companies WHERE active=1');
  const out=[];
  for(const part of parts){
    for(const company of companies){
      if(out.includes(company.code))continue;
      const terms=String(company.match_terms||'').split(/[,;|]+/).map(t=>normalizeFieldName(t)).filter(Boolean);
      if(terms.some(t=>containsWholeTerm(part,t)))out.push(company.code);
    }
  }
  return out;
}
/**
 * Resolve o destino de uma demanda dentro de uma operadora.
 *
 * Se a operadora tem um destino unico, e ele. Com varios, desempata pelos
 * termos de reconhecimento gravados no banco, tentando primeiro os
 * inequivocos e so depois os ambiguos.
 */
function destinationForCompany(companyCode,text){
  const rows=all('SELECT code,match_terms,weak_match_terms FROM destinations WHERE active=1 AND company_code=?',[companyCode]);
  if(!rows.length)return null;
  if(rows.length===1)return rows[0].code;
  const q=normalizeDemandText(text);
  for(const field of ['match_terms','weak_match_terms']){
    for(const row of rows){
      const terms=String(row[field]||'').split(/[,;|]+/).map(t=>normalizeDemandText(t)).filter(Boolean);
      if(terms.some(t=>containsWholeTerm(q,t)))return row.code;
    }
  }
  return null;
}
function enrichSlackBody(body,context){
  const fields=context?.display_fields||context?.fields||{};
  if(!Object.keys(fields).length)return body;
  const lines=Object.entries(fields).filter(([,v])=>String(v||'').trim()).map(([k,v])=>`${k}: ${v}`);
  if(!lines.length)return body;
  return `Dados estruturados da lista ${context.list_title||'Slack'}:\n${lines.join('\n')}\n\n${body}`;
}
function listFieldByName(context,name){
  if(!context?.fields)return '';
  const n=normalizeFieldName(name); const row=Object.entries(context.fields).find(([k])=>normalizeFieldName(k)===n); return row?String(row[1]||''):'';
}

async function fetchListConversationFromMessageRefs(context,warnings){
  const refs=Array.isArray(context?.message_refs)?context.message_refs:[]; if(!refs.length)return {messages:[],debug:{message_refs:0,checked:0,candidates:[]}};
  const candidates=[]; let checked=0;
  for(const ref of refs.slice(0,12)){
    const channelId=String(ref.channel_id||''),rootTs=String(ref.thread_ts||ref.ts||''); if(!channelId||!rootTs)continue;
    checked++;
    try{
      const data=await slackReplies(channelId,rootTs,{limit:100});
      const arr=(data.messages||[]).filter(m=>m?.ts).sort((a,b)=>Number(a.ts)-Number(b.ts));
      candidates.push({channel_id:channelId,root_ts:rootTs,count:arr.length,messages:arr,source:ref.source||''});
    }catch(e){
      if(e.status===429)throw e;
      const msg=`Não foi possível ler uma conversa referenciada pelo item da Slack List (${channelId}/${rootTs}): ${e.message}`;
      if(!warnings.includes(msg))warnings.push(msg);
    }
  }
  candidates.sort((a,b)=>b.count-a.count);
  const best=candidates.find(x=>x.count>1)||candidates[0];
  return {messages:best?.count>1?best.messages:[],debug:{message_refs:refs.length,checked,candidates:candidates.slice(0,8).map(x=>({channel_id:x.channel_id,root_ts:x.root_ts,count:x.count,source:x.source}))}};
}
function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
function normalizeRecordAlias(v){return String(v||'').trim().toLowerCase();}
function recordAliasesFromObject(node){
  if(!node||typeof node!=='object'||Array.isArray(node))return [];
  const out=[]; const add=v=>{const s=String(v||'').trim();if(s&&!out.includes(s))out.push(s);};
  const addFromIdentityObject=obj=>{
    if(!obj||typeof obj!=='object'||Array.isArray(obj))return;
    for(const kk of ['id','record_id','row_id','item_id','list_item_id','parent_record_id','parent_item_id']){
      const vv=obj?.[kk];
      if((typeof vv==='string'||typeof vv==='number')&&String(vv).trim())add(vv);
    }
  };
  for(const [k,v] of Object.entries(node)){
    const key=String(k||'').toLowerCase();
    // Alguns exports hierárquicos usam o próprio Rec... como chave do objeto.
    if(/^rec[a-z0-9_-]+$/i.test(String(k||'').trim()))add(k);
    if(['record_id','row_id','item_id','list_item_id','parent_record_id','parent_item_id','recordid','rowid','itemid'].includes(key)){
      if(typeof v==='string'||typeof v==='number')add(v);
      else addFromIdentityObject(v);
    }
    if(key==='id'&&(typeof v==='string'||typeof v==='number')){
      const sv=String(v||'').trim(); if(/^rec[a-z0-9_-]+$/i.test(sv))add(sv);
    }
    // O export pode vir como { record:{id:'Rec...'}, thread:{...} }.
    // Nesse caso o alias precisa ser elevado ao nó pai para também alcançar o irmão `thread`.
    if(['record','row','item','list_record','list_item','parent_record','parent_item'].includes(key))addFromIdentityObject(v);
    if(typeof v==='string'&&/^rec[a-z0-9_-]+$/i.test(v.trim()))add(v);
  }
  return out;
}
function objectRecordId(node){return recordAliasesFromObject(node)[0]||'';}
function exportedMessageText(node){
  if(!node||typeof node!=='object')return '';
  if(typeof node.text==='string'&&node.text.trim())return node.text.trim();
  for(const k of ['message','body','content','plain_text','formatted_text']){
    const v=node[k];
    if(typeof v==='string'&&v.trim())return v.trim();
    if(v&&typeof v==='object'){const t=richTextPlain(v).trim();if(t)return t;}
  }
  if(node.blocks){const t=richTextPlain(node.blocks).trim();if(t)return t;}
  if(node.rich_text){const t=richTextPlain(node.rich_text).trim();if(t)return t;}
  return '';
}
function exportedMessageUser(node){
  for(const k of ['user','user_id','author_id','sender_id','created_by','updated_by','creator_id']){
    const raw=node?.[k];
    if(raw&&typeof raw==='object'){
      for(const kk of ['id','user_id']){const v=String(raw?.[kk]||'');if(/^[UW][A-Z0-9]+$/i.test(v))return v;}
    }
    const v=String(raw||''); if(/^[UW][A-Z0-9]+$/i.test(v))return v;
  }
  for(const k of ['author','sender','creator']){
    const raw=node?.[k]; if(raw&&typeof raw==='object')for(const kk of ['id','user_id']){const v=String(raw?.[kk]||'');if(/^[UW][A-Z0-9]+$/i.test(v))return v;}
  }
  return '';
}
function exportedMessageRequester(node){
  for(const raw of [node?.user,node?.author,node?.sender,node?.creator]){
    if(!raw||typeof raw!=='object')continue;
    const name=String(raw.display_name||raw.real_name||raw.name||raw.username||'').trim(); if(name)return name;
  }
  return String(node?.user_name||node?.author_name||node?.sender_name||node?.creator_name||'').trim();
}
function exportedMessageTs(node,index=0){
  for(const k of ['ts','message_ts','timestamp','created_timestamp','date_created','created_at','time_created','updated_at']){
    const raw=node?.[k]; if(raw===undefined||raw===null||raw==='')continue;
    if(typeof raw==='number')return String(raw>1e12?raw/1000:raw);
    const v=String(raw); if(/^\d+(?:\.\d+)?$/.test(v))return v;
    const parsed=Date.parse(v); if(Number.isFinite(parsed))return String(parsed/1000);
  }
  return String(1+index/1000);
}
function isConversationPath(path=''){return /(^|\.|\[|_)(thread|conversation|comment|comments|reply|replies|message|messages|discussion|responses?)(\.|\[|_|$)/i.test(String(path||''));}
function looksLikeExportedMessage(node,path=''){
  if(!node||typeof node!=='object'||Array.isArray(node))return false;
  const text=exportedMessageText(node); if(!text)return false;
  if(isConversationPath(path))return true;
  if(exportedMessageUser(node))return true;
  return ['ts','message_ts','timestamp','created_at','date_created'].some(k=>node[k]!==undefined);
}
function collectExportedThreadMessages(recordNode){
  if(!recordNode||typeof recordNode!=='object')return [];
  const candidates=[]; const seenNodes=new Set();
  const contentKeys=new Set(['text','message','body','content','plain_text','formatted_text','blocks','rich_text','elements','attachments']);
  const visit=(node,path='',insideConversation=false)=>{
    if(!node||typeof node!=='object'||seenNodes.has(node))return;
    seenNodes.add(node);
    if(Array.isArray(node)){node.forEach((x,i)=>visit(x,`${path}[${i}]`,insideConversation||isConversationPath(path)));return;}
    const nowConversation=insideConversation||isConversationPath(path);
    const isMessage=looksLikeExportedMessage(node,path)&&(nowConversation||exportedMessageUser(node));
    if(isMessage)candidates.push({node,text:exportedMessageText(node),user:exportedMessageUser(node),path});
    for(const [k,v] of Object.entries(node)){
      // Quando o objeto atual já é uma mensagem completa, não reinterpretamos
      // seus blocos internos de texto como novas mensagens. Ainda percorremos
      // replies/comments/thread, pois podem conter mensagens filhas legítimas.
      if(isMessage&&contentKeys.has(String(k).toLowerCase()))continue;
      visit(v,path?`${path}.${k}`:k,nowConversation||isConversationPath(k));
    }
  };
  for(const k of ['thread','threads','conversation','conversations','comments','replies','messages','message_thread','conversation_thread','discussion','responses']){
    if(recordNode[k])visit(recordNode[k],k,true);
  }
  if(!candidates.length){
    for(const [k,v] of Object.entries(recordNode))if(isConversationPath(k))visit(v,k,true);
  }
  const out=[],seen=new Set();
  for(let i=0;i<candidates.length;i++){
    const c=candidates[i],n=c.node;
    const ts=exportedMessageTs(n,i),key=`${c.user}|${ts}|${c.text}`;
    if(seen.has(key))continue; seen.add(key);
    out.push({ts,user:c.user,text:c.text,_requester:exportedMessageRequester(n),_list_export:true});
  }
  return out.sort((a,b)=>Number(a.ts)-Number(b.ts));
}
function normalizeConversationText(value){
  return normalizeDemandText(slackPlainText(value,'')).replace(/\s+/g,' ').trim();
}
function cleanSlackConversationMessages(messages){
  const rows=(messages||[]).filter(m=>m&&String(m.text||'').trim()).map((m,i)=>({m,i,norm:normalizeConversationText(m.text),identified:Boolean(String(m.user||'').trim()||String(m._requester||'').trim())}));
  const exact=new Map();
  for(const row of rows){
    if(!row.norm)continue;
    const prev=exact.get(row.norm);
    if(!prev||(!prev.identified&&row.identified))exact.set(row.norm,row);
  }
  let kept=[...exact.values()];
  const identified=kept.filter(x=>x.identified&&x.norm.length>=5);
  kept=kept.filter(row=>{
    if(row.identified||row.norm.length<5)return true;
    return !identified.some(good=>good.norm===row.norm||good.norm.includes(row.norm)||row.norm.includes(good.norm));
  });
  return kept.sort((a,b)=>Number(a.m.ts||0)-Number(b.m.ts||0)||a.i-b.i).map(x=>x.m);
}

function exportNodeTitle(node){
  if(!node||typeof node!=='object'||Array.isArray(node))return '';
  for(const k of ['primary_title','title','name','label']){const v=node[k];if(typeof v==='string'&&v.trim())return v.trim();}
  for(const k of ['record','row','item','list_record','list_item']){
    const child=node[k];
    if(child&&typeof child==='object'&&!Array.isArray(child)){
      for(const kk of ['primary_title','title','name','label']){const v=child[kk];if(typeof v==='string'&&v.trim())return v.trim();}
      const childFields=child.fields||child.cells||child.values;
      if(Array.isArray(childFields)){
        for(const f of childFields){const t=exportedMessageText(f);if(t&&t.length<220)return t;}
      }else if(childFields&&typeof childFields==='object'){
        for(const v of Object.values(childFields)){if(typeof v==='string'&&v.trim()&&v.trim().length<220)return v.trim();}
      }
    }
  }
  const fields=node.fields||node.cells||node.values;
  if(Array.isArray(fields)){
    for(const f of fields){const t=exportedMessageText(f);if(t&&t.length<220)return t;}
  }else if(fields&&typeof fields==='object'){
    for(const v of Object.values(fields)){if(typeof v==='string'&&v.trim()&&v.trim().length<220)return v.trim();}
  }
  return '';
}
function summarizeListExportShape(payload){
  const rootKeys=payload&&typeof payload==='object'&&!Array.isArray(payload)?Object.keys(payload).slice(0,30):[];
  const conversationPaths=[]; const recKeys=[]; const seen=new Set();
  const walk=(node,path='',depth=0)=>{
    if(depth>8||!node||typeof node!=='object'||seen.has(node))return;
    seen.add(node);
    if(Array.isArray(node)){node.slice(0,50).forEach((x,i)=>walk(x,`${path}[${i}]`,depth+1));return;}
    for(const [k,v] of Object.entries(node)){
      const next=path?`${path}.${k}`:k;
      if(/^rec[a-z0-9_-]+$/i.test(String(k))&&recKeys.length<20)recKeys.push(String(k));
      if(isConversationPath(k)&&conversationPaths.length<30){
        const kind=Array.isArray(v)?`array(${v.length})`:v&&typeof v==='object'?'object':typeof v;
        conversationPaths.push(`${next}:${kind}`);
      }
      walk(v,next,depth+1);
    }
  };
  walk(payload);
  return {root_keys:rootKeys,conversation_paths:[...new Set(conversationPaths)],record_keys:[...new Set(recKeys)]};
}
function indexListExportThreads(payload){
  const byId=new Map(),entries=[],seen=new Set();
  const add=(aliases,msgs,title='')=>{
    if(!msgs?.length)return;
    const cleanAliases=[...new Set((aliases||[]).map(String).map(x=>x.trim()).filter(Boolean))];
    const sig=msgs.map(x=>`${x.user}|${x.ts}|${x.text}`).join('||');
    let entry=entries.find(x=>x.sig===sig);
    if(!entry){entry={aliases:new Set(),messages:msgs,title:String(title||''),sig};entries.push(entry);}
    for(const alias of cleanAliases){entry.aliases.add(alias);byId.set(normalizeRecordAlias(alias),msgs);}
  };
  const walk=(node,ancestorAliases=[],ancestorTitle='')=>{
    if(!node||typeof node!=='object'||seen.has(node))return;
    seen.add(node);
    if(Array.isArray(node)){node.forEach(x=>walk(x,ancestorAliases,ancestorTitle));return;}
    const local=recordAliasesFromObject(node),aliases=[...new Set([...ancestorAliases,...local])];
    const title=exportNodeTitle(node)||ancestorTitle;
    const msgs=collectExportedThreadMessages(node);
    if(msgs.length)add(aliases,msgs,title);
    for(const value of Object.values(node))walk(value,aliases,title);
  };
  walk(payload,[], '');
  return {byId,entries,debug:summarizeListExportShape(payload)};
}
function matchListConversation(index,recordId,primaryTitle=''){
  if(!index)return [];
  const exact=index.byId?.get(normalizeRecordAlias(recordId)); if(exact?.length)return exact;
  const wanted=normalizeDemandText(primaryTitle||'');
  if(wanted&&index.entries?.length){
    const matches=index.entries.filter(e=>{
      const title=normalizeDemandText(e.title||'');
      return title&&(title===wanted||title.includes(wanted)||wanted.includes(title));
    });
    if(matches.length===1)return matches[0].messages||[];
  }
  return [];
}
async function loadListThreadIndex(listId,cache,warnings){
  if(!listId)return {byId:new Map(),entries:[],debug:{root_keys:[],conversation_paths:[],record_keys:[]}};
  if(cache.has(listId))return cache.get(listId);
  const promise=(async()=>{
    try{
      const started=await slackListDownloadStart(listId); const jobId=String(started.job_id||'');
      if(!jobId)throw new Error('Slack não retornou job_id para o export da List.');
      let info=null;
      for(let i=0;i<24;i++){
        if(i)await delay(500);
        info=await slackListDownloadGet(listId,jobId);
        if(String(info.status||'').toUpperCase()==='COMPLETED'&&info.download_url)break;
        if(['FAILED','ERROR'].includes(String(info.status||'').toUpperCase()))throw new Error(`export ${info.status}`);
      }
      if(!info?.download_url)throw new Error('O export JSON da List não ficou pronto a tempo.');
      const payload=await slackDownloadJson(info.download_url);
      const index=indexListExportThreads(payload);
      if(!index.entries.length){
        const d=index.debug||{};
        const shape=[
          d.root_keys?.length?`raiz: ${d.root_keys.join(', ')}`:'',
          d.conversation_paths?.length?`caminhos: ${d.conversation_paths.join(' | ')}`:'',
          d.record_keys?.length?`itens-chave: ${d.record_keys.join(', ')}`:''
        ].filter(Boolean).join(' · ');
        const msg=`O Slack exportou a List ${listId}, mas nenhum bloco de conversa foi reconhecido no JSON retornado${shape?` (${shape})`:''}.`;
        if(!warnings.includes(msg))warnings.push(msg);
      }
      return index;
    }catch(e){
      const msg=`Não foi possível carregar as conversas internas da Slack List ${listId}: ${e.message}`;
      if(!warnings.includes(msg))warnings.push(msg);
      return {byId:new Map(),entries:[],debug:{root_keys:[],conversation_paths:[],record_keys:[]}};
    }
  })();
  cache.set(listId,promise); return promise;
}

function statusForDemandAnalysis(demand,analysis){
  if(!demand.destination_code)return 'confirm_scope';
  if(demand.company_code&&!hasWpConnection(demand.company_code))return 'waiting_wp';
  if(demand.target_post_id)return 'review';
  return analysis.action==='portfolio_update'?'confirm':'review';
}
async function syncSlackDemands(){
  const settings=slackSettingsSafe();
  if(!settings.has_token||!settings.target_user_id) throw Object.assign(new Error('Salve o Bot Token e seu ID do Slack antes de sincronizar.'),{status:400});
  if(!settings.channels.length) throw Object.assign(new Error('Adicione ao menos um canal monitorado antes de buscar demandas.'),{status:400});
  const mention=`<@${settings.target_user_id}>`, imported=[], updated=[], skipped=[], warnings=[], listThreadCache=new Map();
  const rollingOldest=((Date.now()/1000)-(settings.lookback_days*86400)).toFixed(6);
  for(const channel of settings.channels){
    let fixedDest=null;
    if(channel.mode!=='mixed'){
      fixedDest=one('SELECT d.code,d.name,d.company_code,c.name AS company_name FROM destinations d JOIN companies c ON c.code=d.company_code WHERE d.code=? AND d.active=1',[channel.destination_code]);
      if(!fixedDest){warnings.push(`Canal ${channel.id}: operação ${channel.destination_code} não encontrada.`);continue;}
    }
    let roots;
    try{roots=await collectSlackRoots(channel.id,rollingOldest);}catch(e){warnings.push(`${channel.name||channel.id}: ${e.message}`);continue;}
    const tracked=all(`SELECT source_root_ts,source_ts FROM demands WHERE source='slack' AND source_channel_id=? AND COALESCE(source_root_ts,source_ts)<>'' ORDER BY id DESC LIMIT 120`,[channel.id]);
    for(const row of tracked){const ts=String(row.source_root_ts||row.source_ts||'');if(ts&&!roots.has(ts))roots.set(ts,{ts,reply_count:1,text:''});}
    const ordered=[...roots.entries()].sort((a,b)=>Number(a[0])-Number(b[0]));
    for(const [rootTs,rootHint] of ordered){
      let thread;
      try{
        const needsThread=Number(rootHint?.reply_count||0)>0||Boolean(rootHint?.thread_ts);
        thread=needsThread?await fetchSlackThread(channel.id,rootTs,rootHint):[rootHint];
      }catch(e){warnings.push(`${channel.name||channel.id} · thread ${rootTs}: ${e.message}`);continue;}
      if(!thread.length)continue;
      const listContext=await slackListContext(thread,warnings);
      const mentioned=thread.some(m=>slackMessageMentions(m,mention))||listAssignsUser(listContext,settings.target_user_id); if(!mentioned)continue;
      let listConversation=[];
      if(listContext?.list_id&&listContext?.record_id){
        const direct=await fetchListConversationFromMessageRefs(listContext,warnings);
        listConversation=direct.messages||[];
        let threadIndex={byId:new Map(),entries:[],debug:{root_keys:[],conversation_paths:[],record_keys:[]}};
        if(!listConversation.length){
          threadIndex=await loadListThreadIndex(listContext.list_id,listThreadCache,warnings);
          listConversation=matchListConversation(threadIndex,String(listContext.record_id),String(listContext.primary_title||''));
        }
        if(listContext.raw){
          const dbg=threadIndex.debug||{};
          listContext.raw._conversation_debug={
            direct_message_refs:Number(direct.debug?.message_refs||0),
            direct_refs_checked:Number(direct.debug?.checked||0),
            direct_candidates:Array.isArray(direct.debug?.candidates)?direct.debug.candidates:[],
            export_entries:Number(threadIndex.entries?.length||0),
            searched_record_id:String(listContext.record_id||''),
            matched_messages:Number(listConversation.length||0),
            root_keys:Array.isArray(dbg.root_keys)?dbg.root_keys.slice(0,20):[],
            conversation_paths:Array.isArray(dbg.conversation_paths)?dbg.conversation_paths.slice(0,20):[],
            record_keys:Array.isArray(dbg.record_keys)?dbg.record_keys.slice(0,20):[]
          };
        }
        if(!listConversation.length&&threadIndex.entries?.length){
          const dbg=threadIndex.debug||{};
          const extra=dbg.record_keys?.length?` IDs-chave vistos: ${dbg.record_keys.join(', ')}.`:'';
          const msg=`A List ${listContext.list_title||listContext.list_id} trouxe ${threadIndex.entries.length} conversa(s) no export, mas nenhuma foi vinculada ao item ${listContext.record_id}.${extra}`;
          if(!warnings.includes(msg))warnings.push(msg);
        }
      }
      listConversation=cleanSlackConversationMessages(listConversation);
      if(listContext?.raw?._conversation_debug)listContext.raw._conversation_debug.matched_messages=Number(listConversation.length||0);
      const allTs=[...thread,...listConversation].map(m=>Number(m?.ts||0)).filter(Number.isFinite);
      const latestTs=String(allTs.length?Math.max(...allTs):Number(rootTs||0));
      const groupRef=`slack:${channel.id}:${rootTs}`;
      const root=thread.find(m=>String(m.ts)===String(rootTs))||thread[0];
      const channelBody=await composeSlackThreadBody(thread,settings.target_user_id);
      const listBody=listConversation.length?await composeSlackThreadBody(listConversation,settings.target_user_id):'';
      const baseBody=[channelBody,listBody?`Conversa do item na Slack List:\n${listBody}`:''].filter(Boolean).join('\n\n');
      const body=enrichSlackBody(baseBody,listContext);
      const requester=await requesterFromList(listContext,String(root.user||''));
      const title=String(listContext?.primary_title||slackDemandTitle(root.text||thread.find(m=>slackMessageMentions(m,mention))?.text||'Demanda do Slack')).slice(0,160);
      const type=classifyDemandType(body);
      let branches=[];
      if(fixedDest){branches=[{company_code:fixedDest.company_code,destination_code:fixedDest.code,source:'canal fixo'}];}
      else{
        const companies=listCompanies(listContext);
        if(companies.length){
          branches=companies.map(companyCode=>({company_code:companyCode,destination_code:destinationForCompany(companyCode,body),source:'campo Empresa da Slack List'}));
        }else branches=[{company_code:null,destination_code:null,source:'classificação pendente'}];
      }
      const companyList=branches.map(x=>x.company_code).filter(Boolean);
      const existingGroup=all(`SELECT * FROM demands WHERE source='slack' AND (source_group_ref=? OR source_ref=?) ORDER BY id`,[groupRef,groupRef]);
      for(const branch of branches){
        const branchKey=branch.company_code||branch.destination_code||'unclassified';
        const sourceRef=`${groupRef}:${branchKey}`;
        let demand=one('SELECT * FROM demands WHERE source=? AND source_ref=?',['slack',sourceRef]);
        if(!demand&&branches.length===1)demand=existingGroup.find(x=>String(x.source_ref||'')===groupRef)||null;
        const destinationCode=branch.destination_code||null, companyCode=branch.company_code||null;
        const season=singleSeasonFor(destinationCode)||inferSeason({title,body,season_code:demand?.season_code||''});
        const listJson=listContext?.raw?JSON.stringify(listContext.raw):null;
        const companiesJson=JSON.stringify(companyList);
        if(!demand){
          const id=run(`INSERT INTO demands(company_code,destination_code,season_code,source,requester,title,body,type,status,source_ref,source_group_ref,source_channel_id,source_channel_name,source_user_id,source_ts,source_root_ts,source_last_message_ts,source_channel_scope,source_list_id,source_list_record_id,source_list_title,source_list_json,source_companies_json,updated_at)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`,[companyCode,destinationCode,season||null,'slack',requester,title,body,type,'new',sourceRef,groupRef,channel.id,channel.name||channel.id,String(root.user||''),rootTs,rootTs,latestTs,channel.mode,listContext?.list_id||null,listContext?.record_id||null,listContext?.list_title||null,listJson,companiesJson]);
          await saveSlackThreadMessages(id,channel.id,rootTs,thread,mention);
          if(listConversation.length){run('DELETE FROM slack_demand_message_links WHERE demand_id=? AND channel_id=?',[id,`list:${listContext.list_id}`]);await saveSlackThreadMessages(id,`list:${listContext.list_id}`,rootTs,listConversation,mention);}
          demand=one('SELECT * FROM demands WHERE id=?',[id]);
          try{
            const analysis=await analyzeDemandRecord(demand); const nextStatus=statusForDemandAnalysis(demand,analysis);
            run('UPDATE demands SET status=?,analysis_json=?,analyzed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?',[nextStatus,JSON.stringify(analysis),id]);
            imported.push({id,title,status:nextStatus,company_code:companyCode,destination_code:destinationCode,scope_source:branch.source,list_title:listContext?.list_title||'',list_record_id:listContext?.record_id||'',scope_candidates:analysis.scope_candidates||[],candidates:analysis.candidates?.slice(0,3)||[]});
          }catch(e){run('UPDATE demands SET status=?,analysis_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',['new',JSON.stringify({warnings:[e.message]}),id]);imported.push({id,title,status:'new',error:e.message});}
        }else{
          await saveSlackThreadMessages(demand.id,channel.id,rootTs,thread,mention);
          if(listConversation.length){run('DELETE FROM slack_demand_message_links WHERE demand_id=? AND channel_id=?',[demand.id,`list:${listContext.list_id}`]);await saveSlackThreadMessages(demand.id,`list:${listContext.list_id}`,rootTs,listConversation,mention);}
          const oldLatestRaw=Number(demand.source_last_message_ts||demand.source_ts||0),newLatest=Number(latestTs||0);
          const futureLimit=(Date.now()/1000)+(30*86400);
          const oldLatest=oldLatestRaw>futureLimit?Number(demand.source_ts||0):oldLatestRaw;
          const listChanged=String(demand.source_list_json||'')!==String(listJson||'') || String(demand.source_companies_json||'')!==companiesJson;
          if(newLatest<=oldLatest&&!listChanged){skipped.push(sourceRef);continue;}
          run(`UPDATE demands SET company_code=?,destination_code=?,season_code=?,requester=?,title=?,body=?,type=?,source_group_ref=?,source_last_message_ts=?,source_channel_scope=?,source_list_id=?,source_list_record_id=?,source_list_title=?,source_list_json=?,source_companies_json=?,analysis_json=NULL,proposal_json=NULL,resolved_at=NULL,seen_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?`,[companyCode,destinationCode,season||null,requester,title,body,type,groupRef,latestTs,channel.mode,listContext?.list_id||null,listContext?.record_id||null,listContext?.list_title||null,listJson,companiesJson,demand.id]);
          demand=one('SELECT * FROM demands WHERE id=?',[demand.id]);
          try{
            const analysis=await analyzeDemandRecord(demand); const nextStatus=statusForDemandAnalysis(demand,analysis);
            run('UPDATE demands SET status=?,analysis_json=?,analyzed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?',[nextStatus,JSON.stringify(analysis),demand.id]);
            updated.push({id:demand.id,title,status:nextStatus,new_comment:newLatest>oldLatest,list_changed:listChanged,company_code:companyCode,destination_code:destinationCode,scope_source:branch.source});
          }catch(e){run('UPDATE demands SET status=?,analysis_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',['new',JSON.stringify({warnings:[e.message]}),demand.id]);updated.push({id:demand.id,title,status:'new',error:e.message});}
        }
      }
    }
    run(`INSERT INTO slack_sync_state(channel_id,last_ts,updated_at) VALUES (?,?,CURRENT_TIMESTAMP)
         ON CONFLICT(channel_id) DO UPDATE SET last_ts=excluded.last_ts,updated_at=CURRENT_TIMESTAMP`,[channel.id,(Date.now()/1000).toFixed(6)]);
  }
  setConfig('slack_last_sync_at',new Date().toISOString());
  return {ok:true,imported_count:imported.length,updated_count:updated.length,duplicate_count:skipped.length,imported,updated,warnings:[...new Set(warnings)],last_sync_at:getConfig('slack_last_sync_at','')};

}
async function notifyImportedDemands(items=[]){
  for(const item of items||[]){
    const d=one('SELECT * FROM demands WHERE id=?',[Number(item.id)]); if(!d)continue;
    const company=one('SELECT name FROM companies WHERE code=?',[d.company_code])?.name||d.company_code||'Operadora';
    const dest=one('SELECT name FROM destinations WHERE code=?',[d.destination_code])?.name||d.destination_code||'';
    const season=one('SELECT name FROM seasons WHERE destination_code=? AND code=?',[d.destination_code,d.season_code])?.name||d.season_code||'';
    await sendPushToAll({title:`Nova demanda · ${company}`,body:[d.title,dest,season].filter(Boolean).join(' · '),tag:`demand-${d.id}`,data:{url:`/?demand=${d.id}`,demand_id:Number(d.id),company_code:d.company_code||'',destination_code:d.destination_code||'',season_code:d.season_code||''}}).catch(()=>{});
  }
}
app.post('/api/slack/sync',async(_req,res,next)=>{try{const result=await syncSlackDemands();await notifyImportedDemands(result.imported);res.json(result);}catch(e){next(e);}});


function parseAllowedPostIds(value){
  const raw=Array.isArray(value)?value:String(value||'').split(',');
  return [...new Set(raw.map(x=>Number.parseInt(String(x).trim(),10)).filter(x=>Number.isInteger(x)&&x>0))].sort((a,b)=>a-b);
}
function wordpressSafetyConfig(companyCode=''){
  return getWpConfigSafe(companyCode).safety||{mode:'lab',expected_host:'',allowed_post_ids:[]};
}
function hostFromUrl(value){
  try{return new URL(String(value||'')).hostname.toLowerCase();}catch{return '';}
}
function requestCompany(req,fallback=''){
  return String(req.body?.company_code||req.query?.company_code||req.headers['x-vexa-company']||fallback||'').trim();
}
app.get('/api/config/wordpress/all',(_req,res)=>res.json({items:listWpConfigsSafe()}));
app.get('/api/config/wordpress',(req,res)=>{
  const companyCode=requestCompany(req,'');
  res.json(getWpConfigSafe(companyCode));
});
app.post('/api/config/wordpress',(req,res)=>{
  const baseUrl=String(req.body?.base_url||'').trim().replace(/\/$/,'');
  const key=String(req.body?.gateway_key||'').trim();
  const postType=String(req.body?.post_type||'tours').trim();
  const companyCode=String(req.body?.company_code||'').trim();
  const mode=String(req.body?.safety_mode||'lab').trim()==='homologation'?'homologation':'lab';
  const expectedHost=String(req.body?.expected_host||'').trim().toLowerCase();
  const allowedIds=parseAllowedPostIds(req.body?.allowed_post_ids||[]);
  if(!/^https?:\/\//i.test(baseUrl)) return res.status(400).json({ok:false,message:'Use uma URL completa, começando por https://.'});
  let parsedBase;try{parsedBase=new URL(baseUrl);}catch{return res.status(400).json({ok:false,message:'URL do WordPress inválida.'});}
  const localHttp=parsedBase.protocol==='http:' && (parsedBase.hostname==='localhost'||parsedBase.hostname==='127.0.0.1'||parsedBase.hostname==='::1'||parsedBase.hostname.endsWith('.local'));
  if(parsedBase.protocol!=='https:'&&!localHttp) return res.status(400).json({ok:false,message:'A conexão com um WordPress real precisa usar HTTPS. HTTP só é aceito em ambiente local.'});
  if(process.env.NODE_ENV==='production'&&parsedBase.protocol!=='https:') return res.status(400).json({ok:false,message:'Em produção, todas as conexões WordPress precisam usar HTTPS.'});
  if(process.env.NODE_ENV==='production'&&mode==='lab') return res.status(400).json({ok:false,message:'Modo laboratório é bloqueado no VEXA online. Use Homologação Real com domínio explícito.'});
  if(!/^[a-z0-9_-]+$/i.test(postType)) return res.status(400).json({ok:false,message:'CPT inválido.'});
  if(!one('SELECT code FROM companies WHERE code=? AND active=1',[companyCode])) return res.status(400).json({ok:false,message:'Empresa inválida para esta conexão WordPress.'});
  const existing=one('SELECT gateway_key_enc FROM wordpress_connections WHERE company_code=?',[companyCode]);
  if(!key&&!existing?.gateway_key_enc) return res.status(400).json({ok:false,message:'Informe a chave exibida pelo plugin Gateway no WordPress.'});
  if(mode==='homologation'){
    const actualHost=hostFromUrl(baseUrl);
    if(!expectedHost) return res.status(400).json({ok:false,message:'No modo Homologação Real, informe o domínio autorizado.'});
    if(actualHost!==expectedHost) return res.status(400).json({ok:false,message:`O domínio da URL (${actualHost||'inválido'}) precisa ser exatamente o domínio autorizado (${expectedHost}).`});
  }
  const enc=key?encryptSecret(key,`wp:${companyCode}:gateway`):existing.gateway_key_enc;
  run(`INSERT INTO wordpress_connections(company_code,base_url,post_type,gateway_key_enc,safety_mode,expected_host,allowed_post_ids,active,updated_at)
       VALUES (?,?,?,?,?,?,?,1,CURRENT_TIMESTAMP)
       ON CONFLICT(company_code) DO UPDATE SET base_url=excluded.base_url,post_type=excluded.post_type,gateway_key_enc=excluded.gateway_key_enc,safety_mode=excluded.safety_mode,expected_host=excluded.expected_host,allowed_post_ids=excluded.allowed_post_ids,active=1,updated_at=CURRENT_TIMESTAMP`,
      [companyCode,baseUrl,postType,enc,mode,expectedHost,allowedIds.join(',')]);
  res.json({ok:true,...getWpConfigSafe(companyCode)});
});

app.get('/api/wordpress/health',async(req,res,next)=>{try{res.json(await wpGet('/health',requestCompany(req)));}catch(e){next(e);}});
app.get('/api/wordpress/schema',async(req,res,next)=>{try{const company=requestCompany(req);const pt=String(req.query.post_type||wpPostType(company)||'tours');res.json(await wpGet(`/schema?post_type=${encodeURIComponent(pt)}`,company));}catch(e){next(e);}});
app.get('/api/wordpress/tours',async(req,res,next)=>{try{const company=requestCompany(req);const pt=String(req.query.post_type||wpPostType(company)||'tours');const search=String(req.query.search||'');const qs=new URLSearchParams({post_type:pt});if(search)qs.set('search',search);res.json(await wpGet(`/tours?${qs}`,company));}catch(e){next(e);}});
app.get('/api/wordpress/tour/:id',async(req,res,next)=>{try{res.json(await wpGet(`/tour/${encodeURIComponent(req.params.id)}`,requestCompany(req)));}catch(e){next(e);}});

function scalar(v){ return v===null || ['string','number','boolean'].includes(typeof v); }
function parseJson(text,fallback={}){try{return JSON.parse(text||'');}catch{return fallback;}}
const REPEATER_SCHEMAS = {
  'tour_inclusos': ['titulo','exibir_na_temporada','exibir_em'],
  'tour_nao-inclusos': ['titulo','preco_adicional','exibir_na_temporada','exibir_em'],
  'o-que-levar': ['titulo','preco_adicional','exibir_na_temporada','exibir_em'],
  'tour-itinerario': ['atividade','exibir_na_temporada','exibir_em'],
  'avisos': ['aviso-descricao','exibir_na_temporada','exibir_em']
};
function plainObject(v){ return v && typeof v==='object' && !Array.isArray(v); }
function normalizePersistedRepeaterValue(key,value){
  if(!REPEATER_SCHEMAS[key]) return value;
  if(plainObject(value)) return value;
  if(typeof value!=='string') return value;
  const text=value.trim();
  if(!text || !text.startsWith('{') || !text.endsWith('}')) return value;
  try{
    const parsed=JSON.parse(text);
    return plainObject(parsed) ? parsed : value;
  }catch{ return value; }
}
function normalizePersistedChangeMap(value){
  if(!plainObject(value)) return {};
  return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,normalizePersistedRepeaterValue(key,item)]));
}
function normalizePersistedChangeSetRow(row){
  const changes=normalizePersistedChangeMap(parseJson(row?.changes_json,{}));
  const before=normalizePersistedChangeMap(parseJson(row?.before_json,{}));
  const proposed=normalizePersistedChangeMap(parseJson(row?.proposed_json,changes));
  const after=normalizePersistedChangeMap(parseJson(row?.after_json,{}));
  return {changes,before,proposed,after};
}
function recoverLegacyManualRepeaterFailure(row){
  if(!row || row.demand_id || String(row.status)!=='failed') return row;
  if(!/repeater precisa ser enviado como objeto de itens/i.test(String(row.error_text||''))) return row;
  const normalized=normalizePersistedChangeSetRow(row);
  if(!Object.keys(normalized.changes).length) return row;
  for(const [key,value] of Object.entries(normalized.changes)){
    const problem=validateChangeValue(key,value);
    if(problem) return row;
  }
  run(`UPDATE change_sets SET status='preview',changes_json=?,before_json=?,proposed_json=?,error_text=NULL WHERE id=?`,[JSON.stringify(normalized.changes),JSON.stringify(normalized.before),JSON.stringify(normalized.proposed),Number(row.id)]);
  return one('SELECT * FROM change_sets WHERE id=?',[Number(row.id)])||row;
}
function validateRepeater(key,value){
  if(!plainObject(value)) return `O repeater “${key}” deve ser um objeto de itens.`;
  const entries=Object.entries(value);
  if(entries.length>60) return `O repeater “${key}” ultrapassou o limite de 60 itens.`;
  const allowed=new Set(REPEATER_SCHEMAS[key]||[]);
  for(const [itemKey,row] of entries){
    if(!/^item-\d+$/.test(itemKey)) return `Item inválido em “${key}”: ${itemKey}`;
    if(!plainObject(row)) return `Linha inválida em “${key}”: ${itemKey}`;
    for(const [field,val] of Object.entries(row)){
      if(!allowed.has(field)) return `Campo não permitido em “${key}”: ${field}`;
      if(!scalar(val)) return `Valor não simples em “${key}.${field}”.`;
      if(String(val??'').length>10000) return `Valor muito longo em “${key}.${field}”.`;
    }
  }
  return null;
}
function validateChangeValue(key,value){
  if(scalar(value)) return null;
  if(REPEATER_SCHEMAS[key]) return validateRepeater(key,value);
  return `O campo “${key}” não é simples nem um repeater suportado.`;
}
function canonical(v){
  if(Array.isArray(v)) return v.length ? v.map(canonical) : {};
  if(plainObject(v)) return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
  if(v===undefined||v===null) return '';
  if(typeof v==='boolean') return v ? '1' : '';
  return String(v);
}
function sameValue(a,b){ return JSON.stringify(canonical(a))===JSON.stringify(canonical(b)); }

function resolveWpCompany(value='',demandId=0){
  const direct=String(value||'').trim(); if(direct)return direct;
  if(Number(demandId)>0){const d=one('SELECT company_code FROM demands WHERE id=?',[Number(demandId)]);if(d?.company_code)return String(d.company_code);}
  const rows=all('SELECT company_code FROM wordpress_connections WHERE active=1 ORDER BY company_code');
  if(rows.length===1)return String(rows[0].company_code);
  const e=new Error('Não foi possível determinar qual WordPress pertence a esta operação. Selecione a empresa antes de continuar.');e.status=409;throw e;
}
function companyForChangeSet(row){return resolveWpCompany(row?.company_code,row?.demand_id);}

function allVerificationMatches(verification){
  if(!verification||typeof verification!=='object') return false;
  const values=Object.values(verification).filter(v=>v&&typeof v==='object'&&Object.prototype.hasOwnProperty.call(v,'match'));
  return values.length>0 && values.every(v=>v.match===true);
}
async function ensureCacheCapableGateway(postId=0,companyCode=''){
  const company=resolveWpCompany(companyCode);
  const health=await wpGet('/health',company);
  const safety=wordpressSafetyConfig(company);
  if(!health?.supports_cache_purge || !health?.cache_provider?.ready){
    const e=new Error('O CLP Varnish Cache não está pronto para purge por URL. Confirme o Gateway de homologação e a configuração do CLP antes de aplicar.');
    e.status=409; e.details={gateway_version:health?.gateway_version||null,cache_provider:health?.cache_provider||null}; throw e;
  }
  if(safety.mode==='homologation'){
    const baseHost=hostFromUrl(getWpConfigSafe(company).base_url);
    if(!safety.expected_host || baseHost!==safety.expected_host){
      const e=new Error('Homologação bloqueada pelo VEXA: domínio configurado não confere com a conexão WordPress.');
      e.status=409; e.details={expected_host:safety.expected_host,actual_host:baseHost}; throw e;
    }
    if(!safety.allowed_post_ids.includes(Number(postId))){
      const e=new Error(`Homologação bloqueada: o tour #${postId} não está na allowlist do VEXA.`);
      e.status=403; e.details={post_id:Number(postId),allowed_post_ids:safety.allowed_post_ids}; throw e;
    }
    if(health?.safety_mode!=='homologation' || health?.homologation?.host_match!==true){
      const e=new Error('Homologação bloqueada: o Gateway do WordPress não confirmou o modo Homologação Real no mesmo domínio.');
      e.status=409; e.details={gateway_safety_mode:health?.safety_mode||null,homologation:health?.homologation||null}; throw e;
    }
    const gatewayIds=(health?.homologation?.allowed_post_ids||[]).map(Number);
    if(!gatewayIds.includes(Number(postId))){
      const e=new Error(`Homologação bloqueada pelo Gateway: o tour #${postId} não está liberado no WordPress.`);
      e.status=403; e.details={gateway_allowed_post_ids:gatewayIds}; throw e;
    }
  }
  return health;
}

const ALLOWED_TAXONOMIES = new Set(['temporada','categoria-tour']);
async function purgeAndVerifyChangeSet(row){
  const company=companyForChangeSet(row);
  await ensureCacheCapableGateway(row.post_id,company);
  const normalized=normalizePersistedChangeSetRow(row);
  const changes=normalized.changes;
  const afterExpected=Object.keys(normalized.after).length?normalized.after:changes;
  const keys=Object.keys(changes||{});
  if(!keys.length || keys.some(k=>k.startsWith('__'))){
    const e=new Error('O purge pós-Revisão 2 exige um Change Set de campos/repeaters homologados.'); e.status=409; throw e;
  }
  for(const [key,value] of Object.entries(changes)){
    const problem=validateChangeValue(key,value);
    if(problem){const e=new Error(problem);e.status=400;throw e;}
  }
  const gateway=await wpPost(`/tour/${row.post_id}/purge`,{expected_after:afterExpected},company);
  const cache=gateway.cache||{ok:false,provider:'clp-varnish-cache',page_cache_plugin_purged:false};
  if(!cache?.ok || cache?.provider!=='clp-varnish-cache' || cache?.page_cache_plugin_purged!==true){
    const e=new Error('O Gateway não confirmou o purge da URL no CLP Varnish Cache.'); e.status=409; e.details={cache,gateway}; throw e;
  }
  const reread=await wpGet(`/tour/${row.post_id}`,company); const verification={}; const after={};
  for(const [key,expected] of Object.entries(afterExpected)){
    const actual=reread.meta?.[key] ?? ''; const match=sameValue(actual,expected);
    verification[key]={expected,actual,match}; after[key]=actual;
  }
  return {gateway,cache,verification,after,permalink:reread.permalink||cache.permalink||''};
}

function normalizeSlugs(v){
  if(!Array.isArray(v)) return [];
  return [...new Set(v.map(x=>String(x??'').trim().toLowerCase()).filter(Boolean))].sort();
}
function sameSlugSet(a,b){ return JSON.stringify(normalizeSlugs(a))===JSON.stringify(normalizeSlugs(b)); }
function termSlugsFromTour(tour,taxonomy){ return normalizeSlugs((tour?.terms?.[taxonomy]||[]).map(t=>t?.slug)); }
function validateTaxonomySpec(taxonomy,slugs,tour){
  if(!ALLOWED_TAXONOMIES.has(taxonomy)) return `Taxonomia não permitida: ${taxonomy}`;
  if(!Array.isArray(slugs)) return 'Os termos precisam ser uma lista.';
  if(slugs.length>20) return 'Use no máximo 20 termos por taxonomia.';
  const clean=normalizeSlugs(slugs);
  if(clean.some(x=>!/^[a-z0-9_-]+$/.test(x))) return 'Há um slug de termo inválido.';
  const catalog=(tour?.taxonomy_catalog||[]).find(t=>t.name===taxonomy);
  if(!catalog) return `A taxonomia ${taxonomy} não está disponível neste tour.`;
  const allowed=new Set((catalog.terms||[]).map(t=>String(t.slug)));
  const missing=clean.filter(x=>!allowed.has(x));
  if(missing.length) return `Termo não encontrado em ${taxonomy}: ${missing.join(', ')}`;
  return null;
}

const CREATE_META_KEYS = new Set([
  'botao-home','botao-rodape','card-instagram','card-instagram_482','card-youtube',
  'operacao_verao','operacao_inverno','duracao_verao','duracao_inverno',
  'horario-de-saida-verao','horario-de-saida-inverno','horario_de_retorno_verao','horario_de_retorno_inverno',
  'card-01-titulo','card-01-descricao','card-02-titulo','card-02-descricao','card-03-titulo','card-03-descricao','card-04-titulo','card-04-descricao',
  'preco_1_rotulo_verao','preco_1_valor_verao','preco_2_rotulo_verao','preco_2_valor_verao','observacoes_de_valores_verao',
  'preco_1_rotulo_inverno','preco_1_valor_inverno','preco_2_rotulo_inverno','preco_2_valor_inverno','observacoes_de_valores_inverno',
  'possui_opcoes','opcao_1_nome','opcao_2_nome','opcao_1_preco_adulto','opcao_2_preco_adulto','opcao_1_duracao','opcao_2_duracao','opcao_1_retorno','opcao_2_retorno',
  'titulo-descricao-tour','descricao_completa_verao','descricao_completa_inverno','altitude',
  'tour_inclusos','tour_nao-inclusos','o-que-levar','tour-itinerario','avisos'
]);
function slugifyText(value){
  return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,180);
}
function compactCreationMeta(meta){
  const out={};
  if(!plainObject(meta)) return out;
  for(const [key,value] of Object.entries(meta)){
    if(!CREATE_META_KEYS.has(key)) continue;
    if(REPEATER_SCHEMAS[key]){
      if(plainObject(value) && Object.keys(value).length) out[key]=value;
    }else if(scalar(value)){
      const str=value===null?'':String(value);
      if(str!=='') out[key]=value;
    }
  }
  return out;
}
function validateCreationMeta(meta){
  if(!plainObject(meta)) return 'Os campos do tour precisam ser um objeto.';
  const keys=Object.keys(meta);
  if(keys.length>80) return 'A criação ultrapassou o limite de 80 campos.';
  for(const [key,value] of Object.entries(meta)){
    if(!CREATE_META_KEYS.has(key)) return `Campo não homologado para criação: ${key}`;
    const problem=validateChangeValue(key,value);
    if(problem) return problem;
    if(scalar(value) && String(value??'').length>30000) return `Valor muito longo em ${key}.`;
  }
  return null;
}
function schemaTaxonomyCatalog(schemaItem,taxonomy){
  return (schemaItem?.taxonomies||[]).find(t=>t.name===taxonomy)||null;
}
function validateCreationTaxonomies(taxonomies,schemaItem){
  if(!plainObject(taxonomies)) return 'Taxonomias inválidas.';
  for(const key of Object.keys(taxonomies)) if(!ALLOWED_TAXONOMIES.has(key)) return `Taxonomia não permitida: ${key}`;
  for(const taxonomy of ALLOWED_TAXONOMIES){
    const slugs=normalizeSlugs(taxonomies[taxonomy]||[]);
    if(!slugs.length) return `Selecione ao menos um termo em ${taxonomy}.`;
    const cat=schemaTaxonomyCatalog(schemaItem,taxonomy);
    if(!cat) return `A taxonomia ${taxonomy} não foi encontrada no CPT.`;
    const allowed=new Set((cat.terms||[]).map(t=>String(t.slug)));
    const missing=slugs.filter(slug=>!allowed.has(slug));
    if(missing.length) return `Termo não encontrado em ${taxonomy}: ${missing.join(', ')}`;
  }
  return null;
}
function creationSummary(payload){
  const meta=payload.meta||{};
  const repeaterItems=Object.entries(REPEATER_SCHEMAS).reduce((n,[key])=>n+Object.keys(meta[key]||{}).length,0);
  const scalarFields=Object.entries(meta).filter(([key])=>!REPEATER_SCHEMAS[key]).length;
  return {scalar_fields:scalarFields,repeater_items:repeaterItems,temporada:normalizeSlugs(payload.taxonomies?.temporada||[]),categoria:normalizeSlugs(payload.taxonomies?.['categoria-tour']||[])};
}


app.post('/api/wordpress/tour-creation/preview', async (req,res,next)=>{
  try{
    const companyCode=requestCompany(req);
    const postType=String(req.body?.post_type||wpPostType(companyCode)||'tours').trim();
    const title=String(req.body?.title||'').trim();
    const slug=slugifyText(req.body?.slug||title);
    const meta=compactCreationMeta(req.body?.meta||{});
    const taxonomies={
      temporada:normalizeSlugs(req.body?.taxonomies?.temporada||[]),
      'categoria-tour':normalizeSlugs(req.body?.taxonomies?.['categoria-tour']||[])
    };
    if(!/^[a-z0-9_-]+$/i.test(postType)) return res.status(400).json({ok:false,message:'CPT inválido.'});
    if(!title || title.length>180) return res.status(400).json({ok:false,message:'Informe um nome de tour com até 180 caracteres.'});
    if(!slug || !/^[a-z0-9-]+$/.test(slug)) return res.status(400).json({ok:false,message:'Slug inválido.'});
    const metaProblem=validateCreationMeta(meta); if(metaProblem) return res.status(400).json({ok:false,message:metaProblem});
    const schema=await wpGet(`/schema?post_type=${encodeURIComponent(postType)}`,companyCode);
    const schemaItem=(schema.items||[]).find(x=>x.post_type===postType&&x.exists);
    if(!schemaItem) return res.status(400).json({ok:false,message:'O CPT configurado não existe no WordPress.'});
    const taxProblem=validateCreationTaxonomies(taxonomies,schemaItem); if(taxProblem) return res.status(400).json({ok:false,message:taxProblem});
    if(!meta['titulo-descricao-tour']) meta['titulo-descricao-tour']=title;
    const creationToken=crypto.randomUUID();
    const payload={post_type:postType,title,slug,status:'draft',meta,taxonomies,creation_token:creationToken};
    const creationId=run(`INSERT INTO tour_creations(post_type,title,slug,status,creation_token,payload_json,company_code,destination_code,season_code) VALUES (?,?,?,?,?,?,?,?,?)`,[postType,title,slug,'preview',creationToken,JSON.stringify(payload),companyCode,String(req.body?.destination_code||''),String(req.body?.season_code||'')]);
    res.status(201).json({ok:true,creation_id:creationId,status:'preview',payload,summary:creationSummary(payload),note:'Prévia criada. Nenhum post foi criado no WordPress.'});
  }catch(e){next(e);}
});

app.post('/api/wordpress/tour-creation/:id/apply', async (req,res,next)=>{
  const creationId=Number(req.params.id);
  try{
    const row=one('SELECT * FROM tour_creations WHERE id=?',[creationId]);
    if(!row) return res.status(404).json({ok:false,message:'Prévia de criação não encontrada.'});
    if(row.status!=='preview') return res.status(409).json({ok:false,message:`Criação está em status ${row.status}.`});
    const payload=parseJson(row.payload_json);
    const company=resolveWpCompany(row.company_code);
    const gateway=await wpPost('/tour/create',payload,company);
    const postId=Number(gateway.id);
    if(!Number.isInteger(postId)||postId<1) throw Object.assign(new Error('O Gateway não retornou o ID do novo tour.'),{status:502});
    const reread=await wpGet(`/tour/${postId}`,company);
    const verification={title:{expected:payload.title,actual:reread.title,match:String(reread.title)===String(payload.title)},slug:{expected:payload.slug,actual:reread.slug,match:String(reread.slug)===String(payload.slug)},status:{expected:'draft',actual:reread.status,match:reread.status==='draft'},meta:{},taxonomies:{}};
    let ok=verification.title.match&&verification.slug.match&&verification.status.match;
    for(const [key,expected] of Object.entries(payload.meta||{})){
      const actual=reread.meta?.[key]??''; const match=sameValue(actual,expected); verification.meta[key]={expected,actual,match}; if(!match)ok=false;
    }
    for(const taxonomy of ALLOWED_TAXONOMIES){
      const expected=normalizeSlugs(payload.taxonomies?.[taxonomy]||[]),actual=termSlugsFromTour(reread,taxonomy),match=sameSlugSet(actual,expected);verification.taxonomies[taxonomy]={expected,actual,match};if(!match)ok=false;
    }
    if(!ok){
      run('UPDATE tour_creations SET status=?,created_post_id=?,verify_json=?,error_text=?,applied_at=CURRENT_TIMESTAMP WHERE id=?',['failed',postId,JSON.stringify(verification),'O rascunho foi criado, mas a releitura encontrou divergência.',creationId]);
      return res.status(409).json({ok:false,message:'O WordPress criou o rascunho, mas a releitura encontrou divergência. Não continue editando até revisar o resultado.',creation_id:creationId,post_id:postId,gateway,verification});
    }
    run('UPDATE tour_creations SET status=?,created_post_id=?,verify_json=?,applied_at=CURRENT_TIMESTAMP WHERE id=?',['created',postId,JSON.stringify(verification),creationId]);
    res.json({ok:true,creation_id:creationId,status:'created',post_id:postId,gateway,verification,tour:reread});
  }catch(e){
    if(Number.isInteger(creationId)&&creationId>0) run('UPDATE tour_creations SET status=?,error_text=? WHERE id=?',['failed',String(e.message||e),creationId]);
    next(e);
  }
});

app.post('/api/wordpress/tour-creation/:id/rollback', async (req,res,next)=>{
  try{
    const creationId=Number(req.params.id),row=one('SELECT * FROM tour_creations WHERE id=?',[creationId]);
    if(!row) return res.status(404).json({ok:false,message:'Criação não encontrada.'});
    if(row.status!=='created') return res.status(409).json({ok:false,message:'Rollback da criação só é permitido para um rascunho criado e ainda não revertido.'});
    const payload=parseJson(row.payload_json),postId=Number(row.created_post_id);
    const company=resolveWpCompany(row.company_code);
    const gateway=await wpPost(`/tour/${postId}/create-rollback`,{creation_token:row.creation_token,expected:{title:payload.title,slug:payload.slug,status:'draft',meta:payload.meta||{},taxonomies:payload.taxonomies||{}}},company);
    run('UPDATE tour_creations SET status=?,rolled_back_at=CURRENT_TIMESTAMP WHERE id=?',['rolled_back',creationId]);
    res.json({ok:true,creation_id:creationId,status:'rolled_back',post_id:postId,gateway});
  }catch(e){next(e);}
});
app.get('/api/wordpress/tour-creations',(req,res)=>{const company=requestCompany(req);const rows=company?all('SELECT id,company_code,destination_code,season_code,post_type,title,slug,status,created_post_id,error_text,created_at,applied_at,rolled_back_at FROM tour_creations WHERE company_code=? ORDER BY id DESC LIMIT 30',[company]):all('SELECT id,company_code,destination_code,season_code,post_type,title,slug,status,created_post_id,error_text,created_at,applied_at,rolled_back_at FROM tour_creations ORDER BY id DESC LIMIT 30');res.json({items:rows});});

function manualChangeSetPayload(row){
  if(!row)return null;
  const normalized=normalizePersistedChangeSetRow(row);
  return {
    changeset_id:Number(row.id),
    post:{id:Number(row.post_id),title:row.post_title,post_type:row.post_type},
    status:String(row.status||'preview'),
    before:normalized.before,
    changes:normalized.changes,
    proposed:normalized.proposed,
    sources:parseJson(row.source_json,{}),
    edits:parseJson(row.edit_json,{}),
    after:normalized.after,
    verification:parseJson(row.verify_json,{}),
    cache:parseJson(row.cache_json,{}),
    error_text:row.error_text||null,
    created_at:row.created_at||null,
    review1_at:row.review1_at||null,
    review2_at:row.review2_at||null,
    applied_at:row.applied_at||null,
    rolled_back_at:row.rolled_back_at||null,
    demand_id:row.demand_id||null,
    company_code:row.company_code||null,
    destination_code:row.destination_code||null,
    season_code:row.season_code||null
  };
}
app.get('/api/wordpress/tour/:id/changeset/active',(req,res)=>{
  const postId=Number(req.params.id),company=requestCompany(req);
  if(!Number.isInteger(postId)||postId<1)return res.status(400).json({ok:false,message:'Tour inválido.'});
  if(!company)return res.status(400).json({ok:false,message:'Selecione a empresa deste WordPress.'});
  let row=one(`SELECT * FROM change_sets WHERE post_id=? AND company_code=? AND demand_id IS NULL AND status IN ('preview','review2','failed') ORDER BY id DESC LIMIT 1`,[postId,company]);
  row=recoverLegacyManualRepeaterFailure(row);
  if(row && !['preview','review2'].includes(String(row.status))) row=null;
  res.json({ok:true,changeset:manualChangeSetPayload(row)});
});
app.get('/api/wordpress/changeset/:id',(req,res)=>{
  const csId=Number(req.params.id);
  let row=one('SELECT * FROM change_sets WHERE id=?',[csId]);
  if(!row)return res.status(404).json({ok:false,message:'Change Set não encontrado.'});
  row=recoverLegacyManualRepeaterFailure(row);
  res.json({ok:true,changeset:manualChangeSetPayload(row)});
});

app.post('/api/wordpress/tour/:id/changeset/preview', async (req,res,next)=>{
  try{
    const id=Number(req.params.id); const changes=req.body?.changes; const company=requestCompany(req);
    if(!Number.isInteger(id)||id<1) return res.status(400).json({ok:false,message:'Tour inválido.'});
    if(!changes||typeof changes!=='object'||Array.isArray(changes)||!Object.keys(changes).length) return res.status(400).json({ok:false,message:'Informe ao menos um campo para alterar.'});
    if(Object.keys(changes).length>10) return res.status(400).json({ok:false,message:'Altere no máximo 10 campos por Change Set.'});
    for(const [key,value] of Object.entries(changes)){
      if(!/^[A-Za-z0-9_-]+$/.test(key)||key.startsWith('_')) return res.status(400).json({ok:false,message:`Campo inválido: ${key}`});
      const problem=validateChangeValue(key,value);
      if(problem) return res.status(400).json({ok:false,message:problem});
    }
    const tour=await wpGet(`/tour/${id}`,company);
    const open=one(`SELECT * FROM change_sets WHERE post_id=? AND company_code=? AND demand_id IS NULL AND status IN ('preview','review2') ORDER BY id DESC LIMIT 1`,[id,company]);
    if(open&&String(open.status)==='review2') return res.status(409).json({ok:false,message:`O Change Set #${open.id} deste tour está aguardando a Revisão 2. Finalize ou faça rollback antes de iniciar novas alterações.`,changeset_id:Number(open.id)});
    if(open&&String(open.status)==='preview'){
      const normalizedOpen=normalizePersistedChangeSetRow(open);
      const merged={...normalizedOpen.changes}, before={...normalizedOpen.before};
      for(const [key,value] of Object.entries(changes)){
        merged[key]=value;
        if(!Object.prototype.hasOwnProperty.call(before,key)) before[key]=tour.meta?.[key] ?? '';
      }
      if(Object.keys(merged).length>10) return res.status(400).json({ok:false,message:'Um Change Set pode conter no máximo 10 campos/repeaters nesta homologação.'});
      run(`UPDATE change_sets SET changes_json=?,before_json=?,proposed_json=?,edit_json=NULL,error_text=NULL WHERE id=?`,[JSON.stringify(merged),JSON.stringify(before),JSON.stringify(merged),Number(open.id)]);
      return res.json({ok:true,changeset_id:Number(open.id),post:{id,title:tour.title,post_type:tour.post_type},before,changes:merged,status:'preview',field_count:Object.keys(merged).length,reused:true});
    }
    const before={};
    for(const key of Object.keys(changes)) before[key]=tour.meta?.[key] ?? '';
    const csId=run(`INSERT INTO change_sets(post_id,post_type,post_title,status,changes_json,before_json,company_code,destination_code,season_code) VALUES (?,?,?,?,?,?,?,?,?)`,[id,tour.post_type,tour.title,'preview',JSON.stringify(changes),JSON.stringify(before),company,String(req.body?.destination_code||''),String(req.body?.season_code||'')]);
    res.status(201).json({ok:true,changeset_id:csId,post:{id,title:tour.title,post_type:tour.post_type},before,changes,status:'preview'});
  }catch(e){next(e);}
});


app.post('/api/wordpress/changeset/:id/preview/merge', async (req,res,next)=>{
  try{
    const csId=Number(req.params.id),row=one('SELECT * FROM change_sets WHERE id=?',[csId]);
    if(!row) return res.status(404).json({ok:false,message:'Change Set não encontrado.'});
    if(row.demand_id) return res.status(409).json({ok:false,message:'A montagem manual em lote não altera Change Sets originados de demandas.'});
    if(String(row.status)!=='preview') return res.status(409).json({ok:false,message:`Só é possível adicionar campos enquanto o Change Set está em prévia. Status atual: ${row.status}.`});
    const incoming=req.body?.changes;
    if(!incoming||typeof incoming!=='object'||Array.isArray(incoming)||!Object.keys(incoming).length) return res.status(400).json({ok:false,message:'Informe ao menos um campo para adicionar ao Change Set.'});
    const normalizedRow=normalizePersistedChangeSetRow(row);
    const merged={...normalizedRow.changes};
    for(const [key,value] of Object.entries(incoming)){
      if(!/^[A-Za-z0-9_-]+$/.test(key)||key.startsWith('_')) return res.status(400).json({ok:false,message:`Campo inválido: ${key}`});
      const problem=validateChangeValue(key,value); if(problem)return res.status(400).json({ok:false,message:problem});
      merged[key]=value;
    }
    if(Object.keys(merged).length>10) return res.status(400).json({ok:false,message:'Um Change Set pode conter no máximo 10 campos/repeaters nesta homologação.'});
    const company=companyForChangeSet(row);
    const tour=await wpGet(`/tour/${Number(row.post_id)}`,company),before={...normalizedRow.before};
    for(const key of Object.keys(incoming)) if(!Object.prototype.hasOwnProperty.call(before,key)) before[key]=tour.meta?.[key] ?? '';
    run(`UPDATE change_sets SET changes_json=?,before_json=?,proposed_json=?,edit_json=NULL,error_text=NULL WHERE id=?`,[JSON.stringify(merged),JSON.stringify(before),JSON.stringify(merged),csId]);
    res.json({ok:true,changeset_id:csId,post:{id:Number(row.post_id),title:row.post_title,post_type:row.post_type},before,changes:merged,status:'preview',field_count:Object.keys(merged).length});
  }catch(e){next(e);}
});

app.post('/api/wordpress/changeset/:id/preview/remove-field', async (req,res,next)=>{
  try{
    const csId=Number(req.params.id),row=one('SELECT * FROM change_sets WHERE id=?',[csId]);
    if(!row) return res.status(404).json({ok:false,message:'Change Set não encontrado.'});
    if(row.demand_id) return res.status(409).json({ok:false,message:'Não remova campos manualmente de uma demanda importada.'});
    if(String(row.status)!=='preview') return res.status(409).json({ok:false,message:'Só é possível remover campos enquanto o Change Set está em prévia.'});
    const normalizedRow=normalizePersistedChangeSetRow(row);
    const field=String(req.body?.field||'').trim(),changes={...normalizedRow.changes},before={...normalizedRow.before};
    if(!field||!Object.prototype.hasOwnProperty.call(changes,field)) return res.status(404).json({ok:false,message:'Campo não encontrado nesta prévia.'});
    delete changes[field]; delete before[field];
    if(!Object.keys(changes).length){
      run('DELETE FROM change_sets WHERE id=?',[csId]);
      return res.json({ok:true,changeset_id:csId,deleted:true,status:'discarded',changes:{},before:{},field_count:0});
    }
    run(`UPDATE change_sets SET changes_json=?,before_json=?,proposed_json=?,edit_json=NULL,error_text=NULL WHERE id=?`,[JSON.stringify(changes),JSON.stringify(before),JSON.stringify(changes),csId]);
    res.json({ok:true,changeset_id:csId,post:{id:Number(row.post_id),title:row.post_title,post_type:row.post_type},before,changes,status:'preview',field_count:Object.keys(changes).length});
  }catch(e){next(e);}
});

app.post('/api/wordpress/tour/:id/taxonomy-changeset/preview', async (req,res,next)=>{
  try{
    const id=Number(req.params.id),company=requestCompany(req);
    const taxonomy=String(req.body?.taxonomy||'').trim();
    const slugs=normalizeSlugs(req.body?.slugs);
    if(!Number.isInteger(id)||id<1) return res.status(400).json({ok:false,message:'Tour inválido.'});
    const tour=await wpGet(`/tour/${id}`,company);
    const problem=validateTaxonomySpec(taxonomy,slugs,tour);
    if(problem) return res.status(400).json({ok:false,message:problem});
    const beforeSlugs=termSlugsFromTour(tour,taxonomy);
    const changes={__taxonomy__:{taxonomy,slugs}};
    const before={__taxonomy__:{taxonomy,slugs:beforeSlugs}};
    const csId=run(`INSERT INTO change_sets(post_id,post_type,post_title,status,changes_json,before_json,company_code) VALUES (?,?,?,?,?,?,?)`,[id,tour.post_type,tour.title,'preview',JSON.stringify(changes),JSON.stringify(before),company]);
    res.status(201).json({ok:true,changeset_id:csId,post:{id,title:tour.title,post_type:tour.post_type},before,changes,status:'preview',change_kind:'taxonomy'});
  }catch(e){next(e);}
});

app.post('/api/wordpress/tour/:id/media-changeset/preview', express.raw({type:['image/jpeg','image/png','image/webp'],limit:'12mb'}), async (req,res,next)=>{
  let uploaded='';
  try{
    const id=Number(req.params.id), company=requestCompany(req), field=String(req.query?.field||'').trim(), filename=path.basename(String(req.query?.filename||'imagem'));
    const mime=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
    if(!Number.isInteger(id)||id<1) throw Object.assign(new Error('Tour inválido.'),{status:400});
    if(!MEDIA_FIELDS.has(field)) throw Object.assign(new Error('Campo de imagem não permitido.'),{status:400});
    if(!MEDIA_MIMES.has(mime)) throw Object.assign(new Error('Formato não permitido. Use JPG, PNG ou WebP.'),{status:400});
    if(!Buffer.isBuffer(req.body)||req.body.length<1) throw Object.assign(new Error('Selecione uma imagem JPG, PNG ou WebP.'),{status:400});
    if(req.body.length>12*1024*1024) throw Object.assign(new Error('A imagem deve ter no máximo 12 MB.'),{status:413});
    const stageFile=crypto.randomUUID(); uploaded=stagedPath(stageFile); fs.writeFileSync(uploaded,req.body);
    const tour=await wpGet(`/tour/${id}`,company);
    const hash=crypto.createHash('sha256').update(req.body).digest('hex');
    const spec={field,stage_file:stageFile,filename,mime,size:req.body.length,sha256:hash};
    const currentId=attachmentId(tour.meta?.[field]);
    const before={__media__:{field,attachment_id:currentId,media:tour.media_fields?.[field]||null}};
    const changes={__media__:spec};
    const csId=run(`INSERT INTO change_sets(post_id,post_type,post_title,status,changes_json,before_json,company_code) VALUES (?,?,?,?,?,?,?)`,[id,tour.post_type,tour.title,'preview',JSON.stringify(changes),JSON.stringify(before),company]);
    return res.status(201).json({ok:true,changeset_id:csId,post:{id,title:tour.title,post_type:tour.post_type},before,changes,status:'preview',change_kind:'media',preview:{filename:spec.filename,mime:spec.mime,size:spec.size,sha256:spec.sha256}});
  }catch(e){ removeFile(uploaded); next(e); }
});

app.post('/api/wordpress/changeset/:id/review-1',(req,res)=>{
  const csId=Number(req.params.id),row=one('SELECT * FROM change_sets WHERE id=?',[csId]);
  if(!row) return res.status(404).json({ok:false,message:'Change Set não encontrado.'});
  if(!row.demand_id) return res.status(409).json({ok:false,message:'A dupla revisão é usada nas alterações originadas de demandas.'});
  if(req.body?.occurrence_ack!==true) return res.status(400).json({ok:false,message:'Confirme que você revisou o mapa completo de ocorrências antes de aprovar a Revisão 1.'});
  if(!['preview','review1'].includes(String(row.status))) return res.status(409).json({ok:false,message:`Revisão 1 não pode ser registrada no status ${row.status}.`});
  const normalizedRow=normalizePersistedChangeSetRow(row);
  const currentChanges=normalizedRow.changes,proposed=normalizedRow.proposed,sources=parseJson(row.source_json,{});
  const finalChangesRaw=req.body?.final_changes&&typeof req.body.final_changes==='object'&&!Array.isArray(req.body.final_changes)?req.body.final_changes:currentChanges;
  const finalChanges=normalizePersistedChangeMap(finalChangesRaw);
  const expectedKeys=Object.keys(currentChanges).sort(),receivedKeys=Object.keys(finalChanges).sort();
  if(JSON.stringify(expectedKeys)!==JSON.stringify(receivedKeys)) return res.status(400).json({ok:false,message:'Na Revisão 1 você pode editar os valores, mas não adicionar ou remover campos do Change Set.'});
  const problem=validateDemandChanges(finalChanges); if(problem)return res.status(400).json({ok:false,message:problem});
  const edits={};
  for(const key of expectedKeys){
    const initial=proposed?.[key]; const final=finalChanges?.[key];
    if(JSON.stringify(initial)!==JSON.stringify(final)) edits[key]={proposed:initial,final,edited_at:new Date().toISOString()};
  }
  run(`UPDATE change_sets SET changes_json=?,edit_json=?,status='review1',review1_at=COALESCE(review1_at,CURRENT_TIMESTAMP),review2_at=NULL WHERE id=?`,[JSON.stringify(finalChanges),JSON.stringify(edits),csId]);
  const demand=one('SELECT * FROM demands WHERE id=?',[Number(row.demand_id)]),learned=[];
  if(demand){
    for(const key of expectedKeys){
      const source=sources?.[key]; const requested=source?.requested_value; const final=finalChanges?.[key];
      if(source?.kind==='slack_field'&&formatMemoryEligible(key,requested,final)){ const item=learnFormatMemory(demand,key,requested,final); if(item)learned.push(item); }
    }
  }
  run(`UPDATE demand_targets SET status='ready_apply',last_changeset_id=?,completed_at=NULL WHERE demand_id=? AND post_id=?`,[csId,Number(row.demand_id),Number(row.post_id)]);
  run(`UPDATE demands SET status='review',updated_at=CURRENT_TIMESTAMP WHERE id=?`,[Number(row.demand_id)]);
  const fresh=one('SELECT * FROM change_sets WHERE id=?',[csId]);
  res.json({ok:true,changeset_id:csId,status:fresh.status,review1_at:fresh.review1_at,review2_at:fresh.review2_at,demand_id:row.demand_id,changes:normalizePersistedChangeMap(parseJson(fresh.changes_json,{})),proposed:normalizePersistedChangeMap(parseJson(fresh.proposed_json,{})),edits:parseJson(fresh.edit_json,{}),format_memory_learned:learned,targets:demandTargets(row.demand_id)});
});
app.post('/api/wordpress/changeset/:id/review-2', async (req,res,next)=>{
  const csId=Number(req.params.id); const row=one('SELECT * FROM change_sets WHERE id=?',[csId]);
  if(!row) return res.status(404).json({ok:false,message:'Change Set não encontrado.'});
  if(!row.demand_id) return res.status(409).json({ok:false,message:'A Revisão 2 desta rota é usada nas alterações originadas de demandas.'});
  if(req.body?.final_ack!==true) return res.status(400).json({ok:false,message:'Confirme que você conferiu o valor salvo no WordPress antes de autorizar o purge.'});
  if(!row.review1_at) return res.status(409).json({ok:false,message:'Faça a Revisão 1 antes de concluir a Revisão 2.'});
  if(String(row.status)!=='review2') return res.status(409).json({ok:false,message:`A Revisão 2 só pode ser concluída depois da aplicação + releitura, antes do purge. Status atual: ${row.status}.`});
  const preVerification=parseJson(row.verify_json,null);
  if(!allVerificationMatches(preVerification)) return res.status(409).json({ok:false,message:'A releitura anterior ao purge possui divergência. Faça rollback; o cache não será limpo.'});
  try{
    const result=await purgeAndVerifyChangeSet(row);
    if(!allVerificationMatches(result.verification)){
      run('UPDATE change_sets SET verify_json=?,cache_json=?,error_text=? WHERE id=?',[JSON.stringify(result.verification),JSON.stringify(result.cache),'Purge executado, mas a releitura final encontrou divergência.',csId]);
      return res.status(409).json({ok:false,message:'O purge foi executado, mas a releitura final encontrou divergência. Faça rollback.',changeset_id:csId,...result});
    }
    run(`UPDATE change_sets SET status='applied',after_json=?,verify_json=?,cache_json=?,review2_at=COALESCE(review2_at,CURRENT_TIMESTAMP),verified_at=CURRENT_TIMESTAMP,final_ack_at=CURRENT_TIMESTAMP,error_text=NULL WHERE id=?`,[JSON.stringify(result.after),JSON.stringify(result.verification),JSON.stringify(result.cache),csId]);
    const demandStatus=markDemandTargetApplied(row.demand_id,row.post_id,csId);
    const fresh=one('SELECT * FROM change_sets WHERE id=?',[csId]);
    res.json({ok:true,changeset_id:csId,status:fresh.status,review1_at:fresh.review1_at,review2_at:fresh.review2_at,final_ack_at:fresh.final_ack_at,demand_id:row.demand_id,demand_status:demandStatus,targets:demandTargets(row.demand_id),...result});
  }catch(e){next(e);}
});

app.post('/api/wordpress/changeset/:id/apply', async (req,res,next)=>{
  const csId=Number(req.params.id);
  try{
    const row=one('SELECT * FROM change_sets WHERE id=?',[csId]);
    if(!row) return res.status(404).json({ok:false,message:'Change Set não encontrado.'});
    if(row.demand_id){
      if(!['review1','approved','failed'].includes(String(row.status))||!row.review1_at) return res.status(409).json({ok:false,message:'Esta alteração pertence a uma demanda e exige a Revisão 1 antes de aplicar no WordPress.'});
    } else if(row.status!=='preview') return res.status(409).json({ok:false,message:`Change Set está em status ${row.status}.`});
    const company=companyForChangeSet(row);
    if(row.demand_id) await ensureCacheCapableGateway(row.post_id,company);
    const normalizedRow=normalizePersistedChangeSetRow(row);
    const changes=normalizedRow.changes, before=normalizedRow.before;
    if(!Object.keys(changes).length) return res.status(400).json({ok:false,message:'Change Set sem alterações válidas para aplicar.'});
    for(const [key,value] of Object.entries(changes)){
      if(key.startsWith('__')) continue;
      const problem=validateChangeValue(key,value);
      if(problem) return res.status(400).json({ok:false,message:problem,field:key});
    }
    run('UPDATE change_sets SET changes_json=?,before_json=?,proposed_json=? WHERE id=?',[JSON.stringify(changes),JSON.stringify(before),JSON.stringify(normalizedRow.proposed),csId]);
    if(changes.__media__){
      const spec=changes.__media__, prior=before.__media__||{};
      if(!MEDIA_FIELDS.has(spec.field)) return res.status(400).json({ok:false,message:'Campo de imagem não permitido neste Change Set.'});
      const filePath=stagedPath(spec.stage_file);
      if(!fs.existsSync(filePath)) return res.status(410).json({ok:false,message:'A imagem temporária desta prévia não está mais disponível. Crie uma nova prévia.'});
      const gateway=await wpUpload(`/tour/${row.post_id}/media/apply`,{filePath,filename:spec.filename,mime:spec.mime,fields:{field:spec.field,expected_attachment_id:attachmentId(prior.attachment_id),sha256:spec.sha256}},company);
      const cache=gateway.cache||{ok:false,note:'O Gateway não retornou o status da limpeza de cache.'};
      const reread=await wpGet(`/tour/${row.post_id}`,company);
      const expected=attachmentId(gateway.attachment?.id), actual=attachmentId(reread.meta?.[spec.field]), match=expected>0 && actual===expected;
      const verification={[spec.field]:{expected_attachment_id:expected,actual_attachment_id:actual,match}};
      const after={__media__:{field:spec.field,attachment_id:actual,media:reread.media_fields?.[spec.field]||gateway.attachment||null}};
      removeFile(filePath);
      if(!match){
        try{ await wpPost(`/tour/${row.post_id}/media/rollback`,{field:spec.field,backup_attachment_id:attachmentId(prior.attachment_id),expected_after_attachment_id:expected},company); }catch{}
        run('UPDATE change_sets SET status=?,after_json=?,verify_json=?,cache_json=?,error_text=?,applied_at=CURRENT_TIMESTAMP,verified_at=CURRENT_TIMESTAMP WHERE id=?',['failed',JSON.stringify(after),JSON.stringify(verification),JSON.stringify(cache),'Upload realizado, cache limpo, mas a releitura divergiu; rollback automático foi solicitado.',csId]);
        return res.status(409).json({ok:false,message:'A imagem foi enviada, mas a releitura do VEXA encontrou divergência. O sistema solicitou rollback automático.',changeset_id:csId,gateway,verification});
      }
      run('UPDATE change_sets SET status=?,after_json=?,verify_json=?,cache_json=?,applied_at=CURRENT_TIMESTAMP,verified_at=CURRENT_TIMESTAMP,final_ack_at=NULL WHERE id=?',['verified',JSON.stringify(after),JSON.stringify(verification),JSON.stringify(cache),csId]);
      const demandStatus=row.demand_id?markDemandTargetVerified(row.demand_id,row.post_id,csId):null;
      return res.json({ok:true,changeset_id:csId,status:'verified',change_kind:'media',gateway,cache,verification,after,demand_id:row.demand_id||null,demand_status:demandStatus,targets:row.demand_id?demandTargets(row.demand_id):[]});
    }
    if(changes.__taxonomy__){
      const spec=changes.__taxonomy__, prior=before.__taxonomy__||{};
      const gateway=await wpPost(`/tour/${row.post_id}/terms/apply`,{taxonomy:spec.taxonomy,slugs:normalizeSlugs(spec.slugs),expected:normalizeSlugs(prior.slugs)},company);
      const cache=gateway.cache||{ok:false,note:'O Gateway não retornou o status da limpeza de cache.'};
      const reread=await wpGet(`/tour/${row.post_id}`,company);
      const actual=termSlugsFromTour(reread,spec.taxonomy), expected=normalizeSlugs(spec.slugs), match=sameSlugSet(actual,expected);
      const verification={[spec.taxonomy]:{expected,actual,match}};
      const after={__taxonomy__:{taxonomy:spec.taxonomy,slugs:actual}};
      if(!match){
        run('UPDATE change_sets SET status=?,after_json=?,verify_json=?,cache_json=?,error_text=?,applied_at=CURRENT_TIMESTAMP,verified_at=CURRENT_TIMESTAMP WHERE id=?',['failed',JSON.stringify(after),JSON.stringify(verification),JSON.stringify(cache),'Cache limpo, mas a releitura da taxonomia encontrou divergência.',csId]);
        return res.status(409).json({ok:false,message:'O WordPress gravou os termos, mas a releitura do VEXA encontrou divergência.',changeset_id:csId,gateway,verification});
      }
      run('UPDATE change_sets SET status=?,after_json=?,verify_json=?,cache_json=?,applied_at=CURRENT_TIMESTAMP,verified_at=CURRENT_TIMESTAMP,final_ack_at=NULL WHERE id=?',['verified',JSON.stringify(after),JSON.stringify(verification),JSON.stringify(cache),csId]);
      const demandStatus=row.demand_id?markDemandTargetVerified(row.demand_id,row.post_id,csId):null;
      return res.json({ok:true,changeset_id:csId,status:'verified',change_kind:'taxonomy',gateway,cache,verification,after,demand_id:row.demand_id||null,demand_status:demandStatus,targets:row.demand_id?demandTargets(row.demand_id):[]});
    }
    const gateway=await wpPost(`/tour/${row.post_id}/apply`,{changes,expected:before},company);
    const cache=gateway.cache||{ok:false,pending:true,provider:'clp-varnish-cache',page_cache_plugin_purged:false,note:'Purge aguardando a Revisão 2.'};
    const reread=await wpGet(`/tour/${row.post_id}`,company); const verification={}; let ok=true;
    for(const [key,expected] of Object.entries(changes)){
      const actual=reread.meta?.[key] ?? '';
      const match=sameValue(actual,expected); verification[key]={expected,actual,match}; if(!match) ok=false;
    }
    if(!ok){
      let autoRollback=null;
      try{ autoRollback=await wpPost(`/tour/${row.post_id}/rollback`,{backup:before,expected_after:gateway.after||changes},company); }catch{}
      run('UPDATE change_sets SET status=?,after_json=?,verify_json=?,cache_json=?,error_text=?,applied_at=CURRENT_TIMESTAMP,verified_at=CURRENT_TIMESTAMP WHERE id=?',['failed',JSON.stringify(gateway.after||{}),JSON.stringify(verification),JSON.stringify(cache),'A releitura anterior ao purge encontrou divergência; rollback automático foi solicitado.',csId]);
      return res.status(409).json({ok:false,message:'O WordPress gravou, mas a releitura anterior ao purge encontrou divergência. O sistema solicitou rollback automático.',changeset_id:csId,gateway,verification,autoRollback});
    }
    run('UPDATE change_sets SET status=?,after_json=?,verify_json=?,cache_json=?,applied_at=CURRENT_TIMESTAMP,verified_at=CURRENT_TIMESTAMP,review2_at=NULL,final_ack_at=NULL,error_text=NULL WHERE id=?',['review2',JSON.stringify(gateway.after||changes),JSON.stringify(verification),JSON.stringify(cache),csId]);
    const demandStatus=row.demand_id?markDemandTargetVerified(row.demand_id,row.post_id,csId):null;
    res.json({ok:true,changeset_id:csId,status:'review2',gateway,cache,verification,after:gateway.after||changes,purge_pending:true,demand_id:row.demand_id||null,demand_status:demandStatus,targets:row.demand_id?demandTargets(row.demand_id):[]});
  }catch(e){
    if(Number.isInteger(csId)&&csId>0){
      const failedRow=one('SELECT demand_id FROM change_sets WHERE id=?',[csId]);
      const preWriteRejection=!failedRow?.demand_id && [400,403,409].includes(Number(e.status));
      run('UPDATE change_sets SET status=?,error_text=? WHERE id=?',[preWriteRejection?'preview':'failed',String(e.message||e),csId]);
    }
    next(e);
  }
});

app.post('/api/wordpress/changeset/:id/final-ack', async (req,res,next)=>{
  const csId=Number(req.params.id),row=one('SELECT * FROM change_sets WHERE id=?',[csId]);
  if(!row) return res.status(404).json({ok:false,message:'Change Set não encontrado.'});
  if(req.body?.verification_ack!==true) return res.status(400).json({ok:false,message:'Confirme que você conferiu o valor relido do WordPress antes de autorizar o purge.'});
  if(String(row.status)!=='review2') return res.status(409).json({ok:false,message:`O segundo OK exige aplicação + releitura sem purge. Status atual: ${row.status}.`});
  const preVerification=parseJson(row.verify_json,null);
  if(!allVerificationMatches(preVerification)) return res.status(409).json({ok:false,message:'A verificação anterior ao purge possui divergência. Faça rollback.'});
  try{
    const result=await purgeAndVerifyChangeSet(row);
    if(!allVerificationMatches(result.verification)){
      run('UPDATE change_sets SET verify_json=?,cache_json=?,error_text=? WHERE id=?',[JSON.stringify(result.verification),JSON.stringify(result.cache),'Purge executado, mas a releitura final encontrou divergência.',csId]);
      return res.status(409).json({ok:false,message:'O purge foi executado, mas a releitura final encontrou divergência. Faça rollback.',changeset_id:csId,...result});
    }
    run(`UPDATE change_sets SET status='applied',after_json=?,verify_json=?,cache_json=?,review2_at=COALESCE(review2_at,CURRENT_TIMESTAMP),verified_at=CURRENT_TIMESTAMP,final_ack_at=CURRENT_TIMESTAMP,error_text=NULL WHERE id=?`,[JSON.stringify(result.after),JSON.stringify(result.verification),JSON.stringify(result.cache),csId]);
    const demandStatus=row.demand_id?markDemandTargetApplied(row.demand_id,row.post_id,csId):null;
    res.json({ok:true,changeset_id:csId,status:'applied',review2_at:new Date().toISOString(),final_ack_at:new Date().toISOString(),demand_id:row.demand_id||null,demand_status:demandStatus,targets:row.demand_id?demandTargets(row.demand_id):[],...result});
  }catch(e){next(e);}
});

app.post('/api/wordpress/changeset/:id/rollback', async (req,res,next)=>{
  try{
    const csId=Number(req.params.id); const row=one('SELECT * FROM change_sets WHERE id=?',[csId]);
    if(!row) return res.status(404).json({ok:false,message:'Change Set não encontrado.'});
    if(!['review2','verified','applied'].includes(String(row.status))) return res.status(409).json({ok:false,message:'Rollback só é permitido para Change Set aplicado/verificado e ainda não revertido.'});
    const company=companyForChangeSet(row);
    if(row.demand_id) await ensureCacheCapableGateway(row.post_id,company);
    const normalizedRow=normalizePersistedChangeSetRow(row);
    const before=normalizedRow.before, after=Object.keys(normalizedRow.after).length?normalizedRow.after:normalizedRow.changes;
    if(before.__media__){
      const prior=before.__media__, applied=after.__media__||{};
      const gateway=await wpPost(`/tour/${row.post_id}/media/rollback`,{field:prior.field,backup_attachment_id:attachmentId(prior.attachment_id),expected_after_attachment_id:attachmentId(applied.attachment_id)},company);
      const reread=await wpGet(`/tour/${row.post_id}`,company);
      const expected=attachmentId(prior.attachment_id), actual=attachmentId(reread.meta?.[prior.field]), match=actual===expected;
      const verification={[prior.field]:{expected_attachment_id:expected,actual_attachment_id:actual,match}};
      if(!match) return res.status(409).json({ok:false,message:'Rollback da imagem executado, mas a releitura encontrou divergência.',gateway,verification});
      run('UPDATE change_sets SET status=?,verify_json=?,rolled_back_at=CURRENT_TIMESTAMP WHERE id=?',['rolled_back',JSON.stringify(verification),csId]);
      return res.json({ok:true,changeset_id:csId,status:'rolled_back',change_kind:'media',gateway,verification,note:'O attachment novo foi mantido na Biblioteca de Mídia; apenas a associação do campo foi revertida.'});
    }
    if(before.__taxonomy__){
      const prior=before.__taxonomy__, applied=after.__taxonomy__||{};
      const gateway=await wpPost(`/tour/${row.post_id}/terms/rollback`,{taxonomy:prior.taxonomy,backup:normalizeSlugs(prior.slugs),expected_after:normalizeSlugs(applied.slugs)},company);
      const reread=await wpGet(`/tour/${row.post_id}`,company);
      const actual=termSlugsFromTour(reread,prior.taxonomy), expected=normalizeSlugs(prior.slugs), match=sameSlugSet(actual,expected);
      const verification={[prior.taxonomy]:{expected,actual,match}};
      if(!match) return res.status(409).json({ok:false,message:'Rollback de taxonomia executado, mas a releitura encontrou divergência.',gateway,verification});
      run('UPDATE change_sets SET status=?,verify_json=?,rolled_back_at=CURRENT_TIMESTAMP WHERE id=?',['rolled_back',JSON.stringify(verification),csId]);
      return res.json({ok:true,changeset_id:csId,status:'rolled_back',change_kind:'taxonomy',gateway,verification});
    }
    const gateway=await wpPost(`/tour/${row.post_id}/rollback`,{backup:before,expected_after:after},company);
    const reread=await wpGet(`/tour/${row.post_id}`,company); const verification={}; let ok=true;
    for(const [key,expected] of Object.entries(before)){
      const actual=reread.meta?.[key] ?? '';
      const match=sameValue(actual,expected); verification[key]={expected,actual,match}; if(!match) ok=false;
    }
    if(!ok) return res.status(409).json({ok:false,message:'Rollback executado, mas a releitura encontrou divergência.',gateway,verification});
    run('UPDATE change_sets SET status=?,verify_json=?,rolled_back_at=CURRENT_TIMESTAMP WHERE id=?',['rolled_back',JSON.stringify(verification),csId]);
    const demandStatus=row.demand_id?markDemandTargetRolledBack(row.demand_id,row.post_id,csId):null;
    res.json({ok:true,changeset_id:csId,status:'rolled_back',gateway,verification,demand_id:row.demand_id||null,demand_status:demandStatus,targets:row.demand_id?demandTargets(row.demand_id):[]});
  }catch(e){next(e);}
});
app.get('/api/wordpress/changesets',(req,res)=>{const company=requestCompany(req);const base='SELECT id,company_code,destination_code,season_code,post_id,post_type,post_title,status,changes_json,before_json,proposed_json,source_json,edit_json,after_json,error_text,created_at,review1_at,review2_at,applied_at,rolled_back_at,demand_id FROM change_sets';const items=company?all(base+' WHERE company_code=? ORDER BY id DESC LIMIT 50',[company]):all(base+' ORDER BY id DESC LIMIT 50');res.json({items});});


function normalizeFormatInput(value){
  return decodeHtmlText(String(value??'')).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[–—]/g,'-').replace(/\s+/g,' ').trim().slice(0,240);
}
function formatMemoryEligible(fieldKey,inputValue,finalValue){
  const input=String(inputValue??''), final=String(finalValue??'');
  if(!fieldKey||!input.trim()||!final.trim()) return false;
  if(input.length>160||final.length>220) return false;
  if(/[<>\r\n]/.test(input)||/[<>\r\n]/.test(final)) return false;
  return true;
}
function findFormatMemory(demand,fieldKey,inputValue){
  const normalized=normalizeFormatInput(inputValue); if(!normalized)return null;
  return one(`SELECT * FROM format_memory WHERE company_code=? AND destination_code=? AND field_key=? AND input_normalized=? ORDER BY confirmations DESC,last_confirmed_at DESC LIMIT 1`,[String(demand.company_code||''),String(demand.destination_code||''),String(fieldKey),normalized]);
}
function learnFormatMemory(demand,fieldKey,inputValue,finalValue){
  if(!formatMemoryEligible(fieldKey,inputValue,finalValue)) return null;
  const company=String(demand.company_code||''),destination=String(demand.destination_code||''),input=String(inputValue??'').trim(),normalized=normalizeFormatInput(inputValue),final=String(finalValue??'').trim();
  const prior=one(`SELECT id,confirmed_value,confirmations FROM format_memory WHERE company_code=? AND destination_code=? AND field_key=? AND input_normalized=?`,[company,destination,String(fieldKey),normalized]);
  if(prior){
    const same=String(prior.confirmed_value??'')===final;
    run(`UPDATE format_memory SET input_text=?,confirmed_value=?,confirmations=?,last_confirmed_at=CURRENT_TIMESTAMP WHERE id=?`,[input,final,same?Number(prior.confirmations||1)+1:1,Number(prior.id)]);
    return {id:Number(prior.id),field_key:fieldKey,input_text:input,confirmed_value:final,confirmations:same?Number(prior.confirmations||1)+1:1,updated:true};
  }
  const id=run(`INSERT INTO format_memory(company_code,destination_code,field_key,input_text,input_normalized,confirmed_value,confirmations,created_at,last_confirmed_at) VALUES (?,?,?,?,?,?,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,[company,destination,String(fieldKey),input,normalized,final]);
  return {id,field_key:fieldKey,input_text:input,confirmed_value:final,confirmations:1,updated:false};
}
function sourceForDemandField(field,memory=null){
  return {kind:'slack_field',source_line:String(field?.source_line||''),requested_value:String(field?.raw_value??field?.value??''),parsed_value:String(field?.value??''),memory_applied:Boolean(memory),memory_id:memory?.id?Number(memory.id):null,memory_confirmations:memory?.confirmations?Number(memory.confirmations):0};
}
function demandMemoryNormalized(demand){return normalizeDemandText(`${demand.title||''} ${demand.body||''}`).slice(0,1800);}
function demandAliasText(demand){
  const generic=new Set([...DEMAND_STOPWORDS,'preco','valor','horario','operacao','duracao','saida','retorno','ajuste','ajustar','corrigir','trocar','mudou','mude','precisa','favor',normalizeDemandText(operatorMention())]);
  const base=normalizeDemandText(demand.title||'') || normalizeDemandText(String(demand.body||'').split(/\r?\n/)[0]||'');
  const words=base.split(' ').filter(w=>w.length>1&&!generic.has(w));
  return words.slice(0,10).join(' ').slice(0,120);
}
function memoryScoreForTour(demand,postId,query){
  const rows=all(`SELECT alias_text,normalized_text,confirmations FROM tour_match_memory WHERE company_code IS ? AND destination_code IS ? AND post_id=? ORDER BY confirmations DESC,last_confirmed_at DESC LIMIT 40`,[demand.company_code||null,demand.destination_code||null,postId]);
  const q=normalizeDemandText(query); let best=0,hits=0;
  for(const row of rows){
    const alias=normalizeDemandText(row.alias_text||''); let score=0;
    if(alias && q.includes(alias)) score=96;
    else{const sim=tokenSimilarity(q,row.normalized_text||''); if(sim>=.72)score=93;else if(sim>=.52)score=86;else if(sim>=.34)score=72;else if(sim>=.22)score=58;}
    if(score){score=Math.min(100,score+Math.min(4,Number(row.confirmations||1)-1));hits++;best=Math.max(best,score);}
  }
  return {score:best,hits};
}
function learnDemandTarget(demand,tour){
  const normalized=demandMemoryNormalized(demand); if(!normalized)return null;
  const alias=demandAliasText(demand);
  run(`INSERT INTO tour_match_memory(company_code,destination_code,post_id,post_title,alias_text,normalized_text,confirmations,created_at,last_confirmed_at) VALUES (?,?,?,?,?,?,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT(company_code,destination_code,post_id,normalized_text) DO UPDATE SET post_title=excluded.post_title,alias_text=excluded.alias_text,confirmations=tour_match_memory.confirmations+1,last_confirmed_at=CURRENT_TIMESTAMP`,[demand.company_code||null,demand.destination_code||null,Number(tour.id),decodeHtmlText(tour.title),alias,normalized]);
  return {alias,normalized};
}
function unlearnDemandTarget(demand,postId){
  const normalized=demandMemoryNormalized(demand); if(!normalized||!postId)return;
  const row=one(`SELECT id,confirmations FROM tour_match_memory WHERE company_code IS ? AND destination_code IS ? AND post_id=? AND normalized_text=?`,[demand.company_code||null,demand.destination_code||null,Number(postId),normalized]);
  if(!row)return;
  if(Number(row.confirmations||1)>1) run('UPDATE tour_match_memory SET confirmations=confirmations-1,last_confirmed_at=CURRENT_TIMESTAMP WHERE id=?',[row.id]);
  else run('DELETE FROM tour_match_memory WHERE id=?',[row.id]);
}
function demandTargets(demandId){
  return all(`SELECT dt.id,dt.demand_id,dt.post_id,dt.post_title,dt.position,dt.status,dt.last_changeset_id,dt.confirmed_at,dt.completed_at,
      cs.status AS changeset_status,cs.changes_json,cs.before_json,cs.scan_json,cs.after_json,cs.verify_json,cs.cache_json,cs.source_json,cs.proposed_json,cs.edit_json,cs.error_text,cs.review1_at,cs.review2_at,cs.applied_at,cs.verified_at,cs.final_ack_at
    FROM demand_targets dt LEFT JOIN change_sets cs ON cs.id=dt.last_changeset_id
    WHERE dt.demand_id=? ORDER BY dt.position,dt.id`,[Number(demandId)]).map(row=>({
      ...row,
      changes:parseJson(row.changes_json,null),
      before:parseJson(row.before_json,null),
      scan:parseJson(row.scan_json,null),
      after:parseJson(row.after_json,null),
      verification:parseJson(row.verify_json,null),
      cache:parseJson(row.cache_json,null),
      sources:parseJson(row.source_json,{}),
      proposed:parseJson(row.proposed_json,parseJson(row.changes_json,{})),
      edits:parseJson(row.edit_json,{})
    }));
}
function syncLegacyDemandTarget(demandId,targets){
  const first=targets?.[0]||null;
  run('UPDATE demands SET target_post_id=?,target_post_title=?,target_confirmed_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[first?.post_id||null,first?.post_title||null,first?.confirmed_at||null,Number(demandId)]);
}
async function replaceDemandTargets(demand,postIds=[]){
  const ids=[...new Set((postIds||[]).map(Number).filter(x=>Number.isInteger(x)&&x>0))].slice(0,30);
  const wpCompany=String(demand.company_code||'').trim();
  if(!wpCompany||!hasWpConnection(wpCompany)){const e=new Error(`A conexão WordPress de ${wpCompany||'esta empresa'} ainda não está configurada.`);e.status=409;throw e;}
  const existing=demandTargets(demand.id);
  const oldIds=new Set(existing.map(x=>Number(x.post_id)));
  const newIds=new Set(ids);
  for(const old of existing) if(!newIds.has(Number(old.post_id))) unlearnDemandTarget(demand,Number(old.post_id));
  const tours=[];
  for(const postId of ids){
    const tour=await wpGet(`/tour/${postId}`,wpCompany); tours.push(tour);
    if(!oldIds.has(postId)) learnDemandTarget(demand,{id:postId,title:tour.title});
  }
  const existingById=new Map(existing.map(x=>[Number(x.post_id),x]));
  run('DELETE FROM demand_targets WHERE demand_id=?',[demand.id]);
  tours.forEach((tour,i)=>{
    const prior=existingById.get(Number(tour.id));
    run(`INSERT INTO demand_targets(demand_id,post_id,post_title,position,status,last_changeset_id,confirmed_at,completed_at) VALUES (?,?,?,?,?,?,?,?)`,[demand.id,Number(tour.id),decodeHtmlText(tour.title),i,prior?.status||'confirmed',prior?.last_changeset_id||null,prior?.confirmed_at||new Date().toISOString(),prior?.completed_at||null]);
  });
  const targets=demandTargets(demand.id);
  syncLegacyDemandTarget(demand.id,targets);
  const allDone=targets.length&&targets.every(x=>x.status==='done');
  const nextStatus=targets.length?(allDone?'done':'review'):'confirm';
  run(`UPDATE demands SET status=?,proposal_json=NULL,resolved_at=${allDone?'CURRENT_TIMESTAMP':'NULL'},updated_at=CURRENT_TIMESTAMP WHERE id=?`,[nextStatus,demand.id]);
  return {targets,tours,status:nextStatus};
}
function updateDemandCompletionFromTargets(demandId){
  const targets=demandTargets(demandId);
  if(!targets.length){ run('UPDATE demands SET status=?,resolved_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?',['review',demandId]); return 'review'; }
  const pending=targets.filter(x=>x.status!=='done').length;
  const status=pending?'review':'done';
  run(`UPDATE demands SET status=?,resolved_at=${pending?'NULL':'CURRENT_TIMESTAMP'},updated_at=CURRENT_TIMESTAMP WHERE id=?`,[status,demandId]);
  return status;
}
function markDemandTargetVerified(demandId,postId,changesetId){
  run(`UPDATE demand_targets SET status='verification',last_changeset_id=?,completed_at=NULL WHERE demand_id=? AND post_id=?`,[Number(changesetId),Number(demandId),Number(postId)]);
  run(`UPDATE demands SET status='review',resolved_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?`,[Number(demandId)]);
  return 'review';
}
function markDemandTargetApplied(demandId,postId,changesetId){
  run(`UPDATE demand_targets SET status='done',last_changeset_id=?,completed_at=CURRENT_TIMESTAMP WHERE demand_id=? AND post_id=?`,[Number(changesetId),Number(demandId),Number(postId)]);
  return updateDemandCompletionFromTargets(demandId);
}
function markDemandTargetRolledBack(demandId,postId,changesetId){
  run(`UPDATE demand_targets SET status='confirmed',last_changeset_id=NULL,completed_at=NULL WHERE demand_id=? AND post_id=?`,[Number(demandId),Number(postId)]);
  run('UPDATE demands SET status=?,resolved_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?',['review',Number(demandId)]);
  return 'review';
}
function tourCandidateScore(tour,text){
  const q=normalizeDemandText(text), title=normalizeDemandText(tour.title), slug=normalizeDemandText(tour.slug);
  if(!title) return 0;
  if(q.includes(title)) return 100;
  if(slug && q.includes(slug)) return 98;
  const qTokens=new Set(demandTokens(q)), tTokens=demandTokens(title);
  if(!tTokens.length) return 0;
  const overlap=tTokens.filter(t=>qTokens.has(t)).length;
  const coverage=overlap/tTokens.length;
  const union=new Set([...qTokens,...tTokens]).size||1;
  const jaccard=overlap/union;
  let score=Math.round(coverage*72+jaccard*20);
  if(overlap===tTokens.length) score=Math.max(score,90);
  if(title.includes(q) && q.length>3) score=Math.max(score,82);
  return Math.min(100,score);
}
function normalizePriceInput(value){
  let v=String(value??'').trim();
  if(!v) return '';
  const cleaned=v.replace(/r\$/ig,'').replace(/\s/g,'');
  if(!/^[-+]?\d[\d.,]*$/.test(cleaned)) return v;
  let n=cleaned;
  if(n.includes(',')&&n.includes('.')) n=n.replace(/\./g,'').replace(',','.');
  else if(n.includes(',')) n=n.replace(',','.');
  const num=Number(n);
  return Number.isFinite(num)?num.toFixed(2):v;
}
function seasonFromLabel(label,fallback=''){
  const n=normalizeDemandText(label);
  if(n.includes('inverno')) return 'inverno';
  if(n.includes('verao')) return 'verao';
  return fallback;
}
function fieldFromDemandLabel(label,season){
  const raw=String(label||'').trim();
  if(/^[A-Za-z0-9_-]+$/.test(raw) && CREATE_META_KEYS.has(raw) && !REPEATER_SCHEMAS[raw]) return {key:raw,label:raw,price:/preco_\d+_valor_/.test(raw)};
  const n=normalizeDemandText(raw), s=seasonFromLabel(raw,season), base=n.replace(/\b(verao|inverno)\b/g,'').replace(/\s+/g,' ').trim();
  if(/^(operacao|dias de operacao|dias operacao)$/.test(base)) return s?{key:`operacao_${s}`,label:'Operação'}:null;
  if(/^(duracao|tempo de duracao)$/.test(base)) return s?{key:`duracao_${s}`,label:'Duração'}:null;
  if(/^(saida|horario de saida|horario saida)$/.test(base)) return s?{key:s==='verao'?'horario-de-saida-verao':'horario-de-saida-inverno',label:'Horário de saída'}:null;
  if(/^(retorno|horario de retorno|horario retorno)$/.test(base)) return s?{key:`horario_de_retorno_${s}`,label:'Horário de retorno'}:null;
  if(/^(descricao|descricao completa|texto do tour)$/.test(base)) return s?{key:`descricao_completa_${s}`,label:'Descrição completa'}:null;
  if(/^(altitude|altitude maxima|altitude máxima)$/.test(base)) return {key:'altitude',label:'Altitude'};
  if(/^(preco adulto|valor adulto|adulto|preco 1|valor 1)$/.test(base)) return s?{key:`preco_1_valor_${s}`,label:'Preço adulto',price:true}:null;
  if(/^(rotulo adulto|label adulto|preco 1 rotulo|rotulo 1)$/.test(base)) return s?{key:`preco_1_rotulo_${s}`,label:'Rótulo adulto'}:null;
  if(/^(preco crianca|valor crianca|crianca|preco 2|valor 2)$/.test(base)) return s?{key:`preco_2_valor_${s}`,label:'Preço criança',price:true}:null;
  if(/^(rotulo crianca|label crianca|preco 2 rotulo|rotulo 2)$/.test(base)) return s?{key:`preco_2_rotulo_${s}`,label:'Rótulo criança'}:null;
  if(/^(observacao de valores|observacoes de valores|observacao valores|observacoes valores)$/.test(base)) return s?{key:`observacoes_de_valores_${s}`,label:'Observações de valores'}:null;
  if(/^(titulo descricao|titulo da descricao|titulo do tour)$/.test(n)) return {key:'titulo-descricao-tour',label:'Título da descrição'};
  for(let i=1;i<=4;i++){
    if(n===`card ${i} titulo`||n===`titulo card ${i}`) return {key:`card-0${i}-titulo`,label:`Card ${i} título`};
    if(n===`card ${i} descricao`||n===`descricao card ${i}`) return {key:`card-0${i}-descricao`,label:`Card ${i} descrição`};
  }
  return null;
}
function extractDemandFields(demand,season){
  const fields=[],warnings=[],unmapped=[]; const used=new Set();
  const lines=String(demand.body||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  for(const original of lines){
    const line=original.replace(/^[-*•\d.)\s]+/,'').trim();
    const m=line.match(/^([^:=]{2,80})\s*[:=]\s*(.+)$/);
    if(!m) continue;
    const spec=fieldFromDemandLabel(m[1],season);
    if(!spec){ unmapped.push(original); continue; }
    const rawValue=m[2].trim(); let value=rawValue; if(spec.price)value=normalizePriceInput(value);
    if(used.has(spec.key)){warnings.push(`O campo ${spec.key} apareceu mais de uma vez; foi mantido o último valor.`); const i=fields.findIndex(x=>x.key===spec.key); if(i>=0)fields.splice(i,1);}
    used.add(spec.key); fields.push({key:spec.key,label:spec.label,value,raw_value:rawValue,source_line:original});
  }
  if(!season && lines.some(l=>/\b(operacao|duracao|saida|retorno|preco|valor|descricao)\b/i.test(normalizeDemandText(l)))) warnings.push('A temporada não ficou clara. Campos sazonais só são extraídos quando Verão ou Inverno está definido.');
  return {fields,warnings,unmapped_lines:unmapped};
}

function stripHtmlForDemand(value){
  return String(value??'').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/&nbsp;/gi,' ').replace(/\s+/g,' ').trim();
}
function demandRemovalKeywords(term){
  const base=normalizeDemandText(term); const out=new Set();
  if(base) out.add(base);
  if(base==='picnic'||base==='pic nic'||base==='piquenique') ['picnic','pic nic','piquenique'].forEach(x=>out.add(x));
  return [...out].filter(Boolean);
}
function extractDemandActions(demand,season){
  const raw=`${demand.title||''}\n${demand.body||''}`;
  const normalized=normalizeDemandText(raw);
  if(!/\b(retirar|remover|tirar|excluir)\b/.test(normalized)) return [];
  const m=raw.match(/\b(?:retirar|remover|tirar|excluir)\s+(.+?)(?=\s+(?:dos?|das?)\s+tours?\b|\s+(?:na|no|do|da)\s+(?:parte|descri|itiner)|[.;\n]|$)/i);
  let term=String(m?.[1]||'').trim().replace(/^(?:o|a|os|as)\s+/i,'').trim();
  if(!term||term.length>80) return [];
  const scopes=[];
  if(/\b(descritivo|descricao|descrição|texto do tour)\b/i.test(raw)) scopes.push('description');
  if(/\bitiner[aá]rio\b/i.test(raw)) scopes.push('itinerary');
  if(!scopes.length) return [];
  return [{type:'remove_content',term,keywords:demandRemovalKeywords(term),scopes,season:season||''}];
}
function demandContainsKeyword(value,keywords=[]){
  const n=normalizeDemandText(stripHtmlForDemand(value));
  return keywords.some(k=>n.includes(normalizeDemandText(k)));
}
function cleanDemandTextPiece(value,keywords=[]){
  const raw=String(value??'');
  if(!demandContainsKeyword(raw,keywords)) return {value:raw,changed:false};
  const pieces=raw.split(/(?<=[.!?])\s+|<br\s*\/?>|\r?\n+/i);
  if(pieces.length>1){
    const kept=pieces.filter(piece=>piece.trim()&&!demandContainsKeyword(piece,keywords));
    if(kept.length<pieces.filter(x=>x.trim()).length) return {value:kept.join(' ').replace(/\s{2,}/g,' ').trim(),changed:true};
  }
  const plain=stripHtmlForDemand(raw),wordCount=plain.split(/\s+/).filter(Boolean).length;
  if(wordCount<=14) return {value:'',changed:true};
  let out=raw;
  for(const kw of keywords){
    const n=normalizeDemandText(kw);
    if(n==='picnic'||n==='pic nic'||n==='piquenique') out=out.replace(/\b(?:pic[\s-]?nic|piquenique)\b/gi,'');
    else if(kw) out=out.replace(new RegExp(String(kw).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),'');
  }
  return {value:out.replace(/\s{2,}/g,' ').replace(/\s+([,.;:!?])/g,'$1').trim(),changed:out!==raw};
}
function cleanDemandRichText(value,keywords=[]){
  let raw=String(value??''),changed=false,matchedBlock=false;
  const blockRe=/<(p|li|div)(\b[^>]*)>([\s\S]*?)<\/\1>/gi;
  raw=raw.replace(blockRe,(full,tag,attrs,inner)=>{
    if(!demandContainsKeyword(inner,keywords)) return full;
    matchedBlock=true;
    const cleaned=cleanDemandTextPiece(inner,keywords);
    if(!cleaned.changed) return full;
    changed=true;
    return stripHtmlForDemand(cleaned.value)?`<${tag}${attrs}>${cleaned.value}</${tag}>`:'';
  });
  if(!matchedBlock&&demandContainsKeyword(raw,keywords)){
    const cleaned=cleanDemandTextPiece(raw,keywords); raw=cleaned.value; changed=cleaned.changed;
  }
  return {value:raw.replace(/(?:\s*<p[^>]*>\s*<\/p>\s*)+/gi,'').trim(),changed};
}
function repeaterObject(value){
  if(Array.isArray(value)) return Object.fromEntries(value.map((row,i)=>[`item-${i}`,plainObject(row)?row:{}]));
  return plainObject(value)?value:{};
}
function cleanDemandItinerary(value,keywords=[],season=''){
  const source=repeaterObject(value),rows=[]; let changed=false,removedItems=0,editedItems=0;
  const entries=Object.entries(source).sort((a,b)=>(Number(String(a[0]).replace(/\D/g,''))||0)-(Number(String(b[0]).replace(/\D/g,''))||0));
  for(const [,row0] of entries){
    const row={...(plainObject(row0)?row0:{})};
    const rowSeason=String(row.exibir_na_temporada||'');
    const inScope=!season||!rowSeason||rowSeason==='ambos'||rowSeason===season;
    if(inScope&&demandContainsKeyword(row.atividade||'',keywords)){
      const cleaned=cleanDemandRichText(row.atividade||'',keywords);
      if(cleaned.changed){
        changed=true;
        if(!stripHtmlForDemand(cleaned.value)){removedItems++;continue;}
        row.atividade=cleaned.value;editedItems++;
      }
    }
    rows.push(row);
  }
  const output={}; rows.forEach((row,i)=>output[`item-${i}`]=row);
  return {value:output,changed,removedItems,editedItems,beforeCount:entries.length,afterCount:rows.length};
}

function demandFieldHumanLabel(key){
  return ({
    '__title__':'Título do tour','titulo-descricao-tour':'Título da descrição',
    'descricao_completa_verao':'Descrição completa (verão)','descricao_completa_inverno':'Descrição completa (inverno)',
    'tour_inclusos':'Inclusos','tour_nao-inclusos':'Não inclusos','o-que-levar':'O que levar','tour-itinerario':'Itinerário','avisos':'Avisos',
    'operacao_verao':'Operação (verão)','operacao_inverno':'Operação (inverno)','altitude':'Altitude'
  }[key]||key);
}
function demandKeywordCount(value,keywords=[]){
  const text=normalizeDemandText(stripHtmlForDemand(value));
  let total=0;
  for(const kw of keywords){
    const needle=normalizeDemandText(kw); if(!needle) continue;
    let pos=0; while((pos=text.indexOf(needle,pos))!==-1){total++;pos+=Math.max(1,needle.length);}
  }
  return total;
}
function demandSnippet(value,keywords=[]){
  const plain=stripHtmlForDemand(value).replace(/\s+/g,' ').trim();
  if(!plain)return '';
  const norm=normalizeDemandText(plain); let idx=-1;
  for(const kw of keywords){const i=norm.indexOf(normalizeDemandText(kw));if(i>=0&&(idx<0||i<idx))idx=i;}
  if(idx<0)return plain.slice(0,180);
  const start=Math.max(0,idx-70),end=Math.min(plain.length,idx+120);
  return `${start?'…':''}${plain.slice(start,end).trim()}${end<plain.length?'…':''}`;
}
function scanDemandOccurrences(demand,analysis,tour){
  const scans=[];
  for(const action of (analysis?.actions||[])){
    if(action.type!=='remove_content')continue;
    const keywords=action.keywords||[action.term],season=action.season||analysis?.season||inferSeason(demand);
    const requested=new Set();
    if(action.scopes?.includes('description')){
      if(season)requested.add(`descricao_completa_${season}`);else{requested.add('descricao_completa_verao');requested.add('descricao_completa_inverno');}
    }
    if(action.scopes?.includes('itinerary'))requested.add('tour-itinerario');
    const occurrences=[]; let valuesScanned=0;
    const push=(root,path,value)=>{
      valuesScanned++;
      const count=demandKeywordCount(value,keywords); if(!count)return;
      occurrences.push({field:root,label:demandFieldHumanLabel(root),path,count,snippet:demandSnippet(value,keywords),in_requested_scope:requested.has(root)});
    };
    push('__title__','Título',tour.title||'');
    for(const [key,value] of Object.entries(tour.meta||{})){
      if(scalar(value)){push(key,demandFieldHumanLabel(key),value);continue;}
      if(REPEATER_SCHEMAS[key]&&(plainObject(value)||Array.isArray(value))){
        const rows=repeaterObject(value);
        for(const [itemKey,row] of Object.entries(rows)){
          for(const [subKey,subValue] of Object.entries(row||{})) if(scalar(subValue)) push(key,`${itemKey} · ${subKey}`,subValue);
        }
      }
    }
    const totalOccurrences=occurrences.reduce((n,x)=>n+Number(x.count||0),0);
    const outside=occurrences.filter(x=>!x.in_requested_scope);
    scans.push({term:action.term,keywords,season,requested_fields:[...requested],values_scanned:valuesScanned,total_occurrences:totalOccurrences,matched_locations:occurrences.length,outside_scope_locations:outside.length,occurrences});
  }
  return {actions:scans,total_occurrences:scans.reduce((n,x)=>n+x.total_occurrences,0),matched_locations:scans.reduce((n,x)=>n+x.matched_locations,0),outside_scope_locations:scans.reduce((n,x)=>n+x.outside_scope_locations,0)};
}

function buildDemandAutoChanges(demand,analysis,tour){
  const changes={},proposed={},sources={},notes=[],warnings=[];
  for(const f of (analysis?.fields||[])){
    const rawValue=f.raw_value??f.value;
    const memory=findFormatMemory(demand,f.key,rawValue);
    const value=memory?String(memory.confirmed_value??f.value):f.value;
    changes[f.key]=value; proposed[f.key]=value; sources[f.key]=sourceForDemandField(f,memory);
    if(memory) notes.push(`${f.key}: padrão aprendido aplicado automaticamente (${JSON.stringify(rawValue)} → ${JSON.stringify(value)}).`);
  }
  for(const action of (analysis?.actions||[])){
    if(action.type!=='remove_content') continue;
    const season=action.season||analysis?.season||inferSeason(demand);
    const actionText=`Retirar “${action.term}” de ${(action.scopes||[]).map(x=>x==='description'?'descrição':x==='itinerary'?'itinerário':x).join(' e ')}`;
    if(action.scopes?.includes('description')){
      const keys=season?[`descricao_completa_${season}`]:['descricao_completa_verao','descricao_completa_inverno'];
      for(const key of keys){
        const current=tour.meta?.[key]??'';
        const cleaned=cleanDemandRichText(current,action.keywords||[action.term]);
        if(cleaned.changed){changes[key]=cleaned.value;proposed[key]=cleaned.value;sources[key]={kind:'slack_action',requested_action:actionText,requested_value:action.term,source_line:String(demand.body||'')};notes.push(`${key}: removido conteúdo relacionado a “${action.term}”.`);}
      }
    }
    if(action.scopes?.includes('itinerary')){
      const key='tour-itinerario',current=tour.meta?.[key]??{};
      const cleaned=cleanDemandItinerary(current,action.keywords||[action.term],season);
      if(cleaned.changed){changes[key]=cleaned.value;proposed[key]=cleaned.value;sources[key]={kind:'slack_action',requested_action:actionText,requested_value:action.term,source_line:String(demand.body||'')};notes.push(`${key}: ${cleaned.removedItems} item(ns) removido(s), ${cleaned.editedItems} item(ns) ajustado(s).`);}
    }
  }
  const scan=scanDemandOccurrences(demand,analysis,tour);
  if((analysis?.actions||[]).length&&!Object.keys(changes).length) warnings.push('A instrução foi reconhecida, mas o conteúdo indicado não foi encontrado neste tour.');
  if(scan.outside_scope_locations>0) warnings.push(`A varredura encontrou ${scan.outside_scope_locations} local(is) com o termo fora dos campos solicitados. Eles serão mostrados na Revisão 1 e não serão alterados automaticamente.`);
  return {changes,proposed,sources,notes,warnings,scan};
}

async function createDemandPreviewForTarget(demand,postId,analysis,tourInput=null){
  const target=one('SELECT * FROM demand_targets WHERE demand_id=? AND post_id=?',[Number(demand.id),Number(postId)]);
  if(!target) throw Object.assign(new Error('Este tour não está confirmado nesta demanda.'),{status:409});
  if(target.last_changeset_id){
    const existing=one('SELECT * FROM change_sets WHERE id=?',[Number(target.last_changeset_id)]);
    if(existing&&['preview','review1','review2','approved','verified','applied'].includes(String(existing.status))) return {prepared:true,reused:true,changeset_id:Number(existing.id),changes:parseJson(existing.changes_json,{}),proposed:parseJson(existing.proposed_json,parseJson(existing.changes_json,{})),sources:parseJson(existing.source_json,{}),edits:parseJson(existing.edit_json,{}),before:parseJson(existing.before_json,{}),scan:parseJson(existing.scan_json,null),warnings:[]};
  }
  const company=resolveWpCompany(demand.company_code,demand.id);
  const tour=tourInput||await wpGet(`/tour/${Number(postId)}`,company);
  const plan=buildDemandAutoChanges(demand,analysis,tour);
  const problem=validateDemandChanges(plan.changes);
  if(problem) return {prepared:false,message:plan.warnings?.[0]||problem,warnings:plan.warnings||[]};
  const before={}; for(const key of Object.keys(plan.changes)) before[key]=tour.meta?.[key]??'';
  const csId=run(`INSERT INTO change_sets(post_id,post_type,post_title,status,changes_json,before_json,scan_json,demand_id,source_json,proposed_json,edit_json,company_code,destination_code,season_code) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[Number(postId),tour.post_type,tour.title,'preview',JSON.stringify(plan.changes),JSON.stringify(before),JSON.stringify(plan.scan||{}),Number(demand.id),JSON.stringify(plan.sources||{}),JSON.stringify(plan.proposed||plan.changes),JSON.stringify({}),company,String(demand.destination_code||''),String(demand.season_code||analysis?.season||'')]);
  run(`UPDATE demand_targets SET status='review1',last_changeset_id=?,completed_at=NULL WHERE demand_id=? AND post_id=?`,[csId,Number(demand.id),Number(postId)]);
  return {prepared:true,reused:false,changeset_id:csId,changes:plan.changes,proposed:plan.proposed||plan.changes,sources:plan.sources||{},edits:{},before,scan:plan.scan||{},notes:plan.notes,warnings:plan.warnings||[]};
}
async function prepareDemandTargets(demand,targets,tours,analysis){
  const byId=new Map((tours||[]).map(t=>[Number(t.id),t])),results=[];
  for(const target of (targets||[])){
    if(target.status==='done') {results.push({post_id:Number(target.post_id),prepared:true,reused:true,done:true});continue;}
    const result=await createDemandPreviewForTarget(demand,Number(target.post_id),analysis,byId.get(Number(target.post_id))||null);
    results.push({post_id:Number(target.post_id),post_title:target.post_title,...result});
  }
  const fresh=demandTargets(demand.id);
  const firstPrepared=fresh.find(t=>t.last_changeset_id)||null;
  if(firstPrepared){
    const cs=one('SELECT changes_json FROM change_sets WHERE id=?',[Number(firstPrepared.last_changeset_id)]);
    run('UPDATE demands SET target_post_id=?,target_post_title=?,proposal_json=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[Number(firstPrepared.post_id),firstPrepared.post_title,JSON.stringify({changes:parseJson(cs?.changes_json,{}),changeset_id:Number(firstPrepared.last_changeset_id),post_id:Number(firstPrepared.post_id)}),'review',Number(demand.id)]);
  }
  return {targets:fresh,results};
}

function suggestedNewTourTitle(demand){
  let t=String(demand.title||'').trim().replace(/^\s*(novo|nova)\s+(tour|passeio)\s*[:\-–—]?\s*/i,'').replace(/^\s*(incluir|inclusao de|inclusão de)\s+(tour|passeio)\s*[:\-–—]?\s*/i,'').trim();
  return t||String(demand.title||'').trim();
}
async function analyzeDemandRecord(demand){
  const season=inferSeason(demand), action=demand.type==='new_tour'?'new_tour':'portfolio_update';
  const query=`${demand.title}\n${demand.body}`;
  const analysis={action,season,fields:[],actions:[],warnings:[],unmapped_lines:[],candidates:[],scope_candidates:[],suggested_title:suggestedNewTourTitle(demand)};
  if(!demand.destination_code){
    analysis.scope_candidates=scopeCandidatesForText(query,demand.company_code||'');
    if(!analysis.scope_candidates.length) analysis.warnings.push(demand.company_code?'A empresa veio identificada na demanda, mas a operação precisa ser confirmada antes de localizar o tour.':`O canal é misto e a empresa/operação não ficou clara. Confirme uma das operações (${all('SELECT name FROM destinations WHERE active=1 ORDER BY name').map(r=>r.name).join(', ')||'nenhuma cadastrada'}) antes de localizar o tour.`);
    else analysis.warnings.push('Confirme a empresa/operação sugerida antes de localizar o tour. Essa confirmação será aprendida para próximas demandas semelhantes.');
  }
  if(action==='portfolio_update'){
    const wpCompany=String(demand.company_code||'').trim();
    if(!demand.destination_code){
      // Canal misto: primeiro confirmamos a operação para não comparar com o WordPress errado.
    }else if(!wpCompany || !hasWpConnection(wpCompany)){
      analysis.warnings.push(`A conexão WordPress de ${demand.company_code||'esta empresa'} ainda não está configurada.`);
    }else{
      const pt=wpPostType(wpCompany)||'tours';
      const list=await wpGet(`/tours?post_type=${encodeURIComponent(pt)}`,wpCompany);
      analysis.candidates=(list.items||[]).map(t=>{const title=decodeHtmlText(t.title),base=tourCandidateScore({...t,title},query),mem=memoryScoreForTour(demand,Number(t.id),query);return {...t,title,score:Math.max(base,mem.score),base_score:base,memory_score:mem.score,memory_hits:mem.hits};}).filter(t=>t.score>0).sort((a,b)=>b.score-a.score||String(a.title).localeCompare(String(b.title))).slice(0,5);
    }
    const parsed=extractDemandFields(demand,season); Object.assign(analysis,parsed);
    analysis.actions=extractDemandActions(demand,season);
    if(demand.destination_code&&!analysis.candidates.length&&wpCompany&&hasWpConnection(wpCompany)) analysis.warnings.push('Nenhum tour semelhante foi encontrado automaticamente. Escolha o tour manualmente.');
    if(!analysis.fields.length&&!analysis.actions.length) analysis.warnings.push('Nenhuma alteração estruturada foi reconhecida. Use linhas como “Operação: ...”, “Saída: ...” ou descreva uma ação clara como “retirar picnic do descritivo e itinerário”.');
    if(analysis.actions.length) analysis.warnings.push(`O VEXA reconheceu ${analysis.actions.length} ação textual e vai preparar o antes/depois separadamente para cada tour confirmado.`);
  } else { if(!season) analysis.warnings.push('A temporada do novo tour não ficou clara e deverá ser selecionada no formulário.'); }
  return analysis;
}
function validateDemandChanges(changes){
  if(!changes||typeof changes!=='object'||Array.isArray(changes)||!Object.keys(changes).length) return 'Selecione ao menos um campo proposto.';
  if(Object.keys(changes).length>10) return 'A demanda pode gerar no máximo 10 campos por Change Set.';
  for(const [key,value] of Object.entries(changes)){
    if(!/^[A-Za-z0-9_-]+$/.test(key)||key.startsWith('_')) return `Campo inválido: ${key}`;
    const problem=validateChangeValue(key,value);
    if(problem) return problem;
    if(scalar(value)&&String(value??'').length>30000) return `Valor muito longo em ${key}.`;
  }
  return null;
}

app.get('/api/demands',(req,res)=>{
  const status=String(req.query.status||'');
  const sql=status?'SELECT * FROM demands WHERE status=? ORDER BY id DESC':'SELECT * FROM demands ORDER BY id DESC';
  const items=status?all(sql,[status]):all(sql);
  res.json({items:items.map(x=>{const targets=demandTargets(x.id);return {...x,analysis:parseJson(x.analysis_json,null),proposal:parseJson(x.proposal_json,null),targets,target_count:targets.length,target_titles:targets.map(t=>t.post_title)};})});
});
app.get('/api/demands/:id',(req,res)=>{
  const row=one('SELECT * FROM demands WHERE id=?',[Number(req.params.id)]); if(!row)return res.status(404).json({ok:false,message:'Demanda não encontrada.'});
  const slackMessages=row.source==='slack'?all(`SELECT channel_id,root_ts,message_ts,user_id,requester,text,is_root,mentioned_target,created_at FROM slack_demand_message_links WHERE demand_id=? ORDER BY CAST(message_ts AS REAL),id`,[row.id]):[];
  const targets=demandTargets(row.id);
  res.json({...row,analysis:parseJson(row.analysis_json,null),proposal:parseJson(row.proposal_json,null),targets,target_count:targets.length,target_titles:targets.map(t=>t.post_title),slack_messages:slackMessages,slack_list:parseJson(row.source_list_json,null),slack_companies:parseJson(row.source_companies_json,[])});
});
app.post('/api/demands/:id/seen',(req,res)=>{
  const id=Number(req.params.id),row=one('SELECT id FROM demands WHERE id=?',[id]);
  if(!row) return res.status(404).json({ok:false,message:'Demanda não encontrada.'});
  run('UPDATE demands SET seen_at=COALESCE(seen_at,CURRENT_TIMESTAMP) WHERE id=?',[id]);
  res.json({ok:true,id});
});
app.post('/api/demands',(req,res)=>{
  const title=String(req.body?.title||'').trim(),body=String(req.body?.body||'').trim();
  if(!title||!body)return res.status(400).json({ok:false,message:'Título e conteúdo são obrigatórios.'});
  const type=['portfolio_update','new_tour'].includes(String(req.body?.type))?String(req.body.type):'portfolio_update';
  const id=run(`INSERT INTO demands(company_code,destination_code,season_code,source,requester,title,body,type,status,updated_at) VALUES (?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`,[req.body?.company_code||null,req.body?.destination_code||null,req.body?.season_code||null,'manual',req.body?.requester||operatorMention(),title,body,type,'new']);
  res.status(201).json({ok:true,id});
});
app.post('/api/demands/:id/analyze',async(req,res,next)=>{try{
  const id=Number(req.params.id),demand=one('SELECT * FROM demands WHERE id=?',[id]); if(!demand)return res.status(404).json({ok:false,message:'Demanda não encontrada.'});
  const analysis=await analyzeDemandRecord(demand);
  const selected=demandTargets(id);
  const status=(demand.company_code&&!hasWpConnection(demand.company_code))?'waiting_wp':(analysis.action==='portfolio_update'?(selected.length?'review':'confirm'):'review');
  run('UPDATE demands SET status=?,analysis_json=?,analyzed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?',[status,JSON.stringify(analysis),id]);
  res.json({ok:true,id,status,analysis,targets:selected});
}catch(e){next(e);}});
app.post('/api/demands/:id/scope',async(req,res,next)=>{try{
  const id=Number(req.params.id),destinationCode=String(req.body?.destination_code||'').trim();
  const demand=one('SELECT * FROM demands WHERE id=?',[id]); if(!demand)return res.status(404).json({ok:false,message:'Demanda não encontrada.'});
  const dest=one('SELECT d.code,d.name,d.company_code,c.name AS company_name FROM destinations d JOIN companies c ON c.code=d.company_code WHERE d.code=? AND d.active=1',[destinationCode]);
  if(!dest)return res.status(400).json({ok:false,message:'Selecione uma operação válida.'});
  if(demand.destination_code&&demand.destination_code!==destinationCode)unlearnDemandScope(demand,demand.destination_code);
  for(const target of demandTargets(id)) unlearnDemandTarget(demand,Number(target.post_id));
  run('DELETE FROM demand_targets WHERE demand_id=?',[id]);
  const memory=learnDemandScope(demand,destinationCode);
  const season=singleSeasonFor(destinationCode)||inferSeason({...demand,destination_code:destinationCode});
  run('UPDATE demands SET company_code=?,destination_code=?,season_code=?,target_post_id=NULL,target_post_title=NULL,target_confirmed_at=NULL,proposal_json=NULL,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[dest.company_code,dest.code,season||null,'new',id]);
  const updated=one('SELECT * FROM demands WHERE id=?',[id]); const analysis=await analyzeDemandRecord(updated); const status=statusForDemandAnalysis(updated,analysis);
  run('UPDATE demands SET status=?,analysis_json=?,analyzed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?',[status,JSON.stringify(analysis),id]);
  res.json({ok:true,id,status,scope:{destination_code:dest.code,destination_name:dest.name,company_code:dest.company_code,company_name:dest.company_name},analysis,memory});
}catch(e){next(e);}});

app.post('/api/demands/:id/targets',async(req,res,next)=>{try{
  const id=Number(req.params.id),demand=one('SELECT * FROM demands WHERE id=?',[id]); if(!demand)return res.status(404).json({ok:false,message:'Demanda não encontrada.'});
  const raw=Array.isArray(req.body?.post_ids)?req.body.post_ids:[];
  const ids=[...new Set(raw.map(Number).filter(x=>Number.isInteger(x)&&x>0))];
  if(ids.length>30)return res.status(400).json({ok:false,message:'Uma demanda pode vincular no máximo 30 tours.'});
  const result=await replaceDemandTargets(demand,ids);
  const analysis=await analyzeDemandRecord(demand);
  run('UPDATE demands SET analysis_json=?,analyzed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?',[JSON.stringify(analysis),id]);
  const prepared=ids.length?await prepareDemandTargets(demand,result.targets,result.tours,analysis):{targets:result.targets,results:[]};
  res.json({ok:true,id,status:ids.length?'review':result.status,targets:prepared.targets,preparation:prepared.results,analysis});
}catch(e){next(e);}});
app.post('/api/demands/:id/target',async(req,res,next)=>{try{
  const id=Number(req.params.id),postId=Number(req.body?.post_id); if(!Number.isInteger(postId)||postId<1)return res.status(400).json({ok:false,message:'Selecione um tour válido.'});
  const demand=one('SELECT * FROM demands WHERE id=?',[id]); if(!demand)return res.status(404).json({ok:false,message:'Demanda não encontrada.'});
  const ids=[...new Set([...demandTargets(id).map(x=>Number(x.post_id)),postId])];
  const result=await replaceDemandTargets(demand,ids);
  const target=result.targets.find(x=>Number(x.post_id)===postId); const tour=result.tours.find(x=>Number(x.id)===postId);
  res.json({ok:true,id,target:{id:postId,title:target?.post_title||decodeHtmlText(tour?.title||''),slug:tour?.slug||''},tour,targets:result.targets});
}catch(e){next(e);}});
app.post('/api/demands/:id/target/:postId/prepare',async(req,res,next)=>{try{
  const id=Number(req.params.id),postId=Number(req.params.postId),demand=one('SELECT * FROM demands WHERE id=?',[id]);
  if(!demand)return res.status(404).json({ok:false,message:'Demanda não encontrada.'});
  if(!Number.isInteger(postId)||postId<1)return res.status(400).json({ok:false,message:'Tour inválido.'});
  const analysis=await analyzeDemandRecord(demand);
  run('UPDATE demands SET analysis_json=?,analyzed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?',[JSON.stringify(analysis),id]);
  const result=await createDemandPreviewForTarget(demand,postId,analysis);
  res.json({ok:true,id,post_id:postId,...result,targets:demandTargets(id),analysis});
}catch(e){next(e);}});

app.post('/api/demands/:id/proposal/preview',async(req,res,next)=>{try{
  const demandId=Number(req.params.id),demand=one('SELECT * FROM demands WHERE id=?',[demandId]); if(!demand)return res.status(404).json({ok:false,message:'Demanda não encontrada.'});
  const postId=Number(req.body?.post_id||demand.target_post_id),changes=req.body?.changes;
  if(!Number.isInteger(postId)||postId<1)return res.status(400).json({ok:false,message:'Confirme ao menos um tour antes de criar a prévia.'});
  if(!one('SELECT id FROM demand_targets WHERE demand_id=? AND post_id=?',[demandId,postId])) return res.status(409).json({ok:false,message:'Este tour não está confirmado nesta demanda.'});
  const problem=validateDemandChanges(changes); if(problem)return res.status(400).json({ok:false,message:problem});
  const company=resolveWpCompany(demand.company_code,demand.id);
  const tour=await wpGet(`/tour/${postId}`,company),before={}; for(const key of Object.keys(changes))before[key]=tour.meta?.[key]??'';
  const analysis=await analyzeDemandRecord(demand),sources={};
  for(const key of Object.keys(changes)){const f=(analysis?.fields||[]).find(x=>x.key===key);if(f)sources[key]=sourceForDemandField(f,null);else sources[key]={kind:'manual_revision',requested_value:String(changes[key]??''),source_line:''};}
  const csId=run(`INSERT INTO change_sets(post_id,post_type,post_title,status,changes_json,before_json,scan_json,demand_id,source_json,proposed_json,edit_json,company_code,destination_code,season_code) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[postId,tour.post_type,tour.title,'preview',JSON.stringify(changes),JSON.stringify(before),JSON.stringify({actions:[],total_occurrences:0,matched_locations:0,outside_scope_locations:0}),demandId,JSON.stringify(sources),JSON.stringify(changes),JSON.stringify({}),company,String(demand.destination_code||''),String(demand.season_code||analysis?.season||'')]);
  run(`UPDATE demand_targets SET status='review1',last_changeset_id=?,completed_at=NULL WHERE demand_id=? AND post_id=?`,[csId,demandId,postId]);
  run('UPDATE demands SET target_post_id=?,target_post_title=?,proposal_json=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[postId,tour.title,JSON.stringify({changes,changeset_id:csId,post_id:postId}),'review',demandId]);
  res.status(201).json({ok:true,demand_id:demandId,changeset_id:csId,post:{id:postId,title:decodeHtmlText(tour.title),post_type:tour.post_type},before,changes,proposed:changes,sources,edits:{},status:'preview',review1_at:null,review2_at:null,targets:demandTargets(demandId)});
}catch(e){next(e);}});
app.post('/api/demands/:id/reopen',(req,res)=>{const id=Number(req.params.id),d=one('SELECT id FROM demands WHERE id=?',[id]);if(!d)return res.status(404).json({ok:false,message:'Demanda não encontrada.'});run('UPDATE demands SET status=?,resolved_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?',['review',id]);res.json({ok:true,id,status:'review'});});
app.get('/api/push/status',(req,res)=>res.json({ok:true,configured:true,public_key:getVapidPublicKey(),subscriptions:pushSubscriptionCount(req.auth?.user_id||'admin')}));
app.post('/api/push/subscribe',(req,res)=>{
  try{const result=savePushSubscription(req.auth?.user_id||'admin',req.body?.subscription,req.body?.device_label||req.headers['user-agent']||'');res.json({...result,subscriptions:pushSubscriptionCount(req.auth?.user_id||'admin')});}
  catch(e){res.status(400).json({ok:false,message:e.message});}
});
app.post('/api/push/unsubscribe',(req,res)=>{const endpoint=String(req.body?.endpoint||'');if(!endpoint)return res.status(400).json({ok:false,message:'Endpoint Push ausente.'});res.json({...removePushSubscription(endpoint),subscriptions:pushSubscriptionCount(req.auth?.user_id||'admin')});});
app.post('/api/push/test',async(req,res,next)=>{try{const results=await sendPushToAll({title:'VEXA HUB',body:'Notificações ativadas neste aparelho.',tag:'vexa-push-test',data:{url:'/'}},req.auth?.user_id||'admin');res.json({ok:true,results});}catch(e){next(e);}});

app.get('/api/memory/scopes',(_req,res)=>res.json({items:all(`SELECT s.*,d.name AS destination_name,c.name AS company_name FROM scope_match_memory s LEFT JOIN destinations d ON d.code=s.destination_code LEFT JOIN companies c ON c.code=s.company_code ORDER BY s.confirmations DESC,s.last_confirmed_at DESC LIMIT 300`)}));
app.delete('/api/memory/scopes/:id',(req,res)=>{const id=Number(req.params.id);const row=one('SELECT id FROM scope_match_memory WHERE id=?',[id]);if(!row)return res.status(404).json({ok:false,message:'Memória de operação não encontrada.'});run('DELETE FROM scope_match_memory WHERE id=?',[id]);res.json({ok:true,id});});
app.get('/api/memory/tours',(req,res)=>{
  const company=String(req.query.company_code||''),destination=String(req.query.destination_code||''); let sql='SELECT * FROM tour_match_memory',params=[],where=[];
  if(company){where.push('company_code=?');params.push(company);} if(destination){where.push('destination_code=?');params.push(destination);} if(where.length)sql+=' WHERE '+where.join(' AND ');
  sql+=' ORDER BY confirmations DESC,last_confirmed_at DESC LIMIT 300'; res.json({items:all(sql,params)});
});
app.delete('/api/memory/tours/:id',(req,res)=>{const id=Number(req.params.id);const row=one('SELECT id FROM tour_match_memory WHERE id=?',[id]);if(!row)return res.status(404).json({ok:false,message:'Memória não encontrada.'});run('DELETE FROM tour_match_memory WHERE id=?',[id]);res.json({ok:true,id});});
app.get('/api/memory/formats',(req,res)=>{
  const company=String(req.query.company_code||''),destination=String(req.query.destination_code||''); let sql='SELECT * FROM format_memory',params=[],where=[];
  if(company){where.push('company_code=?');params.push(company);} if(destination){where.push('destination_code=?');params.push(destination);} if(where.length)sql+=' WHERE '+where.join(' AND ');
  sql+=' ORDER BY confirmations DESC,last_confirmed_at DESC LIMIT 300'; res.json({items:all(sql,params)});
});
app.delete('/api/memory/formats/:id',(req,res)=>{const id=Number(req.params.id);const row=one('SELECT id FROM format_memory WHERE id=?',[id]);if(!row)return res.status(404).json({ok:false,message:'Memória de formatação não encontrada.'});run('DELETE FROM format_memory WHERE id=?',[id]);res.json({ok:true,id});});
app.get('/api/audits',(_req,res)=>res.json({items:all('SELECT * FROM audit_runs ORDER BY id DESC')}));
app.post('/api/audits',(req,res)=>{const url=String(req.body?.portfolio_url||'').trim();if(!/^https?:\/\//i.test(url))return res.status(400).json({ok:false,message:'Informe um link público válido.'});const id=run('INSERT INTO audit_runs(company_code,destination_code,season_code,portfolio_url,status) VALUES (?,?,?,?,?)',[req.body?.company_code||null,req.body?.destination_code||null,req.body?.season_code||null,url,'registered']);res.status(201).json({ok:true,id,status:'registered',note:'O link é registrado para auditoria. A leitura automática do conteúdo externo entra numa fase seguinte.'});});

app.use('/api',(_req,res)=>res.status(404).json({ok:false,message:'Endpoint não encontrado.'}));
app.use((error,_req,res,_next)=>{console.error('[vexa]',error.message);const status=error.status||(error.type==='entity.too.large'?413:500);const message=error.type==='entity.too.large'?'A imagem deve ter no máximo 12 MB.':error.message;res.status(status).json({ok:false,message,details:error.details||undefined});});
app.get('*',(_req,res)=>res.sendFile(path.join(publicDir,'index.html')));

let backgroundSlackRunning=false;
async function backgroundSlackTick(){
  if(backgroundSlackRunning)return;
  const settings=slackSettingsSafe(); if(!settings.has_token||!settings.channels.length||!settings.target_user_id)return;
  backgroundSlackRunning=true;
  try{const result=await syncSlackDemands();if(result.imported?.length)await notifyImportedDemands(result.imported);}catch(e){console.error('[slack-background]',e.message);}finally{backgroundSlackRunning=false;}
}
/**
 * Liga a sincronização periódica do Slack.
 *
 * Fica numa função exportada em vez de rodar na carga do módulo: importar o
 * app num teste não deve criar temporizador nem falar com o Slack.
 *
 * @returns {boolean} se a sincronização foi ligada
 */
export function startBackgroundSlackSync(){
  const enabled=process.env.NODE_ENV==='production'||String(process.env.BACKGROUND_SLACK_SYNC||'')==='1';
  if(!enabled) return false;
  const seconds=Math.max(60,Math.min(900,Number(process.env.SLACK_POLL_SECONDS||120)||120));
  setInterval(backgroundSlackTick,seconds*1000).unref();
  setTimeout(backgroundSlackTick,5000).unref();
  return true;
}

