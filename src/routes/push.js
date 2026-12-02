/**
 * Inscrições de Web Push.
 *
 * A chave privada VAPID nunca sai do servidor: a rota de status devolve
 * apenas a chave pública, que é o que o navegador precisa para se inscrever.
 */

import express from 'express';
import { getVapidPublicKey, savePushSubscription, removePushSubscription, pushSubscriptionCount, sendPushToAll } from '../web-push.js';

const router = express.Router();
router.get('/api/push/status',(req,res)=>res.json({ok:true,configured:true,public_key:getVapidPublicKey(),subscriptions:pushSubscriptionCount(req.auth?.user_id||'admin')}));
router.post('/api/push/subscribe',(req,res)=>{
  try{const result=savePushSubscription(req.auth?.user_id||'admin',req.body?.subscription,req.body?.device_label||req.headers['user-agent']||'');res.json({...result,subscriptions:pushSubscriptionCount(req.auth?.user_id||'admin')});}
  catch(e){res.status(400).json({ok:false,message:e.message});}
});
router.post('/api/push/unsubscribe',(req,res)=>{const endpoint=String(req.body?.endpoint||'');if(!endpoint)return res.status(400).json({ok:false,message:'Endpoint Push ausente.'});res.json({...removePushSubscription(endpoint),subscriptions:pushSubscriptionCount(req.auth?.user_id||'admin')});});
router.post('/api/push/test',async(req,res,next)=>{try{const results=await sendPushToAll({title:'VEXA HUB',body:'Notificações ativadas neste aparelho.',tag:'vexa-push-test',data:{url:'/'}},req.auth?.user_id||'admin');res.json({ok:true,results});}catch(e){next(e);}});

export default router;
