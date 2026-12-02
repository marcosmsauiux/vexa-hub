import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, login, TEST_PASSWORD } from './helpers/app.mjs';

let app;
before(async () => { app = await startTestApp(); });
after(async () => { await app.close(); });

test('a saúde do serviço responde sem autenticação', async () => {
  const r = await fetch(`${app.baseUrl}/api/health`);
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.ok, true);
  assert.equal(body.security, 'enabled');
});

test('os cabeçalhos de segurança vão em toda resposta', async () => {
  const r = await fetch(`${app.baseUrl}/api/health`);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('referrer-policy'), 'no-referrer');

  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  // A ausência de unsafe-inline é o ponto: o frontend foi escrito para viver sem.
  assert.doesNotMatch(csp, /unsafe-inline/);
});

test('o Express não anuncia a si mesmo', async () => {
  const r = await fetch(`${app.baseUrl}/api/health`);
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('rota protegida sem sessão devolve 401', async () => {
  const r = await fetch(`${app.baseUrl}/api/dashboard`);
  assert.equal(r.status, 401);
  assert.equal((await r.json()).ok, false);
});

test('senha errada não abre sessão', async () => {
  const { response, body } = await login(app.baseUrl, 'senha-errada-mas-longa');
  assert.equal(response.status, 401);
  assert.equal(body.ok, false);
  assert.equal(response.headers.get('set-cookie'), null);
});

test('senha certa devolve cookie endurecido e token CSRF', async () => {
  const { response, body } = await login(app.baseUrl, TEST_PASSWORD);
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.ok(body.csrf_token, 'deveria vir um token CSRF');

  const cookie = String(response.headers.get('set-cookie') || '');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\//);
});

test('com sessão, a rota protegida responde', async () => {
  const { cookie } = await login(app.baseUrl);
  const r = await fetch(`${app.baseUrl}/api/dashboard`, { headers: { cookie } });
  assert.equal(r.status, 200);
});

test('escrita sem token CSRF é recusada mesmo com sessão válida', async () => {
  const { cookie } = await login(app.baseUrl);
  const r = await fetch(`${app.baseUrl}/api/config/slack`, {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channels: '' }),
  });
  assert.equal(r.status, 403);
  assert.match((await r.json()).message, /CSRF/i);
});

test('escrita com token CSRF passa do portão', async () => {
  const { cookie, csrf } = await login(app.baseUrl);
  const r = await fetch(`${app.baseUrl}/api/config/slack`, {
    method: 'POST',
    headers: { cookie, 'x-csrf-token': csrf, 'Content-Type': 'application/json' },
    body: JSON.stringify({ channels: '' }),
  });
  assert.notEqual(r.status, 403);
});

test('endpoint inexistente sob /api devolve 404 em JSON, não o HTML da aplicação', async () => {
  const { cookie } = await login(app.baseUrl);
  const r = await fetch(`${app.baseUrl}/api/nao-existe`, { headers: { cookie } });
  assert.equal(r.status, 404);
  assert.match(r.headers.get('content-type'), /application\/json/);
});

test('logout invalida a sessão', async () => {
  const { cookie, csrf } = await login(app.baseUrl);
  const out = await fetch(`${app.baseUrl}/api/auth/logout`, {
    method: 'POST', headers: { cookie, 'x-csrf-token': csrf },
  });
  assert.equal(out.status, 200);

  const depois = await fetch(`${app.baseUrl}/api/dashboard`, { headers: { cookie } });
  assert.equal(depois.status, 401);
});
