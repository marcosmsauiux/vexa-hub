import fs from 'node:fs';
import { all, one } from './db.js';
import { decryptSecret } from './secret-store.js';

function normalizeCompany(companyCode='') { return String(companyCode||'').trim(); }

function connection(companyCode='') {
  const code=normalizeCompany(companyCode);
  let row=code?one('SELECT * FROM wordpress_connections WHERE company_code=? AND active=1',[code]):null;
  if(!code){const rows=all('SELECT * FROM wordpress_connections WHERE active=1 ORDER BY company_code');if(rows.length===1)row=rows[0];}
  if(!row) return {companyCode:code,baseUrl:'',key:'',postType:'tours',safetyMode:'lab',expectedHost:'',allowedPostIds:[]};
  let key='';
  if(row.gateway_key_enc) key=decryptSecret(row.gateway_key_enc,`wp:${row.company_code}:gateway`);
  return {
    companyCode:String(row.company_code||''),
    baseUrl:String(row.base_url||'').replace(/\/$/,''),
    key,
    postType:String(row.post_type||'tours')||'tours',
    safetyMode:String(row.safety_mode||'lab'),
    expectedHost:String(row.expected_host||''),
    allowedPostIds:String(row.allowed_post_ids||'').split(',').map(x=>Number.parseInt(x.trim(),10)).filter(Number.isInteger)
  };
}

export function getWpConfigSafe(companyCode='') {
  const c=connection(companyCode);
  return { company_code:c.companyCode,base_url:c.baseUrl,post_type:c.postType,has_key:Boolean(c.key),safety:{mode:c.safetyMode,expected_host:c.expectedHost,allowed_post_ids:c.allowedPostIds} };
}

export function listWpConfigsSafe(){
  return all(`SELECT w.company_code,c.name AS company_name,w.base_url,w.post_type,w.safety_mode,w.expected_host,w.allowed_post_ids,w.active,w.updated_at,
    CASE WHEN COALESCE(w.gateway_key_enc,'')<>'' THEN 1 ELSE 0 END AS has_key
    FROM wordpress_connections w LEFT JOIN companies c ON c.code=w.company_code ORDER BY c.name,w.company_code`).map(r=>({
      company_code:r.company_code,company_name:r.company_name||r.company_code,base_url:r.base_url||'',post_type:r.post_type||'tours',has_key:Boolean(Number(r.has_key)),active:Boolean(Number(r.active)),updated_at:r.updated_at,
      safety:{mode:r.safety_mode||'lab',expected_host:r.expected_host||'',allowed_post_ids:String(r.allowed_post_ids||'').split(',').map(x=>Number.parseInt(x.trim(),10)).filter(Number.isInteger)}
    }));
}

export function hasWpConnection(companyCode=''){const c=connection(companyCode);return Boolean(c.companyCode&&c.baseUrl&&c.key);}
export function wpPostType(companyCode=''){return connection(companyCode).postType;}

async function parseResponse(response) {
  const text = await response.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!response.ok) throw Object.assign(new Error(body?.message || `WordPress respondeu ${response.status}`), { status: response.status, details: body });
  return body;
}

async function wpRequest(method, pathname, payload, companyCode='') {
  const c = connection(companyCode);
  if (!c.baseUrl) throw Object.assign(new Error(`Configure a URL do WordPress para ${c.companyCode||'a empresa selecionada'} primeiro.`), { status: 400 });
  if (!c.key) throw Object.assign(new Error(`Configure a chave do Gateway para ${c.companyCode||'a empresa selecionada'} primeiro.`), { status: 400 });
  const base = `${c.baseUrl}/wp-json/vexa/v1${pathname}`;
  const sep = base.includes('?') ? '&' : '?';
  const url = method === 'GET' ? `${base}${sep}zc_nocache=${Date.now()}` : base;
  let response;
  try {
    response = await fetch(url, {
      method,cache:'no-store',
      headers:{'X-Vexa-Key':c.key,'Accept':'application/json','Cache-Control':'no-cache, no-store','Pragma':'no-cache',...(payload!==undefined?{'Content-Type':'application/json'}:{})},
      body:payload!==undefined?JSON.stringify(payload):undefined,
      signal:AbortSignal.timeout(Number(process.env.REQUEST_TIMEOUT_MS||60000))
    });
  } catch (error) { throw Object.assign(new Error(`Não foi possível alcançar o WordPress (${c.companyCode}): ${error.message}`), { status: 502 }); }
  return parseResponse(response);
}

export async function wpUpload(pathname, { filePath, filename, mime, fields = {} }, companyCode='') {
  const c=connection(companyCode);
  if(!c.baseUrl)throw Object.assign(new Error('Configure a URL do WordPress primeiro.'),{status:400});
  if(!c.key)throw Object.assign(new Error('Configure a chave do Gateway primeiro.'),{status:400});
  if(!fs.existsSync(filePath))throw Object.assign(new Error('Arquivo temporário da imagem não foi encontrado.'),{status:410});
  const form=new FormData(); const bytes=fs.readFileSync(filePath); form.append('file',new Blob([bytes],{type:mime||'application/octet-stream'}),filename||'imagem');
  for(const [key,value] of Object.entries(fields))form.append(key,String(value??''));
  let response;
  try{response=await fetch(`${c.baseUrl}/wp-json/vexa/v1${pathname}`,{method:'POST',headers:{'X-Vexa-Key':c.key,'Accept':'application/json'},body:form,signal:AbortSignal.timeout(Number(process.env.REQUEST_TIMEOUT_MS||60000))});}
  catch(error){throw Object.assign(new Error(`Não foi possível enviar a imagem ao WordPress (${c.companyCode}): ${error.message}`),{status:502});}
  return parseResponse(response);
}

export function wpGet(pathname,companyCode=''){return wpRequest('GET',pathname,undefined,companyCode);}
export function wpPost(pathname,payload,companyCode=''){return wpRequest('POST',pathname,payload,companyCode);}
