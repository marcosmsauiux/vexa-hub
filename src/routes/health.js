/**
 * Saúde do serviço.
 *
 * Fica fora do portão de sessão de propósito: o launcher no Windows e o proxy
 * em produção consultam esta rota para saber se o processo subiu, antes de
 * existir qualquer sessão.
 */

import express from 'express';

const router = express.Router();

router.get('/api/health', (_req, res) => res.json({
  ok: true,
  service: 'vexa-hub',
  version: '0.17.0',
  database: 'sqlite/sql.js',
  security: 'enabled',
  pwa: true,
  multi_site: true,
}));

export default router;
