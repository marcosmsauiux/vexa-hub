import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDemandType, inferSeason, scoreScopeCandidates, SCOPE_CANDIDATE_LIMIT,
} from '../src/services/demand-classifier.js';

/**
 * Destinos como vêm do banco: os termos de reconhecimento são dado, não código.
 * "sul" é termo fraco de Capital porque também nomeia a operadora.
 */
const DESTINOS = [
  { code: 'serra',   name: 'Serra',   match_terms: 'serra',          weak_match_terms: '' },
  { code: 'lagos',   name: 'Lagos',   match_terms: 'lagos',          weak_match_terms: '' },
  { code: 'capital', name: 'Capital', match_terms: 'capital,centro', weak_match_terms: 'sul' },
];

test('classifyDemandType reconhece pedido de produto novo', () => {
  assert.equal(classifyDemandType('Favor incluir um passeio novo na serra'), 'new_tour');
  assert.equal(classifyDemandType('criar tour de lua cheia'), 'new_tour');
  assert.equal(classifyDemandType('inclusão de passeio'), 'new_tour');
});

test('classifyDemandType trata o resto como atualização de portfólio', () => {
  assert.equal(classifyDemandType('Atualizar o preço do tour da serra'), 'portfolio_update');
  assert.equal(classifyDemandType('corrigir horário de saída'), 'portfolio_update');
  assert.equal(classifyDemandType(''), 'portfolio_update');
});

test('classifyDemandType não confunde "tour novo" com pedido de criação', () => {
  // O verbo tem de vir antes do substantivo: aqui "novo" só qualifica o tour
  // que já existe, então é ajuste, não criação.
  assert.equal(classifyDemandType('mudar o preço do tour novo'), 'portfolio_update');
});

test('inferSeason dá precedência à temporada já gravada', () => {
  assert.equal(inferSeason({ season_code: 'verao', title: 'coisas de inverno' }), 'verao');
});

test('inferSeason lê a temporada do texto quando só uma é citada', () => {
  assert.equal(inferSeason({ title: 'Ajuste de inverno' }), 'inverno');
  assert.equal(inferSeason({ body: 'tabela de verão' }), 'verao');
});

test('inferSeason devolve vazio em caso ambíguo ou ausente', () => {
  assert.equal(inferSeason({ title: 'verão e inverno' }), '');
  assert.equal(inferSeason({}), '');
});

test('scoreScopeCandidates pontua termo do banco com o peso máximo', () => {
  const r = scoreScopeCandidates({ text: 'Preço da Serra', destinations: DESTINOS });
  assert.equal(r.length, 1);
  assert.equal(r[0].code, 'serra');
  assert.equal(r[0].score, 100);
  assert.deepEqual(r[0].reasons, ['termo explícito']);
});

test('scoreScopeCandidates aceita qualquer termo da lista do destino', () => {
  // Capital tem dois termos inequívocos: "capital" e "centro".
  const r = scoreScopeCandidates({ text: 'ajuste no centro', destinations: DESTINOS });
  assert.equal(r[0].code, 'capital');
  assert.equal(r[0].score, 100);
});

test('scoreScopeCandidates pontua termo fraco abaixo do máximo', () => {
  // "sul" nomeia a operadora, não o destino, então não pode empatar com um
  // termo direto.
  const r = scoreScopeCandidates({ text: 'ajuste no sul', destinations: DESTINOS });
  assert.equal(r[0].code, 'capital');
  assert.equal(r[0].score, 92);
});

test('scoreScopeCandidates casa termo inteiro, não pedaço de palavra', () => {
  const r = scoreScopeCandidates({ text: 'orçamento da serralheria', destinations: DESTINOS });
  assert.deepEqual(r, [], '"serra" não deveria casar dentro de "serralheria"');
});

test('scoreScopeCandidates ignora destino sem termo cadastrado', () => {
  const semTermo = [{ code: 'novo', name: 'Novo', match_terms: '', weak_match_terms: '' }];
  const r = scoreScopeCandidates({ text: 'qualquer coisa', destinations: semTermo });
  assert.deepEqual(r, []);
});

test('scoreScopeCandidates usa alias da memória contido no texto', () => {
  const r = scoreScopeCandidates({
    text: 'Atualizar o mirante alto',
    destinations: DESTINOS,
    scopeMemory: [{
      destination_code: 'lagos',
      alias_text: 'mirante alto',
      normalized_text: 'mirante alto',
      confirmations: 3,
    }],
  });
  // 96 do alias mais 2 de bônus (3 confirmações menos a primeira).
  assert.equal(r[0].code, 'lagos');
  assert.equal(r[0].score, 98);
  assert.deepEqual(r[0].reasons, ['memória de operação']);
});

test('scoreScopeCandidates limita o bônus por confirmação', () => {
  const r = scoreScopeCandidates({
    text: 'mirante alto',
    destinations: DESTINOS,
    scopeMemory: [{
      destination_code: 'lagos',
      alias_text: 'mirante alto',
      normalized_text: 'mirante alto',
      confirmations: 500,
    }],
  });
  assert.equal(r[0].score, 100);
});

test('scoreScopeCandidates cai nos limiares de similaridade sem alias', () => {
  const r = scoreScopeCandidates({
    text: 'trilha pedra furada',
    destinations: DESTINOS,
    scopeMemory: [{
      destination_code: 'lagos',
      alias_text: '',
      normalized_text: 'trilha pedra furada',
      confirmations: 1,
    }],
  });
  // Similaridade 1.0 cai no primeiro limiar da memória de operação.
  assert.equal(r[0].code, 'lagos');
  assert.equal(r[0].score, 92);
});

test('scoreScopeCandidates ignora memória de tour sem destino', () => {
  const r = scoreScopeCandidates({
    text: 'mirante alto',
    destinations: DESTINOS,
    tourMemory: [{
      destination_code: null,
      alias_text: 'mirante alto',
      normalized_text: 'mirante alto',
      confirmations: 1,
    }],
  });
  assert.deepEqual(r, []);
});

test('scoreScopeCandidates acumula os motivos de cada sinal', () => {
  const r = scoreScopeCandidates({
    text: 'serra mirante alto',
    destinations: DESTINOS,
    scopeMemory: [{
      destination_code: 'serra',
      alias_text: 'mirante alto',
      normalized_text: 'mirante alto',
      confirmations: 1,
    }],
  });
  // Mantém o maior score, mas registra os dois motivos, para a interface poder
  // explicar ao operador por que sugeriu aquele destino.
  assert.equal(r[0].score, 100);
  assert.deepEqual(r[0].reasons, ['termo explícito', 'memória de operação']);
});

test('scoreScopeCandidates descarta destino sem nenhum sinal', () => {
  const r = scoreScopeCandidates({ text: 'nada reconhecível aqui', destinations: DESTINOS });
  assert.deepEqual(r, []);
});

test('scoreScopeCandidates ordena por score e limita a quantidade', () => {
  const muitos = Array.from({ length: 6 }, (_, i) => ({
    code: `d${i}`, name: `Destino ${i}`, match_terms: '', weak_match_terms: '',
  }));
  const memoria = muitos.map((d, i) => ({
    destination_code: d.code,
    alias_text: `alias ${i}`,
    normalized_text: `alias ${i}`,
    confirmations: i + 1,
  }));
  const r = scoreScopeCandidates({
    text: muitos.map((_, i) => `alias ${i}`).join(' '),
    destinations: muitos,
    scopeMemory: memoria,
  });

  assert.equal(r.length, SCOPE_CANDIDATE_LIMIT);
  const scores = r.map(x => x.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
});
