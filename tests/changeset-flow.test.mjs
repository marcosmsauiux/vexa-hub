/**
 * A máquina de estados do Change Set.
 *
 * Este é o fluxo que escreve em site de cliente no ar, e a propriedade que ele
 * garante é esta: uma escrita sem purge de cache é invisível ao público, então
 * a janela entre aplicar e purgar é o mecanismo de contenção. Os testes abaixo
 * verificam justamente o que NÃO acontece: que o purge não é chamado antes do
 * segundo OK, e que é recusado quando a releitura divergiu.
 *
 * O outro lado é um Gateway WordPress falso que fala o contrato real. Ver
 * helpers/gateway.mjs.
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

/**
 * Cada teste trabalha num post próprio.
 *
 * O banco é compartilhado pelo arquivo, e a prévia recusa abrir um Change Set
 * novo num post que já tem um aguardando Revisão 2. Isso é o comportamento
 * correto da aplicação, então os testes se isolam por post em vez de limpar
 * tabela entre um e outro.
 */
let postSeq = 0;
const nextPost = () => ++postSeq;

/** Requisição autenticada, com o token CSRF que as escritas exigem. */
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

/** Sobe o Gateway falso, conecta e garante o encerramento ao fim do teste. */
async function withGateway(t, opts = {}) {
  const gateway = await startFakeGateway(opts);
  t.after(() => gateway.close());
  await connectGateway(gateway, opts);
  return gateway;
}

test('a prévia lê o valor atual no WordPress e nasce em preview', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const post = nextPost();

  const r = await api(`/api/wordpress/tour/${post}/changeset/preview`, {
    method: 'POST', body: { changes: { preco: '150' } },
  });
  assert.equal(r.status, 201);

  const body = await r.json();
  assert.equal(body.status, 'preview');
  assert.deepEqual(body.before, { preco: '100' }, 'o antes vem do site, não do cliente');
  assert.deepEqual(body.changes, { preco: '150' });
  assert.equal(gateway.countOf('/purge'), 0);
});

test('a prévia recusa mais de dez campos por Change Set', async (t) => {
  await withGateway(t, { meta: {} });
  const post = nextPost();
  const changes = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`campo_${i}`, 'x']));

  const r = await api(`/api/wordpress/tour/${post}/changeset/preview`, { method: 'POST', body: { changes } });
  assert.equal(r.status, 400);
  assert.match((await r.json()).message, /no máximo 10/);
});

test('a prévia recusa nome de campo fora do padrão', async (t) => {
  await withGateway(t, { meta: {} });
  const post = nextPost();

  const r = await api(`/api/wordpress/tour/${post}/changeset/preview`, {
    method: 'POST', body: { changes: { 'preço!': 'x' } },
  });
  assert.equal(r.status, 400);
  assert.match((await r.json()).message, /Campo inválido/);
});

test('aplicar grava, relê, e NÃO purga: o estado para em review2', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const post = nextPost();

  const prev = await (await api(`/api/wordpress/tour/${post}/changeset/preview`, {
    method: 'POST', body: { changes: { preco: '150' } },
  })).json();

  const r = await api(`/api/wordpress/changeset/${prev.changeset_id}/apply`, { method: 'POST' });
  assert.equal(r.status, 200);
  const body = await r.json();

  assert.equal(body.status, 'review2');
  assert.equal(body.purge_pending, true);
  assert.equal(body.verification.preco.match, true);

  assert.equal(gateway.countOf('/apply'), 1, 'a escrita acontece');
  assert.equal(gateway.countOf('/purge'), 0, 'o purge NAO acontece antes do segundo OK');
  assert.equal(gateway.state.meta.preco, '150', 'o valor está armazenado');
});

test('aplicar reverte sozinho quando a releitura divergir, e nunca purga', async (t) => {
  // O WordPress aceita a escrita mas armazena outro valor: é exatamente o caso
  // que o purge tornaria público.
  const gateway = await withGateway(t, {
    meta: { preco: '100' },
    writeEffect: () => ({ preco: '999' }),
  });
  const post = nextPost();

  const prev = await (await api(`/api/wordpress/tour/${post}/changeset/preview`, {
    method: 'POST', body: { changes: { preco: '150' } },
  })).json();

  const r = await api(`/api/wordpress/changeset/${prev.changeset_id}/apply`, { method: 'POST' });
  assert.equal(r.status, 409);
  const body = await r.json();
  assert.equal(body.verification.preco.match, false);

  assert.equal(gateway.countOf('/rollback'), 1, 'o rollback automático foi pedido');
  assert.equal(gateway.countOf('/purge'), 0, 'o purge nunca é chamado numa escrita divergente');
  assert.equal(gateway.state.meta.preco, '100', 'o site volta ao valor original');
});

test('o segundo OK exige a confirmação explícita do operador', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const post = nextPost();
  const { csId } = await seedDemandChangeSet({
    status: 'review2', postId: post,
    changes: { preco: '150' }, before: { preco: '100' },
    verify: { preco: { expected: '150', actual: '150', match: true } },
    review1At: new Date().toISOString(),
  });

  const r = await api(`/api/wordpress/changeset/${csId}/final-ack`, { method: 'POST', body: {} });
  assert.equal(r.status, 400);
  assert.match((await r.json()).message, /Confirme/);
  assert.equal(gateway.countOf('/purge'), 0, 'sem a confirmação, nada é purgado');
});

