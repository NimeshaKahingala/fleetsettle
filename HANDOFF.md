# Session handoff — 30 December 2026

A resume note for the next session, written when the work moved from a local Claude Code session on the owner's Mac to a cloud session. It is disposable: `docs/` is the specification, [TRACKER.md](TRACKER.md) is the record of what is built and every open gap, and this file only says where the work stood at the moment of the move and how the session operated.

This branch (`docs/session-handoff-2026-12-30`) is never merged. It also carries `handoff/pglite/`, a harness that runs the integration suite on an in-memory database; see section 6.

**Check live state before trusting any table here.** The local session left three watchers running that merge pull requests as their checks pass, so some of what section 2 lists as open may already be merged:

```bash
gh pr list --state open --json number,title,headRefName,mergeable
git fetch origin && git log --oneline -8 origin/develop
```

---

## 1. What this session did

Starting from the 24 December handoff, everything below is merged to `develop` and deployed to QA (`qa.fleetsettle.com`). Production (`main`) has not been touched.

- The queued pull requests #194 to #200, then GAP-242 (migration `0042`) and the desktop shell GAP-243.
- Desktop layout slices GAP-244 to GAP-248; the owner dashboard GAP-261; report downloads (CSV and print) GAP-260.
- Gap fixes GAP-249 to GAP-258, GAP-262, GAP-263, GAP-264, GAP-265, GAP-266, GAP-270, GAP-274, GAP-275, GAP-276, GAP-277, GAP-278, GAP-281, GAP-282, GAP-290, GAP-292, GAP-293, GAP-309, GAP-312.
- Merged on 30 December: #229, #227, #231, #233, #234, #232. `develop` was at `eb52b1d` (the #232 merge) when this was written.

Every fix was built by one subagent, reviewed by a different one that ran the change instead of reading it, and merged only on green checks and a clear review. About sixty new defects found by those reviews are filed as tracker rows up to **GAP-347**.

---

## 2. Open pull requests

All target `develop`. "Review clear" means an independent reviewer found no must-fix on the head named.

| PR | Gap | Branch | Head | Review | Contains |
|---|---|---|---|---|---|
| #230 | GAP-271 date past midnight | `fix/gap-271-date-past-midnight` | `13daf29` | **Clear** (two re-checks) | develop |
| #235 | GAP-336, GAP-337 skipped days | `fix/gap-336-337-skipped-days` | `23f8ed9` | **Clear** | develop |
| #236 | GAP-314 recorded day after a driver change | `fix/gap-314-recorded-day-after-driver-change` | `6194a38` | **Clear** (one re-check) | #235 |
| #237 | GAP-334 trip over a closed rental's days (high) | `fix/gap-334-trip-over-closed-rental` | `7d81aba` | **Needs a short re-check** of commit `c99ed35` | #236, #235 |
| #238 | GAP-340, GAP-341 daily-lease days | `fix/gap-340-341-daily-lease-days` | `254f00b` | **Not reviewed** | #236, #235 |
| #239 | GAP-280 offline save keeps its entry (high) | `fix/gap-280-offline-save-keeps-entry` | `1ccfe0f` | **Not reviewed** — 82 files | #230 |

### Merge order

1. **#230 and #235**, in either order. Each inserts a tracker row after GAP-339 (#230 adds GAP-343, #235 adds GAP-340), so the second one to merge needs `develop` merged into it first; keep the rows in number order. That merge brings no `api/` or `packages/` change into #235, and none at all that matters into #230.
2. **#236**, after #235. It should need no update unless #230 merged in between (same tracker conflict).
3. **#237 and #238** are siblings on top of #236. Whichever merges second needs its document Status lines reconciled (section 3) and a tracker conflict resolved (both edit rows GAP-340 to GAP-346).
4. **#239** after #230. It adds tracker row GAP-347 after GAP-343, so expect the same tracker conflict as the others.

### What #237's re-check must cover

