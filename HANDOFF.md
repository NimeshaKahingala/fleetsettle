# Session handoff — 24 December 2026

This file is a disposable handoff note, not part of the specification. It lets a new
session (on any machine) resume the in-flight work without the prior chat context.
Delete the `docs/session-handoff-2026-12-24` branch once the work below is merged.

**To resume elsewhere:** clone/pull the repo, then
`git show origin/docs/session-handoff-2026-12-24:HANDOFF.md`, or check the branch out.
All feature branches named below are on `origin`; the pull requests are on GitHub.

---

## 1. What was done this session

Seven feature/fix items were built, each by an Opus coder in its own worktree and each
reviewed by a separate agent before push (two to five review rounds apiece). All target
`develop`. Nothing has been merged yet.

| Gap | What | Branch | PR |
|---|---|---|---|
| GAP-232 (+233–237) | A partial deposit retain no longer settles the whole deposit; emptying-draw finishes a deposit; resumable lease closure; void guards; opening-balance correction fixes | `fix/gap-232-partial-retain` | **#194** |
| GAP-239 | Edit a driver, customer or vehicle after creation; Change history sheet; input hardening | `feat/gap-239-edit-people-and-vehicles` | **#195** |
| GAP-238 | Vehicle loan screens (record/pay/settle/void); loan split now lands exactly (INV-45); stale-close premise check | `feat/gap-238-vehicle-loan-screens` | **#196** |
| GAP-240 | Changeable business settings (auto-waive amount, deposit hold days, paperwork warn days, trip hold days); owners-only | `feat/gap-240-business-settings` | **#197** |
| GAP-241 | Condition photos at lease handover and return (W-30) | `feat/gap-241-condition-photos` | **#198** |
| GAP-231 | Customer deposit movements (two 500s fixed) + customer deposit screen with Settle/Top-up/Void | `fix/gap-231-customer-deposit-movements` | none yet — **stacked on #194**, open its PR only after #194 merges |

Also merged earlier this session (already on `develop`): **#192** and **#193**
(GAP-229 correction-credit order, GAP-230 deposit release).

---

## 2. What needs the repository owner (cannot be done without the owner account)

1. **Refresh the `claude-review` CI token.** `claude-review` is the one red check on every
   PR. It is **not a required check and does not block merging** — the gate, integration
   (`verify`) and SonarCloud all pass. The review bot is refused on its first request
   (0 tokens, ~200 ms, `is_error:true`); the repo/workflow are byte-identical to when it
   last passed on 15 Sept, so the cause is outside the repo — the `CLAUDE_CODE_OAUTH_TOKEN`
   secret (last updated 22 Aug) or the account behind it. Fix: run `claude setup-token` on
   the subscription account and replace the secret (Settings → Secrets and variables →
   Actions). If it still fails, add `show_full_output: true` to
   `.github/workflows/claude-code-review.yml` on `develop` to read the real error (repo is
   public, so remove it after), or see upstream anthropics/claude-code-action#2047.

2. **Merge the PRs**, in the order in §3. Merging to `develop` auto-deploys QA.

---

## 3. Merge order and the doc-version reconciliation (the important part)

All these branches edit the same specification documents (`docs/product/user-flows.md`,
`docs/engineering/data-model.md`, `docs/design/ui-ux-guidelines.md`,
`docs/product/use-cases.md`) and `docs/README.md`'s status table. Each branch merges
cleanly onto **today's** `develop` alone, but the **second and later** merges will conflict
on those doc version lines, and several independently chose the **same** version numbers and
two added the same decision row number (`M-40`). **Do not resolve these textually/blindly** —
a guard in `checks / gate` (`scripts/check-forbidden.mjs`, `docs/status-version-drift`) fails
if a document's own Status/Date line disagrees with its `docs/README.md` row.

**Recommended merge order:** #194 → #195 → #196 → #197 → #198 → then open & merge GAP-231.

**Renumbering already computed for #194 → #195 → #196** (from the CI-diagnosis pass). After
#194 is in, rebase/merge #195 then #196 and apply:

