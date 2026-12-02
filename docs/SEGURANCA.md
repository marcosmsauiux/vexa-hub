# Segurança da VEXA HUB v0.17.0

## Regra principal

Credenciais nunca são código. Não colocar tokens, chaves, senhas ou secrets em arquivos versionados, frontend, ZIPs, documentação ou screenshots públicas.

## Segredos

Em produção, fornecer por variáveis de ambiente ou secret manager do host:

- `VEXA_MASTER_KEY`: 32 bytes aleatórios, usada somente para criptografia AES-256-GCM em repouso.
- `VEXA_SESSION_SECRET`: secret aleatório para hashing de tokens de sessão/IP.
- `VEXA_ADMIN_PASSWORD_HASH`: hash scrypt; nunca senha em texto puro.
- `VEXA_VAPID_PUBLIC_KEY`: chave pública Web Push.
- `VEXA_VAPID_PRIVATE_JWK_B64`: chave privada VAPID; nunca enviada ao navegador.
- `VEXA_VAPID_SUBJECT`: contato VAPID.

Slack Bot Token e chaves dos Gateways entram pela interface administrativa, trafegam somente por HTTPS em produção e são persistidos criptografados com AES-256-GCM.

## Autenticação

- senha mínima local: 12 caracteres;
- hash: scrypt com salt aleatório;
- cookie de sessão: HttpOnly + SameSite Strict + Secure em produção;
- token da sessão não é salvo em plaintext no banco;
- CSRF independente por sessão;
- 5 falhas de login bloqueiam novas tentativas por 15 minutos no processo atual.

## Navegador

O frontend não recebe:

- Slack token;
- Gateway key;
- chave mestra;
- VAPID privada;
- secret de sessão;
- hash de senha.

A API de configuração retorna somente `has_token` / `has_key`.

## Banco

O banco contém demandas e histórico em claro, mas segredos persistentes são criptografados. Proteja o arquivo com permissões do sistema operacional e backup privado. A chave mestra deve ser guardada separadamente do backup do banco.

Ao migrar versões antigas, tokens/chaves legados em plaintext são substituídos por versões criptografadas e o banco é compactado depois da remoção.

## Produção

- HTTPS obrigatório.
- Porta do Node não deve ser exposta diretamente à internet; use reverse proxy.
- Firewall deve expor apenas o necessário, normalmente 443.
- Configure `TRUST_PROXY=1` somente quando o VEXA estiver realmente atrás do proxy controlado.
- Use `HOST=127.0.0.1` se proxy e Node estiverem no mesmo servidor.
- Faça backup de banco e segredos em locais separados e criptografados.
- Use uma única instância da aplicação enquanto o banco for `sql.js`.

## Rotação

Se um token Slack ou Gateway for comprometido, revogue-o na origem, gere outro e substitua no VEXA. Se a chave mestra for comprometida, os segredos persistidos devem ser recriptografados com uma nova chave em procedimento controlado.
