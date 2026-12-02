/**
 * Inicialização do processo.
 *
 * Reúne tudo que precisa acontecer uma única vez, antes de o app atender a
 * primeira requisição: abrir o banco, exigir que a configuração obrigatória
 * exista, e migrar credenciais que versões antigas gravaram em texto puro.
 *
 * Isso vivia no topo de server.js, o que tornava o módulo impossível de
 * importar sem banco e sem todos os segredos presentes, e portanto impossível
 * de testar. Separar as duas coisas é o que destrava teste de rota.
 */

import { initDb, all, one, run, getConfig, setConfig } from './db.js';
import { assertSecretStoreReady, encryptSecret } from './secret-store.js';
import { assertSecurityConfig } from './security.js';
import { assertPushConfig } from './web-push.js';

/**
 * Converte para AES-256-GCM as credenciais que versões antigas gravaram em
 * texto puro, apaga o valor antigo e compacta o arquivo do banco, para reduzir
 * a chance de o texto puro sobreviver em página livre do SQLite.
 *
 * Idempotente: sem credencial legada, não faz nada.
 */
export function migrateLegacySecrets(){
  let removedPlaintext=false;
  const legacySlack=String(getConfig('slack_bot_token','')||'').trim();
  if(legacySlack&&!getConfig('slack_bot_token_enc','')){
    setConfig('slack_bot_token_enc',encryptSecret(legacySlack,'slack:bot_token'));
    setConfig('slack_bot_token',''); removedPlaintext=true;
  }
  const legacyBase=String(getConfig('wordpress_base_url','')||'').trim();
  const legacyKey=String(getConfig('wordpress_gateway_key','')||'').trim();
  // A versao pre-multi-site tinha uma conexao unica, sem empresa. Ela e
  // atribuida a primeira operadora cadastrada, nunca a um codigo fixo.
  const legacyCompany=String(
    getConfig('wordpress_company_code','') ||
    one('SELECT code FROM companies WHERE active=1 ORDER BY code')?.code || ''
  ).trim();
  if(legacyBase&&legacyKey&&!one('SELECT company_code FROM wordpress_connections WHERE company_code=?',[legacyCompany])){
    const enc=encryptSecret(legacyKey,`wp:${legacyCompany}:gateway`);
    run(`INSERT INTO wordpress_connections(company_code,base_url,post_type,gateway_key_enc,safety_mode,expected_host,allowed_post_ids,active) VALUES (?,?,?,?,?,?,?,1)`,[legacyCompany,legacyBase,String(getConfig('wordpress_post_type','tours')||'tours'),enc,String(getConfig('wordpress_safety_mode','lab')||'lab'),String(getConfig('wordpress_expected_host','')||''),String(getConfig('wordpress_allowed_post_ids','')||'')]);
    setConfig('wordpress_gateway_key',''); removedPlaintext=true;
  }
  const configured=all('SELECT company_code FROM wordpress_connections WHERE active=1 ORDER BY company_code');
  if(configured.length===1){
    const company=String(configured[0].company_code);
    run("UPDATE change_sets SET company_code=? WHERE COALESCE(company_code,'')=''",[company]);
    run("UPDATE tour_creations SET company_code=? WHERE COALESCE(company_code,'')=''",[company]);
  }
  if(removedPlaintext){
    // Reconstrói o arquivo SQLite/sql.js depois de remover credenciais legadas,
    // reduzindo o risco de plaintext permanecer em páginas livres do arquivo antigo.
    run('VACUUM');
    setConfig('sensitive_legacy_migrated_at',new Date().toISOString());
  }
}
/**
 * Abre o banco, valida a configuração obrigatória e migra credenciais legadas.
 *
 * Cada assert lança se algo essencial faltar, então em produção o processo
 * morre no boot em vez de subir inseguro.
 */
export async function bootstrap(){
  await initDb();
  assertSecretStoreReady();
  assertSecurityConfig();
  assertPushConfig();
  migrateLegacySecrets();
}