| Document | develop start | #194 | #195 (renumber to) | #196 (renumber to) |
|---|---|---|---|---|
| user-flows | v1.1.22 | adds v1.1.23–v1.1.25 | v1.1.23–v1.1.24 → **v1.1.26–v1.1.27** | v1.1.23–v1.1.26 → **v1.1.28–v1.1.31** |
| data-model | v1.1.21 | — | v1.1.22–v1.1.23 (keep) | its v1.1.22 → **v1.1.24** |
| ui-ux-guidelines | v1.10 | — | v1.11 + M-40 "Edit details" (keep) | v1.11–v1.11.4 → **v1.12–v1.12.4**; its M-40 (loans) → **M-41** |

Cross-references to fix when renumbering (non-exhaustive; grep each branch for its own
version strings and M-40 after rebasing):
- #195: F-1.12 traceability "*added v1.1.23*" → v1.1.26; its data-model entry citing
  "user-flows v1.1.23's F-1.12" → v1.1.26.
- #196: the FL §7 Vehicle row must combine both PRs (edit details **and** loans); "as
  v1.1.17 to v1.1.24 had it" → v1.1.29; its v1.1.24/25/26 → v1.1.29/30/31; ui-ux
  "(added v1.11, M-40)" → "(added v1.12, M-41)"; the M-40 comments in five
  `web/src/features/vehicles/*` files → M-41; self-refs v1.11.1 → v1.12.1.
- **README final (after #196):** user-flows v1.1.31, data-model v1.1.24, ui-ux v1.12.4,
  all 24 Dec 2026; README "M-1…M-41".

**#197, #198 and GAP-231 still need the same treatment computed at their turn** (they were
built after the plan above). Each also bumps user-flows/ui-ux and #197/#241 each add an
`M-40`:
- #197 (GAP-240): use-cases v1.2.21 (W-75), user-flows v1.1.23 (F-1.12/INV-52/A-43..45),
  data-model v1.1.22 (D-22), ui-ux v1.11 (M-40). Renumber all to follow whatever is on
  `develop` when it merges; its M-40 becomes the next free M-number.
- #198 (GAP-241): ui-ux v1.11 (M-40) only. Same.
- GAP-231: user-flows v1.1.27, ui-ux v1.12 (M-40). Same.

**Note:** GAP-240 and GAP-241 both reuse the name "F-1.12"/"M-40" that #195 also uses — when
renumbering, make sure each distinct decision keeps a distinct M-number and each flow a
distinct F-number. The safest approach is to merge one, pull `develop`, then open each
following PR fresh against the new `develop` so conflicts surface one at a time.

---

## 4. TRACKER.md / Plan.md rows to add at merge

`#194` already updates `TRACKER.md` (rows GAP-232…GAP-237) and `Plan.md`. The other five
branches deliberately did **not** touch `TRACKER.md`/`Plan.md` (to avoid conflicting with
#194). Add these rows to `TRACKER.md` as each merges (paste verbatim; adjust the cited doc
versions to the renumbered ones):

**GAP-238:** `Vehicle loan screens (F-12.1–F-12.4). Closed 24 Dec 2026. Loan section + four
sheets on the vehicle overview (record a loan owners-only, record payment, settle/close,
void); read gated viewReports. Server: closed loan reads 0 remaining; VOID_BLOCKED void
order + loan-linked payout guard (INV-36); LOAN_PAYMENT_EXCEEDS_REMAINING carries the
figure; term ≤600 months; each payment's split is W-54 split() of the running total
(loan-split.ts) so a loan paid to term lands on its principal/finance totals — INV-45 states
two owner-confirm exceptions (≤1 cent per void of an earlier payment; pre-rule payments keep
their drift); settlement carries expectedRemainingMinor, refused LOAN_REMAINING_CHANGED when
stale. Client: truthful closed card; Rs 0 close no forgiveness tick; a sheet that finds its
loan closed says so; no-answer says "may or may not have been saved" + refetch. Tests:
vehicle-loan 26, partner-void 15, reports 62, accounting-period 13 (golden unchanged); web
vehicles 173. Open: retried ordinary payment recorded twice (needs payment id / premise); no
opening position for a part-paid loan at go-live; no waived preview; down-payment fields go
stale if the capital contribution is voided; dates before loan start/last payment accepted.`

