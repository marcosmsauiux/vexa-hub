/* CSP: atributos style="" são bloqueados (style-src 'self'). Os templates usam data-css e
   este observador aplica o mesmo CSS via CSSOM (permitido pela CSP), sem diferença visual. */
(function(){
 const apply=n=>{if(n.nodeType!==1)return; if(n.hasAttribute('data-css')){n.style.cssText=n.getAttribute('data-css')} n.querySelectorAll&&n.querySelectorAll('[data-css]').forEach(e=>{e.style.cssText=e.getAttribute('data-css')})};
 new MutationObserver(ms=>{for(const m of ms){m.addedNodes.forEach(apply)}}).observe(document.documentElement,{childList:true,subtree:true});
 window.__vxHydrate=apply;
})();
/* ================= Ícones (Lucide, outline 24px) ================= */
const I={
 dashboard:'<rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/>',
 clipboard:'<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
 squarecheck:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>',
 play:'<polygon points="6 3 20 12 6 21 6 3"/>',
 history:'<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
 settings:'<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
 search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
 filter:'<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
 bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
 chevd:'<path d="m6 9 6 6 6-6"/>',chevr:'<path d="m9 18 6-6-6-6"/>',chevl:'<path d="m15 18-6-6 6-6"/>',
 check:'<path d="M20 6 9 17l-5-5"/>',
 circlecheck:'<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
 x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
 alert:'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
 ban:'<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
 refresh:'<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
 loader:'<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
 message:'<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
 external:'<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
 rollback:'<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
 globe:'<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
 hash:'<line x1="4" x2="20" y1="9" y2="9"/><line x1="4" x2="20" y1="15" y2="15"/><line x1="10" x2="8" y1="3" y2="21"/><line x1="16" x2="14" y1="3" y2="21"/>',
 shield:'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
 database:'<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
 lock:'<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
 bulb:'<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
 moon:'<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
 monitor:'<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
 harddrive:'<line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/>',
 eye:'<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
 eyeoff:'<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/>',
 clock:'<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
 arrowr:'<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
 plus:'<path d="M5 12h14"/><path d="M12 5v14"/>',
 inbox:'<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
 tag:'<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5"/>',
 file:'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
 zap:'<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
 layers:'<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
 link:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
 send:'<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
 server:'<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
 key:'<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5"/>',
 user:'<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
 mountain:'<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>',
 calendar:'<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
 briefcase:'<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
 branch:'<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
 logout:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
 more:'<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
 copy:'<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'
};
const ic=(n,c='')=>`<svg class="ic ${c}" viewBox="0 0 24 24" aria-hidden="true">${I[n]||''}</svg>`;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

/* ================= Marca ================= */
const WORDMARK=(id='w')=>`<span class="wordmark" aria-label="VEXA HUB"><svg viewBox="0 0 136 40" aria-hidden="true">
<defs><linearGradient id="${id}a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#A855F7"/><stop offset=".55" stop-color="#7C3AED"/><stop offset="1" stop-color="#4C1D95"/></linearGradient>
<linearGradient id="${id}b" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C084FC"/><stop offset="1" stop-color="#7C3AED"/></linearGradient></defs>
<g fill="var(--text)"><polygon points="0,4 9.5,4 17,26 24.5,4 34,4 21.8,36 12.2,36"/><path d="M39,4h23v6.6h-14.6v6.1h13.2v6.4h-13.2v6.3h14.6V36H39z"/><polygon points="101,36 113.2,4 122.8,4 135,36 125.6,36 118,15 110.4,36"/></g>
<polygon points="66,4 76,4 97,36 87,36" fill="url(#${id}a)"/><polygon points="87,4 97,4 86.5,20 81.5,12.4" fill="url(#${id}b)"/><polygon points="76,36 66,36 76.5,20 81.5,27.6" fill="url(#${id}a)" opacity=".92"/>
</svg><span class="hub">HUB</span></span>`;
const ICON=(id='i')=>`<svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="${id}a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C084FC"/><stop offset=".5" stop-color="#7C3AED"/><stop offset="1" stop-color="#4C1D95"/></linearGradient><linearGradient id="${id}b" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A855F7"/><stop offset="1" stop-color="#5B21B6"/></linearGradient></defs><polygon points="4,8 16,8 28,40 20,40" fill="url(#${id}a)"/><polygon points="32,8 44,8 30,40 24.5,25.5" fill="url(#${id}b)"/></svg>`;


/* ================= Estado (Fase 2 · somente leitura) =================
   Nenhum dado fictício: tudo abaixo é preenchido pela API do VEXA (vexa-api.js). */
const PHASE=2;
const STEPS=['Recebimento','Classificação','Proposta','Revisão 1','Aplicação','Revisão 2','Visualização WordPress','Purge','Verificação final','Comentário','Concluído'];
let STRUCT={companies:[],destinations:[],seasons:[]}, SITES={}, DEM=[], DETAIL={}, PERMA={}, CSLIST=[], SLACKCFG=null;
let pref='dark'; try{pref=localStorage.getItem('vx-theme')||'dark'}catch(e){}
const S={route:'demandas',sel:null,selT:{},q:'',fStatus:'todos',fSite:'todos',sort:'recentes',detail:false,dTab:'operacao',
 locked:true,booting:true,loading:false,loadErr:'',bell:false,modal:null,pwShow:false,loginBusy:false,version:'',lastLoad:0};
const ROUTES=[['visao-geral','Visão Geral','dashboard'],['demandas','Demandas','clipboard'],['revisoes','Revisões','squarecheck'],['execucao','Execução','play'],['historico','Histórico','history'],['configuracoes','Configurações','settings']];
const API=window.VexaAPI;

