# Implementation Guidelines

**Status:** v1.15 — **§8.1 and §8.3: how clean-up after a test file works, and its one time limit (GAP-391, 1 Jan 2027).** It waited for an answer after every delete. Far from the database that took one file past its two minutes, and the check failed with all 1,839 tests passed. §13 records what was not taken.

**v1.14** — **§9.3: a test holds `api/` and `web/` apart, 1 Jan 2027 (GAP-345, GAP-363).** Skipping a slow job rests on neither directory reading the other, and nothing checked that. The day it merged, an API test was written that imported a file of the client's, so a change to that file alone would have skipped the test. What both need goes in `packages/shared`.

**v1.13** — **§9.3 and §16.3: a pull request to `develop` runs the database check and the browser suite only when it can affect them, and the database check runs four files at once (GAP-363, 1 Jan 2027).** From most GitHub runners the database check could no longer finish inside its 75 minutes: seven of its last eight runs were cancelled with no test failing, and pull requests that touched no API code waited on it too. §8.1 says which files still run alone; §13 records what was not taken.

**v1.12** — **§4.3: a constraint is not enough for `generate-billing-periods` (GAP-350, 30 Dec 2026).** It said a duplicate run hits one and stops. For that job a second run asked for the next period instead, and got it.

**v1.11** — **§9.3 and §16 say the browser tests run in CI (GAP-254, 25 Dec 2026).** Until now no workflow ran any Playwright spec, so the 261 of them — including the only proof that a shell never mounts another shell's screen (W-49) — protected nobody's pull request, and five had sat red on `develop` unnoticed. `checks.yml` gains a `browser` job; §16.1 gains three rows for what only that job can see.

**v1.10** — **§4.3 states how an idempotent insert is written inside a money transaction, and §6's `dispatch-messages` row is corrected (P14, 13 Sept 2026).** The rule — a unique violation on an idempotent path is success — is unchanged and correct. What it left unstated is that *catching* the violation only works when the insert is its own transaction: inside a larger one Postgres has already aborted everything, the money write included. And `one_message_per_trigger` is a unique *index*, so `ON CONFLICT ON CONSTRAINT` cannot name it; index inference can.