test('o segundo OK recusa quando o estado não é review2', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const post = nextPost();
  const { csId } = await seedDemandChangeSet({
    status: 'preview', postId: post,
    changes: { preco: '150' }, before: { preco: '100' },
  });

  const r = await api(`/api/wordpress/changeset/${csId}/final-ack`, {
    method: 'POST', body: { verification_ack: true },
  });
  assert.equal(r.status, 409);
  assert.match((await r.json()).message, /aplicação \+ releitura/);
  assert.equal(gateway.countOf('/purge'), 0);
});

test('o purge é RECUSADO quando a releitura pré-purge divergiu', async (t) => {
  // Esta é a propriedade central: um valor errado fica armazenado mas invisível,
  // porque o cache continua servindo o valor antigo. Purgar o tornaria público.
  const gateway = await withGateway(t, { meta: { preco: '999' } });
  const post = nextPost();
  const { csId } = await seedDemandChangeSet({
    status: 'review2', postId: post,
    changes: { preco: '150' }, before: { preco: '100' },
    verify: { preco: { expected: '150', actual: '999', match: false } },
    review1At: new Date().toISOString(),
  });

  const r = await api(`/api/wordpress/changeset/${csId}/final-ack`, {
    method: 'POST', body: { verification_ack: true },
  });
  assert.equal(r.status, 409);
  assert.match((await r.json()).message, /divergência/);
  assert.equal(gateway.countOf('/purge'), 0, 'o cache NAO e limpo: o valor antigo segue publico');
});

test('o segundo OK purga uma única vez e conclui em applied', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const post = nextPost();

  const prev = await (await api(`/api/wordpress/tour/${post}/changeset/preview`, {
    method: 'POST', body: { changes: { preco: '150' } },
  })).json();
  await api(`/api/wordpress/changeset/${prev.changeset_id}/apply`, { method: 'POST' });
  assert.equal(gateway.countOf('/purge'), 0, 'ainda nada purgado depois de aplicar');

  const r = await api(`/api/wordpress/changeset/${prev.changeset_id}/final-ack`, {
    method: 'POST', body: { verification_ack: true },
  });
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.status, 'applied');
  assert.equal(body.verification.preco.match, true);
  assert.equal(gateway.countOf('/purge'), 1, 'o purge acontece exatamente uma vez, e no fim');
});

test('o purge é recusado quando o Gateway não confirma a limpeza no CLP', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const post = nextPost();

  const prev = await (await api(`/api/wordpress/tour/${post}/changeset/preview`, {
    method: 'POST', body: { changes: { preco: '150' } },
  })).json();
  await api(`/api/wordpress/changeset/${prev.changeset_id}/apply`, { method: 'POST' });

  // O Gateway responde, mas não confirma que limpou o cache de página.
  gateway.state.purgeCache = { ok: true, provider: 'clp-varnish-cache', page_cache_plugin_purged: false };

  const r = await api(`/api/wordpress/changeset/${prev.changeset_id}/final-ack`, {
    method: 'POST', body: { verification_ack: true },
  });
  assert.equal(r.status, 409);
  assert.match((await r.json()).message, /não confirmou o purge/);
});

test('aplicar é bloqueado quando o Gateway não suporta purge por URL', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const post = nextPost();
  const { csId } = await seedDemandChangeSet({
    status: 'review1', postId: post,
    changes: { preco: '150' }, before: { preco: '100' },
    review1At: new Date().toISOString(),
  });

  gateway.state.health = { gateway_version: 'fake-1.0', supports_cache_purge: false, cache_provider: { ready: false } };

  const r = await api(`/api/wordpress/changeset/${csId}/apply`, { method: 'POST' });
  assert.equal(r.status, 409);
  assert.equal(gateway.countOf('/apply'), 0, 'sem capacidade de purge, nem a escrita acontece');
});

test('o rollback devolve o valor anterior e marca rolled_back', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const post = nextPost();

  const prev = await (await api(`/api/wordpress/tour/${post}/changeset/preview`, {
    method: 'POST', body: { changes: { preco: '150' } },
  })).json();
  await api(`/api/wordpress/changeset/${prev.changeset_id}/apply`, { method: 'POST' });
  assert.equal(gateway.state.meta.preco, '150');

  const r = await api(`/api/wordpress/changeset/${prev.changeset_id}/rollback`, { method: 'POST' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, 'rolled_back');
  assert.equal(gateway.state.meta.preco, '100', 'o site voltou ao valor original');
});

test('o rollback é recusado num Change Set que nunca foi aplicado', async (t) => {
  const gateway = await withGateway(t, { meta: { preco: '100' } });
  const post = nextPost();

  const prev = await (await api(`/api/wordpress/tour/${post}/changeset/preview`, {
    method: 'POST', body: { changes: { preco: '150' } },
  })).json();

  const r = await api(`/api/wordpress/changeset/${prev.changeset_id}/rollback`, { method: 'POST' });
  assert.equal(r.status, 409);
  assert.equal(gateway.countOf('/rollback'), 0);
});
