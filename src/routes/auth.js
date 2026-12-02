/**
 * Autenticação administrativa.
 *
 * Dividido em dois roteadores por causa da ordem do middleware: o login tem de
 * ser alcançável sem sessão, e o resto só depois do portão. Ver src/app.js.
 */

import express from 'express';
import { createLoginSession, destroyLoginSession, authState } from '../security.js';

/** Alcançável sem sessão. */
export const loginRouter = express.Router();

loginRouter.post('/api/auth/login', (req, res) => {
  const result = createLoginSession(req, res, req.body?.password);
  if (!result.ok) return res.status(result.status || 401).json(result);
  res.json(result);
});

/** Exige sessão válida. */
export const sessionRouter = express.Router();

sessionRouter.get('/api/auth/me', (req, res) => res.json(authState(req)));

sessionRouter.post('/api/auth/logout', (req, res) => {
  destroyLoginSession(req, res);
  res.json({ ok: true });
});
