/**
 * Classificação determinística de demandas (baseline).
 *
 * Decide três coisas a partir do texto livre que chega do Slack:
 *   1. o tipo da demanda (criar um tour novo ou atualizar um existente);
 *   2. a temporada citada, quando houver;
 *   3. qual operação/destino a demanda provavelmente trata.
 *
 * Tudo aqui é função pura: as linhas de memória e a lista de destinos entram
 * por parâmetro em vez de serem consultadas no banco. Isso torna o módulo
 * testável sem banco e permite trocar a implementação de ranqueamento sem
 * alterar quem chama.
 *
 * Nenhum destino, operadora ou termo de reconhecimento está escrito aqui: tudo
 * vem das colunas match_terms e weak_match_terms da tabela destinations.
 * Adicionar uma operação é configuração, não alteração de código.
 */

import { normalizeDemandText, tokenSimilarity } from './demand-text.js';

/** Termo que identifica o destino sem ambiguidade. */
const EXPLICIT_TERM_SCORE = 100;

/**
 * Termo que também aparece quando a demanda fala da operadora e não do
 * destino. Pontua abaixo do inequívoco para não vencer um termo direto.
 */
const AMBIGUOUS_TERM_SCORE = 92;

/** Pesos da memória de operação: alias exato vale mais que similaridade. */
const SCOPE_MEMORY_WEIGHTS = {
  aliasContained: 96,
  tiers: [[0.70, 92], [0.50, 82], [0.32, 68]],
  confirmationBonusCap: 5,
  reason: 'memória de operação',
};

/** Pesos da memória de tour: limiares levemente mais exigentes. */
const TOUR_MEMORY_WEIGHTS = {
  aliasContained: 94,
  tiers: [[0.72, 90], [0.50, 78], [0.34, 65]],
  confirmationBonusCap: 4,
  reason: 'memória de tour',
};

const MAX_CANDIDATES = 4;

/** Quantos candidatos o ranqueamento devolve. Exposto para os testes e evals. */
export const SCOPE_CANDIDATE_LIMIT = MAX_CANDIDATES;

/**
 * Tipo da demanda. Pedir "incluir um passeio novo" cria um registro novo;
 * qualquer outra coisa é ajuste no portfólio existente.
 *
 * @returns {'new_tour'|'portfolio_update'}
 */
export function classifyDemandType(text) {
  const normalized = normalizeDemandText(text);

  const verbThenNoun = /\b(novo|nova|incluir|inclusao|adicionar|cadastrar|criar)\b.{0,30}\b(tour|passeio|produto)\b/;
  const fixedPhrase = /\b(novo tour|novo passeio|inclusao de tour|inclusao de passeio)\b/;

  return verbThenNoun.test(normalized) || fixedPhrase.test(normalized)
    ? 'new_tour'
    : 'portfolio_update';
}

/**
 * Temporada da demanda. Uma temporada já gravada no registro tem precedência
 * sobre o texto; se o texto cita as duas, devolve vazio em vez de arriscar.
 *
 * Recebe a demanda na forma em que vem do banco (snake_case).
 *
 * @returns {'verao'|'inverno'|''}
 */
export function inferSeason({ season_code = '', title = '', body = '' } = {}) {
  if (['verao', 'inverno'].includes(String(season_code))) return String(season_code);

  const normalized = normalizeDemandText(`${title}\n${body}`);
  const summer = /\bverao\b/.test(normalized);
  const winter = /\binverno\b/.test(normalized);

  if (summer && !winter) return 'verao';
  if (winter && !summer) return 'inverno';
  return '';
}

/** Quebra a lista de termos gravada no banco, já normalizada. */
function parseTerms(value) {
  return String(value || '')
    .split(/[,;|]+/)
    .map(term => normalizeDemandText(term))
    .filter(Boolean);
}

/** Casa o termo como palavra inteira, para "serra" não bater em "serralheria". */
function termMatches(normalizedQuery, term) {
  // O texto normalizado e minusculo, alfanumerico e separado por espaco unico,
  // entao envolver as pontas em espaco compara termo inteiro sem regex e sem
  // escape: "serra" nao casa dentro de "serralheria".
  return (' ' + normalizedQuery + ' ').includes(' ' + term + ' ');
}

/**
 * Pontua uma linha de memória contra a demanda: alias contido no texto é o
 * sinal mais forte; sem isso, cai nos limiares de similaridade de token.
 */
function scoreMemoryRow(row, normalizedQuery, weights) {
  const alias = normalizeDemandText(row.alias_text || '');
  if (alias && normalizedQuery.includes(alias)) return weights.aliasContained;

  const similarity = tokenSimilarity(normalizedQuery, row.normalized_text || '');
  for (const [threshold, score] of weights.tiers) {
    if (similarity >= threshold) return score;
  }
  return 0;
}

/**
 * Ranqueia os destinos possíveis para uma demanda.
 *
 * Combina três sinais, mantendo sempre o maior por destino e acumulando o
 * motivo de cada um, para que a interface explique ao operador por que aquele
 * destino foi sugerido:
 *
 *   - termo de reconhecimento do próprio destino, vindo do banco;
 *   - memória de operação, alimentada pelas confirmações anteriores;
 *   - memória de tour, idem.
 *
 * O bônus por confirmação faz um destino já confirmado várias vezes subir
 * sobre um empate, limitado para não dominar o termo direto.
 *
 * @param {object}   params
 * @param {string}   params.text          texto livre da demanda
 * @param {object[]} params.destinations  destinos ativos, com match_terms
 * @param {object[]} [params.scopeMemory] linhas de scope_match_memory
 * @param {object[]} [params.tourMemory]  linhas de tour_match_memory
 * @returns {object[]} até quatro destinos com `score` e `reasons`
 */
export function scoreScopeCandidates({ text, destinations = [], scopeMemory = [], tourMemory = [] }) {
  const normalizedQuery = normalizeDemandText(text);
  const scores = new Map();

  const bump = (destination, score, reason) => {
    if (!destination) return;
    const current = scores.get(destination) || { score: 0, reasons: [] };
    if (score > current.score) current.score = score;
    if (reason && !current.reasons.includes(reason)) current.reasons.push(reason);
    scores.set(destination, current);
  };

  for (const destination of destinations) {
    const strong = parseTerms(destination.match_terms);
    const weak = parseTerms(destination.weak_match_terms);
    if (strong.some(term => termMatches(normalizedQuery, term))) {
      bump(destination.code, EXPLICIT_TERM_SCORE, 'termo explícito');
    } else if (weak.some(term => termMatches(normalizedQuery, term))) {
      bump(destination.code, AMBIGUOUS_TERM_SCORE, 'termo explícito');
    }
  }

  const applyMemory = (rows, weights) => {
    for (const row of rows) {
      const score = scoreMemoryRow(row, normalizedQuery, weights);
      if (!score) continue;
      const confirmations = Number(row.confirmations || 1) - 1;
      const bonus = Math.min(weights.confirmationBonusCap, confirmations);
      bump(row.destination_code, Math.min(100, score + bonus), weights.reason);
    }
  };

  applyMemory(scopeMemory, SCOPE_MEMORY_WEIGHTS);
  applyMemory(tourMemory.filter(row => row.destination_code != null), TOUR_MEMORY_WEIGHTS);

  return destinations
    .map(destination => ({
      ...destination,
      score: scores.get(destination.code)?.score || 0,
      reasons: scores.get(destination.code)?.reasons || [],
    }))
    .filter(candidate => candidate.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, MAX_CANDIDATES);
}