/* ================= Helpers ================= */
const jp=(v,fb)=>{if(v==null||v==='')return fb;if(typeof v==='object')return v;try{return JSON.parse(v)}catch{return fb}};
function parseTs(v){
 if(v==null||v==='')return 0; const s=String(v).trim();
 if(/^\d{9,10}(\.\d+)?$/.test(s)) return Math.round(Number(s)*1000);               // ts do Slack
 if(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s)) return Date.parse(s.replace(' ','T')+'Z'); // CURRENT_TIMESTAMP (UTC)
 const t=Date.parse(s); return Number.isFinite(t)?t:0;
}
function rel(ts){if(!ts)return '—';const m=Math.max(0,Math.round((Date.now()-ts)/60000)); if(m<1)return 'agora'; if(m<60)return `há ${m} min`; const h=Math.floor(m/60); if(h<24)return `há ${h} h`; const d=Math.floor(h/24); return d===1?'ontem':`há ${d} dias`}
function fmtTs(ts){if(!ts)return '—';const d=new Date(ts);return d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})+' '+d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}
const compName=c=>STRUCT.companies.find(x=>x.code===c)?.name||'';
const destName=c=>STRUCT.destinations.find(x=>x.code===c)?.name||'';
const seasonName=(dest,code)=>STRUCT.seasons.find(x=>x.destination_code===dest&&x.code===code)?.name||'';
const hostOf=u=>{try{return new URL(u).hostname}catch{return ''}};
const human=k=>{const s=String(k||'').replace(/^__|__$/g,'').replace(/[-_]+/g,' ').trim();return s?s.charAt(0).toUpperCase()+s.slice(1):'—'};
function fmtVal(v){
 if(v===undefined)return '—'; if(v===null||v==='')return '(vazio)';
 if(['string','number','boolean'].includes(typeof v))return String(v);
 const one=x=>x&&typeof x==='object'?Object.values(x).map(y=>y&&typeof y==='object'?JSON.stringify(y):String(y??'')).filter(Boolean).join(' — '):String(x??'');
 if(Array.isArray(v))return v.length?v.map((it,i)=>`${i+1}. ${one(it)}`).join('\n'):'(lista vazia)';
 return Object.entries(v).map(([k,x])=>`${k}: ${x&&typeof x==='object'?JSON.stringify(x):x}`).join('\n');
}
const short=(s,n=70)=>{s=String(s||'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1)+'…':s};
function allMatch(v){const xs=Object.values(v||{}).filter(x=>x&&typeof x==='object'&&'match' in x);return xs.length>0&&xs.every(x=>x.match===true)}
function greet(){const h=new Date().getHours();return h<5?'Boa noite':h<12?'Bom dia':h<18?'Boa tarde':'Boa noite'}

/* ================= Sites e estado de escrita ================= */
function site(code){return SITES[code]||{id:code||'',name:compName(code)||code||'—',domain:'—',cpt:'—',configured:false,mode:'lab',allowed:[],health:null}}
function writeState(s,postId){
 const pid=postId==null?null:Number(postId);
 if(!s||!s.configured) return {k:'none',l:'Não configurado',c:'slate',i:'lock',why:`A conexão WordPress de ${s?.name||'esta empresa'} ainda não foi configurada no VEXA.`};
 if(s.mode!=='homologation') return {k:'lab',l:'Laboratório',c:'warn',i:'lock',why:'Conexão em modo laboratório. Escrita real só em Homologação Real.'};
 if(pid!==null&&!s.allowed.includes(pid)) return {k:'blocked',l:'Fora da allowlist',c:'err',i:'ban',why:`O tour #${pid} não está entre os IDs liberados no VEXA (${s.allowed.join(', ')||'nenhum'}).`};
 if(!s.health) return {k:'pending',l:'Verificando Gateway…',c:'slate',i:'loader',why:'Consultando o Gateway do WordPress.'};
 if(s.health.error) return {k:'off',l:'Gateway sem resposta',c:'err',i:'alert',why:s.health.error};
 const h=s.health;
 if(h.safety_mode!=='homologation'||h.homologation?.host_match!==true) return {k:'gw',l:'Gateway não confirmou',c:'err',i:'alert',why:'O Gateway não confirmou o modo Homologação Real neste domínio.'};
 if(pid!==null&&!(h.homologation?.allowed_post_ids||[]).map(Number).includes(pid)) return {k:'blocked',l:'Bloqueado no Gateway',c:'err',i:'ban',why:`O Gateway do WordPress não libera o tour #${pid}.`};
 if(!h.supports_cache_purge||!h.cache_provider?.ready) return {k:'cache',l:'Purge indisponível',c:'err',i:'alert',why:'O CLP Varnish Cache não está pronto para purge por URL.'};
 const n=s.allowed.length;
 return {k:'ok',l:pid!==null?'Homologada':`Homologada · ${n} ${n===1?'tour liberado':'tours liberados'}`,c:'ok',i:'check',why:''};
}
const modeLabel=m=>m==='homologation'?'Homologação Real':'Laboratório';

/* ================= Adaptador VEXA → Vexa ================= */
function fieldLabel(d,key){const f=(d.analysis?.fields||[]).find(x=>x.key===key);return f?.label||human(key)}
function adaptChanges(d,t){
 const changes=jp(t.changes_json,{}),before=jp(t.before_json,{}),proposed=jp(t.proposed_json,changes),src=jp(t.source_json,{}),edits=jp(t.edit_json,{}),verify=jp(t.verify_json,{});
 return Object.keys(changes).map(k=>{const v=verify[k];return {key:k,label:fieldLabel(d,k),current:before[k],proposed:proposed[k],final:changes[k],
  returned:v?('actual' in v?v.actual:v.actual_attachment_id):undefined,match:v?v.match:undefined,raw:src[k]?.requested_value||'',line:src[k]?.source_line||'',kind:src[k]?.kind||'',edited:Boolean(edits[k]),memory:Boolean(src[k]?.memory_applied)}});
}
function targetProgress(d,t){
 const cs=String(t.changeset_status||'');
 if(!t.last_changeset_id||!cs||cs==='rolled_back') return {step:2,st:'pendente'};
 if(cs==='preview') return {step:3,st:'revisao'};
 if(cs==='review1'||cs==='approved'){const w=writeState(site(d.company_code),t.post_id);return {step:4,st:['ok','pending'].includes(w.k)?'execucao':'bloqueado',w}}
 if(cs==='failed'){const v=jp(t.verify_json,null);const div=v&&Object.values(v).some(x=>x&&x.match===false);return {step:div?5:4,st:'erro'}}
 if(cs==='review2'||cs==='verified') return {step:5,st:allMatch(jp(t.verify_json,{}))?'revisao':'erro'};
 if(cs==='applied') return d.status==='done'?{step:10,st:'concluido'}:{step:9,st:d.targets.every(x=>x.changeset_status==='applied')?'comentario':'execucao'};
 return {step:2,st:'pendente'};
}
function demandProgress(d){
 if(d.status==='done') return {step:10,st:'concluido'};
 if(d.status==='waiting_wp') return {step:1,st:'bloqueado'};
 if(d.type==='new_tour') return {step:1,st:'pendente'};
 if(!d.destination_code||d.status==='confirm_scope'||!d.targets.length) return {step:d.analyzed_at?1:0,st:'pendente'};
 const ps=d.targets.map(t=>targetProgress(d,t));
 const min=ps.reduce((a,b)=>b.step<a.step?b:a,ps[0]);
 const worst=ps.find(p=>p.st==='erro')||ps.find(p=>p.st==='bloqueado');
 return {step:min.step,st:worst?worst.st:min.st};
}
function adaptDemand(r){
 const d={...r,analysis:jp(r.analysis,null)||jp(r.analysis_json,null),targets:Array.isArray(r.targets)?r.targets:[]};
 d.upd=parseTs(r.updated_at)||parseTs(r.created_at); d.created=parseTs(r.created_at);
 d.origemAt=parseTs(r.source_ts)||d.created;
 const p=demandProgress(d); d.step=p.step; d.st=p.st;
 d.summary=String(r.body||'').split('\n').map(x=>x.trim()).find(Boolean)||'';
 return d;
}
function selTarget(d){
 if(!d.targets.length) return null;
 const want=S.selT[d.id]; let t=d.targets.find(x=>Number(x.post_id)===Number(want));
 if(!t){t=d.targets.reduce((a,b)=>targetProgress(d,b).step<targetProgress(d,a).step?b:a,d.targets[0])}
 return t;
}
function viewOf(d){ // estado que a linha do tempo e o painel exibem (tour selecionado)
 const t=selTarget(d); if(!t) return {t:null,step:d.step,st:d.st,changes:[]};
 const p=targetProgress(d,t); return {t,step:p.step,st:p.st,w:p.w,changes:adaptChanges(d,t)};
}
const byId=id=>DEM.find(d=>Number(d.id)===Number(id));
const status=d=>d.st;
const active=()=>DEM.filter(d=>d.step<10);
const pct=d=>Math.round(Math.min(d.step,10)/10*100);
function stepState(v,i){
 if(v.step>=10) return 'done';
 if(i<v.step) return 'done';
 if(i===v.step) return (v.st==='erro'||v.st==='bloqueado')?'err':'cur';
 return '';
}
const ST={concluido:['Concluído','circlecheck','ok'],execucao:['Em execução','loader','info'],revisao:['Em revisão','squarecheck','violet'],pendente:['Pendente','clock','warn'],bloqueado:['Bloqueado','ban','err'],erro:['Erro','alert','err'],comentario:['Aguardando comentário','message','slate']};
const chip=k=>{const [l,i,c]=ST[k]||ST.pendente;return `<span class="chip chip-${c}">${ic(i)}${l}</span>`};
const originLabel=d=>d.source==='slack'?`Slack · #${d.source_channel_name||d.source_channel_id||'canal'}`:(d.source==='manual'?'Manual':human(d.source));

/* ================= Carga de dados ================= */
async function loadBase(){
 const [st,wp,hl,sc]=await Promise.all([API.structure(),API.wpConfigs(),API.health().catch(()=>({})),API.slackConfig().catch(()=>null)]);
 STRUCT={companies:st.companies||[],destinations:st.destinations||[],seasons:st.seasons||[]};
 S.version=hl.version||''; SLACKCFG=sc;
 const next={};
 for(const c of STRUCT.companies){const w=(wp.items||[]).find(x=>x.company_code===c.code);
  next[c.code]={id:c.code,name:c.name,domain:w?.safety?.expected_host||hostOf(w?.base_url)||'—',baseUrl:w?.base_url||'',cpt:w?.post_type||'—',configured:Boolean(w&&w.base_url&&w.has_key&&w.active!==false),mode:w?.safety?.mode||'lab',allowed:(w?.safety?.allowed_post_ids||[]).map(Number),updated:parseTs(w?.updated_at),health:SITES[c.code]?.health||null};}
 SITES=next;
 Object.values(SITES).filter(s=>s.configured).forEach(s=>{API.wpHealth(s.id).then(h=>{s.health=h}).catch(e=>{s.health={error:e.message}}).finally(()=>{recompute();softRefresh()})});
}
function recompute(){DEM=DEM.map(d=>adaptDemand(d))}
async function loadDemands(){
 S.loading=true;
 try{const [r,cs]=await Promise.all([API.demands(),API.changesets().catch(()=>({items:[]}))]);DEM=(r.items||[]).map(adaptDemand);CSLIST=cs.items||[];S.loadErr='';S.lastLoad=Date.now();}
 catch(e){if(e.status!==401)S.loadErr=e.message}
 finally{S.loading=false}
}
async function loadDetail(id){
 try{DETAIL[id]=await API.demand(id)}catch(e){DETAIL[id]={error:e.message}}
 if(S.sel===id) refreshDetail();
}
function loadPermalink(d,t){
 if(!t||!site(d.company_code).configured)return; const key=`${d.company_code}:${t.post_id}`; if(PERMA[key])return;
 PERMA[key]={loading:true};
 API.tour(d.company_code,t.post_id).then(x=>{PERMA[key]={url:x.permalink||'',slug:x.slug||'',status:x.status||''}}).catch(e=>{PERMA[key]={error:e.message}}).finally(()=>{if(S.sel===d.id)refreshDetail()});
}
async function boot(){
 applyTheme();
 {const h=location.hash.slice(1);if(ROUTES.some(r=>r[0]===h))S.route=h;}
 render();
 try{await API.me();S.locked=false;await afterLogin();}
 catch(e){S.locked=true;S.booting=false;render();}
}
async function afterLogin(){
 S.booting=true;render();
 try{await loadBase();await loadDemands();}catch(e){S.loadErr=e.message}
 S.booting=false;
 const q=new URLSearchParams(location.search).get('demand');
 if(q&&byId(q)){openDemand(Number(q));history.replaceState(null,'',location.pathname+location.hash);return;}
 if(!S.sel&&DEM.length&&matchMedia('(min-width:761px)').matches)S.sel=[...DEM].sort((a,b)=>b.upd-a.upd)[0].id;
 render(); if(S.sel){loadDetail(S.sel);const d=byId(S.sel);loadPermalink(d,selTarget(d));}
}

/* ================= Tema ================= */
const mq=window.matchMedia?matchMedia('(prefers-color-scheme: dark)'):null;
function applyTheme(){
 let t=pref;
 if(t==='system'){const host=document.documentElement.getAttribute('data-theme'); t=host==='light'||host==='dark'?host:(mq&&mq.matches?'dark':'light')}
 document.documentElement.setAttribute('data-vx',t);
}
function setTheme(p){pref=p;try{localStorage.setItem('vx-theme',p)}catch(e){} applyTheme(); render()}
mq&&mq.addEventListener&&mq.addEventListener('change',()=>{if(pref==='system')applyTheme()});
new MutationObserver(()=>{if(pref==='system')applyTheme()}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

/* ================= Shell ================= */
const unseen=()=>DEM.filter(d=>d.source==='slack'&&!d.seen_at&&d.step<10);
function renderShell(){
 const [_,title]=ROUTES.find(r=>r[0]===S.route);
 const subs={'visao-geral':'O que precisa da sua atenção agora','demandas':'Recebimento, revisão e aplicação de cada demanda','revisoes':'Fila de conferências antes e depois da escrita','execucao':'Escritas, purge e verificações em andamento','historico':'Auditoria completa de todas as ações','configuracoes':'Sites, integrações, segurança e preferências'};
 const themeIcon=document.documentElement.getAttribute('data-vx')==='dark'?'moon':'sun';
 const nUnseen=unseen().length, lastSync=parseTs(SLACKCFG?.last_sync_at);
 return `
 <aside class="side" aria-label="Navegação principal">
  <div class="brand">${`<span class="appicon" data-css="width:30px;height:30px;border-radius:8px"><span data-css="display:grid;place-items:center">${ICON('sb').replace('<svg','<svg data-css="width:19px;height:19px"')}</span></span>`}${WORDMARK('sbw')}</div>
  <nav class="nav"><div class="nav-label">Operação</div>
   ${ROUTES.map(([r,l,i])=>{const b=r==='demandas'?active().length:0;return `<button data-act="go" data-r="${r}" class="${S.route===r?'on':''}" title="${l}" aria-current="${S.route===r?'page':'false'}">${ic(i)}<span class="lbl">${l}</span>${b?`<span class="badge tnum">${b}</span>`:''}</button>`}).join('')}
  </nav>
  <div class="side-foot">
   <div class="hubstat" title="VEXA conectada"><span class="dot"></span><div class="tx"><b>VEXA conectada</b><span>${S.version?`v${esc(S.version)} · `:''}somente leitura</span></div></div>
   <div class="me"><span class="avatar">AD</span><div class="who"><b>Administrador</b><span>Operador</span></div><button class="iconbtn" data-act="lock" title="Sair e bloquear" aria-label="Sair e bloquear">${ic('logout')}</button></div>
  </div>
 </aside>
 <div class="main">
  <header class="top">
   <span class="mbrand"><span class="appicon" data-css="width:32px;height:32px;border-radius:9px"><span data-css="display:grid;place-items:center">${ICON('mb').replace('<svg','<svg data-css="width:20px;height:20px"')}</span></span></span>
   <div class="t-title"><h1>${title}</h1><div class="sub">${subs[S.route]}</div></div>
   <div class="spacer"></div>
   <label class="gsearch" for="gq">${ic('search','sm')}<input id="gq" placeholder="Buscar por ID, tour ou site…" value="${S.route==='demandas'?'':esc(S.q)}" autocomplete="off"><span class="kbd">Ctrl K</span></label>
   <button class="btn sm hide-m" disabled title="Fase 2 · somente leitura. A sincronização manual entra numa fase seguinte. O poller em segundo plano segue ativo.${lastSync?` Última: ${fmtTs(lastSync)}.`:''}">${ic('refresh','sm')}Sincronizar Slack</button>
   <button class="iconbtn show-m" disabled title="Fase 2 · somente leitura" aria-label="Sincronizar Slack (desativado nesta fase)">${ic('refresh')}</button>
   <button class="iconbtn" data-act="cycle-theme" title="Tema: ${pref==='system'?'Sistema':pref==='dark'?'Dark':'Light'}" aria-label="Alternar tema">${ic(themeIcon)}</button>
   <button class="iconbtn" data-act="bell" aria-label="Demandas novas" aria-expanded="${S.bell}">${ic('bell')}${nUnseen?`<span class="bell-dot tnum">${nUnseen}</span>`:''}</button>
  </header>
  <div class="content ${S.route==='demandas'?'flush':''}" id="content">${renderRoute()}</div>
  ${S.bell?renderBell():''}
 </div>
 <nav class="tabbar" aria-label="Navegação">
  ${ROUTES.map(([r,l,i])=>{const b=r==='demandas'?active().length:0;const shortL={'visao-geral':'Início','configuracoes':'Ajustes'}[r]||l;return `<button data-act="go" data-r="${r}" class="${S.route===r?'on':''}">${ic(i)}${shortL}${b?`<span class="tb-badge tnum">${b}</span>`:''}</button>`}).join('')}
 </nav>`;
}
function renderRoute(){return S.route==='demandas'?vDemandas():vPlaceholder(S.route)}
function vPlaceholder(r){
 const [_,title,icon]=ROUTES.find(x=>x[0]===r);
 return `<section class="card"><div class="empty">${ic(icon)}<b>${title} entra na Fase 6</b><span class="small">Nesta fase só a tela Demandas está ligada aos dados reais do VEXA. As outras funções continuam disponíveis na interface anterior.</span>
 <div class="row wrap" data-css="margin-top:8px;justify-content:center"><button class="btn sm primary" data-act="go" data-r="demandas">${ic('clipboard','sm')}Ir para Demandas</button></div></div></section>`;
}

/* ================= Demandas ================= */
const FILTERS=[['todos','Todas'],['acao','Ação necessária'],['revisao','Em revisão'],['execucao','Em execução'],['comentario','Aguardando comentário'],['concluido','Concluídas']];
function filtered(){
 const q=S.q.trim().toLowerCase();
 let L=DEM.filter(d=>{
  const s=d.st;
  if(S.fStatus==='acao'&&!['erro','bloqueado','pendente'].includes(s)) return false;
  if(!['todos','acao'].includes(S.fStatus)&&s!==S.fStatus) return false;
  if(S.fSite!=='todos'&&d.company_code!==S.fSite) return false;
  if(q&&!(`#${d.id} ${d.id} ${d.title} ${d.body} ${d.targets.map(t=>t.post_title+' '+t.post_id).join(' ')} ${site(d.company_code).name} ${destName(d.destination_code)} ${d.requester||''}`.toLowerCase().includes(q))) return false;
  return true;
 });
 if(S.sort==='recentes') L.sort((a,b)=>b.upd-a.upd);
 else if(S.sort==='antigas') L.sort((a,b)=>a.upd-b.upd);
 else if(S.sort==='etapa') L.sort((a,b)=>a.step-b.step);
 return L;
}
function countFor(k){return DEM.filter(d=>{const s=d.st;return k==='todos'?true:k==='acao'?['erro','bloqueado','pendente'].includes(s):s===k}).length}
function vDemandas(){
 return `<div class="md ${S.detail?'detail':''}" id="md">
  <section class="mlist" aria-label="Lista de demandas">
   <div class="mlist-h">
    <label class="searchbox" for="dq">${ic('search','sm')}<input id="dq" placeholder="Buscar demandas, tours, sites…" value="${esc(S.q)}" autocomplete="off"></label>
    <div class="fchips" role="group" aria-label="Filtrar por status">${FILTERS.map(([k,l])=>`<button class="fchip ${S.fStatus===k?'on':''}" data-act="fstatus" data-k="${k}">${l}<span class="n tnum">${countFor(k)}</span></button>`).join('')}</div>
    <div class="mlist-tools">
     <select class="select" id="fsite" aria-label="Empresa"><option value="todos">Todas as empresas</option>${STRUCT.companies.map(c=>`<option value="${esc(c.code)}" ${S.fSite===c.code?'selected':''}>${esc(c.name)}</option>`).join('')}</select>
     <select class="select" id="fsort" aria-label="Ordenar"><option value="recentes" ${S.sort==='recentes'?'selected':''}>Atualização recente</option><option value="antigas" ${S.sort==='antigas'?'selected':''}>Mais antigas</option><option value="etapa" ${S.sort==='etapa'?'selected':''}>Etapa do fluxo</option></select>
    </div>
   </div>
   <div id="dlist" data-css="display:flex;flex-direction:column;min-height:0;flex:1">${renderList()}</div>
  </section>
  <section class="mdetail" id="ddetail" aria-label="Detalhe da demanda">${renderDetail()}</section>
 </div>`;
}
function renderList(){
 if(S.booting) return `<div class="empty"><span class="spin-wrap">${ic('loader','spin')}</span><b>Carregando demandas…</b><span class="small">Lendo o VEXA.</span></div>`;
 if(S.loadErr) return `<div class="empty">${ic('alert')}<b>Não foi possível carregar as demandas</b><span class="small">${esc(S.loadErr)}</span><button class="btn sm" data-act="reload">${ic('refresh','sm')}Tentar novamente</button></div>`;
 const L=filtered(), lastSync=parseTs(SLACKCFG?.last_sync_at);
 return `<div class="mlist-meta"><span class="tnum">${L.length} ${L.length===1?'demanda':'demandas'}</span><span>${ic('refresh','sm')} Slack ${lastSync?rel(lastSync):'sem sincronização'}</span></div>
 <div class="items">${L.length?L.map(d=>{const s=d.st;const dn=destName(d.destination_code);return `<button class="ditem ${Number(S.sel)===Number(d.id)?'on':''}" data-act="sel" data-id="${d.id}">
  <div class="l1"><span class="tnum">#${d.id}</span>${chip(s)}<span class="ago tnum">${rel(d.upd)}</span></div>
  <div class="tt">${esc(d.title)}</div>
  <div class="sm">${esc(d.summary)}</div>
  <div class="l3"><span class="tag">${esc(dn||(compName(d.company_code)||'')||'Operação a confirmar')}</span>${d.targets.length>1?`<span class="tag tnum">${d.targets.length} tours</span>`:''}<span class="cap">${STEPS[Math.min(d.step,10)]}</span><span class="prog ${s==='concluido'?'ok':(s==='erro'||s==='bloqueado')?'err':''}" data-css="margin-left:6px"><i data-css="width:${pct(d)}%"></i></span></div>
 </button>`}).join(''):`<div class="empty">${ic('inbox')}<b>${DEM.length?'Nenhuma demanda encontrada':'Nenhuma demanda no VEXA'}</b><span class="small">${DEM.length?'Ajuste a busca ou os filtros.':'As demandas aparecem aqui quando o Slack for sincronizado.'}</span>${DEM.length?'<button class="btn sm" data-act="clearf">Limpar filtros</button>':''}</div>`}</div>`;
}
function permaFor(d,t){return t?PERMA[`${d.company_code}:${t.post_id}`]||null:null}
function renderDetail(){
 if(S.booting) return '';
 const d=byId(S.sel);
 if(!d) return `<div class="empty" data-css="height:100%">${ic('clipboard')}<b>Selecione uma demanda</b><span class="small">Escolha uma demanda na lista para ver os detalhes.</span></div>`;
 const v=viewOf(d), st=site(d.company_code), t=v.t, pm=permaFor(d,t);
 const canRollback=t&&['review2','verified','applied'].includes(String(t.changeset_status));
 const season=seasonName(d.destination_code,d.season_code)||(d.season_code?human(d.season_code):'');
 const multi=d.targets.length>1;
 return `
 <button class="btn ghost sm back" data-act="back" data-css="margin:-4px 0 10px -8px">${ic('chevl','sm')}Demandas</button>
 <div class="dhead">
  <div data-css="min-width:0"><div class="ids"><span class="tnum">#${d.id}</span>${chip(d.st)}<span>· atualizado ${rel(d.upd)}</span></div><h2>${esc(d.title)}</h2></div>
  <div class="acts">${canRollback?`<button class="btn danger sm" disabled title="Rollback pela Vexa na Fase 4">${ic('rollback','sm')}Rollback</button>`:''}${pm?.url?`<a class="btn sm" href="${esc(pm.url)}" target="_blank" rel="noopener">${ic('external','sm')}Abrir no WordPress</a>`:`<button class="btn sm" disabled title="${t?(pm?.error?esc(pm.error):'Buscando o permalink no WordPress…'):'Confirme o tour primeiro'}">${ic('external','sm')}Abrir no WordPress</button>`}</div>
 </div>
 <div class="meta">
  <div><div class="k">${ic('briefcase')}Empresa</div><div class="v">${esc(compName(d.company_code)||'A confirmar')}</div></div>
  <div><div class="k">${ic('branch')}Operação</div><div class="v" data-css="${d.destination_code?'':'color:var(--warn-tx)'}">${esc(destName(d.destination_code)||'A confirmar')}</div></div>
  <div><div class="k">${ic('calendar')}Temporada</div><div class="v" data-css="${season?'':'color:var(--warn-tx)'}">${esc(season||'A confirmar')}</div></div>
  <div><div class="k">${ic('mountain')}Tour</div><div class="v" data-css="${t?'':'color:var(--warn-tx)'}">${t?`${esc(t.post_title)} <span class="faint tnum">#${t.post_id}</span>`:'A confirmar'}</div></div>
  <div><div class="k">${ic('hash')}Origem</div><div class="v">${esc(originLabel(d))}</div></div>
  <div><div class="k">${ic('globe')}Site</div><div class="v">${esc(st.domain)}</div></div>
 </div>
 ${multi?`<div class="tourchips" role="group" aria-label="Tours desta demanda"><span class="cap">${d.targets.length} tours nesta demanda</span>${d.targets.map(x=>{const p=targetProgress(d,x);const c=(ST[p.st]||ST.pendente)[2];return `<button class="fchip ${t&&Number(x.post_id)===Number(t.post_id)?'on':''}" data-act="seltarget" data-p="${x.post_id}" title="${esc(STEPS[p.step])}"><span class="tdot ${c}"></span>${esc(short(x.post_title,34))}<span class="n tnum">#${x.post_id}</span></button>`}).join('')}</div>`:''}
 <div class="card tl" aria-label="Progresso${t?' do tour selecionado':' da demanda'}"><div class="tl-track">${STEPS.map((n,i)=>{const s=stepState(v,i);return `<div class="tl-step ${s}"><span class="tl-dot">${s==='done'?ic('check'):s==='err'?ic('x'):''}</span><span>${n}</span></div>`}).join('')}</div></div>
 <div class="tabs" role="tablist"><button role="tab" class="${S.dTab==='operacao'?'on':''}" data-act="dtab" data-t="operacao">${ic('play','sm')}Operação</button><button role="tab" class="${S.dTab==='historico'?'on':''}" data-act="dtab" data-t="historico">${ic('history','sm')}Histórico<span class="cnt tnum">${rebuildHistory(d).length}</span></button></div>
 ${S.dTab==='operacao'?`<div class="dgrid"><div class="grid">${renderStage(d,v)}${renderChangeSet(d,v)}</div><div class="grid">${renderOriginal(d)}${renderBinding(d,v)}</div></div>`:`<div class="card" data-css="margin-top:16px"><div class="card-b"><div class="alert info" data-css="margin-bottom:6px">${ic('history')}<div><b>Histórico reconstruído</b><span class="muted">Montado a partir dos registros do VEXA (datas da demanda, dos tours e dos Change Sets). O registro completo de cada ação chega na Fase 5.</span></div></div>${renderHist(rebuildHistory(d))}</div></div>`}`;
}
function renderOriginal(d){
 const det=DETAIL[d.id];
 const head=`<div class="card-h"><h3>Mensagem original</h3><span class="more tag">${ic('lock','sm')}Somente leitura</span></div>`;
 if(d.source!=='slack') return `<section class="card side-card">${head}<div class="card-b"><div class="slackmsg"><div class="h"><b>${esc(d.requester||'Manual')}</b><span>Demanda manual</span><span class="tnum">${fmtTs(d.created)}</span></div><div class="txt">${esc(d.body)}</div></div></div></section>`;
 if(!det) return `<section class="card side-card">${head}<div class="card-b"><div class="cap">${ic('loader','sm spin')} Carregando o thread do Slack…</div></div></section>`;
 if(det.error) return `<section class="card side-card">${head}<div class="card-b"><div class="alert err">${ic('alert')}<div><b>Não foi possível carregar o thread</b><span class="muted">${esc(det.error)}</span></div></div></div></section>`;
 const msgs=(det.slack_messages||[]);
 const root=msgs.find(m=>Number(m.is_root)===1&&!String(m.channel_id).startsWith('list:'))||msgs[0];
 const rest=msgs.filter(m=>m!==root);
 const listTitle=det.source_list_title||'';
 return `<section class="card side-card">${head}<div class="card-b">
  <div class="slackmsg"><div class="h"><b>${esc(root?.requester||d.requester||'—')}</b><span>${esc('#'+(d.source_channel_name||''))}</span><span class="tnum">${fmtTs(parseTs(root?.message_ts)||d.origemAt)}</span></div><div class="txt">${esc(root?.text||d.body)}</div></div>
  ${rest.length?`<div class="thread">${rest.map(m=>`<div class="tmsg ${Number(m.mentioned_target)?'mention':''}"><div class="h"><b>${esc(m.requester||'—')}</b>${String(m.channel_id).startsWith('list:')?'<span class="tag">Slack List</span>':''}<span class="tnum">${fmtTs(parseTs(m.message_ts))}</span></div><div class="txt">${esc(m.text)}</div></div>`).join('')}</div>`:''}
  <div class="cap">${listTitle?`Item da lista ${esc(listTitle)}. `:''}Texto preservado como chegou do Slack${rest.length?` · ${rest.length} ${rest.length===1?'resposta':'respostas'} no thread`:''}.</div></div></section>`;
}
function renderBinding(d,v){
 const s=site(d.company_code), t=v.t, w=writeState(s,t?t.post_id:null), pm=permaFor(d,t);
 return `<section class="card side-card"><div class="card-h"><h3>Destino da escrita</h3></div><div class="card-b">
  <dl class="kv"><dt>Site</dt><dd>${esc(s.name)}</dd><dt>Gateway</dt><dd>${s.health&&!s.health.error?`v${esc(s.health.gateway_version||'?')}`:(s.configured?'—':'Sem conexão')}</dd><dt>CPT</dt><dd class="mono">${esc(s.cpt)}</dd><dt>Post</dt><dd class="tnum">${t?`#${t.post_id}${pm?.slug?` · ${esc(pm.slug)}`:''}`:'A confirmar'}</dd><dt>Escrita</dt><dd><span class="chip chip-${w.c}" title="${esc(w.why)}">${ic(w.i)}${esc(w.l)}</span></dd><dt>Modo</dt><dd>${s.configured?modeLabel(s.mode):'—'}</dd><dt>Liberados</dt><dd class="tnum">${s.allowed.length?s.allowed.map(x=>'#'+x).join(', '):'nenhum'}</dd></dl>
  ${w.why&&w.k!=='ok'?`<div class="cap">${esc(w.why)}</div>`:''}
 </div></section>`;
}
function renderChangeSet(d,v){
 const t=v.t;
 if(!t||!t.last_changeset_id) return `<section class="card"><div class="card-h"><h3>Change Set</h3></div><div class="card-b"><div class="empty" data-css="padding:28px">${ic('layers')}<span class="small">${t?'O Change Set aparece quando a proposta deste tour for gerada.':'O Change Set aparece depois que o tour for confirmado.'}</span></div></div></section>`;
 const cs=String(t.changeset_status);
 return `<section class="card"><div class="card-h"><h3>Change Set <span class="faint tnum">#${t.last_changeset_id}</span></h3><span class="more cap tnum">${v.changes.length} ${v.changes.length===1?'campo':'campos'}</span></div><div class="card-b">
  <div class="bind">${ic('link','sm')}Vinculado a <b>${esc(compName(d.company_code))}</b>·<span>${esc(destName(d.destination_code)||'operação a confirmar')}</span>·<span>${esc(seasonName(d.destination_code,d.season_code)||'temporada a confirmar')}</span>·<span>${esc(site(d.company_code).domain)}</span>·<b>${esc(t.post_title)}</b></div>
  <div class="cs"><div class="cs-h"><span>Campo</span><span>Valor atual (WP)</span><span>Proposta Vexa</span><span>Valor final</span><span>Status</span></div>
  ${v.changes.map(c=>{const stc=cs==='preview'?(c.edited?['Editado','violet']:['Proposto','violet']):(cs==='review1'||cs==='approved')?['Aprovado','info']:cs==='rolled_back'?['Revertido','slate']:(c.match===true?['Aplicado','ok']:c.match===false?['Divergente','err']:['Aprovado','info']);
   return `<div class="cs-r"><span class="fname">${esc(c.label)}<span class="cap mono fkey">${esc(c.key)}</span></span><span class="cur val" data-l="Valor atual (WP)">${esc(fmtVal(c.current))}</span><span class="prop val" data-l="Proposta Vexa">${esc(fmtVal(c.proposed))}</span>
   <span class="val" data-l="Valor final"><b data-css="font-weight:600">${esc(fmtVal(c.final))}</b></span>
   <span data-l="Status"><span class="chip chip-${stc[1]}">${stc[0]}</span></span>
   ${c.raw||c.line?`<div class="learn"><span class="faint">No Slack: “${esc(short(c.raw||c.line,140))}”</span>${c.memory?`<span class="tag">${ic('bulb','sm')}Formato aprendido</span>`:''}</div>`:''}
   </div>`}).join('')}
  </div></div></section>`;
}
function stageCard(icon,eyebrow,title,desc,body,acts,tone=''){
 return `<section class="card next"><div class="card-h"><span class="stage-ic ${tone}">${ic(icon)}</span><div><div class="eyebrow">${eyebrow}</div><h3>${title}</h3></div></div><div class="card-b">${desc?`<p class="next-desc">${desc}</p>`:''}${body||''}${acts?`<div class="next-acts">${acts}</div>`:''}</div></section>`;
}
const lockedBtn=(label,icon,phase,cls='primary')=>`<button class="btn ${cls}" disabled title="Disponível na Fase ${phase}">${ic(icon)}${label}</button>`;
const roNote=phase=>`<span class="cap ro-note">${ic('lock','sm')}Somente leitura · ação liberada na Fase ${phase}</span>`;
function cmpTable(changes){
 return `<div class="cs"><div class="cmp-h"><span>Campo</span><span>Valor esperado</span><span>Retornado pelo WordPress</span><span>Resultado</span></div>
 ${changes.map(c=>{const ok=c.match===true;return `<div class="cmp-r ${ok?'':'bad'}"><span class="fname">${esc(c.label)}</span><span class="val" data-l="Esperado">${esc(fmtVal(c.final))}</span><span class="val" data-l="Retornado"><b>${esc(fmtVal(c.returned))}</b></span><span data-l="Resultado"><span class="res ${ok?'ok':'bad'}">${ok?ic('check','sm')+'MATCH':ic('x','sm')+'DIVERGÊNCIA'}</span></span></div>`}).join('')}</div>`;
}
function renderStage(d,v){
 const s=site(d.company_code), t=v.t;
 const eb=`Próxima ação · Etapa ${Math.min(v.step+1,11)} de 11`;
 const an=d.analysis||{};
 const warns=(an.warnings||[]).map(w=>`<div class="alert warn">${ic('alert')}<div><span>${esc(w)}</span></div></div>`).join('');
 if(d.status==='waiting_wp') return stageCard('ban',eb,'WordPress não configurado',`O VEXA ainda não tem a conexão WordPress de ${esc(s.name)}. A demanda só segue depois que a conexão for configurada.`,`<div class="alert err">${ic('lock')}<div><b>Nenhum tour pode ser localizado</b><span class="muted">Configure a conexão do WordPress desta operadora antes de prosseguir.</span></div></div>`,`${roNote(3)}`,'err');
 if(d.type==='new_tour'&&d.step<10) return stageCard('plus',eb,'Criação de tour novo','Este tipo de demanda (tour novo) ainda não tem tela nesta interface.',warns,``);
 if(!t&&d.step<10){
  const scopes=(an.scope_candidates||[]), cands=(an.candidates||[]);
  const needScope=!d.destination_code;
  return stageCard('tag',eb,needScope?'Confirmar operação':'Confirmar tour',needScope?'O VEXA não vai assumir a operação sozinha. Confirme o destino antes de localizar o tour.':'Confirme qual tour do WordPress esta demanda altera.',
  `${warns}<div class="grid" data-css="grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:${warns?'12px':'0'}">
   <label class="fld">Empresa<select class="select" disabled><option>${esc(compName(d.company_code)||'A confirmar')}</option></select></label>
   <label class="fld">Operação<select class="select" disabled><option>${esc(destName(d.destination_code)||'Selecione…')}</option>${scopes.map(x=>`<option>${esc(x.name)} · ${x.score}%</option>`).join('')}</select></label>
   <label class="fld">Temporada<select class="select" disabled><option>${esc(seasonName(d.destination_code,d.season_code)||'Selecione…')}</option></select></label>
   <label class="fld">Tour<select class="select" disabled><option>Selecione…</option>${cands.map(x=>`<option>${esc(x.title)} (#${x.id}) · ${x.score}%</option>`).join('')}</select></label>
  </div>
  ${scopes.length||cands.length?`<div class="cands">${needScope?scopes.map(x=>`<div class="cand"><span>${esc(x.company_name)} · <b>${esc(x.name)}</b></span><span class="cap">${esc((x.reasons||[]).join(', '))}</span><span class="tag tnum">${x.score}%</span></div>`).join(''):cands.map(x=>`<div class="cand"><span><b>${esc(x.title)}</b> <span class="faint tnum">#${x.id}</span></span><span class="cap">${x.memory_score?'memória de associação':'título e texto'}</span><span class="tag tnum">${x.score}%</span></div>`).join('')}</div>`:''}
  <label class="check" data-css="margin-top:14px"><input type="checkbox" checked disabled>Aprender ${needScope?'esta operação':'esta associação'} para as próximas demandas</label>`,
  `${lockedBtn('Confirmar classificação','check',3)}${roNote(3)}`);
 }
 switch(true){
 case v.step===2: return stageCard('file',eb,'Proposta',`Tour confirmado: ${esc(t.post_title)} (#${t.post_id}). A proposta deste tour ainda não foi gerada.`,warns,`${lockedBtn('Gerar proposta','file',3)}${roNote(3)}`);
 case v.step===3: return stageCard('squarecheck',eb,'Revisão 1','Compare o que veio do Slack com a proposta da Vexa. O valor final é exatamente o que será enviado ao WordPress.',
   `${warns}<div class="alert info" data-css="${warns?'margin-top:12px':''}">${ic('bulb')}<div><b>Original → Proposta → Valor aprovado</b><span class="muted">A edição dos valores finais, o mapa de ocorrências e a aprovação entram na Fase 3.</span></div></div>`,
   `${lockedBtn('Aprovar Revisão 1','check',3)}${lockedBtn('Restaurar proposta','rollback',3,'')}${roNote(3)}`);
 case v.step===4&&v.st==='erro': return stageCard('alert',eb,'Aplicação não concluída','O VEXA registrou uma falha antes de concluir a escrita.',`<div class="alert err">${ic('alert')}<div><b>Erro registrado</b><span class="muted">${esc(t.error_text||'Sem detalhes.')}</span></div></div>`,`${lockedBtn('Tentar aplicar novamente','refresh',4)}${roNote(4)}`,'err');
 case v.step===4:{
  const w=v.w||writeState(s,t.post_id);
  if(w.k!=='ok'&&w.k!=='pending') return stageCard('ban',eb,'Escrita bloqueada',esc(w.why),`<div class="alert err">${ic('lock')}<div><b>Nenhuma alteração será enviada</b><span class="muted">O VEXA e o Gateway só gravam em ${esc(s.name)} nos tours liberados: ${esc(s.allowed.map(x=>'#'+x).join(', ')||'nenhum')}.</span></div></div>`,`${lockedBtn('Aplicar no WordPress','play',4)}${roNote(4)}`,'err');
  return stageCard('play',eb,'Aplicação no WordPress',`Revisão 1 aprovada ${t.review1_at?fmtTs(parseTs(t.review1_at)):''}. As alterações vão para ${esc(s.name)} pelo Gateway e são relidas antes do purge.`,
   `<div class="mtable">${v.changes.map(c=>`<div><span>${esc(c.label)}</span><span>${esc(short(fmtVal(c.current),60))} ${ic('arrowr','sm')} <b>${esc(short(fmtVal(c.final),60))}</b></span></div>`).join('')}</div>`,`${lockedBtn('Aplicar no WordPress','play',4)}${roNote(4)}`);
 }
 case v.step===5:{
  const bad=v.st==='erro';
  return stageCard(bad?'alert':'squarecheck',eb,'Revisão 2',bad?'O valor relido no WordPress é diferente do esperado. A demanda não avança enquanto houver divergência.':`Aplicado ${fmtTs(parseTs(t.applied_at))} e relido sem purge. Valores retornados pelo WordPress:`,
   `${cmpTable(v.changes)}${bad?`<div class="alert err" data-css="margin-top:12px">${ic('alert')}<div><b>${String(t.changeset_status)==='failed'?'Rollback automático solicitado pelo VEXA':'Divergência na releitura'}</b><span class="muted">${esc(t.error_text||'Confira os valores acima.')}</span></div></div>`:''}`,
   bad?`${lockedBtn('Reaplicar alteração','refresh',4)}${lockedBtn('Rollback','rollback',4,'danger')}${roNote(4)}`:`${lockedBtn('Validar Revisão 2','check',5)}${roNote(5)}`,bad?'err':'');
 }
 case v.step===9: return stageCard('message',eb,d.targets.every(x=>x.changeset_status==='applied')?'Comentário final no Slack':'Tour concluído',d.targets.every(x=>x.changeset_status==='applied')?`Todos os tours foram aplicados e verificados. A publicação no thread de ${esc('#'+(d.source_channel_name||''))} chega na Fase 5.`:`${esc(t.post_title)} foi aplicado e verificado. A demanda aguarda os demais tours.`,cmpTable(v.changes),`${lockedBtn(d.source==='slack'?'Publicar no thread':'Concluir sem comentário','send',5)}${roNote(5)}`);
 default:{
  const items=[];
  d.targets.forEach(x=>{if(x.review1_at)items.push(`Revisão 1 · ${esc(short(x.post_title,28))}`);if(x.applied_at)items.push(`Aplicado e relido · ${fmtTs(parseTs(x.applied_at))}`);if(x.final_ack_at||x.review2_at)items.push(`Purge e verificação final · ${fmtTs(parseTs(x.final_ack_at||x.review2_at))}`)});
  return stageCard('circlecheck','Concluída','Demanda concluída',`Encerrada ${rel(parseTs(d.resolved_at)||d.upd)} · ${fmtTs(parseTs(d.resolved_at)||d.upd)}`,
   `${items.length?`<div class="done-list">${items.map(x=>`<div>${ic('check','sm')}${x}</div>`).join('')}</div>`:''}${v.changes.length?`<div data-css="margin-top:14px">${cmpTable(v.changes)}</div>`:''}`,'','ok');
 }}
}
function rebuildHistory(d){
 const ev=[];const push=(ts,action,o={})=>{const x=parseTs(ts);if(x)ev.push({ts:x,action,who:o.who||'VEXA',detail:o.detail||'',before:o.before||'',after:o.after||'',result:o.result||'ok',critical:Boolean(o.critical)})};
 push(d.created_at,'Demanda recebida',{who:d.source==='slack'?'Slack':'Manual',detail:d.source==='slack'?`#${d.source_channel_name||''} · ${d.requester||''}`:(d.requester||'')});
 if(d.analyzed_at){const w=d.analysis?.warnings||[];push(d.analyzed_at,'Análise do VEXA',{detail:w[0]||'Operação, tours e campos avaliados',result:w.length?'warn':'ok'})}
 d.targets.forEach(t=>push(t.confirmed_at,'Tour confirmado',{who:'Administrador',detail:`${t.post_title} (#${t.post_id})`}));
 const css=new Map();
 CSLIST.filter(c=>Number(c.demand_id)===Number(d.id)).forEach(c=>css.set(Number(c.id),c));
 d.targets.forEach(t=>{if(t.last_changeset_id){const id=Number(t.last_changeset_id);css.set(id,{...(css.get(id)||{}),id,post_id:t.post_id,post_title:t.post_title,status:t.changeset_status,changes_json:t.changes_json,before_json:t.before_json,error_text:t.error_text,review1_at:t.review1_at,applied_at:t.applied_at,review2_at:t.review2_at,final_ack_at:t.final_ack_at})}});
 const summ=(o,keys)=>short(keys.map(k=>fmtVal(o[k])).join(' · '),90);
 for(const c of css.values()){
  const tl=`${c.post_title||''} · CS #${c.id}`, ch=jp(c.changes_json,{}), bf=jp(c.before_json,{}), keys=Object.keys(ch);
  push(c.created_at,'Proposta gerada',{detail:`${tl} · ${keys.length} ${keys.length===1?'campo':'campos'}`});
  push(c.review1_at,'Revisão 1 aprovada',{who:'Administrador',detail:tl});
  if(c.applied_at)push(c.applied_at,c.status==='failed'?'Aplicação com divergência':'Aplicação executada e relida',{critical:true,result:c.status==='failed'?'err':'ok',detail:c.status==='failed'?`${tl} · ${c.error_text||''}`:tl,before:summ(bf,keys),after:summ(ch,keys)});
  push(c.final_ack_at||c.review2_at,'Segundo OK · purge e verificação final',{who:'Administrador',critical:true,detail:tl});
  push(c.rolled_back_at,'Rollback executado',{critical:true,result:'warn',detail:tl});
 }
 d.targets.forEach(t=>t.completed_at&&push(t.completed_at,'Tour concluído',{detail:t.post_title}));
 push(d.resolved_at,'Demanda encerrada',{});
 return ev.sort((a,b)=>b.ts-a.ts);
}
function renderHist(L){
 if(!L.length) return `<div class="empty">${ic('history')}<b>Sem registros</b></div>`;
 return `<div class="hist">${L.map(e=>`<div class="hist-i"><span class="hd ${e.result==='err'?'err':e.critical?'crit':e.result==='warn'?'':'ok'}">${ic(e.result==='err'?'x':e.result==='warn'?'alert':e.critical?'zap':'check')}</span><div><div class="a">${esc(e.action)}</div><div class="d">${esc(e.detail)}${e.before?` · <span data-css="text-decoration:line-through">${esc(e.before)}</span> → ${esc(e.after)}`:''}</div></div><div class="w"><div class="tnum">${fmtTs(e.ts)}</div><div>${esc(e.who)}</div></div></div>`).join('')}</div>`;
}

/* ================= Overlays ================= */
function renderBell(){
 const L=unseen().sort((a,b)=>b.created-a.created).slice(0,12);
 return `<section class="card pop" role="dialog" aria-label="Demandas novas"><div class="card-h" data-css="padding-bottom:12px"><h3>Demandas novas</h3><span class="more cap tnum">${L.length}</span></div>
 ${L.length?L.map(d=>`<button class="n-i" data-act="open" data-id="${d.id}"><span class="ti">${ic('bell')}</span><span><b>${esc(short(d.title,60))}</b><p>#${d.id} · ${esc(compName(d.company_code)||'Empresa a confirmar')}</p><span class="cap">${rel(d.created)}</span></span></button>`).join(''):`<div class="empty" data-css="padding:28px">${ic('bell')}<span class="small">Nenhuma demanda nova sem leitura.</span></div>`}</section>`;
}
function renderModal(){return ''}
function renderLogin(){
 return `<div class="login"><div class="card box"><span class="appicon">${ICON('lg')}</span><h2>Acesse sua conta</h2><div class="muted small">Digite a senha administrativa do VEXA para continuar.</div>
 <form id="loginf" autocomplete="off"><label class="fld" for="lu">Usuário<input class="input" id="lu" value="Administrador" readonly tabindex="-1" aria-readonly="true"></label>
 <label class="fld" for="lp">Senha<span class="pw"><input class="input" id="lp" type="${S.pwShow?'text':'password'}" placeholder="••••••••" autocomplete="current-password"><button type="button" class="iconbtn" data-act="pw" aria-label="${S.pwShow?'Ocultar senha':'Mostrar senha'}">${ic(S.pwShow?'eyeoff':'eye')}</button></span></label>
 <div id="lerr" class="small" data-css="color:var(--err-tx);min-height:18px"></div>
 <button class="btn primary" type="submit" ${S.loginBusy?'disabled':''}>${S.loginBusy?ic('loader','spin'):''}Entrar</button></form>
 <div class="cap" data-css="margin-top:14px">Sessão protegida: cookie HttpOnly, CSRF e bloqueio após 5 tentativas em 15 minutos.</div></div></div>`;
}

/* ================= Render ================= */
const $c=()=>document.getElementById('content');
function render(){
 const sc=$c(); const st=sc?sc.scrollTop:0; const dd=document.getElementById('ddetail'); const dst=dd?dd.scrollTop:0;
 document.getElementById('app').innerHTML=renderShell();
 document.getElementById('overlay').innerHTML=(S.locked&&!S.booting?renderLogin():'')+renderModal();
 const sc2=$c(); if(sc2&&S._keepScroll) sc2.scrollTop=st; const dd2=document.getElementById('ddetail'); if(dd2&&S._keepScroll) dd2.scrollTop=dst; S._keepScroll=false;
 if(S.locked&&!S.booting) setTimeout(()=>{const p=document.getElementById('lp'); p&&p.focus()},30);
 tlFocus();
}
function rerender(){S._keepScroll=true;render()}
function tlFocus(){const t=document.querySelector('.tl');const c=t&&t.querySelector('.tl-step.cur,.tl-step.err');if(t&&c&&t.scrollWidth>t.clientWidth)t.scrollLeft=Math.max(0,c.offsetLeft-t.clientWidth/2+c.offsetWidth/2)}
function renderListOnly(){const el=document.getElementById('dlist'); if(el) el.innerHTML=renderList(); document.querySelectorAll('.fchip[data-act="fstatus"]').forEach(b=>{b.classList.toggle('on',b.dataset.k===S.fStatus);const n=b.querySelector('.n');if(n)n.textContent=countFor(b.dataset.k)})}
function refreshDetail(){const el=document.getElementById('ddetail');if(!el)return;const y=el.scrollTop;el.innerHTML=renderDetail();el.scrollTop=y;tlFocus()}
function softRefresh(){if(S.locked||S.booting)return;const a=document.activeElement;if(a&&['INPUT','SELECT','TEXTAREA'].includes(a.tagName))return void(S.route==='demandas'&&renderListOnly());rerender()}
function toast(text,tone=''){const n=document.createElement('div');n.className='toast';n.style.cursor='default';n.innerHTML=`<div class="tb" data-css="grid-template-columns:28px 1fr;align-items:center"><span class="ti ${tone}" data-css="width:28px;height:28px">${ic(tone==='err'?'alert':tone==='ok'?'check':'zap','sm')}</span><p data-css="margin:0;color:var(--text)">${esc(text)}</p></div>`;document.getElementById('toasts').prepend(n);setTimeout(()=>n.remove(),4200)}

/* ================= Ações (Fase 2: só leitura, login e "vista") ================= */
function openDemand(id){
 S.route='demandas';S.sel=Number(id);S.detail=true;S.dTab='operacao';S.bell=false;S.fStatus='todos';S.fSite='todos';S.q='';
 if(location.hash!=='#demandas')location.hash='demandas'; render(); onSelected(Number(id));
}
function onSelected(id){
 const d=byId(id); if(!d)return;
 if(!DETAIL[id])loadDetail(id);
 loadPermalink(d,selTarget(d));
 if(d.source==='slack'&&!d.seen_at){
  API.markSeen(id).then(()=>{
   d.seen_at=new Date().toISOString();
   const b=document.querySelector('[data-act="bell"]');
   if(b){const n=unseen().length;b.innerHTML=ic('bell')+(n?`<span class="bell-dot tnum">${n}</span>`:'')}
  }).catch(()=>toast('Não foi possível marcar a demanda como vista. Ela continuará pendente no sino.','warn'));
 }
}
const A={
 go(el){S.route=el.dataset.r;S.bell=false;location.hash=S.route;if(S.route==='demandas')S.detail=false;render();$c()&&($c().scrollTop=0)},
 open(el){openDemand(el.dataset.id)},
 sel(el){S.sel=Number(el.dataset.id);S.detail=true;S.dTab='operacao';document.querySelectorAll('.ditem').forEach(b=>b.classList.toggle('on',Number(b.dataset.id)===S.sel));refreshDetail();document.getElementById('ddetail').scrollTop=0;document.getElementById('md').classList.add('detail');onSelected(S.sel)},
 seltarget(el){const d=byId(S.sel);if(!d)return;S.selT[d.id]=Number(el.dataset.p);refreshDetail();loadPermalink(d,selTarget(d))},
 back(){S.detail=false;document.getElementById('md').classList.remove('detail')},
 fstatus(el){S.fStatus=el.dataset.k;renderListOnly()},
 clearf(){S.fStatus='todos';S.fSite='todos';S.q='';render()},
 dtab(el){S.dTab=el.dataset.t;refreshDetail()},
 bell(){S.bell=!S.bell;rerender()},
 async reload(){S.booting=true;S.loadErr='';render();await afterLogin()},
 'cycle-theme'(){setTheme(pref==='dark'?'light':pref==='light'?'system':'dark');toast(`Tema: ${pref==='system'?'Sistema':pref==='dark'?'Dark':'Light'}`)},
 async lock(){try{await API.logout()}catch{}S.locked=true;S.pwShow=false;DEM=[];DETAIL={};PERMA={};CSLIST=[];S.sel=null;render()},
 pw(){S.pwShow=!S.pwShow;const p=document.getElementById('lp');const v=p.value;document.getElementById('overlay').innerHTML=renderLogin();const p2=document.getElementById('lp');p2.value=v;p2.focus()}
};

/* ================= Eventos ================= */
document.addEventListener('click',e=>{
 const el=e.target.closest('[data-act]');
 if(S.bell&&!e.target.closest('.pop')&&!e.target.closest('[data-act="bell"]')){S.bell=false;const p=document.querySelector('.pop');p&&p.remove();const b=document.querySelector('[data-act="bell"]');b&&b.setAttribute('aria-expanded','false');if(!el)return}
 if(!el||el.disabled) return;
 const f=A[el.dataset.act]; if(f){ if(el.tagName==='A')return; e.preventDefault(); f(el,e) }
});
document.addEventListener('input',e=>{const t=e.target; if(t.id==='dq'){S.q=t.value;renderListOnly()}});
document.addEventListener('change',e=>{const t=e.target; if(t.id==='fsite'){S.fSite=t.value;renderListOnly()} else if(t.id==='fsort'){S.sort=t.value;renderListOnly()}});
document.addEventListener('submit',async e=>{
 if(e.target.id!=='loginf')return; e.preventDefault();
 const p=document.getElementById('lp').value, err=document.getElementById('lerr');
 if(!p){err.textContent='Digite a senha para entrar.';return}
 S.loginBusy=true;
 try{await API.login(p);S.locked=false;S.loginBusy=false;await afterLogin();toast('Sessão iniciada.','ok')}
 catch(x){S.loginBusy=false;document.getElementById('overlay').innerHTML=renderLogin();document.getElementById('lerr').textContent=x.message;document.getElementById('lp').focus()}
});
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();const g=document.getElementById('gq');if(g&&g.offsetParent){g.focus()}else{A.go({dataset:{r:'demandas'}});setTimeout(()=>document.getElementById('dq')?.focus(),20)}}
 if(e.key==='Escape'&&S.bell){S.bell=false;rerender()}
 if(e.key==='Enter'&&e.target.id==='gq'){S.q=e.target.value;S.route='demandas';S.detail=false;location.hash='demandas';render();const L=filtered();if(L[0]){S.sel=L[0].id;rerender();onSelected(S.sel)}}
});
window.addEventListener('hashchange',()=>{const h=location.hash.slice(1);if(ROUTES.some(r=>r[0]===h)&&h!==S.route){S.route=h;render()}});
window.addEventListener('vexa:unauthorized',()=>{if(!S.locked){S.locked=true;render()}});
setInterval(async()=>{if(S.locked||S.booting||document.hidden)return;const prev=S.sel;await loadDemands();if(prev&&!byId(prev))S.sel=null;softRefresh()},60000);
setInterval(()=>{if(!S.locked&&!S.booting&&!document.hidden&&S.route==='demandas')renderListOnly()},30000);
if('serviceWorker' in navigator){navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(()=>{})}

/* ================= Início ================= */
boot();
