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
    close: () => new Promise(resolve => server.close(resolve)),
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
