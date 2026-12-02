/**
 * Verificação de sintaxe de todo o JavaScript do projeto.
 *
 * Substitui uma lista de arquivos escrita à mão no package.json, que ficava
 * desatualizada a cada arquivo novo e silenciosamente deixava de verificar o
 * que importava. Isto varre as pastas e falha com a lista do que quebrou.
 */

import { readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';

const RAIZ = ['src', 'tests', 'scripts', 'public'];
const IGNORAR = new Set(['node_modules', 'vendor', 'fonts', 'icons', '.git']);

async function arquivos(dir) {
  let encontrados = [];
  let entradas;
  try { entradas = await readdir(dir, { withFileTypes: true }); } catch { return []; }

  for (const entrada of entradas) {
    if (IGNORAR.has(entrada.name)) continue;
    const alvo = path.join(dir, entrada.name);
    if (entrada.isDirectory()) encontrados = encontrados.concat(await arquivos(alvo));
    else if (/\.(js|mjs|cjs)$/.test(entrada.name)) encontrados.push(alvo);
  }
  return encontrados;
}

function checar(arquivo) {
  return new Promise(resolve => {
    execFile(process.execPath, ['--check', arquivo], (erro, _out, stderr) => {
      resolve(erro ? { arquivo, erro: String(stderr || erro.message).split('\n')[0] } : null);
    });
  });
}

const lista = (await Promise.all(RAIZ.map(arquivos))).flat();
const falhas = (await Promise.all(lista.map(checar))).filter(Boolean);

if (falhas.length) {
  for (const f of falhas) console.error(`  ${f.arquivo}: ${f.erro}`);
  console.error(`\n${falhas.length} de ${lista.length} arquivos com erro de sintaxe.`);
  process.exit(1);
}

console.log(`${lista.length} arquivos verificados, nenhum erro de sintaxe.`);
