/* VEXA HUB — cliente da API do VEXA (Fase 2: somente leitura + login/seen).
   Regras:
   - sessão por cookie HttpOnly (o navegador nunca vê o token de sessão);
   - CSRF guardado só em memória, enviado em X-CSRF-Token;
   - o frontend nunca recebe segredos: o VEXA só devolve has_token / has_key. */
(function(){
  let csrf='';
  class ApiError extends Error{constructor(message,status,details){super(message);this.status=status;this.details=details;}}

  async function api(path,{method='GET',body,company}={}){
    const headers={'Accept':'application/json'};
    if(body!==undefined)headers['Content-Type']='application/json';
    if(method!=='GET'&&csrf)headers['X-CSRF-Token']=csrf;
    if(company)headers['X-Vexa-Company']=company;
    let res;
    try{res=await fetch(path,{method,headers,credentials:'same-origin',cache:'no-store',body:body!==undefined?JSON.stringify(body):undefined});}
    catch(e){throw new ApiError('Não foi possível falar com o VEXA. Confira se ela está aberta.',0);}
    let data={};try{data=await res.json();}catch{data={};}
    if(res.status===401){window.dispatchEvent(new CustomEvent('vexa:unauthorized'));throw new ApiError(data.message||'Sessão expirada. Entre novamente.',401,data);}
    if(!res.ok||data.ok===false)throw new ApiError(data.message||`O VEXA respondeu ${res.status}.`,res.status,data);
    return data;
  }

  const VexaAPI={
    ApiError,
    hasSession:()=>Boolean(csrf),
    async me(){const r=await api('/api/auth/me');csrf=r.csrf_token||'';return r;},
    async login(password){
      let res;
      try{res=await fetch('/api/auth/login',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({password})});}
      catch{throw new ApiError('Não foi possível falar com o VEXA.',0);}
      let data={};try{data=await res.json();}catch{}
      if(!res.ok||!data.ok)throw new ApiError(data.message||'Senha incorreta.',res.status,data);
      csrf=data.csrf_token||'';return data;
    },
    async logout(){try{await api('/api/auth/logout',{method:'POST',body:{}});}finally{csrf='';}},
    health:()=>api('/api/health'),
    structure:()=>api('/api/structure'),
    wpConfigs:()=>api('/api/config/wordpress/all'),
    wpHealth:company=>api(`/api/wordpress/health?company_code=${encodeURIComponent(company)}`),
    tour:(company,postId)=>api(`/api/wordpress/tour/${Number(postId)}?company_code=${encodeURIComponent(company)}`),
    slackConfig:()=>api('/api/config/slack'),
    demands:()=>api('/api/demands'),
    demand:id=>api(`/api/demands/${Number(id)}`),
    changesets:()=>api('/api/wordpress/changesets'),
    markSeen:id=>api(`/api/demands/${Number(id)}/seen`,{method:'POST',body:{}})
  };
  window.VexaAPI=VexaAPI;
})();
