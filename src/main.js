/**
 * Ponto de entrada do processo.
 *
 * A ordem aqui é a razão deste arquivo existir:
 *
 *   1. runtime-env carrega o arquivo de segredos e o .env;
 *   2. bootstrap abre o banco e valida a configuração, falhando se faltar algo;
 *   3. só então o app é construído, porque montar as rotas pressupõe banco
 *      aberto e configuração válida;
 *   4. a sincronização em segundo plano e o listen ficam por último.
 *
 * O import do app é dinâmico de propósito: um import estático seria executado
 * antes de qualquer linha deste módulo, e o bootstrap precisa vir primeiro.
 */

import './runtime-env.js';
import { bootstrap } from './bootstrap.js';

await bootstrap();

const { createApp } = await import('./app.js');
const { startBackgroundSlackSync } = await import('./routes/operations.js');

const app = createApp();

startBackgroundSlackSync();

const port = Number(process.env.PORT || 3000);
const host = String(process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'));

app.listen(port, host, () => {
  const origin = process.env.PUBLIC_ORIGIN || `http://localhost:${port}`;
  console.log(`
VEXA HUB: ${origin}
`);
});
