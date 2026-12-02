/**
 * Arquivo separado de propósito.
 *
 * O limitador de tentativas guarda o estado por processo, indexado pelo HMAC do
 * IP. Rodar este teste junto dos outros bloquearia o login deles, porque todos
 * chegam do mesmo 127.0.0.1. O runner do Node dá um processo por arquivo, o que
 * isola o efeito.
 */

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, login, TEST_PASSWORD } from './helpers/app.mjs';

let app;
before(async () => { app = await startTestApp(); });
after(async () => { await app.close(); });

test('cinco senhas erradas bloqueiam o cliente, inclusive com a senha certa', async () => {
  for (let tentativa = 1; tentativa <= 5; tentativa++) {
    const { response } = await login(app.baseUrl, `errada-mas-longa-${tentativa}`);
    assert.equal(response.status, 401, `tentativa ${tentativa} deveria ser 401`);
  }

  const bloqueada = await login(app.baseUrl, 'errada-mas-longa-6');
  assert.equal(bloqueada.response.status, 429);
  assert.match(bloqueada.body.message, /15 minutos/);

  // O ponto do limitador: acertar a senha depois do bloqueio não libera.
  const comSenhaCerta = await login(app.baseUrl, TEST_PASSWORD);
  assert.equal(comSenhaCerta.response.status, 429);
  assert.equal(comSenhaCerta.response.headers.get('set-cookie'), null);
});

test('as tentativas ficam registradas na auditoria', async () => {
  // O banco já está aberto: o helper rodou o bootstrap antes dos testes.
  const { all } = await import('../src/db.js');

  const eventos = all("SELECT event_type, COUNT(*) AS total FROM security_events GROUP BY event_type");
  const falhas = eventos.find(e => e.event_type === 'login_failed');
  assert.ok(falhas, 'deveria haver evento de login_failed');
  assert.ok(falhas.total >= 5, `esperado ao menos 5 falhas, veio ${falhas.total}`);
});