**GAP-239:** `Edit a driver, customer or vehicle after creation (F-1.12). Built 24 Dec 2026.
PATCH /api/driver|customer|vehicle/{id} (manageEntities, body required; empty/non-JSON/no-
field → "Nothing to change"); edit sheets + Change history sheets (dailyOperations) on the
three detail screens; fees + licence expiry removable. Migration 0041 puts the three tables
on the audit trigger; create+unlink record their actor. Registrations unique ignoring case/
spaces/hyphens/en+em dashes; empty registration refused (app-enforced under an advisory lock;
the normalised unique index is DM D-22, open). Money input bounded at MAX_MONEY_MINOR; on
writes NUL/overflow/malformed JSON → 400, on reads those codes stay 500. Archived drivers
raise no licence warning. Tests: entity-edit 40, vehicle 42, reports 62; web 978; shared
134; api unit 35. Open: D-22 duplicate scan then index; required:true on other routes;
purchase cost now visible in a manager's vehicle history; driver day fee pre-fills nothing.`

**GAP-240:** `Business settings had no writer: four figures (auto-waive W-43, deposit hold
W-29, paperwork warn W-31, trip hold ST-5) were read/applied but unchangeable. Closed 24 Dec
2026 (not merged). New capability manageBusinessSettings (OWNERS); GET+PATCH
/api/business-settings (business_id from JWT, PATCH .strict() + required body, Nothing-to-
change 400, ranges in shared schema); Settings screen under More (owners only, hidden from
manager + linked driver); forward-only (INV-52) — changing a setting never rewrites an
existing record, only the paperwork-warning view moves at once. Tests: shared 19, api
integration 28, web 39. **OPEN BLOCKER FOR PRODUCTION (D-22):** business_settings is NOT
audited — needs a migration (next free number, "0042"+) attaching a write_audit_log variant
keyed on business_id (the current trigger reads NEW.id; this table's PK is business_id),
plus optional day-range CHECKs. Acceptable on QA (owners-only, disposable data); must gate
develop→main because the auto-waive amount is a money figure (F-8.6 "who changed it").`

**GAP-241:** `Condition photos at lease handover & return (W-30). Done 24 Dec 2026 (PR #198).
Server: lease added to SUPPORTED_ATTACHMENT_SUBJECTS (cap leaseAndTripLifecycle, driver-
isolated W-49, cross-tenant 404) — the R2 attachment pipeline already existed for receipts.
Client: handover set at F-2.1 step 6, return set at F-2.6 step 5 (PhotoCapture named slots +
usePhotoUpload), read-only ConditionPhotos gallery shows both as deposit evidence at close;
thumbnail/lightbox extracted from ReceiptSheet (shared). Capture optional (U-2). Side-by-side
comparison stays phase 2/3. Tests: attachment 33 (incl. W-49 isolation); web 187. Open: no
retry surface for an upload that fails after the capture screen is gone (silent drop; mild
W-56 tension — gallery would read "none taken").`

**GAP-231:** `A customer's deposit could not be corrected. Fixed on
fix/gap-231-customer-deposit-movements (stacked on GAP-232), 24 Dec 2026, not yet merged.
record-movement + void-movement work for a customer's deposit (both were 500). GET
/api/customer/{id}/deposit lists every deposit with movements, lease, vehicle, hold date.
Customer screen shows them with the driver's DepositCard: Void per re-enterable movement,
Settle (on hold, or held on a closed-out lease via closure's settle-deposit), Top up (any
open deposit; topped_up accepted on hold); no Void for applied/reduced; release list drops
Rs 0 deposits. Nothing refills an archived party's deposit — void-of-draw AND top-up both
409 PARTY_ARCHIVED. depositParty fails loudly on an inconsistent row. Linked-driver isolation
covered. Tests: customer-deposit 17, driver-money 30, party-archive 21, deposit-release 16;
web people 100. Open: unique Void labels for a true duplicate movement; browser pass.`

