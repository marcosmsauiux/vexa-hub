/**
 * Números da visão geral e a estrutura cadastrada.
 *
 * A estrutura (operadoras, destinos, temporadas) é lida pela interface para
 * montar seletores, então é só leitura e não expõe os termos de
 * reconhecimento, que são detalhe de classificação.
 */

import express from 'express';
import { all, one } from '../db.js';

const router = express.Router();
router.get('/api/dashboard', (_req, res) => {
  const stats = one(`SELECT SUM(CASE WHEN status='new' THEN 1 ELSE 0 END) AS new_demands,
    SUM(CASE WHEN status IN ('confirm_scope','confirm','review','waiting_wp') THEN 1 ELSE 0 END) AS in_review, COUNT(*) AS total_demands FROM demands`) || {};
  res.json({ ...stats, companies:one('SELECT COUNT(*) AS total FROM companies WHERE active=1')?.total||0, destinations:one('SELECT COUNT(*) AS total FROM destinations WHERE active=1')?.total||0 });
});
router.get('/api/structure', (_req,res) => res.json({
  companies:all('SELECT code,name FROM companies WHERE active=1 ORDER BY name'),
  destinations:all('SELECT code,company_code,name FROM destinations WHERE active=1 ORDER BY name'),
  seasons:all('SELECT destination_code,code,name,enabled FROM seasons ORDER BY destination_code,name')
}));

export default router;
