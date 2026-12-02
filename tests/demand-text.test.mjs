import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeHtmlText, normalizeDemandText, demandTokens, tokenSimilarity,
} from '../src/services/demand-text.js';

test('decodeHtmlText resolve entidades numéricas, hexadecimais e nomeadas', () => {
  assert.equal(decodeHtmlText('Pre&#231;o'), 'Preço');
  assert.equal(decodeHtmlText('Pre&#xE7;o'), 'Preço');
  assert.equal(decodeHtmlText('Serra &amp; Lagos'), 'Serra & Lagos');
  assert.equal(decodeHtmlText('a&nbsp;b'), 'a b');
  assert.equal(decodeHtmlText(null), '');
});

test('normalizeDemandText remove acento, baixa a caixa e colapsa separadores', () => {
  assert.equal(
    normalizeDemandText('Preço da Serra &amp; Lagos!'),
    'preco da serra lagos',
  );
});

test('normalizeDemandText faz grafias acentuadas diferentes colidirem', () => {
  // Os nomes chegam digitados à mão no Slack: "serrã" tem de bater com "Serra".
  assert.equal(normalizeDemandText('serrã'), normalizeDemandText('Serra'));
});

test('demandTokens descarta stopwords e tokens de um caractere', () => {
  assert.deepEqual(demandTokens('Preço da Serra'), ['preco', 'serra']);
  // "tour" e "passeio" são onipresentes no domínio e não discriminam nada.
  assert.deepEqual(demandTokens('o tour e o passeio'), []);
});

test('tokenSimilarity é o índice de Jaccard sobre os tokens', () => {
  // Interseção {serra} sobre união {serra, preco, valor}.
  assert.equal(tokenSimilarity('serra preco', 'serra valor'), 1 / 3);
  assert.equal(tokenSimilarity('serra preco', 'serra preco'), 1);
});

test('tokenSimilarity devolve zero quando um dos lados não tem token útil', () => {
  assert.equal(tokenSimilarity('o de da', 'serra'), 0);
  assert.equal(tokenSimilarity('', 'serra'), 0);
});

test('tokenSimilarity não penaliza diferença de tamanho do texto', () => {
  // Uma demanda pode ser uma linha ou uma thread inteira: o mesmo par de
  // tokens tem de pontuar igual nos dois casos.
  const curta = tokenSimilarity('cerro catedral', 'cerro catedral');
  const longa = tokenSimilarity('cerro catedral cerro catedral cerro', 'cerro catedral');
  assert.equal(curta, longa);
});
