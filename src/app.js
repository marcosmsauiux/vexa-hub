/**
 * Raiz de composição da aplicação.
 *
 * Este arquivo existe para que a ordem do middleware seja legível num só lugar,
 * porque ela é a garantia de segurança: tudo sob /api que não seja a saúde do
 * serviço ou o login passa obrigatoriamente pelo portão de sessão e, nas
 * escritas, pelo portão de CSRF.
 *
 * createApp() não tem efeito colateral: não abre banco, não valida segredo e
 * não escuta porta. Quem faz isso é src/main.js, e é por isso que um teste pode
 * montar a aplicação inteira.
 */

import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { securityHeaders, originGuard, authMiddleware, csrfMiddleware } from './security.js';
import healthRouter from './routes/health.js';
import { loginRouter, sessionRouter } from './routes/auth.js';
import overviewRouter from './routes/overview.js';
import operationsRouter from './routes/operations.js';
import pushRouter from './routes/push.js';
import memoryRouter from './routes/memory.js';
import auditsRouter from './routes/audits.js';

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');

/** Corpo grande demais chega como erro do express.json, não como rota. */
function errorHandler(error, _req, res, _next) {
  console.error('[vexa]', error.message);
  const tooLarge = error.type === 'entity.too.large';
  const status = error.status || (tooLarge ? 413 : 500);
  const message = tooLarge ? 'A imagem deve ter no máximo 12 MB.' : error.message;
  res.status(status).json({ ok: false, message, details: error.details || undefined });
}

export function createApp() {
  const app = express();

  if (String(process.env.TRUST_PROXY || '') === '1') app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(securityHeaders);
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(publicDir, {
    extensions: ['html'],
    etag: true,
    maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0,
  }));

  // --- Alcançável sem sessão ---
  app.use(healthRouter);
  app.use('/api', originGuard);
  app.use(loginRouter);

  // --- Daqui para baixo, sessão obrigatória; escrita exige CSRF ---
  app.use('/api', authMiddleware);
  app.use('/api', csrfMiddleware);

  app.use(sessionRouter);
  app.use(overviewRouter);
  app.use(operationsRouter);
  app.use(pushRouter);
  app.use(memoryRouter);
  app.use(auditsRouter);

  // Um caminho /api desconhecido responde JSON, nunca o HTML da aplicação.
  app.use('/api', (_req, res) => res.status(404).json({ ok: false, message: 'Endpoint não encontrado.' }));
  app.use(errorHandler);

  // Qualquer outro caminho entrega a aplicação, que resolve a rota no cliente.
  app.get('*', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));

  return app;
}
