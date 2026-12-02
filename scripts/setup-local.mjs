import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { stdin as input, stdout as output } from 'node:process';

const root = process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA,'VexaHub')
  : path.join(os.homedir(),'.local','share','VexaHub');
const secretsFile=path.join(root,'secrets.env');
fs.mkdirSync(root,{recursive:true});

const dbFile=String(process.env.DB_FILE||path.join(root,'vexa.db'));
if(!fs.existsSync(secretsFile)&&fs.existsSync(dbFile)){
  const bytes=fs.readFileSync(dbFile);
  const securedBefore=bytes.includes(Buffer.from('wordpress_connections'))&&bytes.includes(Buffer.from('push_subscriptions'));
  if(securedBefore){
    throw new Error(`O banco já pertence ao VEXA segura, mas o arquivo de segredos não existe em ${secretsFile}. Restaure o secrets.env do backup; uma chave nova NÃO será gerada sobre este banco.`);
  }
}

function parseEnv(text){
  const out={};
  for(const line of String(text||'').split(/\r?\n/)){
    const m=line.match(/^([A-Z0-9_]+)=(.*)$/); if(!m)continue;
    let v=m[2].trim();
    if(v.startsWith('"')&&v.endsWith('"')){try{v=JSON.parse(v);}catch{v=v.slice(1,-1);}}
    out[m[1]]=v;
  }
  return out;
}
function encodeEnv(v){return JSON.stringify(String(v??''));}
function randomSecret(bytes=32){return crypto.randomBytes(bytes).toString('base64url');}
function hashPassword(password){
  if(String(password||'').length<12)throw new Error('A senha precisa ter pelo menos 12 caracteres.');
  const N=16384,r=8,p=1,salt=crypto.randomBytes(16),derived=crypto.scryptSync(String(password),salt,32,{N,r,p,maxmem:64*1024*1024});
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}
function generateVapid(){
  const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const priv=privateKey.export({format:'jwk'}),pub=publicKey.export({format:'jwk'});
  const raw=Buffer.concat([Buffer.from([4]),Buffer.from(pub.x,'base64url'),Buffer.from(pub.y,'base64url')]);
  return {publicKey:raw.toString('base64url'),privateJwkB64:Buffer.from(JSON.stringify(priv),'utf8').toString('base64url')};
}


async function readSecret(prompt){
  if(!input.isTTY||typeof input.setRawMode!=='function')throw new Error('Execute o configurador em um terminal interativo para criar a senha administrativa.');
  output.write(prompt);input.setRawMode(true);input.resume();input.setEncoding('utf8');
  return await new Promise((resolve,reject)=>{
    let value='';
    const cleanup=()=>{try{input.setRawMode(false);}catch{}input.pause();input.off('data',onData);};
    const onData=chunk=>{
      for(const ch of String(chunk)){
        if(ch==='\u0003'){cleanup();output.write('\n');reject(new Error('Configuração cancelada.'));return;}
        if(ch==='\r'||ch==='\n'){cleanup();output.write('\n');resolve(value);return;}
        if(ch==='\u007f'||ch==='\b'){if(value.length){value=value.slice(0,-1);output.write('\b \b');}continue;}
        if(ch>=' '){value+=ch;output.write('*');}
      }
    };
    input.on('data',onData);
  });
}
const current=fs.existsSync(secretsFile)?parseEnv(fs.readFileSync(secretsFile,'utf8')):{};
let changed=false;
if(!current.VEXA_MASTER_KEY){current.VEXA_MASTER_KEY=randomSecret(32);changed=true;}
if(!current.VEXA_SESSION_SECRET){current.VEXA_SESSION_SECRET=randomSecret(48);changed=true;}
if(!current.VEXA_VAPID_PUBLIC_KEY||!current.VEXA_VAPID_PRIVATE_JWK_B64){const v=generateVapid();current.VEXA_VAPID_PUBLIC_KEY=v.publicKey;current.VEXA_VAPID_PRIVATE_JWK_B64=v.privateJwkB64;changed=true;}
if(!current.VEXA_VAPID_SUBJECT){current.VEXA_VAPID_SUBJECT='mailto:vexa@localhost';changed=true;}
if(!current.VEXA_ADMIN_PASSWORD_HASH){
  output.write('\nPrimeira configuração segura do VEXA.\n');
  let p1='',p2='';
  while(true){
    p1=await readSecret('Crie a senha administrativa (mínimo 12 caracteres): ');
    p2=await readSecret('Repita a senha: ');
    if(p1!==p2){output.write('As senhas não conferem. Tente novamente.\n');continue;}
    if(p1.length<12){output.write('Use pelo menos 12 caracteres.\n');continue;}
    break;
  }
  current.VEXA_ADMIN_PASSWORD_HASH=hashPassword(p1);p1='';p2='';changed=true;
}
if(!current.SESSION_HOURS){current.SESSION_HOURS='168';changed=true;}

const order=['VEXA_MASTER_KEY','VEXA_SESSION_SECRET','VEXA_ADMIN_PASSWORD_HASH','VEXA_VAPID_PUBLIC_KEY','VEXA_VAPID_PRIVATE_JWK_B64','VEXA_VAPID_SUBJECT','SESSION_HOURS'];
const lines=['# Gerado localmente. NAO copie para o codigo, Git, ZIP ou frontend.','# Este arquivo deve permanecer apenas no host do VEXA.'];
for(const k of order)lines.push(`${k}=${encodeEnv(current[k])}`);
fs.writeFileSync(secretsFile,lines.join('\n')+'\n',{mode:0o600});
try{fs.chmodSync(secretsFile,0o600);}catch{}
output.write(`${changed?'Configuração segura criada/atualizada':'Configuração segura já existente'} em: ${secretsFile}\n`);
