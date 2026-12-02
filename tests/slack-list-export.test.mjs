/**
 * Leitura do export de Slack List.
 *
 * O formato de entrada não está sob nosso controle: o Slack muda nome de campo,
 * põe a conversa em profundidades diferentes e repete o mesmo texto com e sem
 * autor. Estes testes fixam o comportamento diante de cada uma dessas formas,
 * para que uma mudança no parser que quebre uma delas apareça aqui.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  richTextPlain, isConversationPath, normalizeRecordAlias,
  recordAliasesFromObject, objectRecordId,
  exportedMessageText, exportedMessageTs, looksLikeExportedMessage,
} from '../src/services/slack-list-export.js';

test('richTextPlain atravessa string, lista e nós aninhados', () => {
  assert.equal(richTextPlain('texto'), 'texto');
  assert.equal(richTextPlain(null), '');
  assert.equal(richTextPlain(['a', 'b']), 'a\nb');
  assert.equal(richTextPlain({ text: 'direto' }), 'direto');
});

test('richTextPlain junta uma seção sem separador e blocos com quebra', () => {
  // Numa seção os pedaços formam uma frase; entre blocos são linhas distintas.
  const secao = { type: 'rich_text_section', elements: [{ text: 'preço ' }, { text: 'novo' }] };
  assert.equal(richTextPlain(secao), 'preço novo');

  const bloco = { type: 'rich_text', elements: [{ text: 'linha 1' }, { text: 'linha 2' }] };
  assert.equal(richTextPlain(bloco), 'linha 1\nlinha 2');
});

test('richTextPlain usa a URL de um nó de link', () => {
  assert.equal(richTextPlain({ type: 'link', url: 'https://exemplo.invalid' }), 'https://exemplo.invalid');
});

test('isConversationPath reconhece o caminho só nos limites da palavra', () => {
  for (const caminho of ['thread', 'record.comments', 'item[0].replies', 'a.messages.b', 'discussion', 'responses']) {
    assert.equal(isConversationPath(caminho), true, caminho + ' deveria contar como conversa');
  }
  for (const caminho of ['threaded_value', 'commentary', 'fields.title', '']) {
    assert.equal(isConversationPath(caminho), false, caminho + ' nao deveria contar');
  }
});

test('normalizeRecordAlias apara e baixa a caixa', () => {
  assert.equal(normalizeRecordAlias('  RecABC  '), 'recabc');
  assert.equal(normalizeRecordAlias(null), '');
});

test('recordAliasesFromObject acha o identificador nas várias formas do export', () => {
  // Como chave do próprio objeto.
  assert.deepEqual(recordAliasesFromObject({ RecABC123: {} }), ['RecABC123']);
  // Como campo direto.
  assert.deepEqual(recordAliasesFromObject({ record_id: 'RecXYZ' }), ['RecXYZ']);
  // Dentro de um objeto de identidade irmão da conversa.
  assert.deepEqual(recordAliasesFromObject({ record: { id: 'RecDEF' }, thread: {} }), ['RecDEF']);
  // Como valor de string solto.
  assert.deepEqual(recordAliasesFromObject({ qualquer: 'RecGHI' }), ['RecGHI']);
  // Um id que não é de registro não vira alias.
  assert.deepEqual(recordAliasesFromObject({ id: '12345' }), []);
});

test('recordAliasesFromObject não repete o mesmo identificador', () => {
  const aliases = recordAliasesFromObject({ record_id: 'RecABC', outro: 'RecABC' });
  assert.deepEqual(aliases, ['RecABC']);
});

test('objectRecordId devolve o primeiro identificador encontrado', () => {
  assert.equal(objectRecordId({ record_id: 'RecABC' }), 'RecABC');
  assert.equal(objectRecordId({ nada: 1 }), '');
});

test('exportedMessageText prefere text e cai nos nomes alternativos', () => {
  assert.equal(exportedMessageText({ text: 'primeiro' }), 'primeiro');
  assert.equal(exportedMessageText({ body: 'corpo' }), 'corpo');
  assert.equal(exportedMessageText({ formatted_text: 'formatado' }), 'formatado');
  assert.equal(exportedMessageText({ text: '   ', content: 'conteudo' }), 'conteudo',
    'text em branco não deveria vencer um conteúdo real');
});

test('exportedMessageText lê blocos e rich_text quando não há texto simples', () => {
  assert.equal(exportedMessageText({ blocks: [{ text: 'de bloco' }] }), 'de bloco');
  assert.equal(exportedMessageText({ rich_text: { text: 'de rich' } }), 'de rich');
  assert.equal(exportedMessageText({}), '');
  assert.equal(exportedMessageText(null), '');
});

test('exportedMessageTs entende epoch, milissegundos e data ISO', () => {
  assert.equal(exportedMessageTs({ ts: '1700000000.000100' }), '1700000000.000100');
  assert.equal(exportedMessageTs({ timestamp: 1700000000 }), '1700000000');
  // Acima de 1e12 é milissegundo e precisa virar segundo.
  assert.equal(exportedMessageTs({ timestamp: 1700000000000 }), '1700000000');
  assert.equal(exportedMessageTs({ created_at: '2026-01-01T00:00:00.000Z' }), String(Date.parse('2026-01-01T00:00:00.000Z') / 1000));
});

test('exportedMessageTs cai num valor estável pela posição quando não há data', () => {
  // Sem data, a ordem de leitura é o único critério, e precisa ser crescente.
  const primeiro = Number(exportedMessageTs({}, 0));
  const segundo = Number(exportedMessageTs({}, 1));
  assert.ok(segundo > primeiro, 'a posição preserva a ordem de leitura');
});

test('looksLikeExportedMessage exige texto, e aí aceita por caminho, autor ou data', () => {
  assert.equal(looksLikeExportedMessage({ user: 'U1' }, 'thread'), false, 'sem texto não é mensagem');
  assert.equal(looksLikeExportedMessage({ text: 'oi' }, 'record.comments'), true, 'o caminho basta');
  assert.equal(looksLikeExportedMessage({ text: 'oi', user: 'U1' }, 'qualquer'), true, 'o autor basta');
  assert.equal(looksLikeExportedMessage({ text: 'oi', ts: '1' }, 'qualquer'), true, 'a data basta');
  assert.equal(looksLikeExportedMessage({ text: 'oi' }, 'fields.title'), false, 'texto solto sem nada não é mensagem');
  assert.equal(looksLikeExportedMessage([{ text: 'oi' }], 'thread'), false, 'lista não é mensagem');
});

test('o nome do campo nunca é confundido com o identificador do registro', () => {
  // Regressão: o padrão era case-insensitive e casava com a própria chave
  // `record_id`, fazendo o nome do campo entrar como alias. O índice de threads
  // ficava com o alias errado e a conversa não se ligava ao registro.
  assert.equal(objectRecordId({ record_id: 'RecXYZ' }), 'RecXYZ');
  assert.equal(objectRecordId({ record: { id: 'RecDEF' } }), 'RecDEF');
  for (const chave of ['record', 'record_id', 'recordid', 'records']) {
    assert.deepEqual(recordAliasesFromObject({ [chave]: { nada: 1 } }), [],
      `a chave ${chave} não é um identificador`);
  }
});

test('collectExportedThreadMessages acha a conversa e ordena por data', async () => {
  const { collectExportedThreadMessages } = await import('../src/services/slack-list-export.js');
  const registro = {
    record_id: 'RecABC',
    thread: {
      messages: [
        { user: 'U1', text: 'pode mudar para 150', ts: '1700000002.000' },
        { user: 'U2', text: 'qual valor?', ts: '1700000001.000' },
      ],
    },
  };

  const msgs = collectExportedThreadMessages(registro);
  assert.equal(msgs.length, 2);
  assert.deepEqual(msgs.map(m => m.text), ['qual valor?', 'pode mudar para 150'],
    'a ordem é cronológica, não a de leitura');
  assert.equal(msgs[0]._list_export, true, 'a origem fica marcada');
});

test('collectExportedThreadMessages não lê os blocos de uma mensagem como novas mensagens', async () => {
  const { collectExportedThreadMessages } = await import('../src/services/slack-list-export.js');
  const registro = {
    thread: {
      messages: [{ user: 'U1', ts: '1700000001.000', text: 'texto', blocks: [{ text: 'texto' }] }],
    },
  };

  assert.equal(collectExportedThreadMessages(registro).length, 1);
});

test('collectExportedThreadMessages descarta a mesma mensagem repetida', async () => {
  const { collectExportedThreadMessages } = await import('../src/services/slack-list-export.js');
  const msg = { user: 'U1', text: 'igual', ts: '1700000001.000' };
  const registro = { thread: { messages: [msg, { ...msg }] } };

  assert.equal(collectExportedThreadMessages(registro).length, 1);
});

test('collectExportedThreadMessages devolve vazio quando não há conversa', async () => {
  const { collectExportedThreadMessages } = await import('../src/services/slack-list-export.js');
  assert.deepEqual(collectExportedThreadMessages({ fields: { titulo: 'Tour' } }), []);
  assert.deepEqual(collectExportedThreadMessages(null), []);
});

test('cleanSlackConversationMessages prefere a cópia com autor identificado', async () => {
  const { cleanSlackConversationMessages } = await import('../src/services/slack-list-export.js');
  const { normalizeDemandText } = await import('../src/services/demand-text.js');

  const resultado = cleanSlackConversationMessages([
    { text: 'mudar o preço', ts: '2' },
    { text: 'mudar o preço', ts: '1', user: 'U1' },
  ], normalizeDemandText);

  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].user, 'U1', 'entre duas iguais, fica a que tem autor');
});

test('cleanSlackConversationMessages ordena por data e preserva o que é distinto', async () => {
  const { cleanSlackConversationMessages } = await import('../src/services/slack-list-export.js');
  const { normalizeDemandText } = await import('../src/services/demand-text.js');

  const resultado = cleanSlackConversationMessages([
    { text: 'segunda', ts: '20', user: 'U1' },
    { text: 'primeira', ts: '10', user: 'U1' },
  ], normalizeDemandText);

  assert.deepEqual(resultado.map(m => m.text), ['primeira', 'segunda']);
});

test('matchListConversation casa pelo identificador antes de tentar o título', async () => {
  const { matchListConversation } = await import('../src/services/slack-list-export.js');
  const msgs = [{ text: 'do registro certo' }];
  const index = {
    byId: new Map([['recabc', msgs]]),
    entries: [{ title: 'Outro tour', messages: [{ text: 'de outro' }] }],
  };

  assert.deepEqual(matchListConversation(index, 'RecABC', 'Outro tour'), msgs);
});

test('matchListConversation cai no título quando há exatamente um candidato', async () => {
  const { matchListConversation } = await import('../src/services/slack-list-export.js');
  const msgs = [{ text: 'pelo titulo' }];
  const index = { byId: new Map(), entries: [{ title: 'Tour da Serra', messages: msgs }] };

  assert.deepEqual(matchListConversation(index, 'RecDesconhecido', 'Tour da Serra'), msgs);
});

test('matchListConversation não escolhe nada quando o título é ambíguo', async () => {
  const { matchListConversation } = await import('../src/services/slack-list-export.js');
  // Dois títulos casam: adivinhar aqui ligaria a conversa ao registro errado.
  const index = {
    byId: new Map(),
    entries: [
      { title: 'Tour da Serra', messages: [{ text: 'a' }] },
      { title: 'Tour da Serra manhã', messages: [{ text: 'b' }] },
    ],
  };

  assert.deepEqual(matchListConversation(index, 'RecDesconhecido', 'Tour da Serra'), []);
});

test('matchListConversation lida com índice ausente', async () => {
  const { matchListConversation } = await import('../src/services/slack-list-export.js');
  assert.deepEqual(matchListConversation(null, 'RecABC'), []);
});
