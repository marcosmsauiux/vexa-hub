# Architecture

## The problem this shape solves

VEXA edits live commercial websites on behalf of a human who typed a request in
chat. Three things are true at once, and the architecture exists because of
them:

1. **The request is ambiguous.** "Change the price of the full moon tour" does
   not say which of three sites, which page, or which of several price fields.
2. **The target system cannot be trusted to answer honestly.** WordPress sits
   behind aggressive caching. Writing a value and reading it back immediately
   tells you what the cache holds, not what was stored.
3. **A wrong edit is discovered by a customer.** There is no staging copy of a
   live catalogue, and a wrong price is a commercial problem within minutes.

So the system never treats a change as a single action. It treats it as a
proposal that has to survive review, a write that can be undone, and a
verification that reads from the source rather than from memory.

## The insight the whole protocol is built on

**A write without a cache purge is invisible to the public.**

When VEXA writes a field, the value is stored in WordPress but visitors still
receive the previous value from the cache. That gap is the containment
mechanism. Inside it, the operator can compare what was actually stored against
what was intended, with zero customer exposure, and roll back if it is wrong.

The purge is therefore not a cleanup step at the end. It is **the moment the
change becomes public**, and the system guards it accordingly:

- the purge is refused unless the pre-purge read back matches the intent on
  every single field;
- when it is refused, the operator is told to roll back and the cache is
  explicitly left alone, so the old correct value keeps being served;
- the purge runs exactly once, after the second human approval.

This is why the flow looks redundant at first glance. It is not redundancy. It
is the difference between a mistake nobody saw and an incident.

## Request lifecycle

```mermaid
flowchart TD
  A[Slack thread or Slack List] -->|background poll| B[demands]
  B --> C[Classify]
  C -->|type, season, ranked operations| D{Operation confirmed?}
  D -->|no| E[Operator picks the operation]
  E -->|learn scope memory| C
  D -->|yes| F{WordPress connected<br/>for this company?}
  F -->|no| G[waiting_wp]
  F -->|yes| H[Operator picks the target page]
  H -->|learn tour memory| I[Proposal preview]
  I --> J[Change Set]
  J --> K[Two stage review]
  K --> L[(Live WordPress site)]
```

Classification is cheap and repeatable, so it reruns whenever the operator
changes the scope: picking a different operation unlearns the previous
association, clears the selected targets, and analyses the request again.

## The Change Set protocol

```mermaid
stateDiagram-v2
  [*] --> preview : proposal built from a live read
  preview --> review1 : POST review-1<br/>requires occurrence_ack
  review1 --> review2 : POST apply<br/>writes WITHOUT purge, then reads back
  review2 --> applied : POST final-ack<br/>requires verification_ack<br/>purge, then final read
  review2 --> review2 : divergence found<br/>purge refused, roll back
  review1 --> preview : rollback
  review2 --> preview : rollback
  applied --> [*]
```

### What each gate actually enforces

| Gate | Refuses unless |
|---|---|
| `review-1` | the operator sent `occurrence_ack: true`, status is `preview` or `review1`, the field set is unchanged from the proposal, and every value passes validation |
| `apply` | Review 1 was recorded |
| `review-2` / `final-ack` | the operator sent the acknowledgement, `review1_at` exists, status is exactly `review2`, and **the pre-purge read back matches on every field** |

Two properties follow from this:

- **No step can be skipped by replaying a request.** Each transition checks the
  current status, not just the presence of a payload, and each requires an
  explicit boolean the interface only sends after showing the operator the thing
  they are acknowledging.
- **The operator can edit values but not the shape.** Review 1 compares the
  sorted key sets of the proposal and the submission and rejects a mismatch, so
  a field cannot be smuggled in or dropped during review. Every edited value is
  stored as `{ proposed, final, edited_at }`, which keeps the audit trail honest
  about what the system suggested versus what a human decided.

### How this is tested

The flow is covered against a fake Gateway served over real HTTP, not a stubbed
module, so the WordPress client runs for real: the key header, the per request
cache busting, the timeout and the error mapping are all exercised. The fake
keeps field state in memory, which is what makes divergence testable: a write
that stores a different value is exactly the case the purge would make public.

The assertions that matter are negative ones. Applying must leave the purge
count at zero. A diverging read back must leave it at zero as well, and must
have asked for a rollback. Only the second approval may purge, exactly once.

### Single stage changes

Media and taxonomy change sets skip the double review and go straight to
`verified` after apply. Both routes reject a request that is not tied to a
demand, with an explicit message, so the double review cannot be bypassed by
sending a field change down the single stage path.

## Classification and ranking

`src/services/demand-classifier.js` answers three questions from free text, with
no model and no network call. It is pure: the memory rows and the candidate
destinations are passed in, which is what makes it testable and replaceable.

### Text normalisation

Every comparison runs on a canonical form (`src/services/demand-text.js`):
decode HTML entities, decompose to NFD, strip the diacritic range, lower case,
and collapse everything non alphanumeric to a single space. Place names are
typed by hand in chat, so "Serrã" and "Serra" have to collide.

Similarity is the **Jaccard index** over token sets, with domain stopwords
removed. Jaccard was chosen because it is independent of text length: a request
can be one line or an entire thread, and the same pair of meaningful tokens
should score the same either way.

### The ranking signals

Three signals vote for a destination. The highest score per destination wins,
but every reason that fired is kept, so the interface can tell the operator why
a suggestion appeared.

No destination, operator or recognition term is written in the code. The terms
live in two columns of the `destinations` table, which is what makes adding an
operation a configuration change rather than a code change.

