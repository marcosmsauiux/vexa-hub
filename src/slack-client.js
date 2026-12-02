import { getConfig } from './db.js';
import { decryptSecret } from './secret-store.js';

function slackConfig(){
  return {
    token:(()=>{const enc=getConfig('slack_bot_token_enc','').trim();return enc?decryptSecret(enc,'slack:bot_token'):'';})(),
    targetUserId:getConfig('slack_target_user_id','').trim(),
    lookbackDays:Math.min(30,Math.max(1,Number(getConfig('slack_lookback_days','7'))||7))
  };
}

export function getSlackConfigSafe(){
  const c=slackConfig();
  return {has_token:Boolean(c.token),target_user_id:c.targetUserId,lookback_days:c.lookbackDays};
}

async function parseSlackResponse(response){
  const retryAfter=response.headers.get('retry-after');
  let body={};
  try{body=await response.json();}catch{body={ok:false,error:`http_${response.status}`};}
  if(response.status===429){
    throw Object.assign(new Error(`Slack limitou as requisições. Tente novamente em ${retryAfter||'alguns'} segundos.`),{status:429,details:{retry_after:retryAfter}});
  }
  if(!response.ok || !body?.ok){
    const code=body?.error||`http_${response.status}`;
    const scopeHint=code==='missing_scope'&&body?.needed?` Permissão necessária: ${body.needed}.`:'';
    throw Object.assign(new Error(`Slack respondeu com erro: ${code}.${scopeHint}`),{status:502,details:body,slack_error:code});
  }
  return body;
}

export async function slackApi(method,params={}){
  const c=slackConfig();
  if(!c.token) throw Object.assign(new Error('Configure o Bot Token do Slack primeiro.'),{status:400});
  const url=new URL(`https://slack.com/api/${method}`);
  for(const [k,v] of Object.entries(params)) if(v!==undefined && v!==null && v!=='') url.searchParams.set(k,String(v));
  let response;
  try{
    response=await fetch(url,{headers:{Authorization:`Bearer ${c.token}`,Accept:'application/json'},signal:AbortSignal.timeout(30000)});
  }catch(error){
    throw Object.assign(new Error(`Não foi possível alcançar o Slack: ${error.message}`),{status:502});
  }
  return parseSlackResponse(response);
}

export async function slackApiPost(method,payload={}){
  const c=slackConfig();
  if(!c.token) throw Object.assign(new Error('Configure o Bot Token do Slack primeiro.'),{status:400});
  let response;
  try{
    response=await fetch(`https://slack.com/api/${method}`,{
      method:'POST',
      headers:{Authorization:`Bearer ${c.token}`,Accept:'application/json','Content-Type':'application/json; charset=utf-8'},
      body:JSON.stringify(payload),
      signal:AbortSignal.timeout(30000)
    });
  }catch(error){
    throw Object.assign(new Error(`Não foi possível alcançar o Slack: ${error.message}`),{status:502});
  }
  return parseSlackResponse(response);
}

export async function slackAuthTest(){return slackApi('auth.test');}
export async function slackHistory(channel,{oldest,limit=100,cursor=''}={}){return slackApi('conversations.history',{channel,oldest,limit,cursor});}
export async function slackReplies(channel,ts,{oldest,limit=100,cursor=''}={}){return slackApi('conversations.replies',{channel,ts,oldest,limit,cursor});}
export async function slackUserInfo(user){return slackApi('users.info',{user});}
export async function slackListItemInfo(listId,id){return slackApiPost('slackLists.items.info',{list_id:listId,id});}
export async function slackListDownloadStart(listId){return slackApiPost('slackLists.download.start',{list_id:listId,format:'json',include_threads:true});}
export async function slackListDownloadGet(listId,jobId){return slackApiPost('slackLists.download.get',{list_id:listId,job_id:jobId,format:'json',include_threads:true});}
export async function slackDownloadJson(downloadUrl){
  const c=slackConfig();
  if(!c.token) throw Object.assign(new Error('Configure o Bot Token do Slack primeiro.'),{status:400});
  let response;
  try{
    response=await fetch(String(downloadUrl),{headers:{Authorization:`Bearer ${c.token}`,Accept:'application/json'},redirect:'follow',signal:AbortSignal.timeout(30000)});
  }catch(error){
    throw Object.assign(new Error(`Não foi possível baixar o export JSON da Slack List: ${error.message}`),{status:502});
  }
  if(!response.ok) throw Object.assign(new Error(`Slack retornou HTTP ${response.status} ao baixar a conversa da List.`),{status:502});
  const text=await response.text();
  try{return JSON.parse(text);}catch{throw Object.assign(new Error('O export da Slack List não retornou JSON válido.'),{status:502});}
}