Also fix the **stale "genuinely open" table** in `TRACKER.md` while there: it still lists
GAP-176, GAP-177, GAP-178 and GAP-188 as open though all four are fixed in source, and lists
GAP-231 as open.

---

## 5. Open decisions for the owner (surfaced by the reviews)

1. **Settings audit migration (GAP-240 / D-22)** — see the GAP-240 row. Must be a tracked
   blocker before `develop`→`main`. Recommend filing it as its own gap now.
2. **"Reduced to nothing" ends a deposit `released`** (GAP-232) — no document defined this;
   the coder chose `released`. Confirm or change.
3. **Top up offered on every open customer deposit, including a running lease's** (GAP-231) —
   a new money-in action UC-16 does not ask for. Recorded as a declined alternative.
4. **An Rs 0 open deposit** (handover voided, never re-entered) stays on the customer card
   and does not block archiving (now harmless — both refill paths refused).
5. **A linked driver cannot see any lease's condition photos** (GAP-241) — correct as built
   (leases are customer rentals). Change only if a driver should ever view them.

---

## 6. What remains (the user's stated next work, in order)

1. **Finish the merges** above (owner).
2. **Web-browser / wide-screen UI version** — build it **into the existing client**, not as
   a separate app (UI M-1: "desktop is a widening of that same code, never a second
   application"). Almost none of it is built (only ~7 of ~171 screen files use wide
   breakpoints); the Aug QA pass found desktop stretches mobile rows to 1280px (UI M-31).
   Start with the app shell (side rail replacing bottom tabs + max content width), then
   list+detail two-pane at `md` (768px), then the §14 analytical dashboard at `xl` (1280px)
   for the reports-reading partner. Forms stay one column. Data entry stays phone-first.
3. **Practical-usage fixes** — correcting day-to-day invalid entries. A read-only audit this
   session traced ~18 realistic entry mistakes through the code; the ones that most leave a
   user stuck (verify each against current source before acting — the audit was read-only
   and some findings were inferred):
   - A confirmed day can never be corrected; "Earlier days" forces a bulk "Confirm all".
   - Payment correction is reachable only from the Close-month screen (newest 20, no payer
     name, owners only).
   - Closed-month refusals are a dead end — no `PERIOD_CLOSED` handling in the web client.
   - A mistyped odometer reading is permanent and blocks later readings.
   - A trip can't be edited; a closed-month trip can't be cancelled; cancelling a part-paid
     trip may strand the payment.
   - `DateField` sets no min/max and shows no year; routed screens compute `today` once at
     app load (stale after midnight); future dates unchecked on odometer etc.; some errors
     leak field names ("spentOn cannot be in the future") and raw cents.

---

## 7. Working notes (how this session operated — conventions to keep)

- **Never push to `develop`/`main`; feature branch + PR.** Merging to `develop` auto-deploys
  QA, to `main` auto-deploys production. Production is internal-testing-only for now.
- **PRs are created/merged from the `NimeshaKahingala` owner account** (the local `gh` is a
  read-only/second account for most actions); those calls prompt for approval in this setup.
- Coders were Opus subagents in isolated worktrees; each change got a separate-agent review
  before push. Tests: `api/` `npm run test:integration -- <file>` (live Neon, one file at a
  time; lone timeouts are a known flake). Root `npm run guard`, `npm run typecheck`,
  `npm run lint:scoped` (NOT `npm run lint` — it OOM-crashes). SonarCloud fails a PR above 3%
  duplicated **new** lines — keep new test code free of copy-paste (helpers + `it.each`).
- GitNexus index is stale; do NOT run `gitnexus analyze` (it rewrites CLAUDE.md/AGENTS.md).
- The local agent worktrees under `.claude/worktrees/agent-*` hold these branches; the
  commits are all on `origin`, so the worktrees are disposable.
