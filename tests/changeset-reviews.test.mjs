/**
 * Os portões humanos do Change Set e as travas de segurança por site.
 *
 * O arquivo irmão (changeset-flow) cobre o protocolo de escrita. Aqui o assunto
 * é o que o sistema exige de uma pessoa antes de escrever, e o que ele recusa
 * fazer num site que não está liberado.
 *
 * A dupla revisão vale para alteração originada de demanda. As rotas de revisão
 * recusam explicitamente um Change Set sem demanda, para que ninguém contorne o
 * portão mandando alteração de campo pelo caminho de estágio único.
 */

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, login, connectGateway, seedDemandChangeSet } from './helpers/app.mjs';
import { startFakeGateway } from './helpers/gateway.mjs';

let app;
let session;

before(async () => {
  app = await startTestApp();
  session = await login(app.baseUrl);
});

after(async () => { await app.close(); });

let postSeq = 100;
const nextPost = () => ++postSeq;

function api(path, { method = 'GET', body } = {}) {
  return fetch(`${app.baseUrl}${path}`, {
    method,
    headers: {
      cookie: session.cookie,
      'x-csrf-token': session.csrf,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function withGateway(t, opts = {}) {
  const gateway = await startFakeGateway(opts);
  t.after(() => gateway.close());
  await connectGateway(gateway, opts);
  return gateway;
}

test('a Revisão 1 exige que o operador confirme o mapa de ocorrências', async (t) => {
  await withGateway(t, { meta: { preco: '100' } });
  const { csId } = await seedDemandChangeSet({
    postId: nextPost(), changes: { preco: '150' }, before: { preco: '100' },
  });

  const r = await api(`/api/wordpress/changeset/${csId}/review-1`, { method: 'POST', body: {} });
  assert.equal(r.status, 400);
  assert.match((await r.json()).message, /mapa completo de ocorrências/);
});

test('a Revisão 1 recusa acrescentar um campo que não foi proposto', async (t) => {
  await withGateway(t, { meta: { preco: '100' } });
  const { csId } = await seedDemandChangeSet({
    postId: nextPost(), changes: { preco: '150' }, before: { preco: '100' },
  });

  const r = await api(`/api/wordpress/changeset/${csId}/review-1`, {
    method: 'POST',
    body: { occurrence_ack: true, final_changes: { preco: '150', duracao: '4h' } },
  });
  assert.equal(r.status, 400);
  assert.match((await r.json()).message, /adicionar ou remover campos/);
});

test('a Revisão 1 recusa remover um campo proposto', async (t) => {
  await withGateway(t, { meta: { preco: '100', duracao: '3h' } });
  const { csId } = await seedDemandChangeSet({
    postId: nextPost(),
    changes: { preco: '150', duracao: '4h' },
    before: { preco: '100', duracao: '3h' },
  });

  const r = await api(`/api/wordpress/changeset/${csId}/review-1`, {
    method: 'POST',
    body: { occurrence_ack: true, final_changes: { preco: '150' } },
  });
  assert.equal(r.status, 400);
});

test('a Revisão 1 registra o que o operador mudou, separado do que foi proposto', async (t) => {
  await withGateway(t, { meta: { preco: '100' } });
  const { csId } = await seedDemandChangeSet({
    postId: nextPost(), changes: { preco: '150' }, before: { preco: '100' },
  });

  const r = await api(`/api/wordpress/changeset/${csId}/review-1`, {
    method: 'POST',
    body: { occurrence_ack: true, final_changes: { preco: '149,90' } },
  });
  assert.equal(r.status, 200);

  // A trilha distingue o que o sistema sugeriu do que uma pessoa decidiu.
  const { one } = await import('../src/db.js');
  const row = one('SELECT status, changes_json, edit_json, review1_at FROM change_sets WHERE id=?', [csId]);
  assert.equal(row.status, 'review1');
  assert.ok(row.review1_at, 'a Revisão 1 fica datada');
  assert.deepEqual(JSON.parse(row.changes_json), { preco: '149,90' });

  const edits = JSON.parse(row.edit_json);
  assert.equal(edits.preco.proposed, '150');
  assert.equal(edits.preco.final, '149,90');
  assert.ok(edits.preco.edited_at, 'a edição fica datada');
});

test('a Revisão 1 não registra edição quando o operador aprova sem mudar nada', async (t) => {
  await withGateway(t, { meta: { preco: '100' } });
  const { csId } = await seedDemandChangeSet({
    postId: nextPost(), changes: { preco: '150' }, before: { preco: '100' },
  });

  const r = await api(`/api/wordpress/changeset/${csId}/review-1`, {
    method: 'POST', body: { occurrence_ack: true },
  });
  assert.equal(r.status, 200);

  const { one } = await import('../src/db.js');
  const edits = JSON.parse(one('SELECT edit_json FROM change_sets WHERE id=?', [csId]).edit_json);
  assert.deepEqual(edits, {}, 'sem edição, a trilha fica vazia');
});

test('a Revisão 2 recusa quando a Revisão 1 não aconteceu', async (t) => {
  await withGateway(t, { meta: { preco: '100' } });
  const { csId } = await seedDemandChangeSet({
    status: 'review2', postId: nextPost(),
    changes: { preco: '150' }, before: { preco: '100' },
    verify: { preco: { expected: '150', actual: '150', match: true } },
    // review1At fica nulo de propósito.
  });

  const r = await api(`/api/wordpress/changeset/${csId}/review-2`, {
    method: 'POST', body: { final_ack: true },
  });
  assert.equal(r.status, 409);
  assert.match((await r.json()).message, /Revisão 1 antes/);
});

test('aplicar recusa quando a demanda não passou pela Revisão 1', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const { csId } = await seedDemandChangeSet({
    status: 'preview', postId: nextPost(),
    changes: { preco: '150' }, before: { preco: '100' },
  });

  const r = await api(`/api/wordpress/changeset/${csId}/apply`, { method: 'POST' });
  assert.equal(r.status, 409);
  assert.match((await r.json()).message, /Revisão 1 antes de aplicar/);
  assert.equal(gateway.countOf('/apply'), 0);
});

test('a homologação bloqueia um tour fora da allowlist', async (t) => {
  const post = nextPost();
  const gateway = await withGateway(t, {
    meta: { preco: '100' },
    safetyMode: 'homologation',
    expectedHost: '127.0.0.1',
    allowedPostIds: [post + 1],
  });
  const { csId } = await seedDemandChangeSet({
    status: 'review1', postId: post,
    changes: { preco: '150' }, before: { preco: '100' },
    review1At: new Date().toISOString(),
  });

  const r = await api(`/api/wordpress/changeset/${csId}/apply`, { method: 'POST' });
  assert.equal(r.status, 403);
  assert.match((await r.json()).message, /allowlist/);
  assert.equal(gateway.countOf('/apply'), 0, 'a trava age antes de qualquer escrita');
});

test('a homologação bloqueia quando o domínio configurado não confere', async (t) => {
  const post = nextPost();
  const gateway = await withGateway(t, {
    meta: { preco: '100' },
    safetyMode: 'homologation',
    expectedHost: 'outro-dominio.invalid',
    allowedPostIds: [post],
  });
  const { csId } = await seedDemandChangeSet({
    status: 'review1', postId: post,
    changes: { preco: '150' }, before: { preco: '100' },
    review1At: new Date().toISOString(),
  });

  const r = await api(`/api/wordpress/changeset/${csId}/apply`, { method: 'POST' });
  assert.equal(r.status, 409);
  assert.match((await r.json()).message, /domínio configurado não confere/);
  assert.equal(gateway.countOf('/apply'), 0);
});
