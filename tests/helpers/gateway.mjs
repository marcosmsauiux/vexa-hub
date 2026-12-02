/**
 * Gateway WordPress falso, sobre HTTP de verdade.
 *
 * Testar a máquina de estados do Change Set exige um WordPress do outro lado.
 * Em vez de trocar o módulo por um dublê, isto sobe um servidor que fala o
 * contrato real do Gateway. Três vantagens:
 *
 *   1. exercita o wp-client de verdade, incluindo o cabeçalho de chave, o
 *      cache busting dos GET, o timeout e o mapeamento de erro;
 *   2. documenta o contrato do plugin, que não está neste repositório;
 *   3. permite afirmar o que NÃO aconteceu, como "o purge não foi chamado",
 *      que é a propriedade de segurança central deste fluxo.
 *
 * O servidor guarda o estado dos campos em memória, como o WordPress guardaria,
 * então uma releitura depois de uma escrita devolve o que foi escrito. É isso
 * que permite simular a divergência: basta a escrita guardar outra coisa.
 */

import http from 'node:http';

const PREFIX = '/wp-json/vexa/v1';

/**
 * @param {object}   [opts]
 * @param {object}   [opts.meta]        valores iniciais dos campos do post
 * @param {string}   [opts.key]         chave esperada no cabeçalho
 * @param {Function} [opts.writeEffect] (changes) => meta a gravar de fato.
 *   O padrão grava o que foi pedido. Devolver algo diferente simula o caso em
 *   que o WordPress aceita a escrita mas armazena outro valor.
 */
export async function startFakeGateway(opts = {}) {
  const key = opts.key || 'chave-de-teste';
  const calls = [];

  const state = {
    title: 'Tour de exemplo',
    postType: 'tours',
    permalink: 'https://exemplo.invalid/tour/1',
    meta: { ...(opts.meta || {}) },
    /** Resposta de /health. Um teste pode derrubar o suporte a purge. */
    health: {
      gateway_version: 'fake-1.0',
      supports_cache_purge: true,
      cache_provider: { ready: true, provider: 'clp-varnish-cache' },
    },
    /** Resposta de cache do purge. Um teste pode fazer o Gateway não confirmar. */
    purgeCache: {
      ok: true,
      provider: 'clp-varnish-cache',
      page_cache_plugin_purged: true,
    },
    writeEffect: opts.writeEffect || (changes => ({ ...changes })),
  };

  const readBody = req => new Promise(resolve => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); } });
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const route = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : url.pathname;
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (req.headers['x-vexa-key'] !== key) {
      calls.push({ route, method: req.method, rejected: true });
      return send(401, { message: 'Chave do Gateway inválida.' });
    }

    const body = req.method === 'POST' ? await readBody(req) : {};
    calls.push({ route, method: req.method, body });

    if (route === '/health') return send(200, state.health);

    const tourMatch = route.match(/^\/tour\/(\d+)(\/[a-z/-]+)?$/);
    if (!tourMatch) return send(404, { message: 'Rota desconhecida no Gateway falso: ' + route });
    const action = tourMatch[2] || '';

    if (req.method === 'GET' && !action) {
      return send(200, {
        title: state.title,
        post_type: state.postType,
        permalink: state.permalink,
        meta: { ...state.meta },
      });
    }

    if (action === '/apply') {
      const stored = state.writeEffect(body.changes || {});
      Object.assign(state.meta, stored);
      return send(200, { ok: true, after: { ...(body.changes || {}) } });
    }

    if (action === '/purge') {
      return send(200, { ok: true, cache: { ...state.purgeCache, permalink: state.permalink } });
    }

    if (action === '/rollback') {
      Object.assign(state.meta, body.backup || {});
      return send(200, { ok: true, restored: Object.keys(body.backup || {}) });
    }

    return send(404, { message: 'Ação desconhecida no Gateway falso: ' + action });
  });

  server.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));

  return {
    key,
    state,
    calls,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    /** Quantas vezes uma ação foi chamada, ignorando o cache busting. */
    countOf(action) {
      return calls.filter(c => !c.rejected && c.route.endsWith(action)).length;
    },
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