The first review of #237 was clear of must-fixes but found that a rental that ran for one day and was closed could then have a trip booked on that day, charging the day twice (rent 70,000 and a fare 7,000 in the reviewer's run). Commit `c99ed35` fixes it: such a rental keeps its day against a trip and against confirming a hold (`RAN_FOR_ONE_DAY`, `api/src/queries/lease.ts`). The same commit stops "next free date" offering a day that will be refused, for running rentals as well as closed ones, and changed an existing test in `api/tests/integration/trip.test.ts` (the GAP-44 case) to match. A reviewer should run those and confirm nothing legitimate is now refused.

### What #239's review must cover

It is the largest change open: one new hook, `web/src/lib/useEntryMutation.ts`, and about eighty sheets and screens moved onto it, so that each builds its whole request when Save is tapped. The builder found that an advance settled offline was being sent against a different advance. The review should run, in a browser with the connection dropped: two entries of different kinds saved offline and both sent in order with their own details; an entry refused while its sheet is closed; an answer arriving after the person moved to another record or screen; the six sheets that carry a repeat key (GAP-274) still sending the same key on a retry; Collect payment and the opening balance, which deliberately keep their button off while an earlier entry waits; and the phone layout at 360 × 640. Amounts must stay strings and never pass through `number`. It must not change what GAP-271 does after a save with no answer.

### What #238's review must cover

Home's list (`listActiveDailyLeasesForBusiness`, `dayIsItsLeasesOwn` in `api/src/queries/day-record.ts`) now leaves out days nobody can confirm; a skip is refused on a day the vehicle already ran for another driver. The review should attack: a day legitimately confirmable that Home no longer shows; the lost-days figures (`ran + lost`); the business date at the Colombo midnight; a linked driver and another business; and that a driver change does not fail because of a skip it no longer carries.

---

## 3. Document versions, decision numbers and migration numbers

Every document's `**Status:** vX` line must match its row in `docs/README.md`; `npm run guard` checks it. The highest version holds the Status line and older ones sit below it as `**vX** — …` in descending order. Several branches were cut before others merged, so the numbers below were reserved by hand.

**On `develop` at `eb52b1d`:** `user-flows.md` v1.1.51, `data-model.md` v1.1.35, `ui-ux-guidelines.md` v1.29 (decisions to M-60), `tech-stack.md` v1.7, `implementation-guidelines.md` v1.11. Latest migration `0047`.

| Branch | user-flows | data-model | ui-ux | Migration | Tracker rows it adds |
|---|---|---|---|---|---|
| #230 | v1.1.48 (sits below v1.1.49) | — | v1.27, M-58 (sits below v1.29) | — | GAP-343 |
| #235 | v1.1.52 | v1.1.36 | — | `0048` | GAP-340 |
| #236 | v1.1.53 | — | — | — | GAP-341, GAP-342 |
| #237 | v1.1.54 | v1.1.37 | — | — | GAP-344, GAP-345, GAP-346 |
| #238 | v1.1.56 | v1.1.38 | — | — | none (closes GAP-340, GAP-341) |
| #239 | v1.1.55 | — | v1.30, M-61 | — | GAP-347 |

**Next free:** migration `0049`; `user-flows.md` v1.1.57; `data-model.md` v1.1.39; `ui-ux-guidelines.md` v1.31 and M-62; tracker row **GAP-348**.

**Deliberately unused:** migration `0046`, `ui-ux-guidelines.md` v1.28 and M-59, `data-model.md` v1.1.32. Do not reuse them; the gaps are harmless.

When resolving a Status-line conflict: keep the higher version as the Status line, turn the other side's `**Status:** vX — ` prefix into `**vX** — `, and place it in descending order. `docs/README.md` line 12 names the decision range (`M-1…M-n`); set it to the highest decision present.

---

## 4. For the owner

### Only the owner account can do these

- **Rotate the test database password in Neon** and update the `TEST_DATABASE_URL` repository secret. An early agent in this session printed it into a local log. It is the disposable test branch, not QA or production.
- **Run the production migrations by hand** at the next `develop` → `main` release, with the `migrate-production` workflow: `0041`, `0042`, `0043`, `0044`, `0045`, `0047`, and `0048` once #235 has merged. Three must be applied **before** the Worker that uses them: `0044` (reads `archived_on`), `0047` (calls `lease_claimed_days`), `0048` (reads `copied_from_id`). Merging to `main` deploys production automatically and nothing pauses afterwards.
- **Make `checks / browser` a required check** on `develop` and `main`. It blocks deploys when red but is not a required gate.
- **The repository is public** (GAP-268), while several documents reason from it being private.
- **The `claude-review` check fails on every pull request** (GAP-285); its token needs refreshing. It does not block merging.
- On the Mac: the local `api/.dev.vars` still has a `DATABASE_URL` line pointing at production.

