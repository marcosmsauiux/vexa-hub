# VEXA HUB

An operations console that turns incoming work requests into **reviewed,
reversible changes** across several WordPress sites.

![CI](https://github.com/marcosmsauiux/vexa-hub/actions/workflows/ci.yml/badge.svg)

Node and Express, 58 HTTP routes, 20 tables, and **three production
dependencies**. About 4,500 lines of JavaScript, no build step, and no framework
on the client.

## Why it exists

I was the person doing this work by hand. Requests for catalogue changes arrived
as free text in chat, and each one meant reading the thread, working out which
site and which page it referred to, opening the WordPress admin, editing fields,
and hoping nothing else broke. The risky part was never the typing. It was that a
wrong edit on a live commercial site is discovered by a customer, not by me.

VEXA automates the process I was executing, with the safety I could not give it
manually: every change is proposed, reviewed twice, applied in a reversible step,
verified against a fresh read of the site, and only then committed. It was built
for a tour operator (Grupo Zerando) running three independent sites.

## What it does

1. **Ingests requests** from Slack, following threads and Slack Lists, and
   resolves the people mentioned into real names.
2. **Classifies each request**: whether it is a new product or an edit to an
   existing one, which season it refers to, and which operation it belongs to.
3. **Proposes a Change Set**: a field by field diff against the live page,
   including repeater rows, taxonomies and images.
4. **Puts a human in front of it twice**, with the second review reading the site
   again rather than trusting what was just written.
5. **Applies, verifies, and can roll back** every field it touched.
6. **Learns from the operator's corrections**, so the next similar request
   arrives better classified.

## The engineering worth reading

### A write protocol built around distrust of the remote system

WordPress is an aggressively cached system reached over the network. Writing and
reading back immediately tells you what the cache thinks, not what was stored. So
the apply path is deliberately staged:

```
preview -> Review 1 -> write WITHOUT purge -> read back -> Review 2
        -> single purge -> final verification -> (rollback available)
```

The write happens before any cache purge, and the read back is cache busted per
request (a `zc_nocache` parameter plus no-store headers). Only after the second
human approval does a single purge run. The purge is the step that feels
irreversible, so it happens once, late, and only after a verified read.

### Review gates that refuse to be rubber stamps

Review 1 rejects the request unless the client sends `occurrence_ack: true`,
which the interface only sends after the operator has opened the full map of
occurrences. The operator may edit **values** but cannot add or remove
**fields**: the handler compares the sorted key sets of what was proposed and
what came back, and rejects a mismatch. Anything the operator changed is stored
as `{ proposed, final, edited_at }`, so the audit trail distinguishes what the
system suggested from what a human decided.

### Operator corrections are treated as training data

When the operator rewrites a value that came from a Slack field, the system
records the correction as format memory. When they confirm which operation a
request belongs to, it records that as scope memory. Both feed the next
classification, and a destination confirmed repeatedly outranks a tie.

That makes the classifier two things at once: a working heuristic, and a labelled
dataset accumulating in the database. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
for how the ranking combines explicit terms, learned aliases and token
similarity.

### Multi-site isolation with per-site brakes

Each company holds its own WordPress connection: base URL, post type, Gateway
key, safety mode, expected host, and an allow list of post IDs. A Change Set
carries its company, operation and season, so a request cannot be applied to the
wrong site by default. Write access to each site stays disabled until that site's
Gateway has been separately homologated.

### Security that fails closed

- **Passwords**: scrypt (N=16384, r=8, p=1) with a random salt, compared with
  `timingSafeEqual`. Minimum 12 characters.
- **Sessions**: a 32 byte random token in an `HttpOnly`, `SameSite=Strict`
  cookie, `Secure` in production. The database stores only its HMAC, never the
  token itself.
- **CSRF**: a per session token required on every write, compared in constant
  time, plus an origin check in production.
- **Credentials at rest**: AES-256-GCM with a per purpose AAD
  (`wp:<company>:gateway`, `slack:bot_token`) and a versioned ciphertext
  envelope. The master key lives outside the repository and outside the database
  directory.
- **Privacy**: client IP addresses are stored as HMACs, never in the clear.
- **Brute force**: five failed logins block that client for 15 minutes, and every
  attempt is written to a `security_events` table.
- **Headers**: a strict CSP with no inline script or style, no object source, no
  base URI and no framing, plus HSTS in production.
- **Boot refusal**: in production the process **will not start** unless the
  public origin is HTTPS, the proxy flag is set, and every required secret is
  present. A misconfigured deployment fails loudly instead of running insecurely.
- **The browser never receives** the Slack token, a Gateway key, the master key,
  the VAPID private key, the session secret or the password hash. The
  configuration API returns only `has_token` and `has_key` booleans.

Full detail in [docs/SEGURANCA.md](docs/SEGURANCA.md).

### Installable, and able to notify with the app closed

A real service worker and Web Push, so a newly imported request can raise a
notification that deep links straight to it. Slack synchronisation can run server
side on a timer, so notifications do not depend on anyone keeping a tab open.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Runtime | Node 20 or newer, ES modules | top level await, built in test runner |
| HTTP | Express 4 | thin, no magic in the request path |
| Database | SQLite through `sql.js` | a single file, nothing to install for a desktop operator |
| Client | No framework | 1,300 lines of plain JS under a strict CSP |
| Push | `web-push` with VAPID | no third party notification service |
| Tests | `node:test` | no test framework dependency |
| Deploy | nginx plus systemd | examples in `deploy/` |

## Running it locally

```bash
npm install
npm run setup:local   # creates the secrets file and the administrator password
npm start             # http://127.0.0.1:3000
```

`setup:local` writes the secrets to a file **outside** the project directory and
asks for an administrator password of at least 12 characters. Nothing sensitive
is ever written inside the repository. See `.env.example` for the non secret
configuration.

On Windows, `ABRIR-VEXA-HUB.ps1` starts the server, waits for the health endpoint
to answer, and opens the browser.

## Layout

```
src/
  main.js              entry point: environment, bootstrap, listen
  app.js               composition root: middleware order and router mounting
  bootstrap.js         opens the database, asserts configuration, migrates secrets
  routes/
    health.js          the health check, outside the session gate
    auth.js            login, session state, logout
    overview.js        dashboard numbers and the configured structure
    operations.js      Slack, WordPress, Change Sets and demands (being split)
    push.js            Web Push subscriptions
    memory.js          the learned memory, including undo
    audits.js          portfolio audit records
  db.js                schema, migrations and query helpers
  security.js          sessions, CSRF, rate limiting, headers
  secret-store.js      AES-256-GCM envelope for stored credentials
  wp-client.js         WordPress Gateway client, one connection per company
  slack-client.js      Slack Web API client
  web-push.js          VAPID subscriptions and delivery
  services/
    demand-text.js         normalisation, tokenisation, Jaccard similarity
    demand-classifier.js   request type, season, operation ranking
    slack-list-export.js   reads the unstable shape of a Slack List export
public/
  vexa/                the current interface
  sw.js                service worker
docs/                  architecture, security, deployment, Slack setup
deploy/                nginx and systemd examples
tests/
  helpers/gateway.mjs  fake WordPress Gateway, which also documents the contract
  helpers/app.mjs      boots the real app with throwaway secrets and database
```

## Tests and CI

```bash
npm test        # 84 tests
npm run check   # syntax check
```

The Change Set tests run against a fake Gateway over real HTTP rather than a
stubbed module. That exercises the WordPress client for real, including the key
header, the per request cache busting and the error mapping, and it lets a test
assert what did **not** happen, which is where the safety of this flow lives.
The fake also documents the Gateway contract, since the WordPress plugin is not
part of this repository.

Every push runs the tests on Node 20, 22 and 24, plus a job that fails the build
if a secret or database file ever becomes tracked, or if a credential shaped
string appears in any tracked file. The application keeps its secrets outside the
repository, and that invariant is enforced by CI rather than by memory.

## Honest status

This is production software, not a demo: it ran the catalogue operations of three
live sites. It is also mid refactor in the open, and the list below is what I
would want to know before reading the code.

- `routes/operations.js` is still 1,910 lines, down from 2,162. What has moved
  out so far: the composition (`app.js`), the process start-up
  (`bootstrap.js`), six route groups, the classification heuristics and the
  Slack List export parser (`services/`). What remains is the part that shares
  state: the Slack ingestion, the WordPress calls, the Change Set machine and
  the demand pipeline. Those come out behind the tests that now cover them.
- 84 tests, 35 of which drive real HTTP routes. The Change Set state machine is
  covered against a fake WordPress Gateway that speaks the real contract,
  including the property the whole protocol exists for: the cache is never
  purged before the second approval, and the purge is refused outright when the
  read back diverged.
- The seeded operators, destinations and seasons are generic examples. A real
  deployment configures its own through the admin interface, and no catalogue
  data from the deployment this was built for is in the repository.
- The history starts at a single commit on purpose. This was built for a real
  deployment, and the earlier history carried that client’s operational
  identifiers, so it was never published. Everything from here is real history.
- The superseded interface was removed rather than carried along, and with it
  the configuration screens it still held. The current interface is read only
  for the stages that have not been rebuilt yet, and says so where that is the
  case.
- The design limits are listed in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
  rather than glossed over: a single instance only, because `sql.js` holds the
  database in memory; no key rotation path, because ciphertexts carry no key
  identifier; and login rate limiting that lives in process memory.

## Licence

MIT. See [LICENSE](LICENSE).
