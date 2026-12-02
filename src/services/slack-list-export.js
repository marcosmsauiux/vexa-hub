/**
 * Leitura do export de uma Slack List.
 *
 * O Slack entrega o conteúdo de uma List como JSON de forma instável: os
 * campos mudam de nome, a conversa de um item aparece em profundidades
 * diferentes, e o mesmo texto chega repetido com e sem autor identificado.
 * Este módulo é a camada que transforma isso em algo previsível.
 *
 * Tudo aqui é função pura, sem banco e sem rede. Era o maior bloco de lógica
 * dentro do arquivo de rotas, e é justamente a parte que mais precisa de
 * teste, porque o formato de entrada não está sob nosso controle.
 *
 * A única dependência de fora é a normalização de texto. A de conversa é
 * injetada em cleanSlackConversationMessages, porque resolve a menção ao
 * operador e isso depende de configuração.
 */

import { normalizeDemandText } from './demand-text.js';
export function normalizeRecordAlias(v){return String(v||'').trim().toLowerCase();}

export function recordAliasesFromObject(node){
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
    //
    // O `Rec` precisa casar com a caixa exata. Sem isso o padrão também casava
    // com os nomes de campo `record`, `record_id` e `recordid`, e o nome do
    // campo entrava como se fosse o identificador do registro. O efeito era o
    // índice de threads ficar com o alias errado, a busca exata falhar, e a
    // conversa deixar de se ligar ao registro sem erro nenhum.
    if(/^Rec[A-Za-z0-9_-]+$/.test(String(k||'').trim()))add(k);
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

export function objectRecordId(node){return recordAliasesFromObject(node)[0]||'';}

export function richTextPlain(node){
  if(node===null||node===undefined)return '';
  if(typeof node==='string')return node;
  if(Array.isArray(node))return node.map(richTextPlain).filter(Boolean).join('\n');
  if(typeof node!=='object')return String(node);
  if(typeof node.text==='string')return node.text;
  if(typeof node.url==='string'&&node.type==='link')return node.url;
  if(Array.isArray(node.elements))return node.elements.map(richTextPlain).filter(Boolean).join(node.type==='rich_text_section'?'':'\n');
  return '';
}

export function exportedMessageText(node){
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

export function exportedMessageUser(node){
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

export function exportedMessageRequester(node){
  for(const raw of [node?.user,node?.author,node?.sender,node?.creator]){
    if(!raw||typeof raw!=='object')continue;
    const name=String(raw.display_name||raw.real_name||raw.name||raw.username||'').trim(); if(name)return name;
  }
  return String(node?.user_name||node?.author_name||node?.sender_name||node?.creator_name||'').trim();
}

export function exportedMessageTs(node,index=0){
  for(const k of ['ts','message_ts','timestamp','created_timestamp','date_created','created_at','time_created','updated_at']){
    const raw=node?.[k]; if(raw===undefined||raw===null||raw==='')continue;
    if(typeof raw==='number')return String(raw>1e12?raw/1000:raw);
    const v=String(raw); if(/^\d+(?:\.\d+)?$/.test(v))return v;
    const parsed=Date.parse(v); if(Number.isFinite(parsed))return String(parsed/1000);
  }
  return String(1+index/1000);
}

export function isConversationPath(path=''){return /(^|\.|\[|_)(thread|conversation|comment|comments|reply|replies|message|messages|discussion|responses?)(\.|\[|_|$)/i.test(String(path||''));}

export function looksLikeExportedMessage(node,path=''){
  if(!node||typeof node!=='object'||Array.isArray(node))return false;
  const text=exportedMessageText(node); if(!text)return false;
  if(isConversationPath(path))return true;
  if(exportedMessageUser(node))return true;
  return ['ts','message_ts','timestamp','created_at','date_created'].some(k=>node[k]!==undefined);
}

export function collectExportedThreadMessages(recordNode){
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

export function exportNodeTitle(node){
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

export function summarizeListExportShape(payload){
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

export function indexListExportThreads(payload){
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

export function matchListConversation(index,recordId,primaryTitle=''){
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

export function cleanSlackConversationMessages(messages,normalize){
  const rows=(messages||[]).filter(m=>m&&String(m.text||'').trim()).map((m,i)=>({m,i,norm:normalize(m.text),identified:Boolean(String(m.user||'').trim()||String(m._requester||'').trim())}));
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