### Decisions waiting

| Gap | Question |
|---|---|
| GAP-259 | How a waiver, discount, late fee or settlement belonging to a closed month should appear. Today it changes the closed month's figures. Cancelling a future rental after its entry month closed is a further route. **High.** |
| GAP-310 | Should a fixed-term rental stop billing at its last day, or keep billing until closed? Run: a one-month rental at 31,000 billed three more months. **High.** |
| GAP-344 | Does a driver owe the daily lease amount for the day a vehicle comes back from a rental? Today that day gets no card. |
| GAP-339 | May a rental that has not started be cancelled when all that sits against its rent is a loss already taken? |
| GAP-335 | Does a new driver restart an "alternate days" pattern? |
| GAP-325 | May a running rental be given an agreed last day in advance? |
| GAP-276 | Days missing from months already closed: leave, create late cards, or enter only known days. |
| GAP-267 | What a manager sees on owners' screens (redirect to Home everywhere, or leave). |
| GAP-291, GAP-283, GAP-284, GAP-287, GAP-300 | See each row. |

### Choices this session made that the owner can overrule

Each is marked ⚑ in the document that owns it.

- **Rentals (GAP-278):** an open-ended rental must be closed before the next is entered; a rental may start on the previous one's last day; a hold does not stop a rental; a rental not yet started can be cancelled (rent due taken to zero, deposit to "Deposits to release"); a cancelled rental takes no late charge, so there is no cancellation fee; "extend" is refused on every closed rental.
- **Trips (GAP-334):** a rental still running keeps its last day against a trip; a trip can take a closed rental's last day; a closed one-day rental keeps its day against a trip; trips already booked over closed rentals are left as they are.
- **Daily leases (GAP-292, GAP-312, GAP-314, GAP-336, GAP-337, GAP-340, GAP-341):** skipped days follow the vehicle to the next driver; a copied skip takes the original's undo reason; a day recorded "did not run" is not treated as the first driver's when a cost is suggested; Home shows nothing for a skipped, off-pattern or trip day.
- **Entries saved offline (GAP-280):** Collect payment and the opening balance keep their button off while an earlier entry waits; all held entries share one queue; a refused entry whose sheet was closed must be typed again.
- **Saves with no answer (GAP-271):** the wording "The server didn't answer, so this may have been saved. Check what is recorded before saving it again."; an open sheet keeps its date across midnight.

---

## 5. What remains, in order

