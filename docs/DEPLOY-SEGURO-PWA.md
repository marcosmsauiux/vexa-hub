# Deploy seguro da VEXA HUB como PWA

Este documento não contém valores de credenciais.

## Topologia recomendada

Internet → HTTPS 443 → reverse proxy → Node do VEXA em `127.0.0.1:3000` → banco persistente local ao host.

O domínio pode ser um subdomínio exclusivo do VEXA. O certificado TLS deve ser válido.

## Variáveis não secretas típicas

```text
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
PUBLIC_ORIGIN=https://SEU-DOMINIO-DO-VEXA
TRUST_PROXY=1
DB_FILE=/CAMINHO-PERSISTENTE/vexa.db
BACKGROUND_SLACK_SYNC=1
SLACK_POLL_SECONDS=120
REQUEST_TIMEOUT_MS=60000
```

## Segredos obrigatórios

Injete pelo secret manager/ambiente do host, nunca no repositório ou no ZIP:

```text
VEXA_MASTER_KEY
VEXA_SESSION_SECRET
VEXA_ADMIN_PASSWORD_HASH
VEXA_VAPID_PUBLIC_KEY
VEXA_VAPID_PRIVATE_JWK_B64
VEXA_VAPID_SUBJECT
```

A aplicação recusa iniciar em `NODE_ENV=production` se `PUBLIC_ORIGIN` não for HTTPS ou se `TRUST_PROXY=1` não estiver definido.

## PWA

Arquivos incluídos:

- `/manifest.webmanifest`
- `/sw.js`
- ícones 192/512/maskable

O Service Worker nunca coloca `/api/` em cache. Navegação usa rede primeiro e shell em cache apenas para a interface.

## Push

1. O usuário faz login.
2. Autoriza notificações pelo navegador/PWA.
3. O navegador cria uma assinatura Push.
4. A assinatura é criptografada antes de entrar no banco.
5. A chave VAPID privada fica somente no servidor.
6. Quando o sincronizador importa uma nova demanda do Slack, o servidor envia Push com um deep link para a demanda.

## Mobile

A navegação principal em telas pequenas expõe Demandas. O fluxo da demanda permanece operacional: leitura do Slack, escolha/validação de tour, Revisão 1, edição do valor final, aplicação, Revisão 2, purge/verificação e rollback. Áreas administrativas não ficam na navegação mobile.

## Antes de publicar

- definir domínio/subdomínio;
- configurar DNS;
- instalar TLS;
- provisionar secrets no host;
- restringir firewall;
- criar backup do banco;
- testar login e logout;
- testar CSRF;
- testar uma conexão WordPress por empresa sem escrita primeiro;
- ativar Push em um aparelho de homologação;
- validar que notificações abrem a demanda correta;
- só então habilitar escrita nos Gateways dos sites homologados.
