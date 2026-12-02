/**
 * Sobe a aplicação de verdade para teste de rota.
 *
 * Gera segredos descartáveis e um banco em diretório temporário, então nenhum
 * teste toca na configuração ou nos dados reais. As variáveis de ambiente são
 * definidas ANTES de qualquer import da aplicação, porque db.js resolve o
 * caminho do banco na carga do módulo.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Par VAPID P-256 no formato exato que web-push.js valida. */
function vapidKeyPair() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const uncompressed = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(jwk.x, 'base64url'),
    Buffer.from(jwk.y, 'base64url'),
  ]);
  return {
    publicKey: uncompressed.toString('base64url'),
    privateJwkB64: Buffer.from(JSON.stringify(jwk), 'utf8').toString('base64url'),
  };
}

export const TEST_PASSWORD = 'senha-de-teste-12345';

/**
 * @returns {Promise<{baseUrl:string, close:()=>Promise<void>, dir:string}>}
 */
export async function startTestApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vexa-test-'));
  const vapid = vapidKeyPair();

  process.env.NODE_ENV = 'test';
  process.env.DB_FILE = path.join(dir, 'vexa.db');
  process.env.VEXA_MASTER_KEY = crypto.randomBytes(32).toString('base64url');
  process.env.VEXA_SESSION_SECRET = crypto.randomBytes(48).toString('base64url');
  process.env.VEXA_VAPID_PUBLIC_KEY = vapid.publicKey;
  process.env.VEXA_VAPID_PRIVATE_JWK_B64 = vapid.privateJwkB64;
  process.env.VEXA_VAPID_SUBJECT = 'mailto:teste@example.com';

  // security.js não toca no banco na carga, então pode ser importado antes do
  // bootstrap para produzir o hash que assertSecurityConfig vai exigir.
  const { hashPassword } = await import('../../src/security.js');
  process.env.VEXA_ADMIN_PASSWORD_HASH = hashPassword(TEST_PASSWORD);

  const { bootstrap } = await import('../../src/bootstrap.js');
  await bootstrap();

  const { createApp } = await import('../../src/app.js');
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));

  return {
    dir,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    /**
     * Derruba as conexões keep-alive antes de fechar.
     *
     * O fetch do Node mantém a conexão aberta para reuso, e server.close()
     * não derruba conexão viva: ele espera. Sem closeAllConnections o processo
     * de teste fica pendurado nesses soquetes. No Node 22 e 24 o runner acaba
     * saindo assim mesmo; no Node 20 ele trava até o timeout da CI.
     */
    close: () => new Promise(resolve => {
      server.closeAllConnections?.();
      server.close(resolve);
    }),
  };
}

/** Faz login e devolve o cookie de sessão mais o token CSRF. */
export async function login(baseUrl, password = TEST_PASSWORD) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const body = await response.json();
  const cookie = String(response.headers.get('set-cookie') || '').split(';')[0];
  return { response, body, cookie, csrf: body.csrf_token };
}

/**
 * Cadastra uma conexão WordPress apontando para o Gateway falso.
 *
 * A chave é persistida criptografada com o mesmo AAD que a aplicação usa
 * (`wp:<empresa>:gateway`), então o caminho exercitado é o real: o teste não
 * contorna o cofre de segredos.
 *
 * @param {object} gateway   o retorno de startFakeGateway
 * @param {object} [opts]
 * @param {string} [opts.company]        código da operadora, padrão 'norte'
 * @param {string} [opts.safetyMode]     'lab' (padrão) ou 'homologation'
 * @param {string} [opts.expectedHost]   domínio exigido no modo homologação
 * @param {number[]} [opts.allowedPostIds] allowlist de posts
 */
export async function connectGateway(gateway, opts = {}) {
  const company = opts.company || 'norte';
  const { encryptSecret } = await import('../../src/secret-store.js');
  const { run } = await import('../../src/db.js');

  run(
    `INSERT OR REPLACE INTO wordpress_connections
       (company_code,base_url,post_type,gateway_key_enc,safety_mode,expected_host,allowed_post_ids,active)
     VALUES (?,?,?,?,?,?,?,1)`,
    [
      company,
      gateway.baseUrl,
      'tours',
      encryptSecret(gateway.key, `wp:${company}:gateway`),
      opts.safetyMode || 'lab',
      opts.expectedHost || '',
      (opts.allowedPostIds || []).join(','),
    ],
  );
  return company;
}

/**
 * Insere uma demanda e um Change Set já no estado pedido.
 *
 * Testar máquina de estados pelo caminho completo tornaria cada teste
 * dependente de todos os passos anteriores. Montar o estado direto no banco
 * deixa cada teste começar exatamente no estado sob teste.
 */
export async function seedDemandChangeSet({ status = 'preview', changes, before, verify = null, postId = 1, company = 'norte', review1At = null }) {
  const { run } = await import('../../src/db.js');
  const demandId = run(
    `INSERT INTO demands(company_code,destination_code,source,requester,title,body,type,status)
     VALUES (?,?,?,?,?,?,?,?)`,
    [company, 'serra', 'manual', 'teste', 'Demanda de teste', 'corpo', 'portfolio_update', 'review'],
  );
  const csId = run(
    `INSERT INTO change_sets(post_id,post_type,post_title,status,changes_json,before_json,proposed_json,verify_json,demand_id,company_code,review1_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      postId, 'tours', 'Tour de exemplo', status,
      JSON.stringify(changes), JSON.stringify(before), JSON.stringify(changes),
      verify ? JSON.stringify(verify) : null,
      demandId, company, review1At,
    ],
  );
  run(`INSERT INTO demand_targets(demand_id,post_id,post_title,status) VALUES (?,?,?,?)`,
    [demandId, postId, 'Tour de exemplo', 'ready_apply']);
  return { demandId, csId };
}
