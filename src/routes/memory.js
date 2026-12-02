/**
 * Memória aprendida das confirmações do operador.
 *
 * Três coleções, todas alimentadas por correção humana: o escopo da demanda,
 * o tour de destino e a formatação dos valores. Apagar uma linha é o jeito de
 * desfazer um aprendizado errado, e por isso a exclusão existe aqui.
 */

import express from 'express';
import { all, one, run } from '../db.js';

const router = express.Router();
router.get('/api/memory/scopes',(_req,res)=>res.json({items:all(`SELECT s.*,d.name AS destination_name,c.name AS company_name FROM scope_match_memory s LEFT JOIN destinations d ON d.code=s.destination_code LEFT JOIN companies c ON c.code=s.company_code ORDER BY s.confirmations DESC,s.last_confirmed_at DESC LIMIT 300`)}));
router.delete('/api/memory/scopes/:id',(req,res)=>{const id=Number(req.params.id);const row=one('SELECT id FROM scope_match_memory WHERE id=?',[id]);if(!row)return res.status(404).json({ok:false,message:'Memória de operação não encontrada.'});run('DELETE FROM scope_match_memory WHERE id=?',[id]);res.json({ok:true,id});});
router.get('/api/memory/tours',(req,res)=>{
  const company=String(req.query.company_code||''),destination=String(req.query.destination_code||''); let sql='SELECT * FROM tour_match_memory',params=[],where=[];
  if(company){where.push('company_code=?');params.push(company);} if(destination){where.push('destination_code=?');params.push(destination);} if(where.length)sql+=' WHERE '+where.join(' AND ');
  sql+=' ORDER BY confirmations DESC,last_confirmed_at DESC LIMIT 300'; res.json({items:all(sql,params)});
});
router.delete('/api/memory/tours/:id',(req,res)=>{const id=Number(req.params.id);const row=one('SELECT id FROM tour_match_memory WHERE id=?',[id]);if(!row)return res.status(404).json({ok:false,message:'Memória não encontrada.'});run('DELETE FROM tour_match_memory WHERE id=?',[id]);res.json({ok:true,id});});
router.get('/api/memory/formats',(req,res)=>{
  const company=String(req.query.company_code||''),destination=String(req.query.destination_code||''); let sql='SELECT * FROM format_memory',params=[],where=[];
  if(company){where.push('company_code=?');params.push(company);} if(destination){where.push('destination_code=?');params.push(destination);} if(where.length)sql+=' WHERE '+where.join(' AND ');
  sql+=' ORDER BY confirmations DESC,last_confirmed_at DESC LIMIT 300'; res.json({items:all(sql,params)});
});
router.delete('/api/memory/formats/:id',(req,res)=>{const id=Number(req.params.id);const row=one('SELECT id FROM format_memory WHERE id=?',[id]);if(!row)return res.status(404).json({ok:false,message:'Memória de formatação não encontrada.'});run('DELETE FROM format_memory WHERE id=?',[id]);res.json({ok:true,id});});

export default router;