**v1.9** — **§16.1 gains a row for the Status/Date consistency guard (GAP-135/PR #186 review, PR #187, 12 Sept 2026).** A doc-only fix left `use-cases.md`'s own `**Date:**` disagreeing with `docs/README.md`'s Status table with nothing to catch it; `check-forbidden.mjs`'s `checkDocStatusIndex` now compares every one of the seven docs' own `**Status:**`/`**Date:**` against its README row on any edit to either side. Decided 12 Sept 2026.

**v1.8** — **§16.1's trigger-drift row sharpened to name both triggers and all three workflows, with a note on the half of it that is routinely under-read.** The two hand-maintained lists (`assert_period_open()`'s array, `write_audit_log()`'s attachment) do each run once and do not re-run — but **neither omission is silent**, because `check:drift` catches both in `integration.yml`, `deploy-qa.yml` and `migrate-production.yml`. Recorded because a design note budgeted two bespoke tests for exactly this before it was checked. Serves `data-model.md` v1.1.13 §4.4. Decided 23 Aug 2026.

**v1.7** — **§7.5/§7.6 added: the five-step multi-business header rule and the platform tier's structural boundary.** Two new `check-forbidden.mjs` rows in §16.1 — a header-read pattern distinct from the existing body/query one, and a new directory-scoped guard for `queries/platform/`. Mechanises `PLATFORM-ADMIN-AND-MULTI-BUSINESS-DESIGN-2026-08-17.md` §7.2/§7.3/§7.7 (decisions 18, 23). Decided 18 Aug 2026.
**v1.6.1** — merges two same-day changes: §10 item 10, R2 objects served through the Worker, re-authorised per request, not a presigned URL — reversed by A7/GAP-16 (UI §6.3's M-29, renumbered from a same-day M-28 collision with GAP-101) — and §16.1 gaining a row: a `useQuery(` with no error state is now guard-script-caught (UI §6.4/M-28, GAP-101)
**Date:** 1 January 2027
**Companions:** `tech-stack.md` (the stack) · `data-model.md` (the schema) · `ui-ux-guidelines.md` (the client) · `user-flows.md` (the behaviour)

**This document is downstream of `tech-stack.md`.** That document decides *what* the stack is; this one decides *how* to build on it — layering, error shape, transactions, testing, CI. Where the two disagree, `tech-stack.md` wins and this document is wrong.

**Provenance, because it matters for how you read this.** The first draft was a blueprint imported from a different codebase on a neighbouring stack. Most of its architecture — the acyclic layer rule, the error hierarchy, the integration harness, the CI gate — is genuinely good and is kept. But it specified a **different database driver, a different auth provider, a different money type and a different tenancy key** from the ones FleetSettle has already settled. §1 records every one of those conflicts and how it was resolved, so nobody re-opens a decision by reading a stale paragraph.

---

## 1. Conflicts with the settled stack, and how each was resolved

Seven, **all now settled.** Six are decided by `tech-stack.md`, and one is resolved in the imported document's favour. §1.2 was the last one open; it was confirmed on 31 July 2026.

| # | Imported guidance | FleetSettle | Resolution |
|---|---|---|---|
| 1 | Cloudflare **Hyperdrive** + Postgres.js over TCP | `@neondatabase/serverless` — `neon()` HTTP for reads, `Pool` WebSocket for writes (TS §3) | **Keep the Neon driver.** §1.1 |
| 2 | **Neon Auth** (Managed Better Auth), EdDSA | **Asgardeo** OIDC, verified with `jose` (TS §2) | **Asgardeo — confirmed 31 July 2026.** §1.2 |
| 3 | Money as `NUMERIC(12,2)`, string at the boundary | Money as **`bigint` minor units** (INV-20, TS §6) | Imported guidance is simply wrong here. §1.3 |
| 4 | Tenancy keyed by `user_id`, composite FKs to `users` | Tenancy keyed by **`business_id`**, resolved from `business_member` (TS §2, W-39) | Same technique, different key. §1.4 |
| 5 | Frontend: hand-rolled `fetch`, **no React Query** | **TanStack Query**, because the offline mutation queue depends on it (UI §12.1, M-12) | Keep TanStack Query. §1.5 |
| 6 | React 18 · React Router 6 | React 19 · TanStack Router (UI §12.1) | Superseded by the UI document |
| 7 | Migrations generated by the query layer | **Raw SQL migrations**, forward-only | Resolved in the imported document's favour. §1.6 |

### 1.1 Why not Hyperdrive

The imported document is right that Hyperdrive and `@neondatabase/serverless` are mutually exclusive — Hyperdrive is a TCP pooler, the Neon driver deliberately speaks HTTP and WebSockets. It is the *conclusion* that does not transfer.

| Hyperdrive gives you | Worth it here? |
|---|---|
| Global connection pooling | **No.** TS §1 sizes this app at a handful of users with long idle stretches. There is no connection pressure to relieve |
| Edge query caching (60s default) | **No, actively harmful.** It requires the two-binding cached/uncached split, and on a ledger the wrong binding on one query means a manager watching a payment he just recorded vanish. That is a correctness bug traded for latency this app does not need |
| Lower cold-connection latency | Marginal, and the HTTP driver has no connection to establish for the read path at all |

And it costs something specific: FleetSettle's writes are transactional by nature — recording a payment writes the receipt, its allocations, the obligation status and the audit row in one transaction (TS §3). Hyperdrive's own guidance is against holding multi-statement transactions on a pooled connection, which is most of this application's write path.

**Decision: keep `neon()` + `Pool`.** Revisit only if read traffic grows enough to want edge caching, at which point Hyperdrive can front the *read* path alone.

### 1.2 Auth — settled: Asgardeo

`tech-stack.md` §2 and §8 specify Asgardeo, and the imported blueprint proposed Neon Auth in its place. **Asgardeo confirmed, 31 July 2026.** Both would have worked; the trade was real and is recorded here so it is not re-litigated from a stale draft.

| | **Asgardeo** — chosen | **Neon Auth** — not chosen |
|---|---|---|
| Status | Generally available | **Beta.** API surface not frozen |
| Where users live | External IdP | `neon_auth` schema in your own database |
| Region constraint | None | **AWS only**; incompatible with Neon IP Allow and Private Networking |
| Token | RSA JWT, ~1h | EdDSA, 15 min, refresh handled by the client library |
| Custom claims | Yes | No — irrelevant either way, since authorisation lives in `business_member` (TS §2) |

**Why Asgardeo.** A ledger whose whole promise is being believed about money is a poor place to depend on a beta identity service, and the decision was already documented with its bindings written down. Neon Auth's genuine advantage — one less vendor and a simpler client — buys a convenience whose cost is a dependency that can change under you.

**What the alternative would have bought, stated plainly** so nobody thinks it was dismissed cheaply: fewer moving parts, no second dashboard, JWKS handled for you, and users living in the same database as everything else. If Asgardeo becomes a burden in operation rather than in theory, that is the reason to revisit — not the token lifetime, which is not a real problem (§7.4).

**What is now closed by this.** The client library is `@asgardeo/auth-react` ^5.6.2, the Worker verifies with `jose` against Asgardeo's JWKS cached in KV, and the four rules in §7.1 are fixed. `ASGARDEO_ISSUER`, `ASGARDEO_JWKS_URL` and `ASGARDEO_AUDIENCE` are the bindings (TS §8).

*If it is ever reversed*, three things change and nothing else: the JWKS algorithm (`EdDSA`, not RSA), the token lifetime, and the client config. The `sub → app_user → business_member` resolution is provider-independent by design, which is what keeps the reversal cheap.

### 1.3 Money is `bigint`, not `NUMERIC`

The imported §5.7 discusses `NUMERIC` arriving as a string and recommends keeping money as strings end to end. FleetSettle already settled a stricter rule and it supersedes that entirely:

> Money is a `bigint` in domain code, a `string` on the wire, and never a `number` anywhere. — TS §6

So a Zod row schema for a money column is `z.string()` (the wire shape), parsed to `bigint` at the domain boundary by one codec. See §5.4.

### 1.4 Tenancy is `business_id`

The composite-FK technique from the imported §6 is excellent and is kept — it makes cross-tenant row grafting structurally impossible rather than guarded against in code. Only the key changes: **`business_id`, never `user_id`**, resolved from the verified `sub` via `business_member` and never taken from a request body (TS §2, rule 1).

The linked-driver boundary is stricter still and is a security requirement, not a preference (W-49): a driver's token must not reach another driver's row by any route, including a report or an export. That is `driver_id` scoping in the data layer, not a claim to be trusted.

### 1.5 Why TanStack Query, against the imported advice

The imported document argues a ~100-line typed `fetch` wrapper beats React Query, and for that codebase it probably did. It does not here, for one reason: **M-12 requires writes to survive being offline.** TanStack Query's paused-and-persisted mutations are that mechanism — a hand-rolled wrapper would have to reimplement a durable mutation queue, replay, and rollback, which is materially more than 100 lines and is exactly the code you do not want to own on a money app.

What *is* worth keeping from the imported wrapper: dependency inversion for the token getter (§7.4), `fieldErrors` extraction onto form fields, and the 401-retry-once backstop. All three sit underneath TanStack Query rather than instead of it.

### 1.6 Raw SQL migrations, Drizzle for queries only

`tech-stack.md` §1 picks Drizzle and mentions "migrations in-repo". Sharpening that, because `data-model.md` forces the issue: the schema leans on **exclusion constraints, partial unique indexes, deferred constraints, triggers and rules** (TS §7). A schema-diffing migration generator does not reliably round-trip those, and a money schema where the enforcement silently fails to migrate is the worst possible failure.

**So: migrations are hand-written SQL, numbered, forward-only. Drizzle is the typed query layer and its schema file mirrors the DDL rather than generating it.** The DDL in `data-model.md` §16.0 already executed against Postgres 17 — that is migration `0001`, near enough verbatim.

---

## 2. Repository layout

```
/
├── api/                        Cloudflare Worker
│   ├── src/                    §3
│   ├── migrations/             NNNN_description.sql, filename order, forward-only
│   ├── scripts/migrate.ts      tsx, runs in Node — not in the Worker
│   ├── tests/{unit,integration,support}/
│   └── wrangler.jsonc
├── web/                        Vite SPA — see ui-ux-guidelines.md §12.2
├── packages/shared/            Zod schemas + the money codec, imported by both
├── docs/                       product/ · engineering/ · design/ — see docs/README.md
├── .github/workflows/
└── package.json                npm workspaces
```

**`packages/shared` is not optional here.** The money codec must be byte-identical on both sides (§5.4), and the client's Zod schemas must be the same objects the Worker validates with — hand-mirrored types drift silently, and the thing that drifts is a money field.

**Root scripts delegate, never implement.** `typecheck`, `test` and `build` fan out through `scripts/workspaces.mjs`, which runs the script in every workspace that defines it and skips the ones that do not yet exist — `npm run … --workspaces --if-present` fails outright when no workspace has a `package.json`, which is the state of the repository until §12.1. Lint is the exception and runs once at the root: ESLint's flat config is designed to cover a monorepo from a single file, and splitting it would mean maintaining the money and timezone rules in three places (§16). CI and humans use the same entry points.

---

## 3. Backend architecture

### 3.1 The layer rule

Imports only ever point downward:

```
src/constants/     literal tuples, enums, tunable defaults
src/schemas/       Zod per resource                → constants
src/db/            client.ts, schema.ts, migrations
src/queries/       pure SQL/Drizzle per resource   → schemas + Db type
src/domain/        one module per flow group (F-2 leases, F-4 daily, …)
src/auth/          verify.ts (jose), policy.ts (W-49 capabilities)
src/route-defs/    createRoute() objects           → schemas
src/handlers/      handler functions               → import type route-defs
src/routes/        wiring only
src/errors/        AppError hierarchy
```

Handlers import route-defs with `import type` so the import is erased and no runtime cycle forms.

`domain/` is the one addition to the imported structure, and it exists because FleetSettle's write paths are not CRUD. "Confirm the day" is four inserts, a state transition and an audit row, in one transaction (F-4.2). That belongs in a named module with a test, not inline in a handler.

### 3.2 Adding an endpoint — the fixed order

1. `constants/` — literal tuples, if any
2. `schemas/<resource>.ts` — request, response, DB row. Money fields are `z.string()`
3. `queries/<resource>.ts` — `async (db: Db, …)`. No Hono, no `c`, no auth
4. `domain/<flow>.ts` — if the write is more than one statement
5. `route-defs/<resource>.ts` — declare **every** status the handler can produce
6. `handlers/<resource>.ts` — read the business from `c.get("businessId")`, never the body
7. `routes/<resource>.ts` — wiring
8. Mount, test (§8), document

### 3.3 Errors

One `AppError` base, typed subclasses, one global `app.onError`. Handlers **throw**; they never hand-roll an error response.

```jsonc
{ "error": "Trip not found", "code": "NOT_FOUND", "requestId": "…", "details": [ /* optional */ ] }
```

| Situation | HTTP | `code` |
|---|---|---|
| Invalid input | 400 | `VALIDATION_ERROR` or domain-specific |
| No `Authorization` header | 401 | `MISSING_TOKEN` |
| Bad/expired JWT | 401 | `INVALID_TOKEN` |
| Row missing **or belonging to another business** | 404 | `NOT_FOUND` |
| Capability the role lacks (W-49) | 403 | `FORBIDDEN_CAPABILITY` |
| Invariant violation (INV-1 double-booking, INV-17 unreconciled advance) | 409 | domain-specific |
| Write into a closed accounting period | 409 | `PERIOD_CLOSED` |

**Cross-tenant access returns 404, never 403** — a 403 confirms the row exists.

**403 is correct for a capability, though**, and the distinction is deliberate: a manager who cannot write off a debt *knows* the debt exists, he simply may not do that to it. The client renders those two differently too — absent versus disabled-with-reason (UI §12.4, M-22).

**`PERIOD_CLOSED` deserves its own code** because the client's response to it is specific: the fact is not rejected, it posts to the open period carrying a reference to the one it belongs to (W-35). A generic 409 would leave the UI guessing.

### 3.4 Structured logging

One JSON object per line, so Workers Logs can parse it without a grok pattern: `level`, `requestId`, `method`, `path`, `status`, `duration`, `userId`, `businessId`, `timestamp`. `onError` emits the same shape at `error` (5xx, with `stack`) or `warn` (4xx). `requestId` is echoed in the response header and the error body, so a user-reported failure maps to a log line.

Never log a request body in production — these bodies contain NIC numbers, phone numbers and amounts.

```toml
[observability]
enabled = true
```

### 3.5 OpenAPI, gated in production

Routes are `createRoute()` objects, so the spec generates itself. Serve it at `/api/docs`, and **404 both the UI and the spec when `ENVIRONMENT === "production"`** — a public spec advertises the whole API surface. CI asserts the 404 as a production smoke check.

---

## 4. Data access

### 4.1 Two modes, chosen deliberately

Per TS §3:

```ts
// db/client.ts
import { neon, Pool } from "@neondatabase/serverless";

export const reader = (url: string) => neon(url);           // single-statement reads
export const writer = (url: string) => new Pool({ connectionString: url });
export type Db = ReturnType<typeof reader>;
```

| Mode | Use |
|---|---|
| `neon()` HTTP | Single-statement reads — reports, lists, lookups. One round trip, nothing to hold |
| `Pool` WebSocket | Anything writing more than one row. Interactive transactions |

**Close the pool in `ctx.waitUntil()`, never in the request path.** Never hold either in module scope across requests — isolates are reused, connections are not safe to share.

### 4.2 Transactions are the default for writes, not the exception

Most write paths here are multi-statement and must be all-or-nothing. F-4.2 — the most frequent operation in the product — is four inserts, and a partial write leaves a day confirmed but unpaid, which is a debt the driver does not owe.

```ts
const client = await pool.connect();
try {
  await client.query("BEGIN");
  // … day_record, obligation, payment, payment_allocation
  await client.query("COMMIT");
} catch (e) { await client.query("ROLLBACK"); throw e; }
finally { client.release(); }
```

Rules that follow from the schema rather than from taste:

- **Nothing loops over rows issuing queries.** Bulk operations use `insert … select` and `update … from` (TS §7). The bulk-confirm flow (F-4.6) is one statement per table, not one per day.
- **Aggregation happens in SQL, never in the Worker** — CPU time is bounded per invocation. The report queries in `data-model.md` §15 are the implementations, not sketches.
- **A write into a closed period will be refused by a trigger**, not by your code (`assert_period_open()`). Catch it and map it to `PERIOD_CLOSED`; do not pre-check it in the application, because the pre-check and the trigger will eventually disagree.

### 4.3 Idempotency is a schema property

Cron jobs and retried mutations must not double-write, and the guarantee is in the constraints, not in code: `day_record` is unique on `(daily_lease_id, business_date)`, `billing_period` on `(lease_id, seq)`, `message` on `(trigger, subject, stage)` (TS §4). A duplicate run hits a constraint and stops.

**Except where the key is a number worked out from the last row**, as `billing_period`'s `seq` is: a later run works out the next one, and there is nothing to hit. Such a job must first ask whether the next one is due. `generate-billing-periods` does (TS §4).

Handle the unique violation as a **success** on those paths. A cron that fires twice should be a no-op, not a 500 and a page.

**Inside a transaction that also writes money, never let the violation happen.** Postgres aborts the whole transaction at the first error, so catching a unique violation after the fact leaves nothing to commit — the money write is gone with it. Write the idempotent insert so it cannot raise: `INSERT … ON CONFLICT (business_id, trigger_type, subject_type, subject_id, stage) DO NOTHING`. That is index inference, and it is the only form that works for `message`: `one_message_per_trigger` is a standalone unique index, not a named constraint, so `ON CONFLICT ON CONSTRAINT one_message_per_trigger` fails. Enqueuing a message inside a money write is exactly this case (FL F-10.3), and nothing that talks to the network ever runs inside that transaction.

### 4.4 The money codec

```ts
// packages/shared/money.ts — imported by the Worker and the client
export type Minor = bigint;
export const parse  = (wire: string): Minor => BigInt(wire);
export const toWire = (v: Minor): string => v.toString();
```

`bigint` columns come back from the driver as **strings** and `JSON.stringify` cannot serialise a `BigInt`, so the boundary conversion is not optional. A money value that has passed through `Number` is a bug even when the arithmetic is right (TS §6).

Add a lint rule. This is the single easiest thing in the codebase to get wrong quietly.

### 4.5 Timezone

```ts
const businessDate = (tz: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date()); // YYYY-MM-DD
```

`new Date().toISOString().slice(0,10)` is wrong and will be off by one for five and a half hours a day (TS §5). The same rule applies in SQL: **pass the business date as a parameter, never `CURRENT_DATE`** — Postgres would evaluate it in the server's timezone. `data-model.md` §15's ageing query does exactly this and says why.

Worth a lint rule too.

---

## 5. Database conventions

- **UUID primary keys, generated in the app as UUIDv7** (`data-model.md` §2 — time-ordered, so index locality survives high insert rates; not `DEFAULT gen_random_uuid()`, which is v4). Never serial — ids appear in URLs and must not be enumerable.
- **Composite FKs for tenant isolation**, keyed on `business_id` (§1.4). The parent needs `UNIQUE (id, business_id)` for the child to reference the pair.
- **Money is `bigint` minor units.** Never `float`, never `numeric` for money in this schema.
- **`CHECK` constraints for every bounded value.** Zod is the fast path; the database is the truth. Both.
- **`created_at` / `updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`** plus the shared `trigger_set_updated_at()`.
- **Never drop or rename a column** without explicit instruction. Add and backfill.
- **A new money table is not finished until it is in the `assert_period_open()` trigger array.** `data-model.md` §13 carries a CI assertion for exactly this, because the list is hand-maintained and drifted once already.

### Migrations

Numbered raw SQL, applied in filename order by a `tsx` runner, tracked in `_migrations`. Forward-only — a money system that rolls a migration backwards over live data has a worse problem than the migration.

Two hardening items from commit one, both cheap now and expensive later:

- **A Postgres advisory lock** around the run, so two concurrent deploys cannot both read an empty `_migrations` and both apply.
- **A SHA-256 checksum per filename**, so an already-applied file that is later edited fails loudly instead of being silently skipped.

---

## 6. Scheduled work

Everything the system does "without being asked" is a Cron Trigger (TS §4), and **all of it is idempotent** (§4.3).

| Job | Cadence |
|---|---|
| `generate-day-cards` | daily, early |
| `generate-billing-periods` | daily |
| `dispatch-messages` | every 15 min — a recovery sweep; confirmations publish on commit (TS §4) |
| `paperwork-warnings` | daily |
| `deposit-hold-release` | daily |

**No cron is a prerequisite for a user action.** F-4.2 states the rule: confirming a day whose card was never generated creates it. The job is an optimisation. Build every cron-fed screen so that a job which failed overnight is invisible to the user, because the alternative is the most-used screen in the product going dark for a reason the manager can neither see nor fix.

---

## 7. Auth

### 7.1 The chain

```
React (@asgardeo/auth-react) ──login, PKCE, refresh──► Asgardeo
                                                          │ access token (JWT)
   Authorization: Bearer <jwt>                            ▼
Worker ─ jwtVerify(token, JWKS, { issuer, audience })   ← jose, JWKS cached in KV
       ─ payload.sub ──► app_user.asgardeo_sub
       ─ app_user.id ──► business_member (role, business_id)
       └ every query scoped by business_id
```

Four rules, all from TS §2 and none negotiable:

1. **`business_id` is never taken from the request body.** It is resolved from the verified `sub`. A client-supplied business id is the whole multi-tenancy bug in one line.
2. **The JWT is verified on every request.** There is nowhere in Workers to keep a session cheaply.
3. **JWKS is cached in KV** with a TTL and refetched on `kid` miss.
4. **A linked driver's token is the same shape as anyone else's.** The read-only boundary (INV-25) is enforced by `driver_id` scoping in the data layer, not by trusting a claim.

### 7.2 Capability checks live in one place

`auth/policy.ts`, one function per row of the W-49 matrix, called by handlers. The client has a copy for rendering (UI §12.4) and it is **convenience only** — every capability is re-checked here.

### 7.3 Send the access token, never the ID token

`@asgardeo/auth-react` hands you both, and the wrong one works well enough to ship. `state.username` and `getBasicUserInfo()` read the **ID token** — it exists to tell *this application* who the user is, and it is the right source for a name in the header. The `Authorization: Bearer` header carries the **access token**, from `getAccessToken()`, because that is the credential minted for an API and the only one whose `aud` the Worker is pinning.

Sending the ID token instead is a classic, and it fails in the least useful way possible: it verifies. Same issuer, same JWKS, same signature, and the same `aud` while the audience happens to be the client id. It would keep working right up until an API resource is registered — at which point every request 401s, and nothing in the change looks related.

**Also confirm the access token is JWT rather than opaque**, on the application's Protocol tab. An opaque token is a database key at Asgardeo with nothing inside to verify; `jose` cannot check it, and the alternative is a network introspection call on every request — the exact round trip that running at the edge is meant to avoid.

The Asgardeo React quickstart is a starting point and not a specification. Three of its instructions do not survive contact with this repository: it hardcodes the client id in `main.jsx` two lines under a heading telling you not to hardcode credentials (use `import.meta.env.VITE_ASGARDEO_CLIENT_ID` — public, but it must differ per environment), it is JavaScript where this project is TypeScript throughout, and it never mentions the access token at all, because it assumes an app with no backend of its own.

### 7.4 Do not build the refresh choreography

The imported document's longest warning is worth heeding in advance: single-flight refresh locks, proactive expiry checks, session rescue and `fetch` monkey-patches are the accumulated scar tissue of one IdP's rotating-refresh-token races. Start with the SDK's own refresh plus a **401-retry-once** backstop in the API client, and add nothing until a real failure justifies it.

### 7.5 Multiple businesses: the five-step header rule *(added 18 Aug 2026, W-63 to W-67)*

Once an identity may hold more than one membership, §7.1's chain gains a step: `app_user.id` resolves to a **set** of `business_member` rows, not at most one, and something has to pick which is in scope for this request.

**The header is a filter over memberships the server derived from the token — never a grant.**

```
1. Verify the JWT → sub.
2. resolveMemberships(reader, sub) → every membership this identity holds,
   from the database — never from the token.
3. Header present → find it in that set.
     Not in the set → 404, never 403 (§10, cross-tenant is 404).
   Header absent, set size 1 → use it, unremarked.
   Header absent, set size > 1 → BUSINESS_NOT_SELECTED, 400.
4. businessId is set from the matched membership ROW, never from the header
   string.
```

**Step 4 is not pedantry.** The matched row's own `business_id` and the header's string value are equal at the moment of the check — but assigning from the row rather than the string is what leaves no path by which a later refactor reaches for request data directly. It is the difference between a validated selector and a trusted claim, and it is exactly the distinction §7.1 rule 1 already draws for the body.

**`resolveMembership` (singular) becomes `resolveMemberships` (plural).** The existing query left-joins `business_member` and `driver` off `app_user`, then joins `business` with an `or()` across both — a shape that already produces a cross-product ambiguous as to which business belongs to which membership. It worked only because the now-dropped `one_active_business_per_user` index guaranteed at most one row of each kind and `.limit(1)` hid the rest. The plural version is a `UNION ALL` of the two membership shapes, each joined to its own business — still one round trip, since this is the hottest query in the system and every `reader` call is its own HTTP request.

### 7.6 The platform tier's structural boundary *(added 18 Aug 2026, W-65)*

**A platform admin must never be able to read business money data.** Enforced structurally, not by convention — the same standard §7.2 already sets for capability checks:

1. **Admin routes mount on `/api/admin/*` behind `platformAdminMiddleware`, never `authMiddleware`.** They have no `businessId` and must not acquire one — there is no business in scope, and any code that resolves one has escaped the tier.
2. **Admin queries live in `api/src/queries/platform/`**, and a `check-forbidden.mjs` rule bars that directory from importing money-table schema — the same mechanism this repository already uses for `tenancy/from-request` (§16.1), and the only kind of rule that survives a year of edits.
3. **The rule takes an inline `-- allow: <reason>` exemption**, like every other in this repository (§16.2) — an exception is possible but visible in the diff.

`platformAdminMiddleware` resolves against `platform_admin`, structurally parallel to how `authMiddleware` resolves against `business_member`/`driver` — but the two middlewares are never composed on one route. There is no existing path that runs both, and none should be added.

---

## 8. Testing

### 8.1 Two Vitest projects

- **Unit** — pure functions only. The money codec, the business-date helper, allocation ordering, period arithmetic. No DB, no network.
- **Integration** — the real Hono app via `app.request()` against a **real Neon test branch**. Never mock the database; this schema's correctness is largely its constraints, and a mock has none of them. One file at a time, unless `TEST_PARALLEL=1`: then four, which is only safe on a branch nobody else is using. CI's branch is made for one run, so CI sets it. **Some files must have the database to themselves even then**: those that run the nightly job, which works on every business there is; those that take a schema rule off and put it back; and the one about the last platform admin. They are listed, with the reason for each, in `api/tests/support/run-alone.ts`, and run first, one by one, in the same command. A new test that does any of these has to be added there. A unit test, `run-alone.test.ts`, reads the test files for the usual ways of writing them (a part of the nightly job by name, a schema statement, the revoke of an admin) and fails until such a file is listed. **It is a tripwire, not a proof**: it cannot see a test that counts a whole table, or anything written in a way it does not know, so whoever adds a test still has to ask the question. **A hook has one limit, `hookTimeout` in `api/vitest.config.ts`**; no file sets its own. Hooks clean up, clean-up is one message to the database (§8.3), and so a file that needs longer is one whose clean-up should be looked at.

### 8.2 The golden fixtures are the regression suite

`user-flows.md` §9.1 encodes the three worked walkthroughs as fixtures with real figures. They are already proven against Postgres 17 (`data-model.md` §16.1, 39 of 39 assertions).

**Any change that moves `134,000`, `15,000` or `7,500` is a breaking change and must fail loudly.** Seed a preview branch with them and assert in CI.

The seed walks the real period lifecycle — open July, write July, close July and open August — because there is no way to write into a closed period. So the fixtures exercise UC-98 as a side effect of testing the figures.

### 8.3 Support modules, built before the first endpoint

| File | Responsibility |
|---|---|
| `support/env.ts` | Parses `.dev.vars`; exports `TEST_ENV`, `TEST_DATABASE_URL` |
| `support/client.ts` | `app.request(path, init, TEST_ENV)` — full middleware chain, no server |
| `support/auth.ts` | Mocks the verifier; mints users in each W-49 role, including a linked driver |
| `support/factories.ts` | Business, vehicle, driver, lease, **an open accounting period**, and a cascade-safe cleanup |
| `support/fixtures.ts` | The §9.1 golden seeds |

**Clean-up is sent as one message, not one per row** (GAP-391). `ctx.trackUndo(...)` records the statements that undo a write; `ctx.cleanup()` sends them all, newest write first, as one `DO` block. Each wait for an answer costs about 70 ms from a runner far from the database, and one file had about 1,470 of them. Anything an undo must look up goes inside its statement as a subquery. A `DO` block takes no parameters, so values are written into its text: give it ids and plain text; a `bigint`, a `Date` or an array parameter fails loudly. If one delete fails, clean-up fails with Postgres's own error for it and the block keeps none of its deletes: a row left behind is a finding, not noise. `ctx.track(async () => …)` is still there for what is not plain SQL, and costs its own round trips.

The safety rail is non-negotiable:

```ts
if (!TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is not set");
if (devUrl && TEST_DATABASE_URL === devUrl) throw new Error("TEST_DATABASE_URL must not equal DATABASE_URL");
```

**Every endpoint covers:** happy path · 401 missing header · 401 verifier throws · 403 role lacks the capability · 404 belongs to another business · 409 on its invariant, if it has one · `PERIOD_CLOSED` where a period is involved.

**And one test class specific to this product:** a **linked driver** must receive 404 for every route touching another driver's data, including reports and exports. W-49 calls that boundary a security requirement, and a security requirement without a test is a hope.

---

## 9. CI/CD

### 9.1 Environments

Live since 5 August 2026. `DEPLOYMENT.md` at the repository root is the runbook; this is the shape.

| Env | Git branch | Hostname | Workers | Neon branch |
|---|---|---|---|---|
| Local | any | — | `fleetsettle-{api,web}-local` | personal branch |
| PR gate | PR → `develop` or `main` | — | — | ephemeral, deleted after |
| QA | `develop` | `qa.fleetsettle.com` | `fleetsettle-{api,web}-qa` | `qa` |
| Production | `main` | `fleetsettle.com` | `fleetsettle-{api,web}` | `main` |

**Two Workers per environment share one hostname.** The client takes the hostname as a Workers **Custom Domain**; the API takes a `/api/*` **route**, which Cloudflare runs *first*. Same origin, so there is no CORS layer and no preflight — `connect-src 'self'` in `web/public/_headers` is true rather than aspirational, and `VITE_API_BASE_URL` stays empty.

The Custom Domain is not cosmetic: a `/*` route requires a DNS record to already exist, and Cloudflare creates one automatically for a Custom Domain. That removed the only step in the whole deployment that needed a DNS credential.

**Promotion is `develop` → QA, `main` → production, both automatic on merge.** There is no approval step after the merge to `main`: required reviewers are a GitHub environment protection rule, and those are unavailable on a private repository on the free plan. **The pull request into `main` is therefore the only human decision in the production path** — review it as the deploy it is. `checks.yml`, the `migrate:check` guard and the post-deploy smoke suite all still run, but they check correctness, not intent.

### 9.2 The Neon free-plan constraints are load-bearing

`tech-stack.md` §10 records two limits that the branching strategy must respect, and both bite silently:

- **10 branches per project.** The per-PR preview branch needs a **delete-on-merge/close step**, or branch creation starts failing at around nine open PRs — and it fails in CI, on someone else's PR, for a reason that looks unrelated.
- **No protected branches.** Nothing at the platform level stops `main` being reset by a branch operation. That guardrail has to come from who holds Neon console access.

### 9.3 The gate

One reusable `checks.yml` called by every deploy workflow, so QA and production clear a bit-identical bar: `guard`, `lint`, `lint:css`, `format:check`, `typecheck`, unit and component tests, build. Integration tests run separately, against an ephemeral Neon branch per PR (`integration.yml`).

**Two jobs are slow, and a pull request to `develop` runs each only if it can affect it** (GAP-363):

| | `gate` | `verify` (database) | `browser` |
|---|---|---|---|
| Pull request to `develop` | always | unless every changed file is under `web/`, or is prose | unless every changed file is under `api/`, or is prose |
| Pull request to `main` | always | always | always |
| Deploy to QA or production | always | not part of a deploy | always |

Prose is `docs/`, `articles/`, `.claude/`, `.agents/` and the Markdown files in the root. The rule lives in `scripts/ci-changes.mjs` alone, with its tests beside it, and each run's summary names the files that decided it. Skipping is safe for five reasons, and each has to stay true:

- **Deny by default.** The script lists what cannot affect a job, never what can. A path nobody thought about runs both: `packages/shared`, the lockfile, every `package.json`, `scripts/` and everything under `.github/`.
- **Neither side reads the other.** No file under `api/` names a path or a package under `web/`, none under `web/` names one under `api/`, and none under `packages/` names either. `scripts/ci-changes.test.mjs` fails on the first that does, in every pull request. What both sides need goes in `packages/shared`, which runs both jobs. The test sees a path that is written down, in an import or a string; one put together from variables it does not.
- **It fails open.** A skipped job satisfies a required check, so a broken detector must never look like "nothing changed". Only the exact answer `false` skips. A failure, a timeout, a missing commit or an empty list of files runs the job.
- **The condition is on the job, never `paths:` on the workflow.** A workflow that did not start reports nothing, and a required check then waits for ever.
- **Everything runs before production.** The pull request into `main` is the deploy decision (§9.1), so nothing is skipped on it, and the deploy workflows cannot ask for a skip.

**What is given up:** two API pull requests, each green alone and broken together, used to be caught by the next pull request of any kind. Now that is the next one touching the API, or at the latest the one into `main`. **And one gap:** changing the base of an open pull request from `develop` to `main` starts no new run, so its skipped checks stay skipped. Push to it, or close and reopen it, before merging.

The gate carries `NODE_OPTIONS: --max-old-space-size=4096`. Node's default old-space heap is roughly 2 GB and `eslint .` across this workspace exceeds it — type-aware `typescript-eslint` rules hold the whole program graph in memory, so the ceiling rises with the project. It surfaces as **exit 134**, which is SIGABRT and reads like a crashed runner rather than a lint failure. 4 GB and not more: a private repository's runner has 7 GB total.

**The browser tests are a second job in the same file** (`browser`, beside `gate` rather than after it), so a merge clears them exactly as its pull request did. Playwright builds the client itself with `VITE_AUTH_MODE=stub`, serves it on localhost and mocks every `/api` response, so the job needs no secret, no database and no deployed Worker — and proves nothing about the real API, which is `integration.yml`'s job. Three settings are deliberate:

- **No retries.** A test that passes the second time is a race in the test or in the app, and a retry reports it as green. A flaky test is fixed or reported.
- **Both Playwright projects run.** `mobile-360x640` is the suite (its desktop specs widen the viewport themselves); `mobile-360x640-touch` is three tests, and the only place the coarse-pointer sheet path exists at all.
- **A mocked body says which response it is**: `satisfies IncidentDetailResponse`, from `packages/shared`. `web/e2e` is inside the `typecheck` program, so a field added to the contract then fails there. Without it the mock goes stale silently and the screen throws on `undefined` — which is what the five red tests were.

### 9.4 Deploy safety

The top level of each `wrangler.jsonc` is local-only and names no deployed Worker, so a bare `wrangler deploy` cannot reach a deployed environment. Everything real lives under `env.qa` / `env.production` and requires an explicit `--env`.

```jsonc
// api/wrangler.jsonc
{
  "name": "fleetsettle-api-local",   // differs from every deployed Worker, so a bare
                                     // `wrangler deploy` can never overwrite production
  "workers_dev": false,
  "preview_urls": false,
  "env": { "qa": { "name": "fleetsettle-api-qa" }, "production": { "name": "fleetsettle-api" } }
}
```

**`vars`, `kv_namespaces`, `r2_buckets`, `queues` and `ratelimits` are non-inheritable.** Override one in an environment and every one of them must be restated there, or the binding silently vanishes from the deployed Worker — and `/api/health` still answers 200, because it deliberately touches nothing. `wrangler deploy --env <name> --dry-run` prints the resolved binding list; read the list, not the exit code.

**`ratelimits.namespace_id` must differ per environment** (local `1001`, QA `1002`, production `1003`). Counters are keyed on `namespace_id` account-wide rather than per Worker, so a shared id lets QA traffic consume production's budget.

Secrets via `wrangler secret put --env <name>`, never in `vars` — those are plaintext in the deployed bundle. **A secret in Cloudflare is invisible to a CI runner**: `migrate.mjs` and `check-drift.mjs` read `process.env.DATABASE_URL`, so the same value must also exist as a GitHub environment secret.

**Migrations never run automatically against production.** `deploy-production.yml` opens with a `migrate:check` guard that fails the deploy when any migration is pending, so code can never arrive ahead of its schema; applying one is its own `workflow_dispatch` workflow.

**The post-deploy smoke suite retries every assertion** (`.github/scripts/smoke.sh`). For a few seconds after a deploy the new route has not propagated and `/api/*` still falls through to the client Worker, answering 200 with `index.html` — indistinguishable from a real routing bug if asserted once. The `/api/home` 401 is the load-bearing check: it proves the request reached the API Worker.

---

## 10. Security baseline

1. Every protected route verifies the JWT and scopes **every** query by `business_id` from the token.
2. **Never** trust `business_id`, `driver_id` or any owner id from a request body or query param.
3. Parameterised SQL exclusively. No string concatenation, ever.
4. Cross-tenant access returns 404; a lacked capability returns 403 (§3.3).
5. The linked-driver boundary is tested, not assumed (§8.3).
6. No request bodies in production logs — NICs, phone numbers, amounts.
7. `/api/docs` 404s in production, verified in CI.
8. Composite FKs make cross-business writes structurally impossible (§5).
9. Security headers on the assets Worker — CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`. The highest value-to-effort item on this list.
10. R2 objects are served **through the Worker, re-authorised on every request**, never a public bucket and never a presigned URL — reversed from a prior draft of this line by A7/GAP-16 (UI §6.3's M-29): a presigned GET can outlive the check that issued it, where a Worker read re-runs `business_id` and the capability check every single time. Condition photos are evidence in disputes and often show number plates.

---

## 11. Day-one items

Each is cheap now and expensive to retrofit.

| | |
|---|---|
| **The `audit_log` writer** | `data-model.md` D-8 — the table exists with no writer. A generic `AFTER INSERT OR UPDATE` trigger, built **before any money table holds live data**. An audit trail with a gap at the beginning is the stretch someone eventually needs |
| **Generated API types** | `openapi-typescript` against the generated spec, or shared Zod from `packages/shared`. Run in CI so drift fails the build |
| **Response schemas that actually parse** | `Schema.parse()` outside production. A cast is documentation the compiler trusts and never checks — which is how a money column ships the wrong shape |
| **Advisory-locked, checksummed migrations** | §5 |
| **`/api/ready`** that runs `SELECT 1` | `/api/health` returning `{ok}` without touching the database stays green through a total outage. Point the smoke check at `ready` |
| **Error monitoring** | Sentry or a Tail Worker. Structured logs nobody alerts on are forensics, not monitoring |
| **Preview-branch cleanup** | §9.2. Not optional on the free plan |

---

## 12. Bootstrap checklist

1. `npm init -w api -w web -w packages/shared`; root scripts delegate.
2. Apply `data-model.md` §16.0 DDL as migration `0001` to the Neon `main` branch — it is currently and deliberately empty (TS §10).
3. The `audit_log` trigger as migration `0002`, before anything writes money.
4. `api/`: Hono + `@hono/zod-openapi` + `@neondatabase/serverless` + Drizzle + `jose`. `wrangler.jsonc` with the KV, R2 and Queue bindings from TS §8, `workers_dev: false`, a local-only `name`.
5. Layer directories (§3.1), including `domain/` and `auth/policy.ts`.
6. Auth middleware, request logger, per-request db middleware.
7. `packages/shared`: the money codec and the first schemas.
8. `tests/support/*` — all five, including the `TEST_DATABASE_URL` guard and the golden fixtures — **before** the first endpoint.
9. First vertical slice end to end: **F-4.2, confirm the day.** It is the most-used path, it is transactional, and it exercises period enforcement, idempotency and the audit trigger in one go. If it is right, most of the rest is assembly.
10. `web/`: per `ui-ux-guidelines.md` §12 — tokens and the five load-bearing components before any screen.
11. CI: reusable gate, preview branch create/seed/**delete**, production promotion guard.
12. `CLAUDE.md` at the root and in `api/`, codifying these rules for agents.

---

## 13. What not to build

- **A refresh-token state machine** (§7.4) until a real failure demands one.
- **Database-backed rate limiting.** Use the Workers rate-limiting binding; a token row per request is two round trips and unbounded growth.
- **A runtime `GET /api/config`.** Build-time env vars are enough and it puts a round trip in front of first paint.
- **An application-side period-open pre-check** (§4.2). The trigger is the truth; two implementations of one rule will diverge.
- **A reply inbox for WhatsApp.** W-45 put it out of scope deliberately; the number carries an auto-reply pointing at a phone.
- **Anything that reads a money column into a `number`** (§4.4).

**Considered for the slow database check and not taken (GAP-363, 1 Jan 2027):**

- **Splitting `verify` into parallel jobs, each on its own Neon branch.** The free plan stops at 10 branches (§9.2) and the project keeps four. Three or four branches for each pull request would leave room for one or two pull requests at a time.
- **Pull requests against Postgres inside the runner, or the in-memory harness, with real Neon nightly and before a release.** It would be quick from any region. It also changes what "verified" means on a pull request, from the database the business runs on to one like it. That is the owner's decision, and it has not been made.
- **Only raising the time limit.** A runner in the eastern United States would need 150 to 180 minutes, for every push.

**Considered for slow clean-up and not taken (GAP-391, 1 Jan 2027):**

- **A longer limit.** The time grows with the file and with the distance, so the next file, or the next region, would pass it again.
- **No clean-up in CI**, where the branch is thrown away. Clean-up is also a check: it fails when something wrote a row no test knew about.
- **Deleting everything a business has, by `business_id`.** Shorter still, but it would delete those unknown rows too, and say nothing.

---

## 14. Version floors

| Package | Minimum | Note |
|---|---|---|
| `@neondatabase/serverless` | 0.10 | HTTP + WebSocket pool |
| `drizzle-orm` | 0.36 | Query layer only, not migrations |
| `hono` | 4.x | |
| `zod` | 4.x | |
| `jose` | 5.x | JWKS on Workers WebCrypto |
| `@asgardeo/auth-react` | 5.6.2 | Client-side OIDC, PKCE, refresh (§1.2) |
| `wrangler` | 4.x | |
| Node (CI/tooling) | 22 | |

**Neon free plan:** 10 branches/project · 0.5 GB storage · 100 CU-hours/month · 5 GB egress · no protected branches. The first two to matter are branch cleanup and the missing branch protection (§9.2).

---

## 15. Change control

This document is downstream of `tech-stack.md` and `data-model.md`. A change to the stack changes this document; a change here that would alter the stack is not allowed — `tech-stack.md` changes first.

§1 is the record of which imported guidance was overruled and why. **Do not reintroduce Hyperdrive, Neon Auth, `NUMERIC` money, `user_id` tenancy or a hand-rolled fetch layer by copying from an older draft of this file.** If one of those decisions should change, change it in §1 with a reason, the way every other decision in this repository is recorded.

---

## 16. Enforcement

A rule written in prose is advisory. Every rule in this repository whose failure is *silent* — the code runs, the report renders, the number is wrong — is enforced by something that fails the build.

### 16.1 Which mechanism catches what

Chosen by cost: the earlier a rule is caught, the cheaper it is, so each rule sits at the leftmost mechanism that can actually see it.

| Rule | Caught by | Where |
|---|---|---|
| Money becomes a `number` | ESLint | `Number()`, `parseInt/Float`, `toFixed`, `Math.*` |
| Money crosses the wire as a number | ESLint | `z.number()` in `schemas/` |
| Money column is an inexact type | Guard script | `numeric`/`decimal`/`real`/`float`/`money` in any `.sql` |
| `toISOString().slice(0,10)` | ESLint | selector on the member chain |
| Device-local date parts | ESLint | `new Date()`, `getMonth()` and friends |
| `CURRENT_DATE` in SQL | Guard script | `.sql` and `api/**/*.ts` |
| `business_id` from a request | ESLint + guard | `body.business_id` and its variants |
| Layer violation | ESLint | `no-restricted-imports` per directory (§3.1) |
| Money record deleted | ESLint | `db.delete(...)` |
| Application-side period pre-check | ESLint | `isPeriodOpen`-shaped calls in `api/src` |
| A missing figure defaulting to `0` | ESLint | `?? 0` / `\|\| 0` in `queries/`, `domain/`, reports |
| Raw hex, `100vh` | ESLint + Stylelint | `web/**`, `.css` |
| Colour token missing the `--color-` prefix | Guard script | `@theme`-bound names in `.css` |
| Accounting vocabulary in the interface | Guard script | `web/**/locales/*.json` |
| Destructive or misnumbered migration | Guard script | `api/migrations/` |
| Secret in `vars`, tracked `.env` | Guard script | `wrangler.jsonc`, the git index |
| `workers_dev` left on | Guard script | positive assertion |
| Trigger drift — **both** `_period_open` and `_audit`, on every table carrying `posted_period_id` | SQL assertion | DM §13 · `api/scripts/assert-no-trigger-drift.sql` via `check:drift`, in `integration.yml`, `deploy-qa.yml` **and** `migrate-production.yml` |
| Golden fixtures move | Integration tests | FL §9.1 |
| Level-2 field required to save | Component test | UI §4, every create form |
| Linked driver reaches another driver's data | Integration tests | §8.3, its own test class |
| 44px targets, axe | Component test | UI §9 |
| A shell mounts another shell's screen, or a crafted link sends its requests (W-49) | Browser test | `shell-boundary.spec.ts`, `vehicle-panes.spec.ts` · `checks.yml`'s `browser` job |
| Horizontal scroll at 360 or 320 px (M-1); a pane or desktop layout that breaks | Browser test | `web/e2e/` — jsdom has no layout, so no component test can see it |
| A mocked API body that no longer matches the wire | Typecheck | `satisfies <ResponseType>` in `web/e2e/` — only where the mock carries it (§9.3) |
| A read with no error state (UI §6.4/M-28) | Guard script | `useQuery(` in `web/src` without `useQueryState`/`QueryState` |
| `business_id` read from a header, not just a body/query (added 18 Aug 2026, §7.5) | Guard script | `c.req.header(…)` reads for a business id, outside `middleware/auth.ts` — a structurally different pattern from the body/query rule above it, not an extension of the same regex |
| Platform query imports money-table schema (added 18 Aug 2026, §7.6) | Guard script | `api/src/queries/platform/` importing from `db/schema.ts`'s money-table exports |
| A doc's own `**Status:**`/`**Date:**` disagrees with its row in `docs/README.md`'s Status table (added 12 Sept 2026) | Guard script | `checkDocStatusIndex`, triggered by an edit to `docs/README.md` or any one of the seven docs it indexes |

The rows marked integration test, component test, browser test or SQL assertion cannot be linted — they need a running database, a rendered component or a real browser. Everything else can, and therefore is.


**One row above is routinely under-read, and it costs a test each time.** Two lists decide whether a new money table behaves like one — `assert_period_open()`'s literal `ARRAY[…]` in migration `0001`, and `write_audit_log()`'s attachment in `0002` — and **both ran once and do not re-run**, so a table created later gets neither trigger unless its own migration writes them out. That much is true and is stated in DM §4.4.

What gets missed is the second half: **neither omission is silent.** `assert-no-trigger-drift.sql` checks *both* triggers for *every* table carrying `posted_period_id` and expects zero rows, and `check:drift` runs it in three workflows. A missed table fails CI before it can reach QA. **No feature adding a money table needs a bespoke test for either list** — a design note for vehicle loans budgeted two before this was checked (`PENDING-FEATURES-DESIGN-2026-08-23.md`, corrected in `COMBINED-PLAN-2026-08-23.md`). Writing one would be a second copy of a rule, which §1 already rules against.

### 16.2 The rules are disable-able, deliberately

Every check takes an inline exemption that requires a reason:

```ts
// eslint-disable-next-line no-restricted-syntax -- odometer km, not money
const km = Number(raw);
```
```sql
rate numeric(5,4) NOT NULL,  -- allow: mileage multiplier, not an amount
```

The aim is not to make the pattern impossible. It is to make every occurrence deliberate and visible in a diff. A rule with no escape hatch gets deleted the first time it is inconvenient; a rule with a documented one survives.

### 16.3 What runs where

`npm run check` is the whole of the `gate` job (`.github/workflows/checks.yml`, called by every deploy workflow per §9.3), plus a build. **It does not run the browser tests**: those are the `browser` job, and locally `npm run test:e2e -w @fleetsettle/web`. Nor the integration suite: that is `integration.yml`'s `verify`, and locally `npm run test:integration -w @fleetsettle/api`. On a pull request to `develop` both of those run only when the change can affect them, and CI runs the integration suite four files at once (§9.3, §8.1). Set `E2E_PORT` when a second checkout may already be serving on 4173, or the run silently tests that one's build. The guard runs first because it is the fastest and catches the highest-consequence errors.

A `PostToolUse` hook (`.claude/hooks/guard.mjs`) runs the guard against each file as an agent writes it and **blocks with the reason** on a violation, so a money or timezone mistake is corrected while the reasoning is still in context rather than twenty minutes later in CI. Writing a migration additionally surfaces the money-table checklist — including the `assert_period_open()` array, which has already been missed once.

A `PreToolUse` hook (`.claude/hooks/protect-migrations.mjs`) covers the one rule that a post-write check structurally cannot. Editing a migration that has already been applied cannot be fixed by editing it again — the copy that ran is already in someone's database, and the checksum now disagrees with it forever. So an edit to a **committed** migration asks before it proceeds. It asks rather than denies: while a migration is being authored the file is legitimately rewritten many times, and a rule with no way through gets removed instead of respected.

`.claude/rules/` carries the two path-scoped rule sets — `sql.md` loads whenever a `.sql` file is open, `docs.md` whenever a specification document is. They hold the few facts that have already cost something; the full procedures stay in the `write-migration` and `doc-change` skills, which load on invocation. The split matters: a rule that is always in context must be short enough to still be read.

### 16.4 Two decisions worth stating

**ESLint rather than Biome.** Biome is faster and would replace both ESLint and Prettier. But the value here is almost entirely in ~20 project-specific `no-restricted-syntax` selectors and per-directory import boundaries, which Biome cannot express. Speed is not the constraint on a repository this size.

**Prettier does not touch `docs/`.** The specification documents are the product. Reflowing their tables and prose produces diffs that are pure noise in a review whose entire job is to notice that a number changed.
