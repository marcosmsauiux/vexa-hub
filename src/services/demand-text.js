/**
 * Normalização e comparação de texto de demanda.
 *
 * Funções puras, sem banco e sem rede: são a base de toda a classificação
 * determinística do VEXA e, por isso, o ponto de comparação para qualquer
 * implementação alternativa (embeddings, LLM) que venha a substituí-la.
 */

/** Palavras sem valor discriminante numa demanda de portfólio. */
export const DEMAND_STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'de', 'da', 'do', 'das', 'dos', 'e', 'em',
  'no', 'na', 'nos', 'nas', 'para', 'por', 'com',
  'um', 'uma', 'uns', 'umas', 'ao', 'aos', 'que',
  // Termos onipresentes no domínio: aparecem em quase toda demanda.
  'tour', 'passeio', 'atualizar', 'atualizacao', 'alterar',
  'mudanca', 'mudar', 'novo', 'nova',
]);

/**
 * Converte entidades HTML em caracteres. O texto chega do Slack e do WordPress
 * já escapado, e comparar `&amp;` com `&` produziria falso negativo.
 */
export function decodeHtmlText(value) {
  return String(value ?? '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n) || 0))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16) || 0))
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

/**
 * Forma canônica usada em toda comparação: sem acento, minúscula, e com
 * qualquer caractere não alfanumérico virando espaço.
 *
 * Decompor em NFD e remover a faixa de diacríticos antes de baixar a caixa
 * garante que "Serra" e "serrã" colidam, o que importa porque os nomes
 * chegam digitados à mão no Slack.
 */
export function normalizeDemandText(value) {
  return decodeHtmlText(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Tokens significativos: descarta stopwords e tokens de um caractere. */
export function demandTokens(value) {
  return normalizeDemandText(value)
    .split(' ')
    .filter(token => token.length > 1 && !DEMAND_STOPWORDS.has(token));
}

/**
 * Índice de Jaccard sobre os conjuntos de tokens: interseção dividida pela
 * união. Escolhido por ser independente do tamanho do texto, já que uma
 * demanda pode ter uma linha ou uma thread inteira.
 *
 * @returns {number} entre 0 e 1. Zero se qualquer um dos lados não tiver token.
 */
export function tokenSimilarity(a, b) {
  const left = new Set(demandTokens(a));
  const right = new Set(demandTokens(b));
  if (!left.size || !right.size) return 0;

  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection++;

  return intersection / (new Set([...left, ...right]).size || 1);
}
