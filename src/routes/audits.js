/**
 * Registro de auditorias de portfólio.
 *
 * Hoje apenas guarda o link a ser comparado com o site. A leitura automática
 * do conteúdo externo entra numa fase seguinte.
 */

import express from 'express';
import { all, run } from '../db.js';

const router = express.Router();
router.get('/api/audits',(_req,res)=>res.json({items:all('SELECT * FROM audit_runs ORDER BY id DESC')}));
router.post('/api/audits',(req,res)=>{const url=String(req.body?.portfolio_url||'').trim();if(!/^https?:\/\//i.test(url))return res.status(400).json({ok:false,message:'Informe um link público válido.'});const id=run('INSERT INTO audit_runs(company_code,destination_code,season_code,portfolio_url,status) VALUES (?,?,?,?,?)',[req.body?.company_code||null,req.body?.destination_code||null,req.body?.season_code||null,url,'registered']);res.status(201).json({ok:true,id,status:'registered',note:'O link é registrado para auditoria. A leitura automática do conteúdo externo entra numa fase seguinte.'});});

export default router;