1. Merge the open pull requests as section 2 describes, with #237's re-check and the reviews of #238 and #239 first.
2. **GAP-280** (high, #239): review, merge.
3. **GAP-279** (high): other money entries that can be recorded twice after a lost answer. Needs migration `0049` and the same repeat key as migration `0043`. It follows GAP-280 because both rework the same save sheets; after #239 a repeat key is added in one place per sheet, its `save()`.
4. **GAP-346** (high if it reproduces): a rental closed late over days a trip was booked on. Run it a second time first.
5. **GAP-343 with GAP-321**: after a save with no answer, leaving the app and coming back can wipe the form, which invites a second entry.
6. Mediums and lows with no owner decision needed: GAP-313 to GAP-324 (read each row; some need a decision), GAP-338, GAP-342, GAP-345, GAP-347.
7. From the 24 December handoff, still not started: the practical-usage entry-correction fixes, and a real-device check of the desktop layout in Safari, Firefox and on a tablet with real sign-in on QA.
8. A dependency update (`npm audit fix`, without `--force`) was proposed at the start of the session and never approved.

### Noted in reviews, not yet in the tracker

File these in one docs pull request once the stack has merged; each needs a quick check that it still holds.

- On a cancelled rental (GAP-278): the all-transactions CSV shows a line "Rent, In, 0.00"; the deposit's "taken" entry is dated the rental's first day, not the day it was received; the refusal's advice "or end the daily lease first" appears when that daily lease has already ended; a handover reading entered with a future date counts as the latest reading.
- `data-model.md` near line 502 said a same-day rental start is refused, while W-46 gives the handover day to the incoming rental. #232 changed that document; confirm the sentence is now right.
- GAP-298 looked partly covered by later work; re-read its row against `develop`.
- A wording correction to decision M-56 was noted and not applied; the detail did not survive into this note, so re-read M-56 against the screen it describes.

---

## 6. How the session operated

Keep these; each exists because its absence cost something.

### Roles

- **The main session coordinates and does not write product code.** It briefs builders and reviewers, reconciles documents, edits `TRACKER.md`, merges branches, pushes, opens pull requests, and merges on green. The owner asked for subagents on Opus for building and reviewing, as many in parallel as the work allows.
- **A builder** works in its own checkout on its own branch, commits locally, and does not push, open a pull request, or edit `TRACKER.md`. Its brief names the files it owns, the document versions and migration number reserved for it, and what it must not touch.
- **A reviewer** is a different agent that did not write the change. It reviews only the builder's commits, runs the change, breaks the code on purpose to see which tests notice, and reports "CLEAR" or "MUST-FIX" first. It commits nothing.
- A must-fix goes back to the same builder. A fix round gets a short re-check of only that diff by the same reviewer.
- Findings that are older than the change, or narrow, are filed as tracker rows instead of holding the pull request.

### Merging

- Never push to `develop` or `main`. Merge commits only; force-push is denied.
- Merge when `checks / gate`, `checks / browser`, `verify` and SonarCloud all pass **and** the review is clear. `claude-review` always fails.
- If an update to an already-verified branch brings no `api/` or `packages/` change, gate, browser and SonarCloud are enough; say so when you do it.
- `verify` runs the integration suite on real Postgres and takes from 6 to 60 minutes depending on where the runner lands; its limit is 75 minutes. A timeout with no failed test is a re-run, not a code change.
- Merging to `develop` deploys QA automatically. Confirm the `deploy-qa` run after each merge.
- After any merge of one branch into another, type-check before pushing. The owner authorised merging each pull request when green.

### Database rule — strict

No agent reads, greps, copies or sources an env file (`.dev.vars`, `.env*`), uses a database address, runs the migrate script, or runs the integration suite against a server. A cloud session has none of these files, which is the intended state. Use the in-memory harness on this branch:

```bash
git worktree add ../fs-handoff origin/docs/session-handoff-2026-12-30
(cd ../fs-handoff/handoff/pglite && npm install)
../fs-handoff/handoff/pglite/run.sh        # from the checkout under test
../fs-handoff/handoff/pglite/golden.sh     # must end 39/39
```

`handoff/pglite/README.md` has the detail. One test always fails there (`gap-billing-period-seq-concurrency`), and anything involving two writers at once proves nothing on it; CI's `verify` is the authority.

### Commands and traps

- Node 22 (`.nvmrc`). `npm run check` is the whole gate.
- **`npm run lint:scoped`, never `npm run lint`**, which runs out of memory.
- **Do not run `gitnexus analyze`**; it rewrites `CLAUDE.md`. The GitNexus tools were not available to subagents in this session, so they traced callers with grep and said so.
- Vitest with `--maxWorkers=3`. API unit tests: `cd api && npx vitest run src`.
- The golden figures 134,000, 15,000 and 7,500 must not move.
- Commit messages end with the `Co-Authored-By` line the session is given; pull request bodies end with the Claude Code line.
- In a secondary git worktree on the Mac, `@fleetsettle/shared` resolved to the main checkout's older copy and gave false type errors until a temporary link was made. A fresh clone with `npm ci` does not have this problem.

### Unknown for a cloud session

- Whether it can **merge** pull requests, or only push branches and open them. That depends on what the Claude GitHub app is allowed on this repository. If it cannot merge, prepare each pull request to the point of "green and clear" and tell the owner, whose local `gh` login can merge.
- Whether cloud agents draw on the same usage allowance. The local session was stopped by the limit about every two hours with five to seven agents running.
