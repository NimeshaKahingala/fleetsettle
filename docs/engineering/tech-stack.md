# Tech Stack

**Status:** v1.9 — **§9: a pull request gets a Neon branch only when it can affect the API (GAP-363, 1 Jan 2027).** It said every one does. `implementation-guidelines.md` §9.3 owns the rule.

**v1.8** — **§4: what makes `generate-billing-periods` safe to run twice (GAP-350, 30 Dec 2026).** §4 said a duplicate run hits a constraint. For this job it did not: a second run worked out the following month and billed it.

**v1.7** — **§9 says what a deploy does to a tab that is already open (GAP-266, 29 Dec 2026):** the service worker keeps `registerType: "autoUpdate"`, and why `"prompt"` was declined.

**v1.6** — **§4 and §8 updated for P14 messaging, 13 Sept 2026.** `dispatch-messages` becomes a recovery sweep rather than the send path — confirmations publish to the queue as soon as their write commits (`user-flows.md` F-10.3) — and a second cron expression means `scheduled()` must route on `event.cron`, which it ignores today. §8 gains the webhook's two secrets, records that the queue has a producer and no consumer, exempts the webhook route from `RATE_LIMITER`, and **corrects the `KV` row: the kill switch has always been `business_settings.messaging_kill_switch` in Postgres, never KV.** **Each business sends from its own number (`use-cases.md` W-74):** the phone-number id leaves the environment for `business_whatsapp_account`, and `WHATSAPP_TOKEN` becomes FleetSettle's system-user token acting for every connected business.

**v1.5** — **§7 gains a note on Cloudflare Browser Rendering (12 Sept 2026)**, available since this document's last full pass and referenced by `use-cases.md` UC-99's re-recorded PDF deferral (GAP-136) — a stack fact belongs here, cited by the product documents rather than restated in them.

