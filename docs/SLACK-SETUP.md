# Configuração do Slack

## Permissões do app

O app precisa destes escopos de bot:

| Escopo | Para quê |
|---|---|
| `channels:history` | ler mensagens e threads de canais públicos em que o bot participa |
| `groups:history` | o mesmo, em canais privados |
| `users:read` | resolver IDs de usuário em nomes legíveis |
| `lists:read` | ler os campos estruturados dos itens de uma Slack List |

O manifesto em [`slack-app-manifest.yaml`](slack-app-manifest.yaml) já declara os
quatro. Ao adicionar um escopo depois de o app ter sido instalado, é preciso
reautorizar o app no workspace em **OAuth & Permissions → Bot Token Scopes**.

## Canais monitorados

Cada canal é cadastrado em Configurações com três informações:

- o **ID** do canal, no formato `C012ABCDEF`, não o nome;
- o **nome**, apenas para a interface;
- a **abrangência**: um canal pode ser de uma operação específica ou misto, isto
  é, receber solicitações de todas as operações.

O ID é usado em vez do nome porque o nome pode ser alterado no Slack sem aviso, e
a sincronização quebraria silenciosamente.

O bot precisa estar adicionado a cada canal monitorado. Sem isso a API responde
sem erro e com zero mensagens, o que é difícil de diagnosticar.

## Passos

1. Cole o Bot User OAuth Token.
2. Cole o Member ID (`U...`) de quem deve ser mencionado nas solicitações.
3. Cadastre pelo menos um canal, com ID e abrangência.
4. Adicione o bot a esse canal no Slack.
5. Clique em **Testar conexão**.
6. Em Demandas, use **Buscar novas demandas do Slack**.

A sincronização também roda sozinha em segundo plano quando
`BACKGROUND_SLACK_SYNC=1` ou em produção.

## Como a operação é definida

A ordem de tentativas é esta, e ela importa porque a primeira que resolve encerra
a busca:

1. **Campo estruturado da Slack List.** Se o item tiver um campo `Empresa`, o
   valor é comparado com os termos de reconhecimento cadastrados em cada
   operadora. Um valor que cita duas operadoras cria dois blocos de trabalho
   independentes ligados à mesma solicitação.
2. **Termos no texto.** Os termos cadastrados em cada destino são procurados na
   mensagem e na thread.
3. **Memória aprendida.** As confirmações anteriores do operador rankeiam os
   destinos prováveis.
4. **Pergunta ao operador.** Sem sinal suficiente, a demanda fica aguardando
   confirmação em vez de arriscar o site errado.

Os termos de reconhecimento ficam no banco, nas colunas `match_terms` e
`weak_match_terms`, e não no código. O detalhe do ranqueamento está em
[`ARCHITECTURE.md`](ARCHITECTURE.md).

## Segurança

O Bot Token é persistido criptografado com AES-256-GCM e nunca é devolvido ao
navegador: a API de configuração responde apenas `has_token`. Não compartilhe o
token em chat, captura de tela ou documento.