| Signal | Score | Notes |
|---|---|---|
| Term from the destination’s `match_terms` | 100 | identifies the destination unambiguously |
| Term from `weak_match_terms` | 92 | also fires when the request is about the operator rather than the destination, so it must not tie with a direct term |
| Scope memory, learned alias contained in the text | 96 | strongest learned signal |
| Scope memory, Jaccard >= 0.70 / 0.50 / 0.32 | 92 / 82 / 68 | graded fallback |
| Tour memory, learned alias contained in the text | 94 | |
| Tour memory, Jaccard >= 0.72 / 0.50 / 0.34 | 90 / 78 / 65 | stricter top threshold than scope memory |

A destination confirmed many times gets a small bonus, capped at 5 points for
scope memory and 4 for tour memory, so repetition breaks ties without ever
overtaking a direct term. Scores are capped at 100 and the top four
candidates are returned.

### This is a retrieval and reranking system

Worth naming plainly, because it matters for what comes next: the function
performs lexical retrieval over a learned alias store, scores candidates with a
hand built similarity metric, applies a recency and frequency prior, and returns
a ranked shortlist with explanations.

That is the same job an embedding index plus a reranker would do. The difference
is that this version is deterministic, costs nothing, and runs in under a
millisecond. It is also, now that it is isolated behind an interface, a
**baseline that an alternative implementation can be measured against** rather
than guessed against.

## The learning loop

Three tables accumulate human decisions:

| Table | Written when | Used for |
|---|---|---|
| `scope_match_memory` | the operator confirms which operation a request belongs to | ranking destinations on the next request |
| `tour_match_memory` | the operator confirms which page is the target | ranking destinations and target pages |
| `format_memory` | the operator rewrites a value that came from a Slack field during Review 1 | proposing the value in the operator's own formatting next time |

Learning is symmetric: changing the operation on a request **unlearns** the
previous association and clears the selected targets, so a correction does not
leave a stale vote behind.

The consequence is that the database holds a growing set of human labelled
examples: request text paired with the operation, the target page, and the
corrected value. That is the training and evaluation set for any future model,
produced as a side effect of normal operation rather than by an annotation
effort.

## Multi-site model

```
companies  ──┬── destinations ── seasons
             └── wordpress_connections
                    base_url, post_type, gateway_key_enc,
                    safety_mode, expected_host, allowed_post_ids
```

Each company owns an independent WordPress connection, so three sites are served
by one process without sharing credentials. Every connection carries its own
brakes:

- `expected_host` catches a connection pointed at the wrong domain;
- `allowed_post_ids` restricts writes to an explicit allow list;
- `safety_mode` defaults to `lab`, so a new connection is read oriented until
  deliberately promoted.

A Change Set stores its own `company_code`, `destination_code` and `season_code`
rather than resolving them at apply time, so a request cannot drift onto another
site between proposal and write.

Access goes through a purpose built WordPress REST namespace
(`vexa/v1`) authenticated with a header key, not through the generic
WordPress API. Every GET is cache busted per request and every call carries a
timeout, with transport failures mapped to 502 and configuration gaps to 400, so
the interface can distinguish "the site is unreachable" from "you have not
finished setting this up".

## Data model

Twenty tables, grouped by what they are for:

| Group | Tables |
|---|---|
| Identity and access | `admin_sessions`, `security_events` |
| Site configuration | `companies`, `destinations`, `seasons`, `wordpress_connections`, `app_config` |
| Work intake | `demands`, `demand_targets`, `slack_demand_messages`, `slack_demand_message_links`, `slack_sync_state`, `slack_user_cache` |
| Change execution | `change_sets`, `tour_creations`, `audit_runs` |
| Learned memory | `scope_match_memory`, `tour_match_memory`, `format_memory` |
| Notifications | `push_subscriptions` |

A Change Set stores `before_json`, `changes_json`, `after_json`, `verify_json`,
`cache_json` and `edit_json`. Keeping the before state alongside the diff is what
makes rollback a replay of known values rather than a guess.

## Security boundaries

```
browser ──── HTTPS ────> nginx ────> Node (127.0.0.1)
                                      │
                                      ├── vexa.db        demands and history in clear,
                                      │                     credentials AES-256-GCM
                                      └── secrets.env       outside the app directory,
                                                            outside the database directory
```

Three boundaries matter:

1. **Secrets never enter the repository or the browser.** The master key, session
   secret and VAPID private key come from the environment. The configuration API
   returns `has_token` and `has_key` booleans and nothing else.
2. **Stored credentials are encrypted with a purpose bound AAD.** A Gateway key
   encrypted for one company cannot be decrypted as another company's key, even
   with the right master key, because the AAD carries the company code.
3. **The process refuses to start misconfigured in production.** Without an
   HTTPS public origin, the proxy flag, and every required secret, boot fails.
   The failure mode is downtime, not a silently insecure deployment.

The master key and the database backup are meant to live in different places. The
key decrypts what the database stores, so one backup containing both defeats the
encryption entirely.

## Known limitations

- **Single instance only.** `sql.js` holds the database in memory and persists
  the whole file, so two processes would overwrite each other. Horizontal
  scaling needs a real database server first.
- **No key rotation path.** Ciphertexts are versioned (`v1`) but carry no key
  identifier, and the master key is cached per process. Rotating it today means
  re-encrypting every stored credential in a controlled procedure.
- **Login rate limiting is per process**, held in a `Map`. It resets on restart
  and does not coordinate across instances.
- **`server.js` is still 2,133 lines.** The classification layer has been
  extracted; the routers and the Change Set state machine have not.
- **Configuration is asserted at module load**, which is why route level tests
  do not exist yet. A `createApp()` factory is the next step.