**v1.4** — **the `email` scope added (§2.1), and self-registration's activation moved from an Asgardeo-console gate to the platform tier's own approval queue.** The `email` scope shipped 18 Aug 2026 (Track A, PR #70) — `middleware/auth.ts` has always read `payload.email`/`payload.name` off the access token; the client had simply never asked for it. Self-registration itself stays off pending the platform tier (`use-cases.md` Group L, W-63/W-64) — enabling it at the console before that queue exists would let anyone create a business with no approval step at all. Mechanises `PLATFORM-ADMIN-AND-MULTI-BUSINESS-DESIGN-2026-08-17.md` decision 28.
**v1.3** — deployed. QA and production live on Cloudflare Workers; real binding values, both Neon branches migrated (§8, §9, §10)
**Date:** 1 January 2027
**Companion:** `data-model.md` (schema) · `use-cases.md` (intent) · `user-flows.md` (mechanics)

This document exists for one reason beyond inventory: **four platform constraints change the data model**, and they are listed in §7. Read that section before reviewing the schema.

---

## 1. The stack

| Layer | Choice | Why |
|---|---|---|
| **Runtime** | Cloudflare Workers | Edge-deployed, no servers to run. Fits an app with a handful of users and long idle stretches |
| **Database** | Neon (serverless Postgres) | Real Postgres — constraints, `date` types, exclusion constraints and triggers, all of which the data model leans on hard. Scale-to-zero suits the usage pattern |
| **DB driver** | `@neondatabase/serverless` | Purpose-built for Workers. HTTP for single reads, WebSocket pool for transactions (§7.1) |
| **Query layer** | Drizzle ORM | TypeScript-first, generates SQL close to hand-written, migrations in-repo. Avoids an ORM that hides the constraints doing the work |
| **Auth (client)** | `@asgardeo/auth-react` ^5.6.2 | OIDC/OAuth2 via WSO2 Asgardeo. Handles login, token refresh, PKCE |
| **Auth (server)** | `jose` — `createRemoteJWKSet` + `jwtVerify` | Validates the Asgardeo access token in the Worker against its JWKS |
| **Frontend** | React + Vite, served as Workers Assets | Its own Worker, sharing the API's origin (§9) |
| **File storage** | Cloudflare R2 | Condition photos, receipts, odometer photos, ticket images |
| **Cache / config** | Workers KV | JWKS cache, messaging kill-switch, feature flags |
| **Scheduled work** | Cron Triggers | Due generation, day-card generation, reminder dispatch, paperwork warnings |
| **Async dispatch** | Cloudflare Queues | Message sending with retry, kept off the request path |
| **Messaging** | WhatsApp Business Cloud API | Per W-14/W-21 — the transport is deliberately swappable |

---

## 2. Auth: how Asgardeo fits

**Asgardeo is the identity provider; it is not the authorisation model.** It answers "who is this person"; the `business_member` table answers "what may they do here" (W-49). Keeping those separate matters because the driver role (W-13, view-only) and the manager role are business facts, not identity-provider facts.

```
React (@asgardeo/auth-react)
   │  login, PKCE, token refresh
   ▼
Asgardeo  ──────────────► access token (JWT)
   │
   │  Authorization: Bearer <jwt>
   ▼
Worker
   ├─ jwtVerify(token, JWKS, { issuer, audience })   ← jose, JWKS cached in KV
   ├─ payload.sub ──► app_user.asgardeo_sub
   ├─ app_user.id ──► business_member (role, business_id)
   └─ every query scoped by business_id
```

**Rules this imposes on every request handler:**

1. **`business_id` is never taken from the request body.** It is resolved from the verified `sub` via `business_member`. A client-supplied business id is the whole multi-tenancy bug in one line.
2. **The JWT is validated on every request.** No session table, no server-side session state — there is nowhere in Workers to keep it cheaply.
3. **JWKS is cached** in KV with a TTL, and refetched on `kid` miss. Fetching Asgardeo's JWKS per request would add a round trip to every call.
4. **A linked driver's token is the same shape as anyone else's.** The read-only boundary (INV-25) is enforced in the data layer by `driver_id` scoping, not by trusting a claim.

### 2.1 The registered application

Registered 31 July 2026. Every value here is public — the client id ships in the browser bundle by design, because a public PKCE client has no secret to keep.

| | |
|---|---|
| **Organisation** | `fleetsettle` |
| **Application** | FleetSettle — Single-Page Application, public client, PKCE |
| **Client id** | `OEWdJbFmoc65GbQkr4WwuBlEfnUa` |
| **Issuer** | `https://api.asgardeo.io/t/fleetsettle/oauth2/token` |
| **JWKS** | `https://api.asgardeo.io/t/fleetsettle/oauth2/jwks` |
| **Authorize** | `https://api.asgardeo.io/t/fleetsettle/oauth2/authorize` |
| **Logout** | `https://api.asgardeo.io/t/fleetsettle/oidc/logout` |
| **Scopes** | `openid`, `profile`, `email` — the third added 18 Aug 2026 (Track A); `middleware/auth.ts`'s read of `payload.email`/`payload.name` predates it and was the write path all along, so the fix is entirely client-side |
| **Redirect / origin** | `http://localhost:5173` today; the production domain is added when it exists |

**The issuer is the token endpoint URL, not the tenant root.** That is unusual, it is not a typo, and it was read from the discovery document rather than inferred. `jose` compares `iss` as an exact string, so a trailing slash or a guessed shape makes every request 401 with a message that says nothing useful. If it ever needs re-checking, the source of truth is `…/oauth2/token/.well-known/openid-configuration`.

**Audience is the client id**, because no API resource is registered. If one is later — to get real OAuth scopes rather than roles from `business_member` — `ASGARDEO_AUDIENCE` becomes the API identifier and nothing else changes.

**Sign-in is password plus TOTP, and self-registration is off** at the organisation level. The second factor is not ceremony: `audit_log` (DM D-8) records who did what, and that record is worth exactly as much as the authentication behind it. An entry reading "the manager confirmed this day" has to actually mean the manager — which is the moment you reach for it, in a disagreement about money. Both partners hold console admin, because with two users there is no help desk and a lost phone otherwise locks someone out permanently.

**Self-registration's own gate is moving, not disappearing — decision 28, 18 Aug 2026.** Today "off" is the only approval gate that exists: nobody can even reach the sign-up flow. Once the platform tier ships (`use-cases.md` Group L), the gate becomes the app's own — an identity below its allowance creates a business immediately, at or above it a platform admin approves (W-63, W-64) — and *then* self-registration is turned on at the console. Turning it on before that queue exists would mean anyone reaching the hosted login page could create a business with no approval step at all; the ordering is deliberate, not incidental.

**Asgardeo config needed:** a Single-Page Application registered with the app's origin as an allowed redirect and CORS origin, and the Worker's audience value pinned in `jwtVerify`.

**Reaffirmed 31 July 2026, against a specific alternative.** An imported implementation blueprint proposed replacing this with **Neon Auth** (Managed Better Auth) — users and sessions in a `neon_auth` schema in our own database, EdDSA tokens, one fewer vendor. It was evaluated and declined: Neon Auth is **beta**, **AWS-region only**, and incompatible with Neon IP Allow and Private Networking. A ledger whose entire promise is being believed about money is a poor place to carry a beta dependency on identity.

*What makes the decision cheap to reverse, if that ever changes:* the identity provider is isolated behind two things — the JWKS verification in the Worker, and the `sub → app_user → business_member` lookup. Nothing downstream of `business_member` knows or cares who issued the token, which is the same separation §2 opens with. `implementation-guidelines.md` §1.2 holds the full comparison.

---

## 3. Data access pattern

```
src/
  index.ts              Worker entry, routing
  auth/verify.ts        jose JWKS validation, sub → app_user
  auth/policy.ts        W-49 capability checks, one function per capability
  db/client.ts          neon() for reads, Pool for transactional writes
  db/schema.ts          Drizzle schema — mirrors data-model.md
  db/migrations/        SQL migrations, forward-only
  domain/…              one module per flow group (F-2 leases, F-4 daily, …)
```

**Two connection modes, chosen deliberately:**

| Mode | Use | Why |
|---|---|---|
| `neon()` HTTP | Single-statement reads — reports, lists, lookups | One round trip, no connection to hold. The cheapest thing on the platform |
| `Pool` WebSocket | Anything writing more than one row | Interactive transactions. Recording a payment writes the receipt, its allocations, the obligation status and the audit row — all or nothing |

**Why not Hyperdrive for the writes.** Hyperdrive pools in transaction mode, and its own documentation advises against wrapping multiple operations in one transaction — the connection cannot be reused for the duration, which is exactly the cost it exists to avoid. This app's writes are transactional by nature, so the Neon WebSocket pool is the better fit. Hyperdrive remains a reasonable option later for read-heavy report traffic.

---

## 4. Scheduled work (Cron Triggers)

Everything the system does "without being asked" lives here. All of it is **idempotent** — a cron that fires twice must not double-charge or double-send.

| Job | Cadence | Does |
|---|---|---|
| `generate-day-cards` | daily, early | Creates `day_record` rows for pattern days (UC-05) |
| `generate-billing-periods` | daily | Rolls the next `billing_period` and its rent obligation (UC-10) |
| `dispatch-messages` | every 15 min | **A recovery sweep, not the send path.** Publishes `queued` messages whose time has come (confirmations are already published on commit — FL F-10.3), releases verification holds, expires stale holds, marks abandoned claims `unknown` (FL INV-46), and enqueues settlement summaries whose period has ended. The send window is checked by the queue consumer at send, never inferred from the cron's own firing time |
| `paperwork-warnings` | daily | Surfaces documents expiring within the warning window (UC-92) |
| `deposit-hold-release` | daily | Surfaces deposits whose hold window has expired (UC-16, W-29) |

**Idempotency is a schema property, not a code habit** — `day_record` is unique on `(daily_lease_id, business_date)`, `billing_period` on `(lease_id, seq)`, and `message` on `(trigger, subject, stage)`. A duplicate run hits a constraint and stops.

**`generate-billing-periods` needs one thing more** *(GAP-350)*. Its key is a sequence number, not a date, so a second run that starts from the first one's result asks for the next number and meets no constraint. It adds a period only when the latest one has ended (FL F-2.1, DM §6). Nothing stops two runs from overlapping, and nothing has to.

**Two cron expressions need routing.** Until P14 every job fired from one daily expression, and `scheduled()` ignores which expression fired. Adding the 15-minute one without branching on `event.cron` would run day-card generation and billing-period rolls 96 times a day — harmless to the numbers, since both are idempotent, and wrong all the same. **The part that actually sends is a Queues consumer** (`queue()` beside `scheduled` on the Worker's default export), with a dead-letter queue for observation only: a job that exhausts its retries leaves its row `queued` in Postgres, and the sweep publishes it again.

---

## 5. Timezone

**Workers run in UTC; the business does not.** Every "today", every billing-period roll, and the 08:00–20:00 send window use the business timezone (W-54, `Asia/Colombo`).

```ts
// The only correct way to get "today" in this codebase.
const businessDate = (tz: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date()); // YYYY-MM-DD
```

`new Date().toISOString().slice(0,10)` is wrong here and will be off by one for five and a half hours every day. It is worth a lint rule.

---

## 6. Money in TypeScript

Postgres `bigint` minor units (INV-20). The trap is the boundary: `pg` and Drizzle return `bigint` columns as **strings** to avoid precision loss, and `JSON.stringify` cannot serialise a JS `BigInt`.

**The rule:** money is a `bigint` in domain code, a `string` on the wire, and never a `number` anywhere. One codec module, used at both edges. A money value that has passed through `Number` is a bug even when the arithmetic happens to be right — LKR cents stay well inside `Number.MAX_SAFE_INTEGER`, so the failure will not show up in testing, only in a rounding argument two years from now.

---

## 7. Platform constraints that shaped the data model

The four that mattered, each with its consequence in `data-model.md`:

| Constraint | Consequence |
|---|---|
| **No cross-request state.** Workers hold nothing between invocations | Every invariant that a long-lived server might guard in memory becomes a **database constraint**. INV-1 is a primary key; INV-11 is a unique index. This is why the schema carries more constraints than a typical app |
| **Transactions cost a pooled connection** (§3) | Write paths are designed to be *one* transaction with a bounded number of statements. Nothing loops over rows issuing queries — bulk operations use `insert … select` and `update … from` |
| **CPU time is limited per invocation** | Aggregation happens in SQL, never in the Worker. The report definitions in UC-70…UC-79 are written as queries, and the schema carries the indexes they need |
| **No filesystem** | Photos go to R2; the database stores only the object key, content type and size (`attachment`) |

One more that is a *choice* rather than a constraint: **Postgres does the enforcing.** Exclusion constraints, partial unique indexes, deferred checks and triggers are all used deliberately, because a rule enforced in a Worker is a rule enforced in one code path and forgotten in the next.

**Cloudflare Browser Rendering, noted 12 Sept 2026, not adopted.** `env.BROWSER.quickAction()` exposes a `/pdf` Quick Action — HTML in, a rendered PDF out, off-Worker, so neither "no filesystem" nor the CPU ceiling above applies to it. Recorded here because `use-cases.md` UC-99's PDF deferral (`user-flows.md` F-9.3, GAP-136) argued from those two constraints, and the argument stopped being sound the moment this existed as an option; the deferral itself still stands, on the separate, stronger ground that nothing has asked for a document yet. Adopting it would still mean trusting Cloudflare with every figure on a statement — the same vendor already running this Worker and holding every `attachment` in R2, so a smaller trust extension than a new third party, but a real one, not yet made.

---

## 8. Environment

| Binding | Type | Holds |
|---|---|---|
| `DATABASE_URL` | Secret | Neon pooled connection string, per environment |
| `ASGARDEO_ISSUER` | Var | `https://api.asgardeo.io/t/fleetsettle/oauth2/token` (§2.1) |
| `ASGARDEO_JWKS_URL` | Var | `https://api.asgardeo.io/t/fleetsettle/oauth2/jwks` |
| `ASGARDEO_AUDIENCE` | Var | The client id of the app that issues tokens for **that** environment (§2.1) |
| `WHATSAPP_TOKEN` | Secret | FleetSettle's Meta system-user token, with access to each connected business's shared WhatsApp account — one token for every business, never stored per business — not yet provisioned (P14) |
| `WHATSAPP_APP_SECRET` | Secret | Verifies the `X-Hub-Signature-256` signature on every webhook call — not yet provisioned (P14) |
| `WHATSAPP_VERIFY_TOKEN` | Secret | Answers Meta's webhook subscription challenge — not yet provisioned (P14) |
| `KV` | KV namespace | JWKS cache. *Until v1.6 this row also said "kill switch"; the kill switch is `business_settings.messaging_kill_switch` and always was* |
| `R2` | R2 bucket | Attachments |
| `MESSAGE_QUEUE` | Queue | Outbound dispatch — producer bound in QA and production; the consumer and its dead-letter queue arrive with P14. The local binding still reads `todo-provision-before-deploy` |
| `RATE_LIMITER` | Rate limit | 100 requests / 60s per IP (IG §13) |

Provisioned 5 August 2026, one isolated set per environment — a QA run must never write into production's bucket or enqueue onto its queue:

| | QA | Production |
|---|---|---|
| KV | `fleetsettle-kv-qa` · `1dfcd1efb71846e49f6da9756a64523e` | `fleetsettle-kv` · `1c639491546d48319637f67d6db77b5a` |
| R2 | `fleetsettle-attachments-qa` | `fleetsettle-attachments` |
| Queue | `fleetsettle-messages-qa` | `fleetsettle-messages` |
| Rate-limit `namespace_id` | `1002` | `1003` |

Both R2 buckets have public access **off** (IG §10.10) and a CORS policy scoped to their environment's origin, ready for the A7 upload endpoint. Both report region **ENAM** despite an `apac` location hint — Cloudflare documents hints as best effort, not a guarantee.

Secrets via `wrangler secret put --env <name>`, never in `wrangler.jsonc`. The same `DATABASE_URL` must **also** exist as a GitHub environment secret: CI runs the migration scripts in Node, where a Cloudflare secret is invisible.

**The WhatsApp webhook is the one public route that must not be rate-limited.** `RATE_LIMITER` is mounted on `*`, and Meta retries a refused delivery report for up to seven days, so a throttled webhook becomes a retry storm. The route is exempt, authenticates by signature rather than by token, and resolves the business from the receiving phone-number id against `business_whatsapp_account` — never from anything else in the payload — and applies a provider id only if its attempt belongs to that same business (`user-flows.md` INV-51). *There is no `WHATSAPP_PHONE_ID` secret: each business's number is stored with its connection (W-74).*

---

## 9. Deployment

**Live since 5 August 2026.** `DEPLOYMENT.md` at the repository root is the runbook and carries the full state; `implementation-guidelines.md` §9 owns the mechanics. This is the shape.

| Environment | Branch | Hostname | Database |
|---|---|---|---|
| PR gate | any PR | — | ephemeral Neon branch, deleted after; none for a PR to `develop` that cannot affect the API |
| QA | `develop` | `qa.fleetsettle.com` | Neon `qa` |
| Production | `main` | `fleetsettle.com` | Neon `main` |

**Two Workers per environment, one hostname.** The client Worker takes the hostname as a Cloudflare **Custom Domain**; the API Worker takes a `/api/*` **route**, which Cloudflare matches first. They stay separate deploy units — separately versioned, separately rollback-able — while sharing an origin, which is what keeps CORS, preflight and a build-time API base URL out of the system entirely.

The Custom Domain also creates its own DNS record and certificate, which is why no DNS credential appears anywhere in this deployment.

**A deploy reaches an open tab through the service worker** (`vite-plugin-pwa`, `registerType: "autoUpdate"`). The new worker installs, takes control of every open tab at once and drops the old version's files. The page itself stays on the old version until it is reloaded, and says so (UI M-55). **Declined: `registerType: "prompt"`**, where the new worker waits to be let in. It would keep the old version's files for as long as they are needed, which is a real advantage, but an ordinary reload would go on bringing the *old* version back while any tab stays open; tabs opened before the prompt existed would have had no way out but closing every one; and accepting it in one tab changes the worker under the others all the same. **Declined: `virtual:pwa-register`** in the present mode: unless told otherwise it reloads the page by itself, and all that is needed from it is one browser event. The cost of the choice: a screen loaded on demand, such as a report, that an old tab has not opened yet can no longer be fetched, and fails until the reload.

**Neon database branching is worth using deliberately here.** The golden fixtures in `user-flows.md` §9.1 are the regression suite; an ephemeral branch seeded with them means every PR that can affect them can assert that §7.1's `134,000` and §7.3's `7,500` still come out right against real Postgres, not a mock.

Migrations are **forward-only**, and run automatically only against QA. Production's are a separate, manually triggered act, with a guard that refuses to deploy code whose schema has not been applied.

---

## 10. Neon organization

**Org:** `FleetSettle` (`org-cold-rice-64493165`), created 30 July 2026, **Free plan**.
**Project:** `fleetsettle` (`spring-sunset-96946055`), Postgres 17, `main` branch `br-odd-cherry-afx5394i`, database `neondb`.

**`main` carries migrations `0001`–`0007` as of 5 August 2026**, applied by hand with the DM §13 drift check clean afterwards. It was deliberately empty until then; the schema had been validated only on disposable branches (`data-model.md` §16.0). Applying it was the one-way door §9 describes, taken once the schema was being built on rather than tested.

A long-lived **`qa` branch** (`br-square-sound-afb68wft`) carries the same seven and backs the QA environment. That is 4 of the free plan's 10 branches, leaving headroom for the per-PR ephemeral ones.

Free-plan limits that bound the §9 branching strategy:

| Limit | Free plan | Consequence for FleetSettle |
|---|---|---|
| Branches | 10/project | The per-PR preview branch strategy in §9 needs a cleanup step (delete on merge/close, or a [branch TTL](https://neon.com/docs/guides/branch-expiration)) — without one, branch creation starts failing once roughly 9 branches are open at a time |
| Protected branches | Not available (Launch plan and above) | Nothing at the platform level stops `main` from being deleted or reset by a branch operation; that guardrail has to come from who holds write access in the Neon console, not from Neon itself |
| Storage | 0.5 GB/project, shared across root + child branches | Enough for early development; the first ceiling likely to matter once real fleet/lease data accumulates |
| Compute | 100 CU-hours/project/month, scale-to-zero after 5 min (can't be disabled) | Matches the "handful of users, long idle stretches" usage pattern from §1 — no action needed |
| Public network transfer | 5 GB/month | Worth watching if the report/export endpoints (UC-70…UC-79) move meaningful data out |

Nothing here blocks building on Free. The two limits worth planning around before production traffic: **branch cleanup** for the preview workflow, and the **lack of protected branches** — upgrade to Launch first if that guardrail matters before go-live.
