# Data Model

**Status:** v1.1.47 — **§13.3: a rental asks for a daily lease's days where the calendar has none of its rows (GAP-396), 1 Jan 2027.** `findBookingOnDates` reads live rows that are not holds. Placing a hold voids the daily lease's rows for its days and the nightly job does not write them again while it stands, so a late close, an extension and a start each saw nothing there. Nor did they see a day that ran for the driver before when the next driver's pattern misses it. All three now call `findFirstDayTaken` (`domain/first-day-taken.ts`). No migration. **Declined: keeping the daily lease's row beside the hold** — the calendar would then show the day as the daily lease's and not as held, and every writer of a hold would change. **Declined: the pattern in SQL, inside the query** — `isPatternDay` is the one place that knows it.

**v1.1.46** — **§9.1, §15: a claim is live only while its recovery is (GAP-393), 1 Jan 2027.** `insurance_claim` has no void columns, and every read of it took every row, so a claim whose recovery had been voided was shown, settled and added to the income of the one that replaced it. §9.1 now says which claim is live and which lock keeps a settlement and a void apart; §15's earned query leaves the others out. No migration. A claim settled twice is now counted once. ⚑ **Money that sits only on a voided claim is no longer counted, so a figure of a closed month can move at release.** This is the change's one exception to a closed month standing as it is (FL INV-10, F-8.1); no row is written. Three kinds of old row do it: *both claims settled* — 80,000 becomes the right 40,000; *a claim voided, never replaced, then settled* — 60,000 received in June, and June closed, takes June, the year, utilisation and the export from 60,000 to 0, and a partner's all-time balance down by his share, below zero if it was paid out; *a claim replaced, with only the voided one settled* — for 40,000 the reports go to 0 while the incident still says 40,000. The repair is to settle the live claim, or to submit and settle a new one, with the date the money came; for a closed month that rests on GAP-259, which is open. The app has no way to make such rows; the owner has a read-only query to look for them before release. **Declined: a column joining the claim to its recovery, or void columns on the claim** — rows already stored would have to be filled in from the same order of ids the query reads, and with void columns the migration could fail on them, because `assert_period_open()` refuses to void a claim of a closed month.

**v1.1.45** — **§4.1: who has a day is read from all of its rows (GAP-390), 1 Jan 2027.** The index allows one live row that is not a hold, and any number of holds beside it. The confirm took the first row of the day and the card plan kept the last, with nothing ordering them, so a hold could hide a booked trip. Both now ask `domain/day-holder.ts`. No migration. **Declined: ordering the rows in the query instead** — each reader would still have to know which end to take, and one that took the other is how this began. **Declined: a constraint refusing a recorded day on a trip's day** ⚑ — a trip may be booked over a day already recorded (FL F-4.1), so the two rows together are not always wrong.

**v1.1.44** — **§4.1: a confirm locks the daily lease first, and a move and a daily lease being started share a lock (GAP-316), 31 Dec 2026.** A confirm took the day and read the lease without locking it, so on a day with neither a reservation nor a card nothing made it and a move, an end or a driver change wait for each other. And a daily lease being started shared no lock with a move of its vehicle. §4.1 has the new order. A single confirm now reads the amount it records after that lock too, where it had read it before its transaction and could write the one just replaced. ⚑ **The rows a move and a start share are the vehicle's arrangements, not the `vehicle` row GAP-316 suggested**; the reason is under "Declined". No migration. **Declined: `FOR NO KEY UPDATE` for the confirm** — cancelling a trip holds the day when it asks for the lease, and the two would deadlock. **Declined: the `vehicle` row for the second pair** ⚑ — every daily-lease write holds a lease or a day when an insert's archive guard asks for that row, so a move holding it first could deadlock with each of them. **Declined: refusing a daily lease on a vehicle not on arrangement B by a trigger** — a move also ends the lease, in an order a trigger would have to know.

**v1.1.43** — **§8, §10.4, §13: an advance and its trip belong to one business, and a voided advance does not hold a trip open (GAP-353, migration `0051`, 30 Dec 2026).** `advance.trip_id` was checked against `trip(id)` alone, so one business's advance could name another's trip and stop its owner closing it. A composite key now ties the two, and `assert_advances_settled()` counts only live advances of the trip's own business. It used to count voided ones too, and a voided advance cannot be settled, so that trip could never be closed. ⚑ The key is `NOT VALID` (§10.4). **Declined: validating it here** — one bad row already stored would fail the migration. **Declined: repairing or voiding such rows** — which business's money it is, and whether it was settled by the wrong one, is for a person to look at. **Declined: dropping `0001`'s single-column key** — it is the one known to hold for the older rows. Versions 1.1.39 to 1.1.42 belong to changes made alongside this one.

**v1.1.42** — **§6: what closing a rental leaves of the billing periods after it (GAP-310, 30 Dec 2026).** The rows stay as they were raised, and the rent obligation of each is reduced by an `agreed_discount` to what was waived or lost on it. Payments on it are taken off it first and are left as credit. **§10.2: a payment behind a live `write_off_recovery` is not credit (INV-15).** No migration. **Declined: deleting the periods, or a column that marks them** — `lease.end_date` before `period_start` already says it, once the lease is `closing` or `closed`. **Declined: setting `allowance_km` to 0** — a combined reading would still be split over a period nobody had; the reader leaves the period out instead.

**v1.1.41** — **§6: what keeps a month from being billed early, and the lock it takes (GAP-350), 30 Dec 2026.** `UNIQUE (lease_id, seq)` stops one period being written twice and not the next one being written too soon. No migration. **Declined: a constraint or trigger for it** — the rule turns on the business's today, which the database is never asked for (§13.2 takes a date from the application for the same reason). Versions 1.1.39 and 1.1.40 belong to changes made alongside this one.

**v1.1.40** — **§4.1, §13.3: a rental that is given more days takes them on the calendar, and is refused over a booking (GAP-346, GAP-320, 30 Dec 2026).** `0047` compares rentals only with rentals, so a late closing date or an extension could run over a booked trip. `takeAddedLeaseDays` (`domain/lease-days.ts`) looks with the lookup a starting rental uses, in the same transaction and after the `lease` row is updated, then writes the added rows. A late close wrote none before, and the nightly job reads only `active` rentals, so its days looked free for good. Also corrected: a closed rental of one day keeps only the calendar row for that day against a trip; any other row it still has is freed (GAP-348). No migration. **Declined: a trigger on `lease` that reads the calendar** — the calendar holds a rental's days only from the open month to the horizon, and a refusal has to name the trip and a date that would be accepted. **Declined: writing the days at close-out** — between the two steps the days would look free. Versions 1.1.38 and 1.1.39 belong to changes made alongside this one.

**v1.1.39** — **§10.2: every money entry a person saves by hand is recorded once, however many times it is sent (GAP-279, GAP-288, migration `0049`, 30 Dec 2026).** `0043`'s `request_key` goes on the thirteen other tables those entries are saved in, each under the same partial unique index. Five tables also gain `request_details`, for what a request said that its row does not keep, and `deposit_movement` gains `applied_with_id`, joining the movements of one apply. ⚑ The server now reads the key **before** it writes as well as after a refusal. `0043` relied on the index alone, and the index is looked at last: a first save that used up the advance, the deposit or the loan made its own repeat be refused for the limit, and a month closed or a party archived since refused it too. No new table, so §13's array is unchanged. No golden fixture moves. **Declined: a table of keys, again** — a repeat is answered from the record, and a second table would need every one of these tables' ids. **Declined: a key on a deposit put on hold, on closing a rental, a loan or a month, and on confirming a day** — each is refused the second time by the state it leaves, and records no money twice. **Declined: `business_id` on `vehicle_loan`** — §4.4 leaves it out on purpose, and the vehicle stands in for it. **Declined: comparing the note on a late charge** — it is accepted and stored nowhere, so there is nothing to compare it with. **Declined: one fingerprint of the whole request in place of comparing details** — it could not say an ignored detail is ignored, and it would turn away a repeat from a newer copy of the app that sends one detail more. Versions 1.1.36 to 1.1.38 belong to changes made alongside this one.

**v1.1.38** — **§4.1, §7: a driver change does not copy a skip of a day the vehicle ran (GAP-341), and what Home's list asks (GAP-340), 30 Dec 2026.** No migration. **Declined: a constraint that refuses a skip on such a day** — it would have to look across daily leases, so it could only be a trigger, and the lock on the lease already leaves no race to close (§7). Version 1.1.37 belongs to a change made alongside this one.

**v1.1.37** — **§4.1, §13.3: a trip reads `lease_claimed_days` too (GAP-334, 30 Dec 2026).** `findLeaseOverlappingRange` left closed rentals out, so a trip could be booked over days whose rent stands. It now asks the function §13.3 defines, and frees a closed rental's row for its last day, unless that is its only day. No migration. **Declined: giving a one-day rental its day inside `lease_claimed_days`** — another rental may start on that day (GAP-278), and the trigger reads the same function. **Declined: a second function or a trigger on `trip` for this** — a rule written twice drifts, and a trip still has the application's check at any distance (§13.3). **Declined: dropping the row for a rental's last day when it is closed out** — the calendar would show the day free while the rental was charged for it and nothing had followed. §13.3 also said confirming a hold beyond the horizon over a running rental is refused by nothing; GAP-309 had already changed that.

**v1.1.36** — **§7: a copied skip names its original (GAP-337, migration `0048`, 30 Dec 2026).** `lease_day_exception.copied_from_id`, nullable and unique, set by a driver change. An undo follows it and nothing else; matching by vehicle and date also voided a separate skip on a later lease. This reverses v1.1.35's "a column linking the copy to its original — nothing reads it": the undo does. §4.1 gains the undo's lock order. **Declined: a backfill** — nothing stored tells an earlier copy from a separate skip, so those rows stay unlinked and are undone one at a time. **Declined: naming the column `replaces_id`** — a copy replaces nothing; both rows stand (D-16). **Declined: one recursive query for the whole chain** — each lease has to be locked before the next copy is looked for. Version 1.1.34 belongs to a change made alongside this one.

**v1.1.35** — **§7: a driver change copies the live skips to the lease it opens (GAP-312, 30 Dec 2026).** `lease_day_exception` hangs from the daily lease, and F-4.7 opens a new one, so the skips were lost. §7 says what is copied, and what serialises it. No migration. **Declined: keying the table by vehicle and date** — a skip belongs to an agreement, and one made for a lease since ended would then stop a card on a later, unrelated one. **Declined: a column linking the copy to its original** — nothing reads it: a day has one lease, so vehicle and date already find the copy. Version 1.1.34 belongs to a change made alongside this one.

**v1.1.34** — **§4.1, §13.3, §14: two rentals never have the same day, and a rental reserves its days when it starts (GAP-278, migration `0047`, 30 Dec 2026).** §1.1, §4 and §14 said INV-29 falls out of the calendar's one-booking-a-day index. It did not: a rental wrote nothing to the calendar when it started, and the nightly job skipped a day already taken, so two rentals for the same dates were both accepted. A trigger on `lease` now refuses the second (`FS004`), and `startLease` writes the rental's own rows in its transaction. **Declined: an exclusion constraint like `daily_lease`'s** — it is checked against rows already there, so one existing overlap would fail the migration; narrowed to new rows, it would let a new rental overlap an old one. **Declined: a check in the application** — two requests at once would both pass it. **Declined: a `cancelled` status or column for a rental that never started** — its dates already say it, and every reader of `status` would have to learn it. **Declined: rewriting the earlier rental's `end_date` on a same-day handover** — it is what somebody typed and its last charge is worked out from it. Versions 1.1.32 and 1.1.33 belong to changes made alongside this one.

**v1.1.33** — **§4.1: `effective_to IS NULL` is not "running" (GAP-292, GAP-293, 30 Dec 2026).** Four reads of `daily_lease` used it that way and missed a lease with an agreed last day. §4.1 states the two predicates. No migration. **Declined: a status column on `daily_lease`** — it would have to change at midnight, by a job, and the dates already say it. Version 1.1.32 belongs to a change made alongside this one.

**v1.1.31** — **§4.1, §7: a reservation is not a card, and one live card a day (GAP-276, GAP-277, GAP-281, GAP-282, migration `0045`, 30 Dec 2026).** `generate-day-cards` was specified as working on "each pattern day with no live allocation row". The lease's own rows, written up to 90 days ahead, met that test, so no card was made for any month after the first. §4.1 now treats the two rows as two questions, says who may make a card and how it is kept from racing a booking, and §15's checklist query is paired with the days that have no card. §7: `day_record`'s one-card-a-day index now covers live cards only (`0045`), so a day whose skip was undone gets a fresh card beside the voided one. ⚑ A `did_not_run` card under one lease does not block the vehicle's day under the next (§4.1, §15). ⚑ Voiding the unrecorded cards of a closed month stays refused by `assert_period_open()`, and is now answered as `PERIOD_CLOSED` (§7). No golden fixture moves. **Declined: un-voiding the card** — the audit trail would lose that it was voided. **Declined: telling the skip's card by the wording of `voided_reason`** — rewording a message would change which days can be recorded. **Declined: reserving a rental's past days** — the calendar would then say a job had run that never did; the rental's own dates are read instead. **Declined: replaying the pattern in SQL** — a second implementation of the pattern would drift from the first.

**v1.1.30** — **§4: `vehicle.archived_on` and the archived-vehicle guard (GAP-264, migration `0044`, 29 Dec 2026).** The vehicle keeps the business date it was archived, and `assert_vehicle_not_archived()` refuses new work on it and late entries dated after that day (INV-53, §13, §14). It is `0031`'s archived-party guard applied to vehicles. **Declined: a `CHECK` tying `archived_on` to `lifecycle`** — production migrations are applied before the Worker that writes the column, and in that gap every archive would fail; a missing day reads as "no late entries" instead. **Declined: deriving the guarded tables from the catalogue, as `0031` does** — `obligation`, `write_off` and `odometer_reading` carry a `vehicle_id` and must stay open, so the list is written down and pinned by name in a test. **Declined: a check in the handlers as well** — two copies of one rule diverge. No fixture figure moves.

**v1.1.29** — **One entry is recorded once, however many times it is sent (GAP-274, migration `0043`, 29 Dec 2026).** `payment`, `expense` and `banking_event` gain a nullable `request_key`, unique within the business (§10.2). A second request with the same key is answered with the first one's record; the same key with different details is refused, `REQUEST_KEY_REUSED`. No new table, so §13's array is unchanged; the period trigger runs before the index is checked. No golden fixture moves. **Declined: matching on party, amount and date** — two equal payments on one day are ordinary. **Declined: requiring the key** — a phone still running an older copy of the app sends none, and refusing it would stop it recording money. **Declined: a separate table of keys** — it would record that a request was seen, not that its money was written.

**v1.1.28** — **§15 says when a vehicle was in the fleet: from its first recorded entry (GAP-251, owner's decision, 26 Dec 2026).** UC-70 and UC-73 listed every vehicle for every period, so one added later read Rs 0 for months before it was there. They now leave a vehicle out of a period that ends before its first entry, and mark one with no entries as having no figures. §15 gives the query and says, table by table, what counts as an entry. No schema change, no migration; no total and no golden fixture moves. **Declined: an "in fleet from" date on `vehicle`** — a field to fill in, wrong whenever it is left empty. **Declined: `vehicle.created_at`** — it says when the row was typed.

**v1.1.27** — **§15's late-fact lines now add up to what the totals took (GAP-250, 25 Dec 2026).** The query listed four of the sources the UC-70 sums read, and a waived charge at its full amount while the sum took it net. It now reads every source that can be late — customer contributions and write-offs join — and a waived charge is two rows, the charge and the waiver as a minus. The insurer settlement is not listed: it is counted by `received_period_id` and `insurance_claim` has no late flag. One recorded after its month closed changes that closed month's figure, a defect filed as GAP-259. No schema change; golden fixtures unmoved.

**v1.1.26** — **`business_settings` joins the audit trail, 25 Dec 2026 (GAP-242, migration `0042`).** D-23 is done: a purpose-built `write_business_settings_audit()`, keyed on `business_id`, records who changed a setting, from what and to what (§3, §12). §13's trigger count is re-measured at 61. D-23's optional day-range `CHECK`s are declined, with the reason in §17. No money table changes; golden fixtures unmoved.

**v1.1.25** — **`business_settings` gets a writer, and §3 catches up to it (GAP-240, 24 Dec 2026).** `user-flows.md` F-1.13 lets an owner change four columns this table has always held — `auto_waive_threshold_minor`, `deposit_hold_days`, `paperwork_warn_days`, `hold_expiry_days`. §3's DDL never showed `hold_expiry_days` (migration `0020`) — added as the `ALTER` it was. **D-23 added: the table is not audited, and cannot be by the existing trigger as written** — `write_audit_log()` reads `NEW.id`, and this table's key is `business_id`. No migration in this change; D-23 states what the next one (`0042`) must do. §16 gains F-1.13.

**v1.1.24** — **§4.4's "derived, never stored" corrected for the vehicle-loan split** (GAP-238 fourth review, 24 Dec 2026). It listed "the finance/principal split of any given payment" as derivable from the loan's four numbers and the sum of its live payments. Since `user-flows.md` v1.1.30 splits on the running total, that is true of principal outstanding but not of one payment's split, which depends on the running total when that payment was recorded. No schema change.

**v1.1.23** — **GAP-239's review absorbed, 23 Dec 2026.** §12: creating a driver or customer, and unlinking a driver, now record their actor — the "who created it" claim was not true until they ran in a transaction. §1.6: money input is bounded at `MAX_MONEY_MINOR`; overflow and unstorable text map to 400. §4: registrations compare ignoring case, spaces, hyphens and en/em dashes in the application, and one that is nothing but those is refused; the normalised unique index is §17's new D-22, unwritten. §13: the trigger count is re-measured at 60 — it read 45 and had drifted by twelve before `0041` added three. No money table changes; golden fixtures untouched.

**v1.1.22** — **`driver`, `customer` and `vehicle` join the audit trail, 23 Dec 2026 (GAP-239, migration `0041`).** `user-flows.md` v1.1.26's F-1.12 makes them editable after creation, and §12's hand-attachment note came due: the three get `write_audit_log()` by hand, as `business_member` did, and stay outside `assert_period_open()`'s array — master data, not money. `0041` was the number §11.1 had pencilled in for P14's messaging migration; that one takes the next free number. Golden fixtures unmoved — no money table is touched.

**v1.1.21** — **§11.1 specifies what P14 adds to the messaging schema, 13 Sept 2026 — for migration `0041`, not yet written.** `0001` shipped §11's four tables with no code behind them. Sizing the build against `use-cases.md` W-71–W-73 and `user-flows.md` INV-46–INV-50 found what they cannot hold: one mutable status cannot record a retried send, so attempts get their own table with an immutable snapshot (D-18); a delivery report can arrive before its send is recorded, so reports get an inbox; `message_event`'s `CHECK` cannot name the new transitions (D-19); and **`messaging_config`'s `UNIQUE` has never bound at business scope** — `scope_id` is NULL there and Postgres treats NULLs as distinct (D-20). **INV-11 is restated**: `one_message_per_trigger` guarantees a row, not a delivery. §17 gains D-18 to D-21, and **D-21 is decided by the owner: each business sends from its own WhatsApp account (W-74)** — `business_whatsapp_account` holds the connection, and webhook events route by the receiving number (INV-51). No money table changes; the golden fixtures are untouched.

**v1.1.20** — **D-5 closed and GAP-187's residual gap closed, 12 Sept 2026.** Migration `0040` adds `driver.settlement_weekday`, paired with `settlement_rhythm` by a `CHECK`; `confirmDay`'s `daily_amount` obligation now derives `effective_due_on` for real, and `SETTLEMENT_RHYTHM_UNSUPPORTED` retires with it — §17's D-5 row and §10.6's `opening_balance_entry` note both carry the full account. Golden fixtures unmoved — neither closure touches a table any of G-1/G-2/G-3 reads.

**v1.1.19** — **§15's UC-70 earned/costs queries move to net basis (M-1, after D1).** `earned_minor` now subtracts `waived_minor` and gains `customer_contribution`/the insurer settlement; `costs_minor` gains `write_off`. Both were already in UC-99's own export before this fix and neither reached the report — the exact drift D1 exists to close. UC-70's earned query is written out in full for the first time; it was never given its own SQL block, an omission rather than a design choice. Golden G-1 (`134,000`) reproduces unmoved — it carries neither a waiver nor an incident. Decided 31 Aug 2026.

**v1.1.18** — **§10.1's `obligation` gains `written_off_minor` (GAP-203/H-1/D2, migration `0036`), and every read that computes "what remains outstanding" now subtracts it the same way it already subtracts `waived_minor`.** A partial write-off ("he'll never pay the last bit," UC-90) used to discard its own remainder with no row recording it, since `recordWriteOff` flipped `status` to `written_off` unconditionally regardless of the amount given. `written_off_minor` mirrors `waived_minor` exactly — a running total, not a delta — and `computeObligationStatus` takes it as a fourth, default-0 argument so no pre-existing caller's behaviour changed. §15's UC-74/UC-78/UC-56 queries, `queries/obligation.ts`'s outstanding reads, `domain/party-archive.ts`'s open-money check and `domain/lease-closure.ts`'s unpaid summary all gain the term. Decided 30 Aug 2026.

**v1.1.17** — **§15's UC-75 `held_minor` query gains a `payment_id` provenance column on `incident_recovery` (GAP-202/H-4, migration `0035`) — and, folded into this entry rather than its own, the two terms GAP-201 (30 Aug 2026, PR #156) added to that same query's SQL block, which shipped without the version bump this document's own convention requires.** `payment_id` names the specific payment `recordRecoveryReceived` itself minted for a receipt, mirroring `write_off_recovery.payment_id`; nullable, since an insurer-sourced recovery and a credit-forward-settled one both mint none. Decided 30 Aug 2026.

**v1.1.16** — **§4.4's `loan_payment` DDL brought back into line with migrations `0032`/`0033` (GAP-190), found validating an external evaluation against current code.** Three drifts closed: the doc's `amount_minor` CHECK still read `> 0`, two migrations behind — `0032` had already widened it to admit a zero settlement, and `0033` (new) tightens it again to block a *negative* one, which the widened form let through unintentionally. `expense_id`/`partner_payout_id` — the link a void cascades through — were in `0032` from the start but never made it into this document's DDL. And `replaces_id` had no partial unique index; `0033` gives it the one `0025` gave every other W-50 table seven migrations earlier, `loan_payment` not existing yet to receive it at the time. Decided 26 Aug 2026.

**v1.1.15** — **GAP-188: UC-70's own late-fact query, alongside its two sum queries.** `belongs_to_period_id IS NOT NULL` is the whole predicate — the same four sources §15's `costs_minor` query already unions, one extra column, one extra filter. Decided 26 Aug 2026.

**v1.1.14** — **four DDL blocks brought back into line with the migrations that had already moved past them (GAP-182).** `insurance_claim` and `incident_recovery` gain `business_id` (migration `0004`), `expense` gains `voided_by` (migration `0007`, whose own header already recorded that this document's DDL wrote only two of the void trio), and `offset_allocation` gains the void trio (migration `0024`). `business_creation_request.status` **loses** the `DEFAULT 'pending'` it never had in the database — migration `0030` states the omission is deliberate, so the doc was the wrong one of the three. All five verified against the live schema via `information_schema`, not against the migration files alone. **The matching code half shipped with it**: `api/src/db/schema.ts` declared `.default("pending")` on that same column, inert only while every writer hard-codes the value and a runtime failure on a `NOT NULL` column the first time one did not. Decided 24 Aug 2026.

**v1.1.13** — **§4.4 added: `vehicle_loan`, `loan_payment`, `vehicle.purchase_cost_minor`, and the two CHECK migrations that come with them** (`expense.category` gains `'finance'`, `partner_payout.kind` gains `'loan_on_behalf'`). Schema for `use-cases.md` v1.2.15's **UC-106 to UC-109** and `user-flows.md` v1.1.17's **F-12**/**INV-43 to INV-45**. `amortisation_method` carries one permitted value so W-68's flat-only assumption is visible in the schema rather than buried in a formula. **§4.4 states both hand-maintained trigger lists explicitly** — `assert_period_open()`'s array and `write_audit_log()`'s attachment, each of which ran once and does not re-run — **and records that `check:drift` already catches both omissions in three workflows**, so neither needs a bespoke test. Decided 23 Aug 2026.

**v1.1.12** — **§15's own lost-days denominator claim was wrong, and the code faithfully implemented the wrong claim.** *"The denominator is `ran + lost` and cannot be inflated by either exclusion"* enumerated two of `day_record.state`'s six values (`not_scheduled`, excluded by construction; `paused_for_trip`, excluded by the `WHERE` clause) and asserted completeness without checking the other three — `open` (a still-unconfirmed day) survives the same `WHERE` clause and was silently counted into `lease_eligible` too, for as long as the requested window contains one. Found by the 19 August 2026 backend review (REV-2026-08-19-03), filed as GAP-147: both `lease_eligible` computations in §15 now filter to exactly `did_not_run`/`ran_%`, and both queries drop a bucket that is entirely still-open (`HAVING … > 0`) rather than showing a bare `lease_eligible = 0` — a number, not the "not available" W-56 asks for.
**v1.1.11** — **§13/§14's INV-18 account corrected to match what was actually built.** `lease.closure_summary_shown_at` was documented as a stored-flag gate ("set when the summary renders, and the deposit-settlement handler refuses while it is null") — grepped every write to `lease` (api/src) while fixing GAP-141/F-4 (19 Aug 2026 live QA pass) and found the column is never written by any code path. The real, deliberate mechanism was already recorded in `lease-closure.ts`'s own comment: call ordering (the closure-summary endpoint existing and being called before deposit settlement), not a stored flag. §13's paragraph and §14's INV-18 row now say so, flagged, with the practical consequence stated plainly: nothing server-side stops a direct API call from settling a deposit that skipped its own closure summary. Column kept, not dropped — a future session may still want the stronger version this document originally specified. Same pass separately found and fixed (application code, not this document): `lease.final_period_treatment`/`closed_at` were also never written despite being asked for/computable at exactly the steps that already exist — see the build log, not here, since neither is a schema or invariant change.
**v1.1.10** — **a platform tier above `business`, and `business_member` no longer capped at one row per user.** §3's own comment calling multi-business membership undescribed anywhere (`one_active_business_per_user`'s header) is corrected — it is now described, in `use-cases.md` Group L and `user-flows.md` §2.4/F-0.3/F-0.4/F-11. That index is **dropped**; `business_member_active_pair` alone now enforces "not the same business twice." New: `app_user.business_allowance`, `platform_admin`, `business_creation_request`, `platform_audit_log`; `driver.linked_user_id` becomes business-scoped. New triggers `platform_admin_audit` and `assert_platform_has_admin()`, mirroring `business_member_audit`/`assert_business_has_owner()` one level up. **§13.1's trigger count was found stale while adding these** — it read "expect 18" against a live schema carrying 43 (measured against QA 18 Aug 2026, not assumed); corrected to the measured figure, now 45 with the two added here. Mechanises `use-cases.md` W-63 to W-67/UC-102 to UC-105 and `user-flows.md` INV-38 to INV-42. Decided 17-18 Aug 2026.
**v1.1.9** — **D-5 guarded.** The unbuilt `effective_due_on` derivation is now unreachable rather than merely known: `confirmDay` refuses a non-`'daily'` driver (`SETTLEMENT_RHYTHM_UNSUPPORTED`, 409) instead of writing a due date it cannot derive, so FL F-4.5's "a weekly settler is not in arrears on Thursday" can no longer be violated silently — it fails loudly instead. Deliberately **not** a `CHECK` pinning `settlement_rhythm` to `'daily'`: UC-31/UC-37/F-4.5 describe weekly settlement as a real arrangement, and constraining it away would put the schema in contradiction with the product. GAP-135 stays open as the feature it always was. Decided 17 Aug 2026.
**v1.1.8** — **D-5** resolved: "worth confirming" is now confirmed negative. `confirmDay.ts` (the driver-side obligation write path) sets `effective_due_on` unconditionally to the business date and never reads `driver.settlement_rhythm`; the column itself is written by no endpoint and read nowhere in the codebase. Filed as **GAP-135**, found investigating an unrelated PR review comment on the customer-side ageing chip
**Date:** 1 January 2027
**Derived from:** `use-cases.md` v1.2.8 · `user-flows.md` v1.1.9
**Platform:** Neon Postgres — see `tech-stack.md` §7 for the four constraints that shaped this

**Validation:** §9 checks every one of the 62 flows and 31 invariants against these tables. That section is the point of the document; the DDL is what it validates.

---

## 1. Design decisions taken here

Six choices that a reader should disagree with now rather than discover later.

### 1.1 Postgres enforces the invariants, not the Worker

Workers hold nothing between requests, so every rule guarded in application memory is guarded in exactly one code path and forgotten in the next. So the sharpest rules become schema:

| Rule | Enforced by |
|---|---|
| INV-1 one arrangement per vehicle-day | **Primary key** on `vehicle_day_allocation (vehicle_id, business_date)` |
| INV-11 one message per trigger | **Unique index** on `(business_id, trigger, subject, stage)` — one *row*; one automatic attempt is INV-46's partial unique index (§11.1) |
| INV-16 shares total 100%, effective-dated | **Exclusion constraint** + deferred sum trigger |
| INV-13 message log append-only | **Revoked UPDATE/DELETE grants** + trigger |
| INV-10 closed period immutable | **Trigger** on every money table |
| INV-29 one rental per vehicle-day | **Trigger** on `lease`, under the vehicle's row lock (§13.3) |

### 1.2 One `obligation` table, not six receivable tables

Rent, mileage excess, a daily lease amount, a driver's trip fee and a post-closure fine are all "someone owes someone an amount by a date". They differ in *origin*, not in *behaviour* — all of them age, get part-paid, get waived, get written off, and appear in UC-74.

So there is one `obligation` table with a polymorphic `source`, and `direction` distinguishes what we are owed from what we owe. **W-2 falls out for free:** a driver simply has rows in both directions, and nothing nets them without an `offset` row.

### 1.3 `day_record` stores `earned`; settlement lives on its obligation

INV-2 requires earned and received to be separate facts, never derived from one another. Two ways to do that:

- store both on `day_record` **and** create an obligation → two places hold "what he paid", and they drift
- store `earned_minor` on `day_record`, and let `obligation.settled_minor` be the received side

**The second.** They remain separate facts — `earned` is written when the day is confirmed, `settled` only ever by allocating a payment — and there is exactly one authority for each. A cheap day (`earned` reduced) and an unpaid day (`settled` short) stay fully distinguishable, which is all INV-2 asks.

*Flagged because it differs from the flows document*, which writes `DayRecord(earned, received, state)`. Same two facts, one of them stored one table over.

### 1.4 The allocation calendar is materialised

`vehicle_day_allocation` holds one row per vehicle per occupied day. Three vehicles is roughly 1,100 rows a year — nothing — and it buys two things that are otherwise hard: INV-1 becomes a primary key, and UC-95's calendar becomes a single indexed range scan.

A `hold` trip (ST-5) writes rows with `is_hold = true`, which the partial unique index ignores. That is precisely why a tentative enquiry does not suppress a week of expected income.

### 1.5 Effective-dated, never overwritten

Rates, ownership shares, arrangements and lease terms are all `(effective_from, effective_to)` rows with a GiST exclusion constraint preventing overlap. Recomputing any past month must give the answer it gave at the time (§10 of the flows document), and that is only true if nothing is edited in place.

### 1.6 Money is `bigint` minor units, direction is explicit

No `numeric`, no `float`, no negative amounts standing in for a refund. Every amount is `>= 0` with a `direction` or `movement_type` saying which way it goes. A negative number that means "the other way" is readable exactly once.

**The bound on input, 23 Dec 2026 (GAP-239 review).** `bigint` holds ±9.2 × 10^18, and the wire schema used to accept anything that parsed — so `"99999999999999999999"` reached Postgres and overflowed into a 500. Every money value arriving in a request is now bounded at **±999,999,999,999,999 minor units** (`MAX_MONEY_MINOR` in `packages/shared`, Rs 9,999,999,999,999.99): far above any real figure, low enough that a sum of bounded values cannot overflow the column either, and inside `Number.MAX_SAFE_INTEGER`, so an amount `to_jsonb` writes into `audit_log` as a JSON number reads back exact (§12). Values computed by the server are not input and are not bounded by it. A residual overflow (SQLSTATE `22003`) and text Postgres cannot store — a NUL (`22P05`/`22021`) — map to a 400 **on a request that sends input** (anything but `GET`/`HEAD`). On a read the same codes stay a 500, logged with their stack: nothing was sent, so an overflow there is a server-computed figure going wrong, and reporting it as the user's "too large to save" would hide a real bug (second review, 23 Dec 2026).

---

## 2. Conventions

| | |
|---|---|
| Primary keys | `uuid`, UUIDv7 generated in the app (time-ordered, index-friendly) |
| Money | `bigint`, suffix `_minor`, `CHECK (>= 0)` |
| Business dates | `date` — never `timestamptz`. A date that round-trips through a timezone shifts |
| Event times | `timestamptz`, always UTC |
| Tenancy | `business_id uuid NOT NULL` on every business-scoped table |
| Soft delete | None. Records are voided with a reason (W-50), never hidden |
| Enums | `text` + `CHECK`, not PG enums — adding a value to a PG enum is a migration lock |
| Naming | singular table names, `snake_case` |

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- required by the exclusion constraints below
```

### 2.1 Glossary — flow-document names to tables

`user-flows.md` names entities in the language of the flow; the schema names them in the language of storage. Neither is wrong, but reading both without a map is confusing.

| Flow document says | Schema | Note |
|---|---|---|
| `Receipt` | `payment` | One table, both directions (`direction`) |
| `DayAllocation[]` | `payment_allocation` | Generic; the day-ness comes from `obligation.source_type = 'day_record'` |
| `DriverArrears` | `obligation` where `direction='owed_to_us'` | **No arrears table.** Arrears are outstanding obligations |
| `HeldCash(+)` | derived (§15) | **No stored balance.** Computed from payments minus banking minus advances |
| `MileageTerms` | columns on `lease` | Inline, and deliberately copied rather than referenced (§1.5) |
| `PaymentSchedule` | `billing_period` | The generated schedule |
| `ConditionPhotoSet` | `attachment` with `kind IN ('condition_handover','condition_return')` | Grouped by `subject_type` + `subject_id`; the *pair* is a convention, not a table |
| `UserBusinessRole` | `business_member` | |
| `TripDriver(fee)` | `trip.driver_id`, `trip.driver_fee_minor` | Inline. W-47 (one driver per trip) is what makes a junction table unnecessary |
| `OpeningBalanceBatch` | `opening_balance_batch` | |

Four of these are the same idea under two names; the other six are places where the flow implies an entity that turned out not to need a table. **None is a structural gap** — every fact is representable.

---

## 3. Identity, tenancy and periods

```sql
CREATE TABLE business (
  id              uuid PRIMARY KEY,
  name            text NOT NULL,
  currency_code   char(3) NOT NULL,              -- W-54: one currency, fixed at creation
  timezone        text    NOT NULL,              -- W-54: one timezone, e.g. 'Asia/Colombo'
  go_live_date    date,                          -- W-51, set by UC-09
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_user (
  id                  uuid PRIMARY KEY,
  asgardeo_sub        text UNIQUE NOT NULL,      -- the OIDC subject; the only link to the IdP
  email               text,
  display_name        text,
  business_allowance  int NOT NULL DEFAULT 5,    -- W-64: active owner/owner-manager memberships
                                                  -- below which POST /api/business is immediate
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- W-49. Role is a business fact, not an identity-provider fact.
CREATE TABLE business_member (
  id              uuid PRIMARY KEY,
  business_id     uuid NOT NULL REFERENCES business(id),
  user_id         uuid NOT NULL REFERENCES app_user(id),
  role            text NOT NULL CHECK (role IN ('owner','owner_manager','manager')),
  granted_at      timestamptz NOT NULL DEFAULT now(),
  revoked_at      timestamptz                    -- UC-03: revoke without losing their records
);

-- §3, corrected 18 Aug 2026 (W-63 to W-67): multi-business membership is now
-- described — use-cases.md Group L, user-flows.md §2.4/F-0.3/F-0.4/F-11 — and
-- the index this comment used to defend, one_active_business_per_user, is
-- gone. business_member_active_pair, immediately below, is what remains: it
-- still correctly stops the same identity joining the same business twice,
-- which was always a distinct rule from "at most one business, ever." The
-- sub → app_user → business_member resolution (IG §7.1) now returns every
-- active membership, not at most one, and the request header (§2.4,
-- user-flows.md) selects which is in scope for a given request.

-- GAP-52. Until migration 0010 this pair was a plain table-level UNIQUE, and an
-- earlier draft of the paragraph above claimed revoked rows were "excluded so a
-- revoked manager can be re-granted" — true of one_active_business_per_user
-- (dropped 18 Aug 2026, see the comment above), false of this constraint,
-- which still blocked the exact re-grant F-1.4 names as its own alternate:
-- revoke, then invite the same person back into the same business. The
-- comment was right about the object it examined and wrong about the
-- conclusion, because it never checked the constraint one line above it. A
-- partial unique index — scoped to the active pair only — is what the flow
-- actually needs; a revoked row no longer occupies the slot.
CREATE UNIQUE INDEX business_member_active_pair
  ON business_member (business_id, user_id) WHERE revoked_at IS NULL;

-- W-57: the same shape as driver_link_invite (§5, W-42) — a code scoped to a
-- business and a chosen role rather than to one driver record. The plaintext
-- code is returned once, in the invite response; only its hash is stored, the
-- same pattern driver_link_invite already established.
CREATE TABLE business_member_invite (
  id          uuid PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES business(id),
  role        text NOT NULL CHECK (role IN ('owner','owner_manager','manager')),
  code_hash   text NOT NULL,
  created_by  uuid NOT NULL REFERENCES app_user(id),
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  consumed_by uuid REFERENCES app_user(id)
);

CREATE TABLE business_settings (
  business_id             uuid PRIMARY KEY REFERENCES business(id),
  auto_waive_threshold_minor bigint NOT NULL DEFAULT 0 CHECK (auto_waive_threshold_minor >= 0),
                                                 -- W-43: blank means ZERO, waive nothing
  deposit_hold_days       int  NOT NULL DEFAULT 30,      -- W-29
  paperwork_warn_days     int  NOT NULL DEFAULT 30,      -- UC-92
  second_language         text,                          -- W-22, the one value still open
  messaging_kill_switch   boolean NOT NULL DEFAULT false,-- UC-86
  send_window_start       time NOT NULL DEFAULT '08:00', -- W-23
  send_window_end         time NOT NULL DEFAULT '20:00'
);

-- Migration 0020 (D-13/GAP-7, ST-5): the trip hold's business default.
ALTER TABLE business_settings ADD COLUMN hold_expiry_days integer NOT NULL DEFAULT 7;
```

**Who writes it after creation** *(added v1.1.25, GAP-240)*: `user-flows.md` F-1.13, owners only — the four working figures above (`auto_waive_threshold_minor`, `deposit_hold_days`, `paperwork_warn_days`, `hold_expiry_days`), one `UPDATE … WHERE business_id = $1` of only the columns sent. The messaging columns stay F-10.2's. Two facts about the schema, recorded rather than assumed:

- **The day columns have no `CHECK`.** F-1.13's ranges (1 to 365 days; 0 to Rs 100,000 for the threshold) are enforced by the request schema, which guards the only writer. The threshold's own `>= 0` is the one bound the column holds. Adding day-range `CHECK`s was considered for migration `0042` and declined — D-23.
- **Audited since migration `0042`** *(v1.1.26, D-23, §12)*. None of the four is a money record, but each decides one: who raised the waiver limit before a run of waivers is exactly the question F-8.6 exists to answer.

```sql

-- W-40 / UC-98. The ACCOUNTING period. Billing periods are a different table (§5).
CREATE TABLE accounting_period (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES business(id),
  period_start  date NOT NULL,
  period_end    date NOT NULL,                   -- inclusive, W-54
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  closed_at     timestamptz,
  closed_by     uuid REFERENCES app_user(id),
  UNIQUE (business_id, period_start),
  CHECK (period_end >= period_start)
);

-- Only one open period at a time (UC-98: "cannot close while an earlier one is open").
CREATE UNIQUE INDEX one_open_period ON accounting_period (business_id) WHERE status = 'open';
```

**Every money-bearing table carries these two columns:**

```sql
  posted_period_id     uuid NOT NULL REFERENCES accounting_period(id),  -- where it lands
  belongs_to_period_id uuid REFERENCES accounting_period(id),           -- W-35: where it belongs
```

`belongs_to_period_id` is null for ordinary records and set for late facts. That single pair is what makes W-35 real rather than aspirational.

### 3.1 The accounting-period lifecycle — who creates a period

`posted_period_id` is `NOT NULL` on every money table, so **a business with no open accounting period cannot record anything at all.** Two rules close that:

| When | What |
|---|---|
| **At business creation** (UC-08) | The first `accounting_period` is created covering the month of the go-live date, `status = 'open'`. Along with the `business_settings` row, which is a `PRIMARY KEY` reference and will not default itself into existence |
| **At period close** (UC-98) | Closing creates its successor as `open`, **in the same transaction** |

```sql
-- At close. The successor is not optional: the one_open_period index permits at
-- most one open period, and every money table requires one to exist.
WITH closed AS (
  UPDATE accounting_period SET status='closed', closed_at=now(), closed_by=$2
   WHERE id=$1 AND status='open'
  RETURNING business_id, period_end
)
INSERT INTO accounting_period (id, business_id, period_start, period_end, status)
SELECT $3, business_id, period_end + 1,
       (date_trunc('month', (period_end + 1)::timestamp)
         + interval '1 month - 1 day')::date, 'open'
  FROM closed;
```

Without the successor, a close leaves zero open periods and the next write — a day confirmation, an expense, anything — fails on a `NOT NULL`. It is also what gives W-35 somewhere to put a late fact: **a period cannot close without a successor to post late facts into.**

#### Which tables carry a period, and which correctly do not

Not every table holding an amount is a posting. The test is: **does this row represent money moving or an obligation arising?**

| Carries `posted_period_id` | Does not, and should not |
|---|---|
| `obligation`, `payment`, `expense`, `adjustment`, `write_off`, `write_off_recovery`, `offset_record`, `deposit_movement`, `advance`, `advance_settlement`, `banking_event`, `partner_payout`, `capital_contribution`, `day_record`, `mileage_assessment`, `payment_correction`, `incident_recovery`, `insurance_claim` | **Terms and rates:** `lease`, `billing_period`, `daily_lease_rate`, `mileage_package`, `driver`, `management_fee_agreement`, `business_settings` — an agreed figure is not a posting; the obligation it generates is |
| | **Child rows:** `payment_allocation`, `offset_allocation`, `mileage_assessment_split` — the period comes from the parent, and duplicating it invites the two to disagree |
| | **Opening balances:** `opening_balance_entry` — W-51 puts these outside every P&L by definition |

#### There is no backfilling a closed period

`assert_period_open()` is a trigger, and on Neon the application role **cannot** `SET session_replication_role = replica` to bypass it — that requires superuser. Combined with the one-way close (ST-9), this means:

**History must be written in period order, or not at all.** A migration or import that wants to place records in June must do so while June is open. Once closed, the only route in is W-35's — post to the open period with `belongs_to_period_id` pointing back.

This is the intended behaviour rather than a limitation, and it is worth knowing before writing an importer: there is no admin override, no `--force`, and no way to reopen. The seed for the §16.1 fixtures therefore walks the real lifecycle — open July, write July, close July and open August, and so on — which is also the most honest test of UC-98 available.

### 3.2 The platform tier *(added 18 Aug 2026, W-63 to W-67, UC-102 to UC-105)*

Sits above `business`, not inside it — no table here carries `business_id`, and none of them may (§14, INV-38). **None of the three carry `posted_period_id`, deliberately** — they are not money tables and are correctly absent from `assert_period_open()`'s array (§13.1) and `write_audit_log()`'s discovery loop (§12). Say so here rather than leaving a reviewer to wonder whether it was missed.

```sql
-- W-65: one row per admin, re-grantable. PRIMARY KEY on the parent's own id
-- rather than a surrogate — the same shape business_settings already uses
-- for "one row per parent entity" (§3, business_settings), one level up.
CREATE TABLE platform_admin (
  user_id     uuid PRIMARY KEY REFERENCES app_user(id),
  granted_by  uuid REFERENCES app_user(id),      -- null for the bootstrap row
  granted_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz
);

CREATE UNIQUE INDEX platform_admin_active ON platform_admin (user_id) WHERE revoked_at IS NULL;

-- W-63, W-64. A held request, not a pending business row — decision 2:
-- nothing exists until approved, so 30+ existing routes never gain a status
-- to check.
CREATE TABLE business_creation_request (
  id                uuid PRIMARY KEY,
  requested_by      uuid NOT NULL REFERENCES app_user(id),
  name              text NOT NULL,
  currency_code     char(3) NOT NULL,
  timezone          text NOT NULL,
  -- No DEFAULT — insertBusinessCreationRequest sets 'pending' explicitly.
  -- A DEFAULT here would be a third repetition of the same literal in this
  -- one table definition (the CHECK below, and the partial index further
  -- down, are the other two) for a value every caller already has to name
  -- anyway to reach the CHECK constraint's IN list correctly.
  status            text NOT NULL
                       CHECK (status IN ('pending','approved','rejected')),
  decided_by        uuid REFERENCES app_user(id),
  decided_at        timestamptz,
  rejection_reason  text,
  business_id       uuid REFERENCES business(id),   -- set on approval, null otherwise
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- INV-41: at most one outstanding request per identity. The same idiom as
-- one_active_business_per_user used before it was dropped (§3) and as
-- business_member_active_pair still is — a partial unique index scoped to
-- the one status that must stay singular.
CREATE UNIQUE INDEX business_creation_request_one_pending
  ON business_creation_request (requested_by) WHERE status = 'pending';

-- W-67. A separate table from audit_log (§12) because audit_log.business_id
-- is NOT NULL, and platform actions have no business to be NOT NULL about.
CREATE TABLE platform_audit_log (
  id           bigserial PRIMARY KEY,   -- allow: append-only log, never in a URL
  action       text NOT NULL CHECK (action IN
                  ('request_approved','request_rejected',
                   'admin_granted','admin_revoked','allowance_changed')),
  subject_id   uuid NOT NULL,           -- the request id, or the admin's user_id
  actor_id     uuid NOT NULL REFERENCES app_user(id),
  self_action  boolean NOT NULL DEFAULT false,   -- W-67: actor == requester/subject
  detail_json  jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Mirrors audit_log's append-only rules (§12).
CREATE RULE platform_audit_log_no_update AS ON UPDATE TO platform_audit_log DO INSTEAD NOTHING;
CREATE RULE platform_audit_log_no_delete AS ON DELETE TO platform_audit_log DO INSTEAD NOTHING;
```

**Why `business_creation_request` carries `currency_code`/`timezone`/`name` at all**: it is everything F-0.1's transaction needs to actually build the business on approval (F-11.1), so approval never re-asks the requester for information they already gave. This is not a money leak — decision 3 (`use-cases.md` §2 Actors) only forbids *money* data, and a business's own name is explicitly on the "may read" side (§14).

---

## 4. Vehicles

```sql
CREATE TABLE vehicle (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES business(id),
  registration  text NOT NULL,
  vehicle_type  text NOT NULL,
  -- ST-1 lists a 'draft' state; it is deliberately absent. UC-01 creates a vehicle
  -- in one step with two required fields, so there is nothing to save a draft of.
  lifecycle     text NOT NULL DEFAULT 'active'
                  CHECK (lifecycle IN ('active','archived','disposed')),
  -- GAP-264, migration 0044: the business date it was archived; NULL while
  -- active. Passed in by the application, never derived from a timestamp.
  archived_on   date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, registration)
);

-- GAP-239 review, 23 Dec 2026: the UNIQUE above compares bytes, so `nb-9999`
-- and `NB 9999` would be two vehicles. Create and edit also refuse a
-- registration equal to another vehicle's once case, spaces, hyphens and
-- en/em dashes are ignored, and refuse one that is nothing but those — in the application, under a per-business advisory lock, because
-- no index expresses it yet. The follow-up that makes the constraint the
-- truth again is a unique index on
--   (business_id, lower(regexp_replace(registration, '[[:space:]–—-]', '', 'g')))
-- — unwritten (§17), since it fails to build if a business already holds
-- such a pair, and the existing data has to be checked first. It must use
-- exactly this expression, the one `normalisedRegistration` in
-- api/src/queries/vehicle.ts uses, or the index and the check disagree.

-- UC-94. §1 of the use cases: "every vehicle can move between them over time."
CREATE TABLE vehicle_arrangement (
  id             uuid PRIMARY KEY,
  vehicle_id     uuid NOT NULL REFERENCES vehicle(id),
  arrangement    char(1) NOT NULL CHECK (arrangement IN ('A','B','C')),
  effective_from date NOT NULL,
  effective_to   date,                                   -- null = current
  EXCLUDE USING gist (
    vehicle_id WITH =,
    daterange(effective_from, effective_to, '[]') WITH &&
  )
);

-- UC-92, W-31
CREATE TABLE vehicle_document (
  id           uuid PRIMARY KEY,
  vehicle_id   uuid NOT NULL REFERENCES vehicle(id),
  doc_type     text NOT NULL CHECK (doc_type IN
                 ('insurance','registration','revenue_licence','permit','emissions')),
  expiry_date  date NOT NULL,
  reference    text,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (vehicle_id, doc_type)
);

-- UC-02, INV-16. Basis points so 1/3 splits are expressible; must total 10000.
CREATE TABLE ownership_share (
  id             uuid PRIMARY KEY,
  vehicle_id     uuid NOT NULL REFERENCES vehicle(id),
  user_id        uuid NOT NULL REFERENCES app_user(id),
  share_bp       int  NOT NULL CHECK (share_bp > 0 AND share_bp <= 10000),
  effective_from date NOT NULL,
  effective_to   date,
  EXCLUDE USING gist (
    vehicle_id WITH =, user_id WITH =,
    daterange(effective_from, effective_to, '[]') WITH &&
  )
);

-- UC-02 + W-52: what he PAID, as distinct from what he OWNS.
CREATE TABLE capital_contribution (
  id              uuid PRIMARY KEY,
  business_id     uuid NOT NULL REFERENCES business(id),
  vehicle_id      uuid REFERENCES vehicle(id),
  user_id         uuid NOT NULL REFERENCES app_user(id),
  amount_minor    bigint NOT NULL CHECK (amount_minor > 0),
  contributed_on  date NOT NULL,
  note            text,
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),  -- W-35
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX capital_contribution_request_key_key ON capital_contribution (business_id, request_key)
  WHERE request_key IS NOT NULL;
```

### 4.1 The allocation calendar — where INV-1 lives

```sql
-- INV-1: exactly one earning arrangement per vehicle-day.
CREATE TABLE vehicle_day_allocation (
  business_id   uuid NOT NULL REFERENCES business(id),
  vehicle_id    uuid NOT NULL REFERENCES vehicle(id),
  business_date date NOT NULL,
  arrangement   char(1) NOT NULL CHECK (arrangement IN ('A','B','C')),
  source_type   text NOT NULL CHECK (source_type IN ('lease','daily_lease','trip')),
  source_id     uuid NOT NULL,
  is_hold       boolean NOT NULL DEFAULT false,   -- ST-5: tentative trip, does not occupy
  id            uuid PRIMARY KEY,
  voided_at     timestamptz,                      -- ⚑ D-11/W-58: voided, never deleted
  voided_reason text,
  voided_by     uuid REFERENCES app_user(id),

  CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND voided_reason IS NULL)
    OR (voided_at IS NOT NULL AND voided_by IS NOT NULL
        AND voided_reason IS NOT NULL AND voided_reason <> '')
  )
);

-- The invariant itself. A hold and a voided row are both excluded, so an
-- enquiry never suppresses income and a freed day is truly free again.
CREATE UNIQUE INDEX one_arrangement_per_vehicle_day
  ON vehicle_day_allocation (vehicle_id, business_date)
  WHERE is_hold = false AND voided_at IS NULL;

CREATE INDEX ON vehicle_day_allocation (vehicle_id, business_date)
  WHERE voided_at IS NULL;                        -- UC-95 calendar, GAP-119 fix
```

**⚑ D-11, 12 Aug 2026 — every write in this document is now voided, never deleted, including tables that hold no money.** `use-cases.md` **W-58** widens W-50's append-only promise beyond money-bearing tables, because a hard-deleted row leaves nothing for a later production investigation to find — migration `0002`'s audit trigger (§12, §13) fires `AFTER INSERT OR UPDATE` only, so a deleted row was never written to `audit_log` either. Four call sites converted, all previously carrying an explicit `no-restricted-syntax` exemption for exactly this reason: `vehicle_day_allocation` (this table — GAP-118/GAP-119, below), `payment_allocation` (§10.2, undone during a correction), `day_record` (§7, superseded by a driver or arrangement change), `opening_balance_entry` (§10.6, replaced wholesale on a pre-close correction). The ESLint exemptions are revoked with the migration; the next hard delete now fails at the point it is written, the same enforcement §12's `attachment` retrofit already models. **Two tables get the trio only, no `replaces_id`** — GAP-60's `replaces_id` stays scoped to the twelve money tables it was already decided for; a structural cause ("superseded by trip `<id>`") is text in `voided_reason`, not a second FK concept living beside GAP-60's.

**⚑ Corrected 30 Dec 2026 (GAP-278) — W-46 (the boundary day) does need a rule of its own.** This paragraph said the unique index refused a rental started on the day the last one ended. It refused nothing: a rental wrote no row when it started. Refusing is also not what W-46 says, which is that a same-day handover belongs to the incoming rental. The rule between rentals is on `lease` itself (§13.3). On the calendar, a rental starting on another's last day voids that rental's row for the day and writes its own; the same goes for rows the nightly job wrote past a closing date set since. A trip booked, or a hold confirmed, on a **closed** rental's last day does the same *(GAP-334)*, except where that is also its first day: ⚑ such a rental keeps its row and the trip is refused. Cancelling a trip that took a handover day leaves the day free and does not give the row back, so utilisation (UC-79) then counts as idle a day the customer was charged rent for. The index still settles a rental against a trip or a daily lease.

#### How far ahead the calendar is materialised

An open-ended daily lease has no end date, so "one row per occupied day" cannot mean *every* day. The rule:

| Source | Materialised |
|---|---|
| **Trip** (C) | The full date range, **at booking**. Always bounded, and it must claim the days immediately or two trips could take the same day |
| **Lease** (A) | From the later of `start_date` and the start of the open month, through `end_date` or a **rolling 90-day horizon**, whichever is sooner. **Written inside the transaction that starts it** *(GAP-278)*; the cron that rolls billing periods only extends it, and fills in rentals started before this was so. In the starting transaction a day already taken refuses the rental, and the days outside that range are looked at for a trip or a daily lease without being written. The cron still skips a taken day. **A closing date or an extension that moves `end_date` later writes the days it adds in its own transaction** *(GAP-346)*, inside the same range, and is refused where a trip or a daily lease has one. The last day is left to a trip or a rental that starts on it |
| **Daily lease** (B) | **Materialised synchronously, inside the same transaction that starts the lease** — the full rolling 90-day horizon, using the identical query `generate-day-cards` runs nightly. The cron then only extends the horizon by one day as it rolls, exactly as it already does for lease (A) |

**⚑ D-9 corrects this row for GAP-88, 9 August 2026.** It previously read "to the same rolling horizon, written by `generate-day-cards` alongside each `day_record`" — sole cron ownership — and `startDailyLease` was written faithful to that. But CLAUDE.md's own rule is that no cron may be a prerequisite for a user action, and a lease started today left the calendar, the trip-booking conflict check below, and the lost-days report blind to it for up to the ~24 hours until the next cron run. **`startDailyLease` now materialises the same rolling horizon itself, inside its own transaction** — one bulk `INSERT … SELECT` over the pattern, the same shape `generate-day-cards` already uses, never a per-day loop (Worker CPU is bounded per invocation). The cron's role changes from *originates the fact* to *keeps the horizon rolling forward*, which is the relationship it already has with lease (A) above. Two alternatives were considered and declined — see D-9 in §17.

**This is what makes trip booking work for future dates**, and it is the trap worth naming: a trip booked three months out has *no* `day_record` rows to mark as `paused_for_trip`, because they do not exist yet. So booking does two different things depending on the date:

```
Trip booked for a date …
├─ inside the horizon   → the daily-lease allocation row is VOIDED and the
│                         trip's own row is inserted, and the existing
│                         day_record is set to 'paused_for_trip'
└─ beyond the horizon   → only the trip's allocation row is written. Later, when
                          generate-day-cards reaches that date, it finds the day
                          already allocated to a trip and generates no card at all
```

Both paths end in the same place: the day earns from the trip, not the lease. But **a developer who assumes booking always updates `day_record` rows will silently do nothing for future trips**, and the daily cards will appear weeks later as if the charter had never been booked. The cron must check `vehicle_day_allocation` before generating, and that check is not optional.

**⚑ Corrected 29 December 2026 (GAP-276).** `generate-day-cards` read: *for each pattern day inside the horizon with no live allocation row, insert an allocation and a `day_record`.* The lease's own allocation row made every later run skip the day, and a day is reserved long before the month its card would post to has opened, so from a lease's second month no card was ever made. It is two questions, and now reads:

- **The allocation**: *for each operating day from the start of the open month to the horizon that nobody has, insert the lease's own.*
- **The card**: *for each operating day inside the open month with no live card, insert a `day_record`.*

An **operating day** is in the lease's pattern and dates, has no live `lease_day_exception`, is not held by another source (`is_hold = false`; a hold does not suppress the card, ST-5, nor undo a booking on the same day), is not between the dates of a rental of the vehicle (`lease`, drafts aside: its days are reserved when it starts, but not past the horizon nor in a closed month), and is not a day the vehicle already ran under another daily lease (F-4.7). A card another lease left unrecorded does not count, nor one it recorded as `did_not_run`. The card's amount is the `daily_lease_rate` in force on its own date; a driver change copies the dated rates to the new lease. A lease that ended inside the open month still counts. Idempotent by the two unique indexes, and correct for trips booked at any distance.

The same write runs from the nightly job, `startDailyLease`, `changeDailyLeaseDriver`, `GET /api/day-record`, the close checklist, and the close: for the closing month just before its transaction, and for its successor just after. The two reads write only when something is missing. For the reads and the close, each lease has its own transaction and a failure is logged, never raised (F-9.1).

**The allocation row is what a booking and a card contend on.** Whoever makes or confirms a card takes `FOR SHARE` on the `daily_lease` row before it reads anything about the day, the amount it is recorded at included *(the confirm since GAP-316)*, and then `FOR SHARE` on the day's live allocation rows, inserting the lease's own if nobody has the day and it has no card yet *(on a day that is only on hold and has a card, the card is what the two contend on)*; there can be several, a hold beside a booking, in no order, and who has the day is read from all of them *(GAP-390)*; a booking, a hold's confirmation, a skip, a driver change and the end of a lease each change that row *before* they touch the card. So either the other's work is finished and seen, or it waits; **one exception**: on a day that is only on hold and has no card, the job reserves nothing, so a trip booked at that moment can leave an open card on its day, which is not offered and is refused if confirmed *(GAP-390)*. The order is part of the rule: reversing it in any of those writes brings the race back, or a deadlock. A change of driver, amount or last day locks the `daily_lease` row first, `FOR NO KEY UPDATE`, which waits for those two and makes them wait; a day with neither a reservation nor a card has nothing else to wait on. The confirm and the job stay at `FOR SHARE`: cancelling a trip holds the day when it asks for the lease, and shared locks do not block each other. Moving the vehicle to another arrangement locks its `vehicle_arrangement` rows first *(GAP-316)*, `FOR NO KEY UPDATE`; off arrangement B it then locks its leases the same way, first to start first, then the reservations and the cards *(GAP-292)*; it reads the leases again after the lock, because one opened by a driver change it waited for is not in the read that waited. It takes no lock of its own on `vehicle`. Starting a daily lease takes the same `vehicle_arrangement` rows first, `FOR SHARE`, and only then reads whether the vehicle is on arrangement B, so a move is either seen there or sees the new lease. Nothing else locks those rows, and both take them before anything else, so they are in no deadlock. Undoing a skip locks its lease, then each later one its copies are on, in that same order, and looks for the next copy only once the lease is locked *(GAP-337)*: a driver change under way there has then either made the copy or will find the skip voided.

**`effective_to` in the future is an agreed last day, not an end** *(GAP-292, GAP-293)*. Two predicates, both taking the business date as a parameter:

- **Running on `d`**: `effective_from <= d AND (effective_to IS NULL OR effective_to >= d)`. The borne-by default, and Home's list, which then also leaves out a day that is not an operating day (above) unless it is already recorded *(GAP-340)*.
- **Has days from `d` on**: `effective_to IS NULL OR effective_to >= d`, which also finds a lease agreed to start later. Moving the vehicle off arrangement B (`d` is the move), and giving back the days a cancelled trip or an expired hold freed (`d` is the first of them, or today if that is earlier).

The second can return several rows. The exclusion constraint means no day belongs to two of them.

**Days of a closed month are left alone.** `posted_period_id` could only name the open month, with `belongs_to_period_id` naming theirs (W-35), and whether to do that is the owner's decision (F-4.2).

**⚑ D-12, GAP-119, 12 Aug 2026 — the "inside the horizon" row above was always the specification; `bookTrip` never implemented it.** D-9 (above) made the daily lease's own horizon materialise synchronously, so by the time this section's own example runs, `vehicle_day_allocation` already holds the lease's rows for every date inside it — `one_arrangement_per_vehicle_day` then refuses `bookTrip`'s insert outright, surfacing as `VEHICLE_DOUBLE_BOOKED` for the exact mixed-use case (a daily-leased vehicle also taking a charter) this document is built around. **The fix is `bookTrip` voiding the daily lease's own allocation rows for the trip's date range, in the same transaction, before inserting its own** — `voided_reason` recording the trip id. Cancelling reverses it: the lease's allocation re-materialises (not only its `day_record`, which was already restored) in the same transaction the cancellation runs in, never left for the nightly cron — the identical "no cron is a prerequisite for a user action" reasoning D-9 already established. **GAP-118, found the same day, is the mirror case**: ending a daily-lease assignment (a driver change, F-4.7, or moving the vehicle off arrangement B, F-1.2) must free its own future allocation rows the same way `deleteLeaseAllocationAfter` (§6, F-2.6/UC-16) and `deleteAllocationDaysForTrip` (§8, F-5.5/UC-45) already do for arrangements A and C — arrangement B had no equivalent, so a driver change left every future date still claimed by the assignment that just closed, and `startDailyLease`'s own materialisation for the *new* assignment silently wrote nothing. Both fixes share one primitive: release a daily lease's allocation for a date range, voiding rather than deleting (D-11).

---

### 4.2 Off the road — F-1.10, GAP-26

```sql
-- UC-79's utilisation report already named this bucket (§15); nothing wrote
-- it. Vehicle-level and arrangement-agnostic, unlike vehicle_day_allocation:
-- an arrangement A/C vehicle between allocations has no occupancy row at
-- all to mark, so unavailability needs its own table rather than a state on
-- one that assumes an earning claim exists.
CREATE TABLE vehicle_unavailability (
  id              uuid PRIMARY KEY,
  business_id     uuid NOT NULL REFERENCES business(id),
  vehicle_id      uuid NOT NULL REFERENCES vehicle(id),
  reason          text NOT NULL CHECK (reason IN ('service','sale_preparation','other')),
  unavailable_from date NOT NULL,
  unavailable_to   date,
  note            text,
  created_by      uuid REFERENCES app_user(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  voided_at       timestamptz,          -- ended early: voided, never deleted (D-11/W-58)
  voided_reason   text,
  voided_by       uuid REFERENCES app_user(id),
  EXCLUDE USING gist (
    vehicle_id WITH =,
    daterange(unavailable_from, unavailable_to, '[]') WITH &&
  ) WHERE (voided_at IS NULL)
);
```

**Deliberately does not duplicate `incident.off_road_from`/`off_road_to` (§9.1), which already covers downtime an incident caused.** This table is for every *other* reason a vehicle sits still — routine service, preparing it for sale, an owner's own use. UC-79's off-road figure reads both sources; neither reads the other.

**Does not re-partition §4.1 of `user-flows.md` (`days_in_month = not_scheduled + paused_for_trip + ran + lost`) and does not touch UC-76's `lease_eligible_days`.** Both stay exhaustively defined by `day_record`'s own states for arrangement B — a vehicle marked unavailable here while it also carries an active daily lease still needs each affected day confirmed through F-4.4 in the ordinary way, picking `breakdown` there if that is the reason. This table answers a different question (is the vehicle available at all, across every arrangement) from the one `day_record` answers (did a specific daily-lease day earn).

**Stays outside `assert_period_open()`'s array (§13).** No `posted_period_id` — an outage is an availability fact, not a money one, the same reasoning `attachment` (§12) and `lease_day_exception` (§7) already carry.

---

---

### 4.4 Vehicle loans *(added v1.1.13)*

A financed vehicle. Scoped through `vehicle_id` exactly as `ownership_share` is — the loan belongs to a vehicle, and the vehicle belongs to a business.

```sql
ALTER TABLE vehicle ADD COLUMN purchase_cost_minor bigint;   -- nullable: U-2, never required to save a vehicle

CREATE TABLE vehicle_loan (
  id                     uuid PRIMARY KEY,
  vehicle_id             uuid NOT NULL REFERENCES vehicle(id),
  lender                 text NOT NULL,
  liability_owner        uuid REFERENCES app_user(id),   -- NULL = the business carries it (UC-107)
  principal_minor        bigint NOT NULL CHECK (principal_minor > 0),
  total_repayable_minor  bigint NOT NULL,
  term_months            integer NOT NULL CHECK (term_months > 0),
  monthly_payment_minor  bigint CHECK (monthly_payment_minor > 0),
  payment_day            integer CHECK (payment_day BETWEEN 1 AND 31),
  -- W-68. One permitted value, so the assumption is visible in the schema
  -- rather than buried in a formula. Admitting 'reducing' later is a CHECK
  -- change, not a restructure. Immutable once a payment exists — enforced by
  -- trigger (§13), not by application code.
  amortisation_method    text NOT NULL DEFAULT 'flat' CHECK (amortisation_method IN ('flat')),
  down_payment_minor     bigint CHECK (down_payment_minor > 0),
  down_payment_by_user_id uuid REFERENCES app_user(id),
  started_on             date NOT NULL,
  closed_on              date,
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  request_details jsonb,                     -- GAP-279, migration 0049: as sent (§10.2)
  CHECK (total_repayable_minor >= principal_minor),
  -- A down payment names exactly one funder, or neither is set (W-52, UC-106).
  CHECK ((down_payment_minor IS NULL) = (down_payment_by_user_id IS NULL))
);
-- By vehicle, which belongs to one business: this table has no business_id.
CREATE UNIQUE INDEX vehicle_loan_request_key_key ON vehicle_loan (vehicle_id, request_key)
  WHERE request_key IS NOT NULL;
CREATE INDEX vehicle_loan_vehicle ON vehicle_loan (vehicle_id) WHERE closed_on IS NULL;

-- A money table. Everything in §10's conventions applies.
CREATE TABLE loan_payment (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES business(id),
  loan_id       uuid NOT NULL REFERENCES vehicle_loan(id),
  -- A settlement can legitimately be 0 (a lender forgiving the whole
  -- remaining balance, F-12.3's own limit case) — GAP-190/N6 widened this
  -- further still: the first cut of this clause let a settlement go
  -- *negative*, which the ordinary-payment half (amount_minor > 0) was
  -- never meant to admit.
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0 OR (is_settlement = true AND amount_minor >= 0)),
  paid_on       date NOT NULL,
  is_settlement boolean NOT NULL DEFAULT false,   -- UC-108, F-12.3
  -- W-69/INV-43: principal the lender forgave. A fact about the loan, never a
  -- money record — no income, no expense, no adjustment row anywhere.
  waived_minor  bigint NOT NULL DEFAULT 0 CHECK (waived_minor >= 0),
  note          text,
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),  -- W-35
  voided_at     timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by     uuid REFERENCES app_user(id),
  replaces_id   uuid REFERENCES loan_payment(id),
  -- Exactly one set per payment, matching the loan's own liability_owner:
  -- expense_id when the business carries the debt, partner_payout_id when a
  -- named owner does (never both). Voiding a payment cascades to whichever
  -- one this points at, the same "record the fact as a field, never a
  -- guess" convention write_off_recovery.payment_id already established.
  expense_id        uuid REFERENCES expense(id),
  partner_payout_id uuid REFERENCES partner_payout(id),
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  CHECK (expense_id IS NULL OR partner_payout_id IS NULL)
);
CREATE UNIQUE INDEX loan_payment_request_key_key ON loan_payment (business_id, request_key)
  WHERE request_key IS NOT NULL;
CREATE INDEX loan_payment_loan ON loan_payment (loan_id, paid_on) WHERE voided_at IS NULL;
-- GAP-190/N4: every other W-50 table got this same partial unique index in
-- migration 0025; loan_payment didn't exist yet and was missed. Without it,
-- two concurrent "record the correct one" requests could both name the same
-- voided payment as what they replace.
CREATE UNIQUE INDEX loan_payment_replaces_id_key ON loan_payment (replaces_id) WHERE replaces_id IS NOT NULL;
```

**Two CHECK-constraint migrations come with these, and both are easy to forget because the tables above look self-contained:**

```sql
-- UC §6.7's own row: always 'us', in all three arrangements.
ALTER TABLE expense DROP CONSTRAINT expense_category_check;
ALTER TABLE expense ADD  CONSTRAINT expense_category_check CHECK (category IN (…, 'finance'));

-- UC-107: an owner's own loan paid from business cash is a drawing, not a cost.
ALTER TABLE partner_payout DROP CONSTRAINT partner_payout_kind_check;
ALTER TABLE partner_payout ADD  CONSTRAINT partner_payout_kind_check
  CHECK (kind IN ('payout','partner_settlement','loan_on_behalf'));
```

**`loan_payment` is a money table, and two hand-maintained lists decide whether it behaves like one.** Carrying `posted_period_id` is not enough on its own, and neither omission fails at write time:

1. **`assert_period_open()`'s array** (migration `0001`, revised `0006`) is a literal `ARRAY[…]` of table names and **ran once**. A table created afterwards gets no trigger and silently accepts writes into a settled month. §13 states the rule; the list has already drifted four times.
2. **`write_audit_log()`'s trigger must be created by hand.** Migration `0002` attaches it by a catalogue query over every table carrying `posted_period_id` — but **that `DO` block ran once, in `0002`, and does not re-run.** Precedent: `0010` wrote `CREATE TRIGGER business_member_audit` explicitly for exactly this reason, and `0030` reasons about it for the platform tier's three tables.

So the loan migration must contain **both** `CREATE TRIGGER loan_payment_period_open` **and** `CREATE TRIGGER loan_payment_audit`, written out literally.

**Both omissions do fail loudly, and that is worth knowing before budgeting tests for them.** `api/scripts/assert-no-trigger-drift.sql` checks *both* triggers for every table carrying `posted_period_id` and expects zero rows, and `check:drift` runs it in three workflows — `integration.yml`, `deploy-qa.yml` and `migrate-production.yml`. A missed table fails CI before it can reach QA. **No bespoke test is needed for either**; the standing assertion already covers them, and adding one would be a second copy of a rule (§18).

**Derived, never stored** — `remaining to pay`, principal outstanding, and `behind by`. All three fall out of the loan's own four numbers plus the sum of its live payments. Storing any of them creates a figure that can go stale against the rows it summarises, which is the same reasoning §10.4 already applies to a deposit's held balance.

**Recorded, not derived: one payment's finance/principal split.** FL F-12.2 splits the running total, so a payment's parts depend on what was live when it was recorded; after a later void of an earlier payment they can no longer be recomputed from the loan's numbers. For a loan in the business's name the split is recoverable only from the payment's own `finance` expense row (`loan_payment.expense_id`); for a loan in an owner's name nothing records it, because the whole payment is his `loan_on_behalf` drawing and only principal outstanding is ever read. Adding a stored `principal_minor` column was not needed for any figure and was not done.


## 5. Parties

```sql
-- W-55: a person has an NIC; a school chartering the bus does not.
CREATE TABLE customer (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES business(id),
  customer_type  text NOT NULL CHECK (customer_type IN ('person','organisation')),
  name           text NOT NULL,
  nic            text,               -- person
  registration_no text,              -- organisation
  contact_person text,               -- organisation
  mobile         text,
  address        text,
  language       text NOT NULL DEFAULT 'en',        -- W-22
  opted_in_at    timestamptz,                       -- Group I: nothing sends without this
  number_verified_at timestamptz,                   -- §6.10: proven by first delivery
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (customer_type = 'organisation' OR nic IS NOT NULL OR mobile IS NOT NULL),
  CHECK (customer_type = 'person' OR registration_no IS NOT NULL)
);

CREATE TABLE driver (
  id                    uuid PRIMARY KEY,
  business_id           uuid NOT NULL REFERENCES business(id),
  name                  text NOT NULL,
  mobile                text,
  driver_day_fee_minor  bigint CHECK (driver_day_fee_minor >= 0),   -- UC-04: we PAY him
  driver_trip_fee_minor bigint CHECK (driver_trip_fee_minor >= 0),  -- UC-04: we PAY him
  licence_expiry        date,
  linked_user_id        uuid REFERENCES app_user(id),                -- W-13, nullable
  language              text NOT NULL DEFAULT 'en',
  opted_in_at           timestamptz,
  number_verified_at    timestamptz,
  settlement_rhythm     text NOT NULL DEFAULT 'daily'
                          CHECK (settlement_rhythm IN ('daily','weekly')),
                          -- UC-78: a weekly settler is not overdue on Thursday
  settlement_weekday    smallint,             -- GAP-135/D-5: 0=Sunday..6=Saturday,
                                               -- the same convention as
                                               -- daily_lease_pattern.pattern_weekdays
                                               -- below; required exactly when
                                               -- settlement_rhythm is 'weekly'
  created_at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((settlement_rhythm = 'daily' AND settlement_weekday IS NULL)
      OR (settlement_rhythm = 'weekly' AND settlement_weekday IS NOT NULL
          AND settlement_weekday BETWEEN 0 AND 6))
);

-- W-66, 18 Aug 2026. linked_user_id was a plain global UNIQUE — the shape
-- that made sense while one identity held at most one business (§3, before
-- one_active_business_per_user was dropped). One login may now drive for a
-- different business than the one it otherwise belongs to, so the
-- constraint moves from "this identity links to at most one driver record,
-- anywhere" to "at most one per business" — a linked driver in business A
-- and a linked driver in business B are two separate facts about the same
-- identity, never merged (§2.4, user-flows.md).
CREATE UNIQUE INDEX driver_linked_user_per_business
  ON driver (business_id, linked_user_id) WHERE linked_user_id IS NOT NULL;

-- W-42: manager-initiated linking only. Never driver-initiated search.
CREATE TABLE driver_link_invite (
  id          uuid PRIMARY KEY,
  driver_id   uuid NOT NULL REFERENCES driver(id),
  code_hash   text NOT NULL,                    -- hashed; the plaintext is shown once
  created_by  uuid NOT NULL REFERENCES app_user(id),
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  consumed_by uuid REFERENCES app_user(id)
);
```

> **Note the two fee columns on `driver`.** They are money *we pay him* (UC-04). The amount he pays *us* lives on `daily_lease_rate` (§7) and is called `daily_lease_amount_minor`. v1.1 of the use cases called both a "per-day rate"; the schema keeps them apart by name so no query can confuse the direction.

---

## 6. Arrangement A — monthly rental

```sql
-- UC-18. A typing shortcut; the lease keeps its own copy.
CREATE TABLE mileage_package (
  id                     uuid PRIMARY KEY,
  business_id            uuid NOT NULL REFERENCES business(id),
  name                   text NOT NULL,
  daily_limit_km         int NOT NULL CHECK (daily_limit_km > 0),
  excess_rate_minor_per_km bigint NOT NULL CHECK (excess_rate_minor_per_km >= 0),
  archived_at            timestamptz
);

CREATE TABLE lease (
  id                uuid PRIMARY KEY,
  business_id       uuid NOT NULL REFERENCES business(id),
  vehicle_id        uuid NOT NULL REFERENCES vehicle(id),
  customer_id       uuid NOT NULL REFERENCES customer(id),
  status            text NOT NULL DEFAULT 'draft'
                      CHECK (status IN ('draft','active','closing','closed')),
  start_date        date NOT NULL,
  end_date          date,                       -- null = open-ended
  billing_day       int  NOT NULL CHECK (billing_day BETWEEN 1 AND 31),
  rent_amount_minor bigint NOT NULL CHECK (rent_amount_minor >= 0),

  -- W-19/UC-18: COPIED from the package, never referenced. Editing a package
  -- must not reprice a lease agreed under it.
  mileage_daily_limit_km   int,                 -- NULL = unlimited, suppresses all prompts
  mileage_excess_rate_minor bigint CHECK (mileage_excess_rate_minor >= 0),

  reminder_days_before int NOT NULL DEFAULT 3,  -- UC-81
  closing_date      date,
  final_period_treatment text CHECK (final_period_treatment IN
                      ('full_period','days_used','agreed_figure')),
  closure_summary_shown_at timestamptz,         -- ⚑ never written (§13, corrected 19 Aug 2026) — column kept, not a live gate
  closed_at         timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- W-24, W-40. The BILLING period. Allowance is derived, never typed.
CREATE TABLE billing_period (
  id                uuid PRIMARY KEY,
  lease_id          uuid NOT NULL REFERENCES lease(id),
  seq               int  NOT NULL,
  period_start      date NOT NULL,
  period_end        date NOT NULL,              -- inclusive both ends, W-54
  days_count        int  GENERATED ALWAYS AS (period_end - period_start + 1) STORED,
  rent_amount_minor bigint NOT NULL,            -- W-25: fixed, regardless of days
  allowance_km      int,                        -- W-24: daily_limit × days_count
  UNIQUE (lease_id, seq),
  CHECK (period_end >= period_start)
);
```

> `days_count` is a **generated column**, so `12 Jan – 11 Feb = 31` is arithmetic the database does, not arithmetic anyone can get wrong. It is the single line that makes §7.3's 31 / 28 / 31 / 30 reproducible.

> **`UNIQUE (lease_id, seq)` does not stop a period being created early** *(GAP-350)*. The next `seq` is worked out from the latest row, so a second call that begins after the first has committed asks for a new one, and the constraint has nothing to refuse. `generateNextBillingPeriodTx` therefore reads the latest period first, and answers with that one when its `period_end` is on or after the business date it was given (FL F-2.1). That check stops an early one, and the constraint stops two of the same one. **It also locks the `lease` row, for another reason:** a cancel, a close or a renew at the same moment. Without the lock it could read the rental as it was before, and bill one that has just been closed, or at the rent it had before. With it two calls never reach the constraint together, so the read-back after a unique violation is a backstop that nothing reaches today. **Lock order:** the lease row first, holding nothing; then what the inserts take, a share of the customer and a key share of the vehicle; then the customer's payments. Closing, cancelling, renewing and extending a rental reach the lease row holding none of these in a way it would have to wait for, and a starting rental (§13.3) locks only its own new row.

```sql
-- INV-19, W-18. How a reading was obtained is part of the reading.
CREATE TABLE odometer_reading (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES business(id),
  vehicle_id    uuid NOT NULL REFERENCES vehicle(id),
  reading_km    int  NOT NULL CHECK (reading_km >= 0),
  read_on       date NOT NULL,
  source        text NOT NULL CHECK (source IN ('photo','in_person','reported','at_return')),
  lease_id      uuid REFERENCES lease(id),
  trip_id       uuid,
  attachment_id uuid,                            -- the photo, when source = 'photo'
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- UC-14. One assessment may span two billing periods when a boundary reading is missing.
CREATE TABLE mileage_assessment (
  id                    uuid PRIMARY KEY,
  lease_id              uuid NOT NULL REFERENCES lease(id),
  from_reading_id       uuid REFERENCES odometer_reading(id),
  to_reading_id         uuid NOT NULL REFERENCES odometer_reading(id),
  driven_km             int  NOT NULL CHECK (driven_km >= 0),
  combined_allowance_km int  NOT NULL,
  excess_km             int  NOT NULL CHECK (excess_km >= 0),   -- W-25: one-directional
  excess_amount_minor   bigint NOT NULL CHECK (excess_amount_minor >= 0),
  is_estimated          boolean NOT NULL DEFAULT false,          -- missing boundary reading
  status                text NOT NULL DEFAULT 'final'
                          CHECK (status IN ('provisional','final','superseded')),
  superseded_by_id      uuid REFERENCES mileage_assessment(id),  -- reconcile, never rewrite
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id)   -- W-35
);

-- The per-period split when combined. Largest-remainder; must sum to the parent (INV-26).
CREATE TABLE mileage_assessment_split (
  id                 uuid PRIMARY KEY,
  assessment_id      uuid NOT NULL REFERENCES mileage_assessment(id) ON DELETE CASCADE,
  billing_period_id  uuid NOT NULL REFERENCES billing_period(id),
  apportioned_km     int  NOT NULL,
  apportioned_excess_minor bigint NOT NULL CHECK (apportioned_excess_minor >= 0),
  UNIQUE (assessment_id, billing_period_id)
);
```

**A `billing_period` that begins after its lease's `end_date`, on a lease `closing` or `closed`,** *(GAP-310, F-2.6)* is one raised before the lease was closed. `closeLease` leaves the row and takes everything still owed off its rent `obligation` in its own transaction (`takeRentDueToNothing`, `domain/rent-not-owed.ts`, which a cancellation uses too). First, `giveBackAll` (`domain/rent-paid-ahead.ts`) voids each live `payment_allocation` on it, so the money is §10.2's unallocated credit and no `payment` row changes, and voids each `applied` `deposit_movement`, so the deposit is held again. ⚑ **A `deposit_movement` posted in a month since closed cannot be voided (`0008`), and no `movement_type` puts an applied deposit back, so that close is refused.** Allowing it needs a new type in the `CHECK`, one that adds to the balance and names the movement it undoes. `replaces_id` is not that name: it points at a voided row. ⚑ A payment corrected with `absorbed_loss` holds less than it settled; the shortfall stays in `settled_minor`, with no allocation behind it when the rest of that payment was released. Then `applyCreditToUnpaid` (`domain/credit-forward.ts`) puts the credit against the customer's open dues, by the lookup and the draw `applyCreditForward` uses for a new one. A payment has one live allocation for a due (`payment_allocation_live_pair`), so more from the same payment voids that row, with the reason and who closed the rental, and inserts one for the new total, `allocated_on` the day the close was entered. No amount is raised in place (W-50). ⚑ The new row carries the day of entry for the whole total, though part of it was first applied earlier; the voided row keeps that earlier date. No report reads `allocated_on` today. `voidWriteOff` on such a period's rent posts an `agreed_discount` for what it brings back. Locks are taken lease, payment, deposit, due, and dues oldest first, the customer's other open dues with them; `correctPayment` now locks its dues in that order too. `isAfterRentalEnded` (shared) is what names such a period; `assessMileage` leaves it out. ⚑ A lease closed before GAP-310 may still have a live due on one. Nothing corrects those, because a due like that may since have been paid or agreed.

**`excess_km >= 0` is W-25 as a constraint.** Mileage can only ever add. A schema that allowed a negative excess would permit the refund the decision explicitly forbids.

---

## 7. Arrangement B — daily lease

```sql
CREATE TABLE daily_lease (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES business(id),
  vehicle_id     uuid NOT NULL REFERENCES vehicle(id),
  driver_id      uuid NOT NULL REFERENCES driver(id),
  pattern_type   text NOT NULL CHECK (pattern_type IN ('every_day','alternate','weekdays')),
  pattern_weekdays smallint[],                   -- 0..6 when pattern_type = 'weekdays'
  effective_from date NOT NULL,
  effective_to   date,
  EXCLUDE USING gist (
    vehicle_id WITH =,
    daterange(effective_from, effective_to, '[]') WITH &&
  )
);

-- UC-32. Effective-dated and BACK-DATEABLE: during a week's catch-up the change
-- usually took effect days ago, so the date is a field, not "today".
CREATE TABLE daily_lease_rate (
  id                       uuid PRIMARY KEY,
  daily_lease_id           uuid NOT NULL REFERENCES daily_lease(id),
  daily_lease_amount_minor bigint NOT NULL CHECK (daily_lease_amount_minor >= 0),
                           -- what he pays US. Not driver_day_fee.
  effective_from           date NOT NULL,
  effective_to             date,
  EXCLUDE USING gist (
    daily_lease_id WITH =,
    daterange(effective_from, effective_to, '[]') WITH &&
  )
);

-- ST-4. §4.1 of the flows: days = not_scheduled + paused_for_trip + ran + lost
CREATE TABLE day_record (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES business(id),
  daily_lease_id uuid NOT NULL REFERENCES daily_lease(id),
  vehicle_id     uuid NOT NULL REFERENCES vehicle(id),
  driver_id      uuid NOT NULL REFERENCES driver(id),
  business_date  date NOT NULL,
  state          text NOT NULL DEFAULT 'open' CHECK (state IN
                   ('open','ran_paid_full','ran_paid_short','ran_unpaid',
                    'did_not_run','paused_for_trip')),
  earned_minor   bigint NOT NULL DEFAULT 0 CHECK (earned_minor >= 0),  -- INV-2, INV-6
  expected_minor bigint NOT NULL CHECK (expected_minor >= 0),          -- §6.2: variance
  lost_reason    text CHECK (lost_reason IN
                   ('breakdown','driver_day_off','driver_ill','public_holiday',
                    'no_passengers','other')),   -- §1.2 A: 'on_charter' deliberately absent
  trip_id        uuid,                           -- set when state = 'paused_for_trip'
  note           text,
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  voided_at      timestamptz,                     -- ⚑ D-11/W-58: voided, never deleted
  voided_reason  text,
  voided_by      uuid REFERENCES app_user(id),
  -- UNIQUE (daily_lease_id, business_date) WHERE voided_at IS NULL: one live card a day (0045, below)

  -- W-4 / INV-6: a day that did not run raises nothing. No setting can change it.
  CHECK (state <> 'did_not_run' OR earned_minor = 0),
  CHECK (state <> 'paused_for_trip' OR earned_minor = 0),
  CHECK (state <> 'did_not_run' OR lost_reason IS NOT NULL),
  CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND voided_reason IS NULL)
    OR (voided_at IS NOT NULL AND voided_by IS NOT NULL
        AND voided_reason IS NOT NULL AND voided_reason <> '')
  )
);

-- GAP-20. Consulted by generate-day-cards *before* it writes anything for a
-- pattern day — an excepted date behaves exactly like an off-pattern one
-- (below): no row, ever, for that (daily_lease_id, date) pair. Its absence
-- is the record, the same principle §1.2 B already applies to not_scheduled.
CREATE TABLE lease_day_exception (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES business(id),
  daily_lease_id uuid NOT NULL REFERENCES daily_lease(id),
  exception_date date NOT NULL,
  reason         text,
  copied_from_id uuid REFERENCES lease_day_exception(id),  -- 0048: the skip a driver change copied
  created_by     uuid REFERENCES app_user(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  voided_at      timestamptz,          -- un-skipping a date voids the exception (D-11/W-58)
  voided_reason  text,
  voided_by      uuid REFERENCES app_user(id),
  UNIQUE (daily_lease_id, exception_date)
);

CREATE INDEX ON lease_day_exception (daily_lease_id, exception_date)
  WHERE voided_at IS NULL;

CREATE UNIQUE INDEX lease_day_exception_copied_from_id_key   -- 0048: carried once at most
  ON lease_day_exception (copied_from_id)
  WHERE copied_from_id IS NOT NULL;
```

**One live card for each lease and day** *(migration `0045`, GAP-281, 30 Dec 2026)*. `0001` made `(daily_lease_id, business_date)` unique across voided rows too. That held while a voided card and its replacement always had different leases: a driver or arrangement change opens a **new** `daily_lease_id` (F-4.7, F-1.2, GAP-118). A skip voids the card under the **same** one, so undoing the skip left the day impossible to record. The index is now `WHERE voided_at IS NULL`, under the same name.

**An unrecorded card in a closed month** *(GAP-276, 30 Dec 2026)*. A month can close with `open` and `paused_for_trip` cards in it. Changing such a card's `expected_minor` leaves `posted_period_id` as it was, so the trigger allows it, and an amount change re-prices both states alike. Voiding one is a reversal and the trigger refuses it (`0008`), so a driver change, the end of a lease or an arrangement change that would void one is refused whole, as `PERIOD_CLOSED`. The refusal is caught, never looked for beforehand. ⚑ Whether those changes should be allowed is the owner's decision (F-4.7).

The index says how many cards may be live, not which voided card may be followed by another. That is one rule, in the application: a card voided while a skip stood, by a skip since voided itself (`voided_at` from the exception's `created_at` up to its own `voided_at`), no longer answers for its day. The card and the exception are written in one transaction, so their times are equal. Every other voided card still stands as the day's answer: no card is made beside it, a confirm is refused, and the close checklist counts it.

**`lease_day_exception` stays outside `assert_period_open()`'s array (§13), the same reasoning `attachment` already carries (§12).** It has no `posted_period_id` — a skip decided at lease setup is not itself a money-bearing fact, only an input to whether one is ever generated — so it is not a money table by this document's own definition, and the hand-maintained array must not grow to include it.

**Skips and a driver change** *(GAP-312, 30 Dec 2026)*. F-4.7 ends one `daily_lease` and opens another. In the same transaction, before the new lease's cards are made, each live exception from the change date to the lease's last day is inserted again under the new `daily_lease_id`, with its `reason` and, in `copied_from_id`, the row it was copied from; `created_by` is whoever changed the driver. One on a day the vehicle ran (a live `ran_*` card on any of its leases) is not copied *(GAP-341)*; a new one is refused, and since a confirm refuses a day outside its own lease, no such card can appear on another lease meanwhile. The old rows are not touched. Voiding an exception also voids its copy, that one's copy, and so on *(GAP-337)*, with the same `voided_reason` and `voided_by`; never the row it was copied from, never a row that is not linked, and never one already voided. A row with no `copied_from_id` was made on its own lease, or copied before migration `0048`, and is voided only by itself. Skipping, undoing and changing the driver each lock the `daily_lease` row first (`FOR NO KEY UPDATE`), so a skip saved at the same moment is either copied or refused as after the lease's last day.

**Two things this table deliberately does not hold.**

`not_scheduled` is not a state — off-pattern days simply have **no row** (§1.2 B). Generating them would mean a row per skipped day and a report that has to filter them out; their absence says the same thing and cannot be miscounted.

`received_minor` is not a column — it is `obligation.settled_minor` for the day's obligation (§1.3).

---

## 8. Arrangement C — trips

```sql
-- Bus charter AND short car hire. UC-20's decision: one flow, not two.
CREATE TABLE trip (
  id                  uuid PRIMARY KEY,
  business_id         uuid NOT NULL REFERENCES business(id),
  vehicle_id          uuid NOT NULL REFERENCES vehicle(id),
  customer_id         uuid REFERENCES customer(id),
  driver_id           uuid REFERENCES driver(id),      -- W-47: exactly one in v1
  status              text NOT NULL DEFAULT 'hold' CHECK (status IN
                        ('hold','booked','in_progress','closed','cancelled')),
  start_date          date NOT NULL,
  end_date            date NOT NULL,
  destination         text,
  agreed_amount_minor bigint NOT NULL DEFAULT 0 CHECK (agreed_amount_minor >= 0),
  driver_fee_minor    bigint NOT NULL DEFAULT 0 CHECK (driver_fee_minor >= 0),
  opening_odometer_id uuid REFERENCES odometer_reading(id),
  closing_odometer_id uuid REFERENCES odometer_reading(id),
  closing_date        date,
  cancel_reason       text,
  advance_disposition text CHECK (advance_disposition IN ('refunded','retained')), -- UC-45
  hold_expires_on     date,             -- ⚑ D-13/GAP-7: NULL unless status = 'hold'
  -- W-41 / INV-30: recognised on the CLOSING date, in exactly one accounting period.
  posted_period_id    uuid REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  created_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  CHECK (status <> 'closed' OR (closing_date IS NOT NULL AND posted_period_id IS NOT NULL)),
  CHECK (status = 'hold' OR hold_expires_on IS NULL),
  UNIQUE (id, vehicle_id),         -- ⚑ D-14/GAP-59: lets expense hold a composite FK (§9)
  UNIQUE (id, business_id)         -- 0051/GAP-353: lets advance hold one (§10.4)
);
```

**⚑ D-13, GAP-7, 12 Aug 2026 — `hold_expires_on` is the single source of truth for when a hold releases; `vehicle_day_allocation.is_hold` is not duplicated with its own copy.** One row, one hold — a per-allocation copy would be the exact two-representations-of-one-fact shape W-58 exists to prevent, since a trip's hold spans several allocation rows and only one of them could ever be corrected without the others silently disagreeing. Pre-filled from a business-wide default of **seven days**, editable per hold (`user-flows.md` ST-5). **Released synchronously, never only by cron**: `bookTrip` and `startDailyLease`/`startLease` each check the target vehicle's own expired holds first and void their allocation rows before checking for a conflict — CLAUDE.md's "no cron is a prerequisite for a user action" applied to holds the same way D-9 already applies it to the daily-lease horizon. The nightly job then only releases what nobody happened to book around.

**`in_progress` is never written.** No column, no job, no user action sets it — `status = 'booked'` reads as `in_progress` wherever it is displayed once `start_date` has arrived, and `closed`/`cancelled` still take priority once actually written. Keeping it derived means there is nothing for a missed cron run to leave stale.

The final `CHECK` is INV-30 made structural: a trip cannot be closed without landing in exactly one accounting period, so a charter running 28 July to 3 August can never be half in each.

---

## 9. Costs

```sql
-- UC-60, UC-66, W-48. vehicle_id is NULLABLE; business_id is not (INV-24).
CREATE TABLE expense (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES business(id),
  vehicle_id     uuid REFERENCES vehicle(id),        -- NULL = overhead (UC-66)
  trip_id        uuid REFERENCES trip(id),
  incident_id    uuid REFERENCES incident(id),       -- ⚑ D-14/GAP-59: was unconstrained
  -- The borne-by default matrix (§6.7) is keyed on this. An unconstrained free-text
  -- category means a typo silently falls through to no default.
  category       text NOT NULL CHECK (category IN (
                   'fuel','tolls','fines','cleaning','tyres','servicing','repairs',
                   'insurance','licence','crew_food','permits','office','legal',
                   'messaging','other')),
  amount_minor   bigint NOT NULL CHECK (amount_minor >= 0),
  spent_on       date NOT NULL,

  -- W-48 / INV-27. TWO questions, two answers. Never derived from each other.
  borne_by       text NOT NULL CHECK (borne_by IN ('us','driver','customer')),
  borne_by_driver_id   uuid REFERENCES driver(id),
  borne_by_customer_id uuid REFERENCES customer(id),
  paid_by_user_id      uuid REFERENCES app_user(id),  -- whose money left the room

  litres         numeric(8,2),                        -- fuel efficiency, UC-72
  odometer_reading_id uuid REFERENCES odometer_reading(id),
  attachment_id  uuid,
  note           text,
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  voided_at      timestamptz,                         -- W-50: voided, never deleted
  voided_reason  text,
  voided_by      uuid REFERENCES app_user(id),        -- migration 0007
  created_by     uuid REFERENCES app_user(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  request_key    uuid,                                -- GAP-274, migration 0043 (§10.2)
  request_details jsonb,                     -- GAP-279, migration 0049: as sent (§10.2)

  CHECK (borne_by <> 'driver'   OR borne_by_driver_id   IS NOT NULL),
  CHECK (borne_by <> 'customer' OR borne_by_customer_id IS NOT NULL),

  -- ⚑ D-14/GAP-59/INV-33. Both trip.vehicle_id and incident.vehicle_id are
  -- NOT NULL, so naming either without also naming the matching vehicle_id
  -- is already an inconsistent claim — refused here, not left for the
  -- composite FK below to silently pass under MATCH SIMPLE.
  CHECK (trip_id     IS NULL OR vehicle_id IS NOT NULL),
  CHECK (incident_id IS NULL OR vehicle_id IS NOT NULL),

  -- MATCH SIMPLE (the default) deliberately: an overhead expense (vehicle_id
  -- NULL, UC-66) must keep saving with neither trip_id nor incident_id set,
  -- and the two CHECKs above are what stop that same NULL being used to
  -- dodge the composite check when one of those IS set.
  FOREIGN KEY (trip_id, vehicle_id)     REFERENCES trip     (id, vehicle_id),
  FOREIGN KEY (incident_id, vehicle_id) REFERENCES incident (id, vehicle_id)
);

-- INV-5: only 'us' reaches profit. This index is what makes that cheap.
CREATE INDEX expense_profit ON expense (business_id, posted_period_id, vehicle_id)
  WHERE borne_by = 'us' AND voided_at IS NULL;

CREATE UNIQUE INDEX expense_request_key_key ON expense (business_id, request_key)
  WHERE request_key IS NOT NULL;
```

**⚑ D-14, GAP-59, 12 Aug 2026 — a cost's `vehicle_id`, `trip_id` and `incident_id` are now enforced as one consistent claim, not three independently-valid ones.** Every one of the three was checked only against `business_id`, then discarded — an expense could name a vehicle and a trip belonging to a different one, and the resulting row would appear on both vehicles' books, one of them wrongly. `trip` and `incident` each gain `UNIQUE (id, vehicle_id)` (below and §9.1) so this table can reference the pair; `MATCH SIMPLE` is kept deliberately rather than switched to `MATCH FULL`, because UC-66's overhead expense (`vehicle_id IS NULL`) must keep saving, and the two `CHECK`s above are what closes the one hole `MATCH SIMPLE` would otherwise leave — naming a trip or incident with no vehicle at all. **`post_closure_charge` (§10.1) has the same shape** — source, party and vehicle each validated independently — but writes an `obligation` rather than owning its own table, so it cannot take a composite FK the same way; it is corrected at the handler, per CLAUDE.md's "validate at boundaries," the one place in this document a constraint is not the answer.

### 9.1 Incidents — the cost container

```sql
CREATE TABLE incident (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES business(id),
  vehicle_id     uuid NOT NULL REFERENCES vehicle(id),
  lease_id       uuid REFERENCES lease(id),
  status         text NOT NULL DEFAULT 'open' CHECK (status IN
                   ('open','repairs_recorded','recovery_pending','closed')),
  occurred_on    date NOT NULL,
  description    text,
  off_road_from  date,
  off_road_to    date,
  rent_treatment text CHECK (rent_treatment IN ('continue','credit_days','extend')), -- W-9
  closed_at      timestamptz,
  UNIQUE (id, vehicle_id)          -- ⚑ D-14/GAP-59: lets expense hold a composite FK (§9)
);

-- W-9 'extend'. The incident pushes lease.end_date forward and generates further
-- billing periods. Without this row, the audit log records THAT the end date moved
-- and never why — and "why does this lease run 12 days long" is exactly the question
-- asked a year later, when the incident is the only answer.
CREATE TABLE lease_extension (
  id           uuid PRIMARY KEY,
  lease_id     uuid NOT NULL REFERENCES lease(id),
  incident_id  uuid NOT NULL REFERENCES incident(id),
  days_added   int  NOT NULL CHECK (days_added > 0),
  applied_on   date NOT NULL,
  previous_end_date date,
  new_end_date date NOT NULL,
  created_by   uuid REFERENCES app_user(id)
);

CREATE TABLE insurance_claim (                    -- W-11: optional, always visible (major damage only, manager's judgement)
  id                    uuid PRIMARY KEY,
  business_id           uuid NOT NULL REFERENCES business(id),   -- migration 0004
  incident_id           uuid NOT NULL REFERENCES incident(id),
  claimed_amount_minor  bigint NOT NULL CHECK (claimed_amount_minor >= 0),
  excess_borne_minor    bigint NOT NULL DEFAULT 0,
  status                text NOT NULL CHECK (status IN
                          ('submitted','in_progress','settled','rejected')),
  received_amount_minor bigint DEFAULT 0,
  received_on           date,
  -- Claimed in one month, settled in another. Two periods, or §7.2's
  -- month-by-month table cannot be produced.
  posted_period_id      uuid NOT NULL REFERENCES accounting_period(id),
  received_period_id    uuid REFERENCES accounting_period(id)
);

-- W-10 / W-11. Until it arrives it is money EXPECTED, never money earned.
CREATE TABLE incident_recovery (
  id                    uuid PRIMARY KEY,
  business_id           uuid NOT NULL REFERENCES business(id),   -- migration 0004
  incident_id           uuid NOT NULL REFERENCES incident(id),
  source                text NOT NULL CHECK (source IN ('customer','insurer')),
  agreed_amount_minor   bigint NOT NULL CHECK (agreed_amount_minor >= 0),
  received_amount_minor bigint NOT NULL DEFAULT 0,
  obligation_id         uuid,                     -- customer contributions become receivable
  payment_id            uuid REFERENCES payment(id),  -- migration 0035, GAP-202/H-4
  note                  text,
  -- The month it was agreed and the month the money arrived are different
  -- months, and §7.2 reports both. One column cannot say both.
  posted_period_id      uuid NOT NULL REFERENCES accounting_period(id),
  received_period_id    uuid REFERENCES accounting_period(id),
  belongs_to_period_id  uuid REFERENCES accounting_period(id),   -- W-35
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
```

`received_amount_minor` separate from `agreed_amount_minor` is what keeps §7.2's `60,000 pending recovery` visible in July and August without ever entering profit.

**`payment_id`, added 30 August 2026 (GAP-202/H-4), is nullable and names the specific `payment` row `recordRecoveryReceived` itself minted for the current `received_amount_minor`** — mirroring `write_off_recovery.payment_id`. Null before any receipt, for every `source: 'insurer'` row (an insurer is never a `POST /api/payment` party), and for a customer receipt settled entirely through credit-forward (GAP-5b) rather than a fresh payment of its own. It exists for provenance only: a correction's own reverse-then-repost still unwinds every live `payment_allocation` on the obligation, not just this one column's payment, because a shared credit-forward payment funding this obligation must be unwound too, whichever row minted it.

**And the two period columns are what let the report say *which* month.** `posted_period_id` is when the recovery was agreed and became expected; `received_period_id` is when the money actually landed, null until it does. §7.2's month-by-month table falls straight out:

| Row | Query |
|---|---|
| **Recovered** | `SUM(received_amount_minor)` grouped by `received_period_id` |
| **Pending recovery shown** | `SUM(agreed_amount_minor)` where `received_period_id IS NULL` |

With a single period column the customer's 20,000 in August and the insurer's 60,000 in September collapse into whichever month the recovery was first written down, and the "pending" line — the one that makes a bad month visibly temporary — cannot be computed at all.

**Which claim is live** *(GAP-393, 1 Jan 2027)*. A claim and the insurer's recovery are written in one transaction. The recovery carries the void columns and the claim has none, so the recovery says whether the claim stands. `incident_recovery_one_live_per_source` lets the next pair in only once the last recovery is voided, so **an incident's live claim is its newest one, while the incident has a live insurer's recovery**; every other claim is void. "Newest" is the highest `id`, a UUIDv7 (§2). Written once, `CLAIM_IS_LIVE` in `api/src/queries/incident.ts`, and every read that shows or sums a claim uses it.

| Two at the same moment | What stops both |
|---|---|
| Two claims submitted | The same unique index, on the recovery. The second transaction is undone whole, its claim included |
| A claim settled, its recovery voided | Both take the recovery row `FOR UPDATE` first, and only then look at what the other one writes |

---

## 10. Money

### 10.1 Obligations — everything anyone owes anyone

```sql
CREATE TABLE obligation (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES business(id),
  direction     text NOT NULL CHECK (direction IN ('owed_to_us','owed_by_us')),
  party_type    text NOT NULL CHECK (party_type IN ('customer','driver','partner')),
  party_customer_id uuid REFERENCES customer(id),
  party_driver_id   uuid REFERENCES driver(id),
  party_user_id     uuid REFERENCES app_user(id),

  kind          text NOT NULL CHECK (kind IN
                  ('rent','mileage_excess','daily_amount','driver_fee',
                   'post_closure_charge','customer_contribution','management_fee','other')),
  source_type   text NOT NULL,       -- 'billing_period' | 'day_record' | 'trip' | …
  source_id     uuid,
  vehicle_id    uuid REFERENCES vehicle(id),

  amount_minor  bigint NOT NULL CHECK (amount_minor >= 0),
  settled_minor bigint NOT NULL DEFAULT 0 CHECK (settled_minor >= 0),
  waived_minor  bigint NOT NULL DEFAULT 0 CHECK (waived_minor >= 0),
  written_off_minor bigint NOT NULL DEFAULT 0 CHECK (written_off_minor >= 0),  -- migration 0036, GAP-203/H-1/D2
  due_on        date NOT NULL,
  effective_due_on date NOT NULL,    -- UC-78: weekly settler is not late on Thursday
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN
                  ('pending','part_paid','paid','waived','written_off')),

  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  created_at    timestamptz NOT NULL DEFAULT now(),

  CHECK (settled_minor + waived_minor + written_off_minor <= amount_minor),
  CHECK ((party_customer_id IS NOT NULL)::int
       + (party_driver_id   IS NOT NULL)::int
       + (party_user_id     IS NOT NULL)::int = 1),
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  request_details jsonb,                     -- GAP-279, migration 0049: as sent (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX obligation_request_key_key ON obligation (business_id, request_key)
  WHERE request_key IS NOT NULL;

CREATE INDEX obligation_outstanding ON obligation
  (business_id, direction, effective_due_on)
  WHERE status IN ('pending','part_paid');       -- UC-74, UC-78
```

**W-2 needs no special machinery.** A driver's two balances are two `SUM`s over this table filtered by `direction`. Nothing nets them, because nothing in the schema can — only an `offset` row moves both.

**`written_off_minor`, added 30 August 2026 (GAP-203/H-1/D2), mirrors `waived_minor` exactly** — a running total across possibly several write-offs against the same obligation, never a delta, never a flag. Before this column existed, `recordWriteOff` flipped `status` straight to `written_off` regardless of the amount given, so a partial write-off (a real business act, UC-90) silently discarded the remainder with no row recording it, and a second write-off against the same obligation was accepted on top of it. **A written-off portion is never collectible**: every read that computes "what remains outstanding" — `queries/obligation.ts`'s outstanding queries, `queries/reports.ts`'s receivables and ageing (§15), `domain/party-archive.ts`'s open-money check, `domain/lease-closure.ts`'s unpaid summary and deposit-application sweep — subtracts it the same way it already subtracts `waived_minor`. `computeObligationStatus` (`domain/obligation-status.ts`) takes it as a fourth argument, defaulting to 0 so no pre-existing caller changed behaviour; reaching the full amount reads as `'written_off'` whenever a write-off contributed, the same precedence `recordWriteOff` already gave it unconditionally before write-offs could be partial.

### 10.2 Payments and allocation

```sql
CREATE TABLE payment (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES business(id),
  direction      text NOT NULL CHECK (direction IN ('received','paid')),
  party_type     text NOT NULL CHECK (party_type IN ('customer','driver','partner')),
  party_customer_id uuid REFERENCES customer(id),
  party_driver_id   uuid REFERENCES driver(id),
  party_user_id     uuid REFERENCES app_user(id),
  amount_minor   bigint NOT NULL CHECK (amount_minor > 0),
  occurred_on    date NOT NULL,
  method         text,
  handled_by_user_id uuid REFERENCES app_user(id),   -- who held the cash (UC-61, UC-75)
  reference      text,
  status         text NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active','corrected','reversed')),
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  created_by     uuid REFERENCES app_user(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  request_key    uuid                                -- GAP-274, migration 0043
);

CREATE UNIQUE INDEX payment_request_key_key ON payment (business_id, request_key)
  WHERE request_key IS NOT NULL;

-- §6.5: oldest-first with a preview. The preview is what gets written here.
CREATE TABLE payment_allocation (
  id            uuid PRIMARY KEY,
  payment_id    uuid NOT NULL REFERENCES payment(id),
  obligation_id uuid NOT NULL REFERENCES obligation(id),
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  allocated_on  date NOT NULL,          -- may be later than payment.occurred_on
  voided_at     timestamptz,            -- ⚑ D-11/W-58: voided, never deleted
  voided_reason text,
  voided_by     uuid REFERENCES app_user(id)
);

-- Partial, not table-level: a voided pair must be re-allocatable, since
-- undoing an allocation and drawing on the same payment again is ordinary
-- correction, not a re-run of the original mistake.
CREATE UNIQUE INDEX payment_allocation_live_pair
  ON payment_allocation (payment_id, obligation_id)
  WHERE voided_at IS NULL;
```

**⚑ D-11, GAP-59-adjacent, 12 Aug 2026 — this table is voided, not deleted.** It was one of the four sites converted for W-58 (§4.1's own note carries the full reasoning); undoing an allocation during a correction used to delete the row outright, leaving no trace of what had been undone.

**`request_key`, GAP-274, 29 Dec 2026, widened by GAP-279, 30 Dec 2026 — a repeat of one entry finds the first instead of recording a second.** The client makes one key when a person opens a sheet to enter money, and sends it with every try until the sheet is opened again. The whole request, key and details, is fixed when Save is tapped, so an entry held back while offline is sent as it was, whatever the sheet holds by then. These hold it, each under a partial unique index on `(business_id, request_key)`:

| Entry | Held on |
|---|---|
| Payment, cost, banking (`0043`) | `payment`, `expense` (§9), `banking_event` (§10.5) |
| Advance, and settling one | `advance`, `advance_settlement` |
| Deposit topped up or drawn on; released, kept or applied, from the release list or a rental's closing | `deposit_movement`. ⚑ Applying writes one movement for each due; the first carries the key |
| Offset | `offset_record` |
| Contribution, payout | `capital_contribution`, `partner_payout` |
| Write-off, and money recovered from one | `write_off`, `write_off_recovery` (not the payment it makes) |
| Waiver, late fee or other adjustment | `adjustment` |
| Charge after closing | `obligation`, and the `offset_record` when it is taken from the driver's fee in the same step |
| Correcting a payment | `payment_correction` |
| Vehicle loan | `vehicle_loan`, by `(vehicle_id, request_key)` because it has no `business_id` (§4.4), and the `capital_contribution` its down payment makes: the two are answered as the one entry they were |
| Loan payment | `loan_payment` (not the cost or payout it makes) |

- **The index decides.** Of two requests arriving together, the second waits for the first to commit and is then refused; if the first fails, the second is recorded.
- **The key is read before the write, and again after any refusal** *(GAP-279, GAP-288)*. Before, because the first save may have used up the very limit its repeat would be measured against, and the period and archive triggers run ahead of the index, so a month closed or a party archived since would refuse the repeat of something already saved. A partner who has left, or a rental cancelled since, is not asked about either. After, because a repeat sent before the first had finished finds nothing the first time, and is then refused by whichever check it meets, not only by the index. The failed transaction has rolled back by then. One helper does both (`domain/request-key.ts`); what the person may do is still checked first, every time.
- **The answer is the stored record's.** Details that differ from it are refused with 409 `REQUEST_KEY_REUSED`, never answered as saved. ⚑ Where an answer also carries a running figure (what is still held on the deposit, what is left of the advance, the due's status), a repeat gives it **as it stands now**. 
- **What was sent is compared, not what the record has become** *(GAP-279)*. Every detail of a request is compared, and one left out has to be left out again. A detail whose absence means one fixed thing (a payment is received, a cost is paid by the person signed in, nothing is taken from the driver's fee) is the same said or unsaid. Ids match whatever their case. Five tables keep, in `request_details`, what a request said that its row does not hold in the same form, because a later entry moves the figure or the server filled it in:

| `request_details` on | Holds | Because the row |
|---|---|---|
| `obligation` (charge after closing) | the amount, and whether to take it from the driver's fee | has its amount changed by a later late fee; shows no deduction when his credit covered the charge |
| `vehicle_loan` | the vehicle's price, when given | leaves it on the vehicle, where it can be edited |
| `adjustment` | the date, when given | always has one, and a repeat after midnight would be given another |
| `expense` | whether who bears it was left to the server | holds the answer worked out then; the vehicle's arrangement may since have changed |
| `deposit_movement` | which of the three requests made it: a movement, a release, a rental's closing | looks the same from any of them |

- **Sent and ignored.** An amount or a reason sent when refunding or applying a whole deposit (release or a rental's closing), the note on a late charge, and a driver or customer named on a cost that does not say the cost is theirs, are never used and never stored, the first time or after. A repeat that differs only there is the same entry. ⚑ Everything else that differs is refused.
- **One key is one entry in its table.** The same key on another kind of entry in that table is refused with the same 409: any two of the three deposit requests, a contribution and a loan with a down payment, an offset and a charge taken from a driver's fee. Kinds that share no table do not meet, so the client makes a key for each entry, not one for a session.
- **A first record that no longer counts is not "saved".** Once it is voided, replaced by an edit, or fully reversed, a repeat gets the same 409, saying it was saved, then changed or cancelled. A second row under the key is never written; entering it again from a newly opened sheet is a new key.
- **Scoped by business**, so one business's key can neither block another's write nor reveal it.
- **An entry changed or cancelled since is refused, not answered as saved** (F-2.2). That takes in a payment corrected in part, a loan whose down payment was undone, a charge whose deduction was undone, and a deposit applied to several dues when any one of its movements was undone: each movement after the first names the first in `applied_with_id`. ⚑ A late fee or a waiver on a charge is an entry of its own and leaves the charge as it was sent. ⚑ **Not yet put right: money recovered from a write-off.** Correcting the payment it made, in whole or in part, leaves the `write_off_recovery` row live at its first amount, so a repeat is still answered as saved. It records nothing twice. Cancelling the recovery itself is refused like the rest.
- **`NULL` means no protection.** It is every row from before `0043` or `0049`, every row the server writes for itself, and every request from an older copy of the app.
- **Not covered, because a repeat is refused by what the first one left:** the first deposit from a driver, a deposit put on hold, closing a rental, settling a loan, confirming a day, closing a month. An amount received on an incident replaces the figure before it, so a repeat changes nothing. Starting a rental is GAP-278's. The repeat records nothing more, but it is told why it was refused, not that it was saved.

**Overpayment and credit — the convention, GAP-5 checked against this table and found already correct here.** F-2.2 holds a surplus "as customer credit against the next due"; F-4.5 does the same for a driver. There is **no credit table and no credit balance column**. A credit is simply a payment that is not yet fully allocated:

```
credit = payment.amount_minor − SUM(payment_allocation.amount_minor)
```

⚑ **Except a payment behind a live `write_off_recovery`** *(INV-15, corrected v1.1.42, GAP-310)*. It is never allocated, so the sum above reads its whole amount as credit, and forward allocation spent it on the next due; it is money for a loss already taken. `recordWriteOffRecovery` mints one payment for each recovery, for the same amount, so a payment is all recovery or none. `lockCredit` (`domain/credit-forward.ts`) is the one place that says whose money may pay a due, and leaves it out. Voiding the recovery reverses its payment, so it never becomes credit. Rows allocated from one before this are left as they are; a close that takes one off a month nobody had does not call it credit.

A credit is consumed by allocating that same payment to an obligation raised later — which is why `allocated_on` exists separately from `payment.occurred_on`. A payment made in June can settle a due raised in July, and the allocation records when that happened.

*Why not a credit obligation in the other direction:* it would be a second representation of money already recorded, and the two would drift the first time one was corrected. An unallocated remainder cannot drift — it is arithmetic over rows that already exist.

The oldest-first preview (§6.5) must therefore surface **pre-existing credit** before proposing new allocations, or a customer in credit will be asked to pay twice.

```sql
-- Unapplied credit per party. Feeds the allocation preview and UC-74.
-- Voided allocations excluded (D-11/W-58) — an undone allocation must give
-- the credit back, not leave it permanently understated.
SELECT p.id, p.amount_minor - COALESCE(SUM(a.amount_minor), 0) AS credit_minor
  FROM payment p
  LEFT JOIN payment_allocation a
    ON a.payment_id = p.id AND a.voided_at IS NULL
 WHERE p.business_id = $1 AND p.status <> 'reversed'
   AND NOT EXISTS (SELECT 1 FROM write_off_recovery r      -- INV-15
                    WHERE r.payment_id = p.id AND r.voided_at IS NULL)
 GROUP BY p.id
HAVING p.amount_minor - COALESCE(SUM(a.amount_minor), 0) > 0
   FOR UPDATE OF p;
```

**⚑ D-15, GAP-5, 12 Aug 2026 — `SELECT … FOR UPDATE` on the payment row is new, and it is the one gap this convention actually had.** The design above was already correct; nothing wrote the forward allocation it describes, and `credit_minor` has no database guard of its own — a payment's unallocated remainder is arithmetic over rows that exist, not a checked balance. Two allocations against **different** obligations, drawn from the same payment concurrently, could between them exceed it without the lock. Locking the payment row for the duration of the allocating transaction closes that race the same way `assert_advances_settled` (§13) closes a comparable one for trip advances.

```sql
-- UC-93, W-36/W-37. A correction references the original; it never edits it (INV-21).
CREATE TABLE payment_correction (
  id                uuid PRIMARY KEY,
  payment_id        uuid NOT NULL REFERENCES payment(id),
  difference_minor  bigint NOT NULL CHECK (difference_minor > 0),  -- partial is the norm
  bearer            text NOT NULL CHECK (bearer IN ('back_to_arrears','absorbed_loss')),
                    -- W-37: a DECISION, never a silent default
  reason            text NOT NULL,
  receipt_message_id uuid,        -- if a receipt already went out, a correction is owed
  corrected_on      date NOT NULL,
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  created_by        uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX payment_correction_request_key_key ON payment_correction (business_id, request_key)
  WHERE request_key IS NOT NULL;
```

### 10.3 Adjustments, write-offs, offsets

```sql
-- UC-15, W-17. A waiver is a recorded adjustment, never a deletion.
CREATE TABLE adjustment (
  id              uuid PRIMARY KEY,
  business_id     uuid NOT NULL REFERENCES business(id),
  obligation_id   uuid NOT NULL REFERENCES obligation(id),
  adjustment_type text NOT NULL CHECK (adjustment_type IN
                    ('goodwill','rounding','agreed_discount','late_fee',
                     'extra_charge','waiver','auto_waiver')),
  amount_minor    bigint NOT NULL CHECK (amount_minor > 0),
  sign            smallint NOT NULL CHECK (sign IN (-1, 1)),
  reason          text,
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  created_by      uuid REFERENCES app_user(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  request_details jsonb,                     -- GAP-279, migration 0049: as sent (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX adjustment_request_key_key ON adjustment (business_id, request_key)
  WHERE request_key IS NOT NULL;

-- W-28 / INV-14. A SEPARATE TABLE, not an adjustment_type. They must never
-- share a bucket, and the surest way to guarantee that is to not share a table.
-- GAP-203/H-1/D2: no unique constraint on obligation_id, deliberately — a
-- partial write-off is a real business act, so a second (or third) live
-- write-off against the same obligation is legitimate, the same way two
-- waivers already are. `obligation.written_off_minor` is the running total.
CREATE TABLE write_off (
  id            uuid PRIMARY KEY,
  business_id   uuid NOT NULL REFERENCES business(id),
  obligation_id uuid REFERENCES obligation(id),
  party_type    text NOT NULL,
  party_customer_id uuid REFERENCES customer(id),
  party_driver_id   uuid REFERENCES driver(id),
  vehicle_id    uuid REFERENCES vehicle(id),      -- the loss belongs to a vehicle
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  reason        text NOT NULL,
  written_off_on date NOT NULL,
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  created_by    uuid REFERENCES app_user(id),
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX write_off_request_key_key ON write_off (business_id, request_key)
  WHERE request_key IS NOT NULL;

-- INV-15. A later payment is a RECOVERY against the write-off, not fresh income.
CREATE TABLE write_off_recovery (
  id            uuid PRIMARY KEY,
  write_off_id  uuid NOT NULL REFERENCES write_off(id),
  payment_id    uuid NOT NULL REFERENCES payment(id),
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),  -- W-35
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX write_off_recovery_request_key_key ON write_off_recovery (business_id, request_key)
  WHERE request_key IS NOT NULL;

-- W-2 / UC-56. The ONLY thing that moves both driver balances.
CREATE TABLE offset_record (
  id           uuid PRIMARY KEY,
  business_id  uuid NOT NULL REFERENCES business(id),
  driver_id    uuid NOT NULL REFERENCES driver(id),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  occurred_on  date NOT NULL,
  note         text,
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  created_by   uuid NOT NULL REFERENCES app_user(id),   -- an agreement between two people
  created_at   timestamptz NOT NULL DEFAULT now(),
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX offset_record_request_key_key ON offset_record (business_id, request_key)
  WHERE request_key IS NOT NULL;

CREATE TABLE offset_allocation (
  id            uuid PRIMARY KEY,
  offset_id     uuid NOT NULL REFERENCES offset_record(id) ON DELETE CASCADE,
  obligation_id uuid NOT NULL REFERENCES obligation(id),
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  -- W-58, migration 0024. No posted_period_id here, same as
  -- payment_allocation, so this table is not in assert_period_open()'s array
  -- and this void is never period-gated; the offset_record it belongs to
  -- carries its own posted_period_id and is gated there instead.
  voided_at     timestamptz,
  voided_reason text,
  voided_by     uuid REFERENCES app_user(id),

  -- W-58's all-or-nothing rule, as `offset_allocation_void_check`. Every
  -- other void-bearing block here carries its own copy; omitting it left
  -- this one still out of step with `0024` while claiming to be in step.
  CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND voided_reason IS NULL)
    OR (voided_at IS NOT NULL AND voided_by IS NOT NULL
        AND voided_reason IS NOT NULL AND voided_reason <> '')
  )
);
```

### 10.4 Held money — deposits and advances

```sql
-- §6.13. Money you hold is not money you earned. W-8 (driver), W-44 (customer).
CREATE TABLE deposit (
  id                uuid PRIMARY KEY,
  business_id       uuid NOT NULL REFERENCES business(id),
  party_type        text NOT NULL CHECK (party_type IN ('customer','driver')),
  party_customer_id uuid REFERENCES customer(id),
  party_driver_id   uuid REFERENCES driver(id),
  lease_id          uuid REFERENCES lease(id),
  daily_lease_id    uuid REFERENCES daily_lease(id),
  status            text NOT NULL DEFAULT 'held' CHECK (status IN
                      ('held','hold_window','released','applied','retained')),
  hold_release_date date,                          -- W-29: the fortnight after closure
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- The balance is the SUM of movements. There is no stored balance to drift.
CREATE TABLE deposit_movement (
  id            uuid PRIMARY KEY,
  deposit_id    uuid NOT NULL REFERENCES deposit(id),
  movement_type text NOT NULL CHECK (movement_type IN
                  ('taken','topped_up','reduced','applied','refunded','retained')),
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  occurred_on   date NOT NULL,
  reason        text,
  obligation_id uuid REFERENCES obligation(id),    -- when applied against what is owed
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  created_by    uuid REFERENCES app_user(id),
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  request_details jsonb,                     -- GAP-279, migration 0049: as sent (§10.2)
  applied_with_id uuid REFERENCES deposit_movement(id), -- GAP-279, migration 0049 (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX deposit_movement_request_key_key ON deposit_movement (business_id, request_key)
  WHERE request_key IS NOT NULL;

-- UC-53. Not a cost. Reconciled to zero, and INV-17 blocks trip closure until it is.
CREATE TABLE advance (
  id           uuid PRIMARY KEY,
  business_id  uuid NOT NULL REFERENCES business(id),
  driver_id    uuid NOT NULL REFERENCES driver(id),
  trip_id      uuid REFERENCES trip(id),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  issued_on    date NOT NULL,
  -- Whose pocket it came out of. Without this the cash position (§15) cannot
  -- tell which partner is down the money.
  issued_by_user_id uuid REFERENCES app_user(id),
  status       text NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open','part_settled','settled')),
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),  -- W-35
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id),
  -- 0051/GAP-353: the trip is this business's. NOT VALID, see below.
  FOREIGN KEY (trip_id, business_id) REFERENCES trip (id, business_id) NOT VALID
);
CREATE UNIQUE INDEX advance_request_key_key ON advance (business_id, request_key)
  WHERE request_key IS NOT NULL;

CREATE TABLE advance_settlement (
  id            uuid PRIMARY KEY,
  advance_id    uuid NOT NULL REFERENCES advance(id),
  kind          text NOT NULL CHECK (kind IN ('spent','returned','kept_as_fee')),
  amount_minor  bigint NOT NULL CHECK (amount_minor > 0),
  occurred_on   date NOT NULL,
  expense_id    uuid REFERENCES expense(id),
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX advance_settlement_request_key_key ON advance_settlement (business_id, request_key)
  WHERE request_key IS NOT NULL;
```

**An advance and its trip belong to one business** *(migration `0051`, GAP-353, 30 Dec 2026)*. `trip_id` alone said only that the trip exists. ⚑ The composite key is `NOT VALID`: every new row is checked, and a row stored before it is not. Such a row can still be settled and voided by its own business, because the key is looked at again only when `trip_id` or `business_id` changes. Closing or cancelling a trip reads only advances of the trip's own business, so an older bad row neither blocks the trip nor is settled with it. **Settling or voiding such a row does not make it pass:** it still names the other business's trip, validating the key checks every row, voided ones included, and nothing in the app clears an advance's trip (in a closed month the period trigger refuses the change as well). Each one has to be dealt with by hand before the key is validated (GAP-359). To find them:

```sql
SELECT a.id, a.business_id, a.status, t.id AS trip_id, t.business_id AS trip_business_id
  FROM advance a JOIN trip t ON t.id = a.trip_id
 WHERE t.business_id <> a.business_id;
```

### 10.5 Cash movement and partner money

```sql
-- UC-65, W-27, W-37. NOT called a deposit — that word is reserved (§1.4 of the flows).
CREATE TABLE banking_event (
  id                    uuid PRIMARY KEY,
  business_id           uuid NOT NULL REFERENCES business(id),
  from_user_id          uuid NOT NULL REFERENCES app_user(id),
  amount_recorded_minor bigint NOT NULL CHECK (amount_recorded_minor > 0),
  amount_counted_minor  bigint NOT NULL CHECK (amount_counted_minor >= 0),
  banked_on             date NOT NULL,
  destination           text NOT NULL,
  reference             text,
  -- INV-23: a pooled shortfall belongs HERE, not guessed onto a receipt.
  discrepancy_minor     bigint GENERATED ALWAYS AS
                          (amount_recorded_minor - amount_counted_minor) STORED,
  discrepancy_bearer    text CHECK (discrepancy_bearer IN
                          ('absorbed','unattributed','attributed_to_receipt')),
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),   -- W-35
  created_by            uuid REFERENCES app_user(id),
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id),
  request_key  uuid                          -- GAP-274, migration 0043 (§10.2)
);

CREATE UNIQUE INDEX banking_event_request_key_key ON banking_event (business_id, request_key)
  WHERE request_key IS NOT NULL;

-- UC-63. Never a cost of the vehicle.
CREATE TABLE partner_payout (
  id           uuid PRIMARY KEY,
  business_id  uuid NOT NULL REFERENCES business(id),
  user_id      uuid NOT NULL REFERENCES app_user(id),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  kind         text NOT NULL CHECK (kind IN ('payout','partner_settlement')),
  occurred_on  date NOT NULL,
  posted_period_id uuid NOT NULL REFERENCES accounting_period(id),
  belongs_to_period_id uuid REFERENCES accounting_period(id),  -- W-35
  request_key  uuid,                         -- GAP-279, migration 0049 (§10.2)
  voided_at    timestamptz,                  -- W-50: voided, never deleted
  voided_reason text,
  voided_by    uuid REFERENCES app_user(id)
);
CREATE UNIQUE INDEX partner_payout_request_key_key ON partner_payout (business_id, request_key)
  WHERE request_key IS NOT NULL;

-- UC-03, W-53. A vehicle operating cost to the owner; income to the manager.
CREATE TABLE management_fee_agreement (
  id                uuid PRIMARY KEY,
  vehicle_id        uuid NOT NULL REFERENCES vehicle(id),
  manager_user_id   uuid NOT NULL REFERENCES app_user(id),
  monthly_amount_minor bigint NOT NULL CHECK (monthly_amount_minor >= 0),
  effective_from    date NOT NULL,
  effective_to      date,
  EXCLUDE USING gist (
    vehicle_id WITH =, manager_user_id WITH =,
    daterange(effective_from, effective_to, '[]') WITH &&
  )
);
```

### 10.6 Opening balances

```sql
-- W-51 / UC-09. Never income, never an expense. A starting position.
CREATE TABLE opening_balance_batch (
  id           uuid PRIMARY KEY,
  business_id  uuid NOT NULL REFERENCES business(id) UNIQUE,   -- exactly one, ever
  go_live_date date NOT NULL,
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','committed')),
  committed_at timestamptz
);

CREATE TABLE opening_balance_entry (
  id                uuid PRIMARY KEY,
  batch_id          uuid NOT NULL REFERENCES opening_balance_batch(id),
  kind              text NOT NULL CHECK (kind IN
                      ('customer_due','driver_arrears','owed_to_driver',
                       'deposit_held','advance_outstanding','cash_held')),
  party_customer_id uuid REFERENCES customer(id),
  party_driver_id   uuid REFERENCES driver(id),
  party_user_id     uuid REFERENCES app_user(id),
  vehicle_id        uuid REFERENCES vehicle(id),
  amount_minor      bigint NOT NULL CHECK (amount_minor > 0),
  original_due_date date,        -- UC-78: ageing must be truthful from day one
  voided_at         timestamptz, -- ⚑ D-11/W-58: voided, never deleted
  voided_reason     text,
  voided_by         uuid REFERENCES app_user(id)
);
```

**⚑ D-11 reverses this table's own prior exemption, 12 Aug 2026.** It previously carried no void trio at all, on the stated reasoning that a draft entry is "replaced wholesale on every save, not a posted transaction under W-50" — correct as far as it went, but W-58 widens the *why* beyond W-50's posted-transaction test: even a pre-close row is worth a trace once F3's materialisation (§10.6's own reports) can already read it. **"Replaced wholesale" now means every live entry in the batch is voided, then the corrected set is inserted** — never a delete-and-reinsert — so a batch's entry history across repeated saves stays reconstructable, the same standard every other table in this document now meets.

**GAP-187, closed 12 Sept 2026.** This table names a party but carries no `posted_period_id` of its own, so migration 0031's archive-guard view (§13's companion, `archive_guarded_party_column`) structurally cannot see it the way it sees `obligation`/`deposit`/`advance`/`payment` — no trigger attaches here. A *committed* correction is still safe regardless: it materialises into exactly those trigger-guarded tables, so an archived party is refused there. What was missing was feedback on an ordinary *draft* save, which touches only this table and could name an archived party with nothing refusing it until the eventual commit, arbitrarily later. Closed at the application layer rather than by widening the trigger view — `saveOpeningBalance` (`domain/opening-balance.ts`) takes a `FOR SHARE` lock on each named driver/customer row before writing anything, the same lock strength (and the same "don't block ordinary readers of each other, only the archiver" reasoning) migration 0037's own triggers already use.

---

## 11. Messaging

```sql
CREATE TABLE message_template (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES business(id),
  name           text NOT NULL,
  language_code  text NOT NULL,                   -- W-22: matched pairs
  category       text NOT NULL DEFAULT 'utility',
  variable_count int NOT NULL,
  approved_at    timestamptz,
  UNIQUE (business_id, name, language_code)
);

CREATE TABLE message (
  id             uuid PRIMARY KEY,
  business_id    uuid NOT NULL REFERENCES business(id),
  trigger_type   text NOT NULL,     -- 'lease_confirmation' | 'rent_reminder' | …
  subject_type   text NOT NULL,     -- 'lease' | 'obligation' | 'payment' | 'trip'
  subject_id     uuid NOT NULL,
  stage          text NOT NULL,     -- 'before_3d' | 'on_due' | 'overdue' | 'once'
  recipient_type text NOT NULL CHECK (recipient_type IN ('customer','driver')),
  recipient_customer_id uuid REFERENCES customer(id),
  recipient_driver_id   uuid REFERENCES driver(id),
  recipient_number_at_time text NOT NULL,         -- UC-87: the number AT THE TIME
  template_id    uuid REFERENCES message_template(id),
  rendered_text  text,                            -- the final text, not a reference
  transport      text NOT NULL DEFAULT 'whatsapp',-- W-21: swappable
  status         text NOT NULL DEFAULT 'queued' CHECK (status IN
                   ('queued','suppressed','sending','sent','delivered','read','failed')),
  suppressed_reason text,                         -- INV-12: never a silent drop
  scheduled_for  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- INV-11. THE constraint. One send per trigger, enforced by the database so that a
-- retry, a restart or two overlapping schedules cannot produce two money messages.
CREATE UNIQUE INDEX one_message_per_trigger
  ON message (business_id, trigger_type, subject_type, subject_id, stage);

-- UC-87 / INV-13. Append-only. This is the audit log.
CREATE TABLE message_event (
  id          uuid PRIMARY KEY,
  message_id  uuid NOT NULL REFERENCES message(id),
  event       text NOT NULL CHECK (event IN
                ('queued','sending','sent','delivered','read','failed',
                 'suppressed','retried','sent_other_channel','handled_manually')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  detail      text
);

CREATE RULE message_event_no_update AS ON UPDATE TO message_event DO INSTEAD NOTHING;
CREATE RULE message_event_no_delete AS ON DELETE TO message_event DO INSTEAD NOTHING;
REVOKE UPDATE, DELETE ON message_event FROM PUBLIC;

-- C-5 precedence: business default → rental/vehicle override → recipient opt-in.
CREATE TABLE messaging_config (
  id           uuid PRIMARY KEY,
  business_id  uuid NOT NULL REFERENCES business(id),
  scope_type   text NOT NULL CHECK (scope_type IN ('business','vehicle','lease','recipient')),
  scope_id     uuid,
  message_type text NOT NULL,
  enabled      boolean NOT NULL DEFAULT true,
  days_before  int,
  UNIQUE (business_id, scope_type, scope_id, message_type)
);
```

### 11.1 What P14 adds — specified 13 September 2026, for migration `0041`

> **⚑ Number taken, 23 Dec 2026.** `0041` is now GAP-239's audit-trigger migration (`0041_audit_parties_and_vehicles.sql`, §12). P14's messaging migration takes the next free number when it is written; read every `0041` in this section as "P14's migration". The SQL below is unchanged otherwise.

**Not yet a migration.** §11 above is what `0001` created, and nothing has ever written to it. This is the shape the build migrates to; `use-cases.md` W-71–W-73 and `user-flows.md` ST-8 and INV-46–INV-50 own the behaviour, and `docs/evaluations/P14-MESSAGING-PLAN-2026-09-13.md` the sequencing.

**Three layers, each answering one question.**

| Table | Answers | Mutability |
|---|---|---|
| `message` | Was this person owed this message? One row per `(trigger, subject, stage)` — INV-11 | `status` moves; identity columns do not |
| `message_attempt` | What exactly was sent, to which number, and what became of it? | Snapshot immutable (INV-50); outcome only moves forward |
| `message_event` | What happened, in what order, and who did it? | Append-only (INV-13) |

**A row is not a delivery.** Cloudflare Queues delivers at least once, so the same `message` can reach two workers. What stops two sends is the claim: one transaction moves `message.status` from `queued` to `sending`, inserts the attempt and writes the `claimed` event, and `message_attempt_one_in_flight` refuses a second in-flight attempt for the same message. A claim nobody finishes is swept to `unknown` — never back to `queued` (INV-46).

**Enqueued inside a money transaction, the row is written with `ON CONFLICT (business_id, trigger_type, subject_type, subject_id, stage) DO NOTHING`** — index inference, because `one_message_per_trigger` is a standalone unique index and `ON CONFLICT ON CONSTRAINT` cannot name it (IG §4.3).

```sql
-- 0041 refuses to run over data it would reinterpret. Nothing has ever written these tables.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM message) OR EXISTS (SELECT 1 FROM message_event)
     OR EXISTS (SELECT 1 FROM message_template) OR EXISTS (SELECT 1 FROM messaging_config) THEN
    RAISE EXCEPTION '0041: messaging tables are not empty; this migration assumes no messaging data exists';
  END IF;
END $$;

-- message: new states, and the reasons they must carry. The constraint names are
-- Postgres's generated defaults for 0001's inline CHECK and UNIQUE — confirm against the catalogue.
ALTER TABLE message DROP CONSTRAINT message_status_check;
ALTER TABLE message ADD CONSTRAINT message_status_check CHECK (status IN
  ('queued','deferred_verification','suppressed','superseded','expired',
   'sending','sent','delivered','read','failed','unknown'));
ALTER TABLE message ALTER COLUMN recipient_number_at_time DROP NOT NULL;
ALTER TABLE message ADD CONSTRAINT message_number_unless_suppressed
  CHECK (recipient_number_at_time IS NOT NULL OR status = 'suppressed');   -- INV-12: "no number on file" is loggable
ALTER TABLE message ADD CONSTRAINT message_stop_has_reason
  CHECK (status NOT IN ('suppressed','superseded','expired')
         OR (suppressed_reason IS NOT NULL AND btrim(suppressed_reason) <> ''));
ALTER TABLE message ADD CONSTRAINT message_recipient_matches_type CHECK (
     (recipient_type = 'customer' AND recipient_customer_id IS NOT NULL AND recipient_driver_id IS NULL)
  OR (recipient_type = 'driver'   AND recipient_driver_id   IS NOT NULL AND recipient_customer_id IS NULL));
ALTER TABLE message ADD COLUMN last_published_at timestamptz;   -- the sweep re-publishes; the claim makes a duplicate harmless
CREATE INDEX message_dispatch ON message (business_id, status, scheduled_for);
CREATE INDEX message_subject  ON message (business_id, subject_type, subject_id);   -- "what was this person told"

-- One try. W-72, INV-46, INV-50.
CREATE TABLE message_attempt (
  id                  uuid PRIMARY KEY,
  business_id         uuid NOT NULL REFERENCES business(id),
  message_id          uuid NOT NULL REFERENCES message(id),
  attempt_no          int  NOT NULL CHECK (attempt_no >= 1),
  -- snapshot: immutable once written
  destination_number  text NOT NULL,
  sender_phone_number_id text NOT NULL,   -- which business number sent it (W-74); survives a reconnection
  template_id         uuid REFERENCES message_template(id),
  language_code       text NOT NULL,
  rendered_text       text NOT NULL,
  transport           text NOT NULL,
  config_snapshot     jsonb NOT NULL,     -- the scope row that allowed it: id, level, updated_by, updated_at
  requested_by        uuid REFERENCES app_user(id),   -- NULL = automatic; set = a person's resend
  claimed_at          timestamptz NOT NULL DEFAULT now(),
  -- outcome: provider id set once, outcome only forward
  provider_message_id text UNIQUE,
  outcome             text NOT NULL DEFAULT 'sending' CHECK (outcome IN
                        ('sending','unknown','sent','delivered','read','failed')),
  outcome_detail      text,
  outcome_at          timestamptz,
  UNIQUE (message_id, attempt_no)
);
CREATE UNIQUE INDEX message_attempt_one_in_flight ON message_attempt (message_id) WHERE outcome = 'sending';
REVOKE DELETE ON message_attempt FROM PUBLIC;

-- Delivery reports land here first. A duplicate stops at dedup_key; a report that arrives
-- before its attempt's provider id is recorded waits here and is applied afterwards.
CREATE TABLE message_webhook_inbox (
  id                  uuid PRIMARY KEY,
  kind                text NOT NULL CHECK (kind IN ('status','inbound')),
  dedup_key           text NOT NULL UNIQUE,        -- status: provider id + status + provider timestamp
  provider_message_id text,
  phone_number_id     text NOT NULL,               -- the receiving number; routes the event (INV-51)
  business_id         uuid REFERENCES business(id), -- resolved from phone_number_id; NULL = no connected business, never read by a tenant route
  sender_number       text,                        -- inbound only; the reply's content is not kept (W-45)
  payload             jsonb,                       -- status reports only
  received_at         timestamptz NOT NULL DEFAULT now(),
  applied_attempt_id  uuid REFERENCES message_attempt(id),
  applied_at          timestamptz,
  auto_replied_at     timestamptz
);
CREATE INDEX message_webhook_unapplied ON message_webhook_inbox (provider_message_id) WHERE applied_at IS NULL;

-- The log names every transition (D-19).
ALTER TABLE message_event ADD COLUMN attempt_id uuid REFERENCES message_attempt(id);
ALTER TABLE message_event ADD COLUMN actor_id   uuid REFERENCES app_user(id);   -- NULL = the system
ALTER TABLE message_event DROP CONSTRAINT message_event_event_check;
ALTER TABLE message_event ADD CONSTRAINT message_event_event_check CHECK (event IN
  ('queued','deferred_verification','released','expired','suppressed','superseded',
   'claimed','unknown','sent','delivered','read','failed',
   'resend_requested','sent_other_channel','handled_manually'));

-- Verification belongs to a number (W-71, INV-48); a person can be paused outside the precedence chain (UC-86).
ALTER TABLE driver   ADD COLUMN verified_number text, ADD COLUMN messaging_paused_at timestamptz;
ALTER TABLE customer ADD COLUMN verified_number text, ADD COLUMN messaging_paused_at timestamptz;

-- Rendering must be reproducible from data, not from code that later changes.
ALTER TABLE message_template ADD COLUMN body text NOT NULL;
ALTER TABLE message_template ADD COLUMN header_kind text NOT NULL DEFAULT 'none'
  CHECK (header_kind IN ('none','image'));

-- D-20, and provenance for UC-87's "who configured that trigger".
ALTER TABLE messaging_config
  DROP CONSTRAINT messaging_config_business_id_scope_type_scope_id_message_type_key;
ALTER TABLE messaging_config ADD CONSTRAINT messaging_config_one_per_scope
  UNIQUE NULLS NOT DISTINCT (business_id, scope_type, scope_id, message_type);
ALTER TABLE messaging_config
  ADD COLUMN updated_by uuid REFERENCES app_user(id),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN summary_cadence text CHECK (summary_cadence IN ('weekly','monthly'));

-- W-74: each business sends from its own WhatsApp account and number, in its own name.
-- Ids only. The access token is FleetSettle's own Meta system-user token (TS §8), never stored per business.
CREATE TABLE business_whatsapp_account (
  business_id       uuid PRIMARY KEY REFERENCES business(id),
  waba_id           text NOT NULL UNIQUE,
  phone_number_id   text NOT NULL UNIQUE,     -- one number, one business; the webhook routing key (INV-51)
  display_phone     text NOT NULL,
  display_name      text NOT NULL,
  reply_phone       text NOT NULL,            -- the monitored number W-45's auto-reply gives out
  connected_by      uuid NOT NULL REFERENCES app_user(id),
  connected_at      timestamptz NOT NULL DEFAULT now(),
  disconnected_at   timestamptz
);
-- A business created after this migration starts with messaging stopped too.
ALTER TABLE business_settings ALTER COLUMN messaging_kill_switch SET DEFAULT true;

-- W-71's hold window: 3 days, set by the owner 13 Sept 2026 — a wrong number is caught early in the rental.
ALTER TABLE business_settings ADD COLUMN verification_hold_days int NOT NULL DEFAULT 3
  CHECK (verification_hold_days > 0);

-- The live business starts with messaging stopped. It is switched on after QA, never by this deploy.
UPDATE business_settings SET messaging_kill_switch = true;
```

**`message_attempt_guard`**, a `BEFORE UPDATE` trigger — §13's convention, because a rule in a trigger cannot be forgotten by the next code path. It refuses any change to a snapshot column; refuses changing `provider_message_id` once set; and lets `outcome` move only forward: `sending` to anything; `unknown` to `sent`, `delivered`, `read` or `failed` when a late report proves what happened; `sent` to `delivered`, `read` or `failed`; `delivered` to `read`. `read` and `failed` are final. A report that would move an outcome backward stays in the inbox and changes nothing.

**Audit representation (D-19).** Every change to `message.status` or `message_attempt.outcome` writes exactly one `message_event` in the same transaction, named for the state reached — except `claimed` (into `sending`) and `released` (out of `deferred_verification`). A duplicate delivery report writes none, because it never passes the inbox.

**Stage grammar (D-21).** `stage := base [ ':' qualifier ] [ '#c:' payment_correction.id ]`

| Base | Qualifier | Used by |
|---|---|---|
| `once` | — | UC-80, UC-82, UC-83, UC-84, UC-110, the receipt corrections, the deposit release (subject the deposit) |
| `before_<n>d`, `on_due`, `overdue` | — | UC-81, one set per obligation |
| `summary` | `weekly:<period end date>` or `monthly:<YYYY-MM>`, in the business timezone | UC-85, subject the driver |
| `number` | the destination in E.164 | the verification message, subject the customer or driver |
| `photo` | `attachment.id` | UC-80's condition photos, subject the lease |

The `#c:` suffix is added only when a payment correction starts a new round (INV-49); the correction's id is what makes it deterministic. Stages are minted in one builder, never assembled at a call site.

**Why the pre-check.** Replacing the event `CHECK` and adding `NOT NULL` columns is safe only over empty tables. Every one of these tables is empty because nothing writes them, and the migration says so rather than assuming it — a `0041` run against a database where that has stopped being true fails loudly instead of reinterpreting someone's message history.

**Deliberately absent.** No void trio and no `replaces_id` on any messaging table, and none joins `assert_period_open()`: a message is correspondence, not a money record, and a closed month must never stop a receipt going out. Archive state is checked at send (FL INV-47), not by the archive guard — the question `0031` and `0037` both left open, answered.

**`payment_correction.receipt_message_id` finally gets a writer.** It has existed since `0001`; `correctPayment` fills it inside its own transaction with the payment's receipt message (W-73).

**One business, one account (W-74).** Every attempt sends from its own business's `phone_number_id`, recorded on the attempt, so a later reconnection to a different number never rewrites which number sent what. A business with no connected account has no message rows written for it. A webhook event names the business only through its receiving `phone_number_id`, and a provider id in that event is applied only when its attempt belongs to the same business (INV-51) — a mismatch stays in the inbox, unapplied. The token that sends for every business is one FleetSettle system-user token in the environment; nothing per business in Postgres is a secret.

---

## 12. Attachments and audit

```sql
CREATE TABLE attachment (
  id           uuid PRIMARY KEY,
  business_id  uuid NOT NULL REFERENCES business(id),
  kind         text NOT NULL CHECK (kind IN
                 ('condition_handover','condition_return','expense_receipt',
                  'odometer','incident','ticket')),
  r2_key       text NOT NULL UNIQUE,
  content_type text NOT NULL,
  size_bytes   int NOT NULL,
  subject_type text NOT NULL,          -- W-30: the handover/return SET is one artefact
  subject_id   uuid NOT NULL,
  uploaded_by  uuid REFERENCES app_user(id),
  uploaded_at  timestamptz NOT NULL DEFAULT now()
);

-- W-50 / INV-28 / UC-97. Readable FROM the record, not only down a global log.
CREATE TABLE audit_log (
  id           bigserial PRIMARY KEY,
  business_id  uuid NOT NULL,
  table_name   text NOT NULL,
  record_id    uuid NOT NULL,
  action       text NOT NULL CHECK (action IN ('insert','update','void')),
  changed_by   uuid REFERENCES app_user(id),
  changed_at   timestamptz NOT NULL DEFAULT now(),
  before_json  jsonb,
  after_json   jsonb
);

CREATE INDEX audit_by_record ON audit_log (table_name, record_id, changed_at DESC);
CREATE RULE audit_log_no_update AS ON UPDATE TO audit_log DO INSTEAD NOTHING;
CREATE RULE audit_log_no_delete AS ON DELETE TO audit_log DO INSTEAD NOTHING;
```

**A7/GAP-16, migration `0013`, tightens `attachment` while it held its first row** — the void trio (W-50), a tenant-scoped live-subject index (no index on `subject_type`/`subject_id` existed before this), and two `CHECK`s a table with real rows could no longer add cheaply:

```sql
ALTER TABLE attachment
  ADD COLUMN voided_at     timestamptz,
  ADD COLUMN voided_reason text,
  ADD COLUMN voided_by     uuid REFERENCES app_user(id);

ALTER TABLE attachment
  ADD CONSTRAINT attachment_void_consistency CHECK (
    (voided_at IS NULL AND voided_by IS NULL AND voided_reason IS NULL)
    OR (voided_at IS NOT NULL AND voided_by IS NOT NULL
        AND voided_reason IS NOT NULL AND voided_reason <> '')
  );

ALTER TABLE attachment ADD CONSTRAINT attachment_size_positive CHECK (size_bytes > 0);

ALTER TABLE attachment ADD CONSTRAINT attachment_content_type_allowed CHECK (
  content_type IN ('image/jpeg', 'image/png', 'image/webp')
);

-- Every combination the schema will ever legally hold, not only the one
-- pair A7's own API accepts — "legal in the database" and "supported by
-- this branch's API" are two separate gates (A7's plan, decision 5).
ALTER TABLE attachment ADD CONSTRAINT attachment_kind_subject_type_pair CHECK (
  (subject_type = 'expense' AND kind = 'expense_receipt')
  OR (subject_type = 'lease' AND kind IN ('condition_handover', 'condition_return'))
  OR (subject_type = 'incident' AND kind = 'incident')
  OR (subject_type = 'odometer_reading' AND kind = 'odometer')
  OR (subject_type = 'post_closure_charge' AND kind = 'ticket')
);

CREATE INDEX attachment_subject_live
  ON attachment (business_id, subject_type, subject_id, uploaded_at DESC)
  WHERE voided_at IS NULL;
```

`attachment` stays outside `assert_period_open()`'s array and `write_audit_log()`'s discovery loop — it carries no `posted_period_id`, so it is not a money table by this document's own definition (§13). The consequence is deliberate, not a gap: **attachment writes are neither period-gated nor audit-logged.**

**⚑ D-11 gives four more tables this exact shape, 12 Aug 2026.** `vehicle_day_allocation` (§4.1), `payment_allocation` (§10.2) and `opening_balance_entry` (§10.6) carry no `posted_period_id` either, so W-58's widened void policy does not pull them into `assert_period_open()`'s array or `write_audit_log()`'s discovery loop — their own `voided_at`/`voided_reason`/`voided_by` **is** the forensic trail, read directly off the row, the same as `attachment`'s. `day_record` is the one exception worth naming: it already carries `posted_period_id` and was already in the array, so it gained the void trio (§7) but needed no new attachment — it was audit-logged before this change and stays audit-logged now.

**Retention decided 11 Aug 2026 — GAP-107, D-10.** Nothing stated how long an `attachment` row or its R2 object should live, and the table had no archival column — an omission recorded as one, not an assumption the first purge job would have encoded by accident. Decided: **kept indefinitely.** Condition photos and expense receipts are dispute evidence, and a dispute can surface months or years after the record it concerns; no archival column is added, no purge job is planned, and `attachment` keeps the shape above unchanged. Storage volume at this business's scale is negligible against the cost of losing evidence for a closed disagreement. Revisit only if evidence of real storage cost, or a legal retention limit, ever makes "forever" wrong — neither is true today.

**`write_audit_log()` (migration `0002`) attaches itself by discovery, not by a hand-maintained list**: it walks every table carrying `posted_period_id` and attaches to each. `business_member` carries no such column — it is not a money table — so the discovery loop has never covered it, and **who granted or revoked a role has been recorded nowhere** (GAP-53). The fix is one explicit attachment, since `write_audit_log()` reads only `NEW.business_id` and `NEW.id`, both present on this table already:

```sql
-- GAP-53. Outside the posted_period_id discovery loop by design (not a money
-- table), so it needs the one thing that loop exists to avoid: a hand-written
-- attachment. Worth remembering next time a table is added that should be
-- audited for a reason other than money — the loop will not find it either.
CREATE TRIGGER business_member_audit
  AFTER INSERT OR UPDATE ON business_member
  FOR EACH ROW EXECUTE FUNCTION write_audit_log();
```

**The note above came due, 23 Dec 2026 (GAP-239, migration `0041`).** `driver`, `customer` and `vehicle` carry no `posted_period_id`, so the loop never covered them either — harmless while nothing ever changed a name, a number or a registration after creation, a real gap the moment FL F-1.12 made them editable: a corrected NIC would have left no record of what it used to say, or who changed it. The same hand-written attachment, once per table, `AFTER INSERT OR UPDATE`. **Not** added to `assert_period_open()`'s array — these are master data, not money facts, and correcting a name in December must still work after November has closed; the §13 drift query checks only `posted_period_id` tables, so it is unaffected. Rows created before `0041` have no insert entry: their trail starts at their first edit. **Corrected after review, 23 Dec 2026:** the claim that INSERT records "who created it" was not yet true for drivers and customers — their create, and a driver's unlink, wrote outside a transaction, where `withActor` sets no `fleetsettle.actor_id`, so `changed_by` was NULL ("the system"). All three now run inside one, as every other write to these tables already did, and a test asserts the actor on each. Snapshots are `to_jsonb` of the row: snake_case keys, `bigint` as a JSON number, `date` as `YYYY-MM-DD` — what the client's change-history sheet reads, pinned by its own integration test. `auditedTableNameSchema` (the audit-log route's own table list) gains the three names, so the trail is readable from the record (FL F-8.6).

```sql
CREATE TRIGGER driver_audit   AFTER INSERT OR UPDATE ON driver   FOR EACH ROW EXECUTE FUNCTION write_audit_log();
CREATE TRIGGER customer_audit AFTER INSERT OR UPDATE ON customer FOR EACH ROW EXECUTE FUNCTION write_audit_log();
CREATE TRIGGER vehicle_audit  AFTER INSERT OR UPDATE ON vehicle  FOR EACH ROW EXECUTE FUNCTION write_audit_log();
```

**`business_settings` needs its own writer, 25 Dec 2026 (GAP-242, migration `0042`, D-23).** Its primary key is `business_id` and it has no `id`, so `write_audit_log()` would raise on every write, including the one that creates a business. `write_business_settings_audit()` files the entry with `record_id = business_id` — one settings row per business, so the business is the record — and reuses `audit_actor()`, as `write_platform_admin_audit()` (§13) does. It differs from the shared writer in two ways: there is no `void` action, because the table has no `voided_at`; and an `UPDATE` that changes nothing writes no entry. Snapshots have the same `to_jsonb` shape.

- **Actor.** F-1.13's change already runs in a transaction, so it names the owner. The row F-0.1 inserts has a NULL actor when the creator makes the business directly, because that route runs before a user id is resolved — the same as `business_member`'s entry beside it — and names the approving admin when a creation request is approved.
- **Existing rows** have no insert entry; their trail starts at the first change, whose `before_json` holds the figures as they stood.
- **Not readable through the app yet.** `auditedTableNameSchema` does not list this table, deliberately: the audit-log route is open to managers, and these figures are the owners' (FL §2.3). Adding it means adding it to that route's owners-only set in the same change.

```sql
CREATE TRIGGER business_settings_audit
  AFTER INSERT OR UPDATE ON business_settings
  FOR EACH ROW EXECUTE FUNCTION write_business_settings_audit();
```

---

## 13. Triggers that carry the remaining invariants

Five rules cannot be expressed as a constraint and need a trigger. They are listed together because they are the places where the schema stops defending itself.

```sql
-- INV-10. No write may touch a closed accounting period.
CREATE OR REPLACE FUNCTION assert_period_open() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM accounting_period
             WHERE id = NEW.posted_period_id AND status = 'closed') THEN
    RAISE EXCEPTION 'accounting period % is closed; post to the open period with '
                    'belongs_to_period_id set (W-35)', NEW.posted_period_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
-- Attached below. A function with no trigger enforces nothing.

-- INV-16. Shares must total exactly 100% on any date they are in force.
CREATE OR REPLACE FUNCTION assert_shares_total() RETURNS trigger AS $$
DECLARE total int;
BEGIN
  SELECT COALESCE(SUM(share_bp),0) INTO total FROM ownership_share
   WHERE vehicle_id = NEW.vehicle_id
     AND daterange(effective_from, effective_to, '[]') @> NEW.effective_from;
  IF total <> 10000 THEN
    RAISE EXCEPTION 'ownership shares total % bp on %, must be 10000',
                    total, NEW.effective_from;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
-- CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED, so a multi-row change is legal.

-- INV-17. A trip cannot close with an unreconciled advance against it.
CREATE OR REPLACE FUNCTION assert_advances_settled() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'closed' AND EXISTS (
       SELECT 1 FROM advance
        WHERE trip_id = NEW.id
          AND business_id = NEW.business_id      -- 0051, GAP-353
          AND status <> 'settled'
          AND voided_at IS NULL) THEN            -- 0051: a voided advance is not against the trip
    RAISE EXCEPTION 'trip % has an unreconciled driver advance (INV-17)', NEW.id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- INV-26. Any split must sum exactly to its parent.
CREATE OR REPLACE FUNCTION assert_split_sums() RETURNS trigger AS $$
DECLARE parent bigint; parts bigint;
BEGIN
  SELECT excess_amount_minor INTO parent FROM mileage_assessment WHERE id = NEW.assessment_id;
  SELECT COALESCE(SUM(apportioned_excess_minor),0) INTO parts
    FROM mileage_assessment_split WHERE assessment_id = NEW.assessment_id;
  IF parts <> parent THEN
    RAISE EXCEPTION 'split total % <> assessment % (INV-26)', parts, parent;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

-- INV-31. A11/GAP-53's prerequisite: revoking or demoting the business's only
-- active owner locks it out with nothing able to undo it — no endpoint could
-- ever grant again. Fires on UPDATE only, not INSERT: an INSERT can only
-- ever add a row, so by itself it can never reduce a business's active-owner
-- count to zero — every real removal path is an UPDATE that sets
-- revoked_at. A role change is revoke-and-grant, two statements in one
-- transaction (never an in-place UPDATE — that would lose the history), so
-- this must be deferred exactly as assert_shares_total is: an immediate check
-- would reject the revoke half before the grant half lands.
CREATE OR REPLACE FUNCTION assert_business_has_owner() RETURNS trigger AS $$
DECLARE remaining int;
BEGIN
  SELECT count(*) INTO remaining FROM business_member
   WHERE business_id = NEW.business_id
     AND role IN ('owner','owner_manager')
     AND revoked_at IS NULL;
  IF remaining = 0 THEN
    RAISE EXCEPTION 'business % would have no active owner or owner-manager (INV-31)',
                    NEW.business_id;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
-- CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED, so revoke-then-grant lands as one legal transaction.

-- INV-40, added 18 Aug 2026. The platform tier's identical failure one level
-- up from INV-31/assert_business_has_owner — the moment admin administration
-- exists, the first thing it enables is the last admin revoking themselves
-- and locking the tier out permanently, with no higher authority able to
-- restore it, only hand-run SQL against production. Same shape, same
-- reasoning, same UPDATE-only/deferred rationale as assert_business_has_owner.
CREATE OR REPLACE FUNCTION assert_platform_has_admin() RETURNS trigger AS $$
DECLARE remaining int;
BEGIN
  SELECT count(*) INTO remaining FROM platform_admin WHERE revoked_at IS NULL;
  IF remaining = 0 THEN
    RAISE EXCEPTION 'the platform would have no active admin (INV-40)';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
-- CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED, so a re-grant (necessarily an
-- in-place UPDATE — platform_admin's PK is user_id itself, §3.2) lands as one legal
-- transaction rather than being rejected mid-write.
```

### 13.1 Attaching them — the step that is easy to skip

**A function with no trigger enforces nothing.** An earlier draft of this document defined all four functions and attached none of them, listing the attachments as a prose comment instead. Every table was created, every check passed, and four invariants that §14 claimed as database-enforced were silently inert. It was invisible until the schema was executed and `pg_trigger` was counted.

```sql
-- INV-10. Every table carrying posted_period_id.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'obligation','payment','expense','adjustment','write_off','write_off_recovery',
    'offset_record','deposit_movement','advance','advance_settlement','banking_event',
    'partner_payout','capital_contribution','day_record','mileage_assessment',
    'payment_correction','incident_recovery','insurance_claim','trip']
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I_period_open BEFORE INSERT OR UPDATE ON %I '
      'FOR EACH ROW EXECUTE FUNCTION assert_period_open()', t, t);
  END LOOP;
END $$;

-- The array above is a hand-maintained list, which is exactly the kind of thing that
-- drifts silently: a new money table gets posted_period_id and nobody adds it here, so
-- it accepts writes into a closed period forever. Assert the two agree, in CI.
-- Expected: zero rows.
SELECT c.relname AS table_missing_period_trigger
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND a.attname = 'posted_period_id' AND NOT a.attisdropped
   AND NOT EXISTS (SELECT 1 FROM pg_trigger g
                    WHERE g.tgrelid = c.oid AND NOT g.tgisinternal
                      AND g.tgname = c.relname || '_period_open');

-- INV-16. Deferred, so a 60/40 change lands as one legal transaction.
CREATE CONSTRAINT TRIGGER ownership_shares_total
  AFTER INSERT OR UPDATE ON ownership_share
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_shares_total();

-- INV-17.
CREATE TRIGGER trip_advances_settled
  BEFORE UPDATE ON trip
  FOR EACH ROW EXECUTE FUNCTION assert_advances_settled();

-- INV-26. Deferred, so the parts may be inserted one at a time.
CREATE CONSTRAINT TRIGGER split_sums
  AFTER INSERT OR UPDATE ON mileage_assessment_split
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_split_sums();

-- INV-31. UPDATE only — an INSERT can never by itself remove the last owner.
-- Deferred, so a role change (revoke, then grant — two statements) lands as
-- one legal transaction rather than being rejected on its own revoke half.
CREATE CONSTRAINT TRIGGER business_has_owner
  AFTER UPDATE ON business_member
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_business_has_owner();

-- INV-40, added 18 Aug 2026. Deferred for the identical reason business_has_owner
-- is: a re-grant after a revoke is one UPDATE (platform_admin's PK is user_id,
-- §3.2 — no two-row trick available to it the way business_member's is).
CREATE CONSTRAINT TRIGGER platform_has_admin
  AFTER UPDATE ON platform_admin
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION assert_platform_has_admin();

-- W-67, added 18 Aug 2026. Mirrors business_member_audit's own reasoning
-- above: platform_admin's grant/revoke history must not depend on every
-- future admin endpoint remembering to write it by hand. self_action isn't
-- computable by a generic diff — it needs the acting admin's own id compared
-- against the row changing — so this is purpose-built rather than a reuse
-- of write_audit_log(), which also requires business_id, absent here.
CREATE OR REPLACE FUNCTION write_platform_audit_log() RETURNS trigger AS $$
BEGIN
  INSERT INTO platform_audit_log (action, subject_id, actor_id, self_action)
  VALUES (
    CASE WHEN NEW.revoked_at IS NOT NULL THEN 'admin_revoked' ELSE 'admin_granted' END,
    NEW.user_id,
    current_setting('app.actor_id')::uuid,
    current_setting('app.actor_id')::uuid = NEW.user_id
  );
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER platform_admin_audit
  AFTER INSERT OR UPDATE ON platform_admin
  FOR EACH ROW EXECUTE FUNCTION write_platform_audit_log();
```

**Both deferred triggers must be `DEFERRABLE INITIALLY DEFERRED`, and that is not a detail.** Shares are checked at commit because a 60/40 split is two inserts that are individually invalid — a non-deferred trigger would reject the first one and make a legal change impossible. The same holds for a mileage split across two periods, and for a role change against `business_member` or `platform_admin`.

**Verification, after any migration:**

```sql
SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal;  -- expect 70 (at 0051)
```

**⚑ Corrected 18 Aug 2026 — this read "expect 18" against a schema that, measured directly against QA (`br-square-sound-afb68wft`), carries 43 today, not 18.** The 18 in the original count was only ever the `_period_open` array's own length; it was never the total `pg_trigger` count even when first written, since `write_audit_log()`'s discovery loop (§12) attaches a matching `_audit` trigger to the same tables, plus `business_member_audit`, `business_has_owner`, `ownership_shares_total`, `trip_advances_settled` and `split_sums` besides. **Measuring it precisely found a second, independent drift**, not only a stale total: the live database carries **19** `_period_open`/`_audit` table pairs, not 18 — `trip` has both triggers live (consistent with INV-30 and `trip.posted_period_id`) but was missing from the array immediately above, silently, exactly the failure mode CLAUDE.md names by its own history ("the list is hand-maintained and has drifted once already"). Added back above. The full count: 19 period-open + 19 matching audit + `business_member_audit` + 4 others (`business_has_owner`, `ownership_shares_total`, `trip_advances_settled`, `split_sums`) = 43, **measured, not assumed** — this document's own convention for exactly this class of error. Plus the two added here (`platform_has_admin`, `platform_admin_audit`), **45**. Whoever next adds a trigger should re-run both this query and the `table_missing_period_trigger` check above rather than trust either comment. **⚑ Corrected again 23 Dec 2026 — measured, 60.** Re-run against the shared test branch, which holds exactly `0001`–`0041`: **60**. Migration `0041` adds three (`driver_audit`, `customer_audit`, `vehicle_audit`), so the schema stood at **57** at `0040` — this line's 45 had already drifted by twelve through migrations `0029`–`0040` without anyone re-running it, which is the reason the instruction above exists. **Re-measured 25 Dec 2026 — 61** on the shared test branch at `0001`–`0042`: `0042` adds one, `business_settings_audit`. **Measured again 29 Dec 2026 — 68**, on an empty database built from `0001`–`0044`: `0043` adds none, `0044` adds seven (§13.2).

**INV-18 (deposit not settled before the closure summary is shown)** is the one deliberately left to the application: it is a workflow-ordering rule, not a data rule, and a trigger would enforce it against imports and fixtures too.

**⚑ Corrected 19 Aug 2026 — the mechanism above was never built the way this paragraph described.** `lease.closure_summary_shown_at` is never written by any code path (grepped every write to the `lease` table, api/src — confirmed while fixing GAP-141/F-4, a live QA finding). `api/src/domain/lease-closure.ts`'s own comment on `getLeaseClosureSummary` states the actual, deliberate mechanism plainly: "INV-18 itself is enforced by this endpoint simply existing to be called (and being called) before `settleLeaseDeposit`, not by a stored flag." That is real reasoning, not an oversight left unrecorded — it just never made it back into this document, so the two disagreed for however long P5+ has been built. **The column stays** (dropping it is a separate decision nobody has asked for, and a future session may yet want the stronger, server-enforced version this paragraph originally specified) — but it is unused today, and `settleLeaseDeposit` has no check against it. The practical consequence: the five-step wizard's own ordering is what protects a real user, but nothing stops a direct API call from settling a deposit that was never shown its own closure summary first.

### 13.2 The archived-vehicle guard *(migration `0044`, GAP-264, INV-53)*

`assert_vehicle_not_archived()` is a `BEFORE INSERT` trigger function that reads the vehicle `FOR SHARE`; archiving takes the same row `FOR UPDATE`, so an archive and a booking made at the same moment cannot both succeed.

| Table | Argument | Refused with |
|---|---|---|
| `lease`, `daily_lease`, `trip` (and `trip` on `hold` → `booked`) | none | `FS002`, whatever the date |
| `expense` (not `finance`), `incident`, `day_record` | the row's own business-date column | `FS003`, when that date is after `archived_on` |

`finance` is the interest half of a loan payment, not a cost somebody enters. A row with `replaces_id` on the same vehicle passes when it is dated no later than the row it replaces, so a correction always works (W-50). **An `expense` with an `incident_id` passes whatever its date** when that incident is on the same vehicle, in the same business, and has `occurred_on` no later than `archived_on` (F-3.4; awaiting the owner, FL ST-1). The function checks all three itself, because the foreign key that also ties an incident to its vehicle is checked only after it. No other `UPDATE` is guarded, so voiding, closing, cancelling and confirming an existing card are untouched. **A new table that is new work on a vehicle has to be added by hand** — nothing in the catalogue can tell it from a table that records money already owed.

The guard runs before any unique index, so a retried cost whose first try was saved before the archive would read as refused. `createExpense` looks the request key up on `FS003` as well, and returns the first record (§10.2).

### 13.3 The one-rental-at-a-time guard *(migration `0047`, GAP-278, INV-29)*

`assert_lease_days_free()` is a `BEFORE INSERT` and `BEFORE UPDATE OF vehicle_id, status, start_date, end_date` trigger on `lease`. It locks the vehicle row `FOR NO KEY UPDATE`, then looks for another rental with any of the same days, and refuses with `FS004` (409 `LEASE_OVERLAPS`). Of two starts at the same moment the second waits on the lock and then sees the first.

**The days a rental has** are `lease_claimed_days(status, start_date, end_date)`:

| Rental | Days |
|---|---|
| `draft`, or `closed` with no `end_date` | none |
| no `end_date` | from `start_date` on |
| `active` | `start_date` up to the day before `end_date`, and always its first day |
| `closing`, `closed` | `start_date` up to the day before `end_date`; none if that is its first day |

The last day is left out because a rental starting on it takes it (W-46). A running one-day rental keeps its day, or two could be started on it.

- **An update that keeps the first day answers only for the days it adds at the end.** Two rentals that overlapped before `0047` can each still be billed, closed or shortened; neither can grow over the other. Where the first day or the vehicle changes, all the rental's days are checked, unless they are all days it already had on that vehicle. Nothing in the application changes either.
- **The same lock covers a trip or a daily lease being entered.** Their archive guard (§13.2) takes the vehicle `FOR SHARE`, which waits. That is why `startLease` need only look at days past the horizon.
- **Trigger names matter.** Postgres fires them in name order, and `lease_days_free_*` must come before `lease_vehicle_archive_guard`: two starts that each held the weaker lock first would wait for each other.
- **What it does not cover:** overlaps already in the table, and any other arrangement on the same day. Those are the calendar index's, where the rental's days are on it, and the application's elsewhere: `findLeaseOverlappingRange`, for a trip booked and a hold confirmed. It asks `lease_claimed_days`, closed rentals included *(GAP-334)*, and adds the last day in two cases: ⚑ until a rental is closed, its `end_date` is its own against a trip; ⚑ and a closed rental whose `end_date` is its `start_date` keeps that day against a trip, though another rental may start on it.
- **A rental's last day moving later is the other direction, and the application's too** *(GAP-346, GAP-320)*. `closeLease` and `recordOffRoad` are the only writes that move it; renewing does not. After updating the row each calls `takeAddedLeaseDays`, which asks `findFirstDayTaken` about the days after the old `end_date`. A close leaves out the new last day (W-46); ⚑ an extension does not. Adding days makes this trigger lock the vehicle, so a trip being booked at that moment waits, and the look comes after the lock. One case takes no lock, a one-day rental extended by one day, because its range above does not change; the calendar index refuses there. A rental that adds no days is not asked about.
- **What has a day, for a rental, is more than the calendar's rows** *(GAP-396)*. `findFirstDayTaken` takes the earliest of three, for a start, a late close and an extension: a live row that is neither a hold nor a rental's (past the horizon, the daily lease's own dates); a day with a hold that `planLeaseDays` would reserve for a daily lease if the hold were gone; and a live card in a `ran_` state. The second leaves out the asking rental, whose dates cover the day already when it is asked, ⚑ a card in `did_not_run`, and ⚑ from today on, a driver with `voided_at` set, as the restore after a hold does (`user-flows.md` F-5.5). It needs no lock beyond this trigger's: placing a hold takes the vehicle `FOR SHARE`, and a day recorded as run at that moment was the daily lease's already.

**Cancelled before it started** *(GAP-278, F-2.6)*: `status = 'closed'` with `end_date` the day before `start_date`. No close can produce that, so it needs no column, and every reader that goes by dates finds no days, `lease_claimed_days` included. `neverRan` (shared) and `RENTAL_NEVER_RAN` (SQL) are the two places that name it; the first-entry query, the vehicle's latest reading and its history leave such a rental out. Its rent obligation stays, reduced by an `agreed_discount` in the open month, because a void is refused once the month it was posted in has closed (`0008`). Not a `waiver`: UC-77 counts those as goodwill given. The writes that would bring its days or its due back refuse it (`domain/cancelled-rental.ts`): an adjustment on its rent or the void of one, renew, a mileage reading, a new incident, *extend* and *credit days* on an incident already open, and a post-closure charge. Its deposit goes to `hold_window` with today as `hold_release_date`.

**Some pairs of saves can still deadlock** (read from the code, not produced). A starting rental takes the vehicle row, then its days, and so does one that is given more days (GAP-346): its own `lease` row first, `FOR UPDATE`, then the vehicle row, then the days. These take two of them the other way round:

| Save | First | Then |
|---|---|---|
| Confirming a trip hold | a closed rental's last day, if the trip takes it, and the hold's own days, as they become a booking | the vehicle row, when the trip's status changes and `0044`'s guard reads it |
| A daily-lease day that has no card: confirming it, the nightly job, or opening Home | the day | the vehicle row |
| Opening an incident on a rental, while that rental is closed late or extended | the vehicle row, for `0044`'s guard | the `lease` row, for the foreign key |
| Recording a cost against an incident, while that incident extends its rental | the vehicle row, for `0044`'s guard | the `incident` row, for the foreign key; an extension holds it before the rest |

Postgres ends one of the two, which is rolled back whole. The request answers 409 `TRY_AGAIN`: nothing was recorded, try again. The job and Home log it, and make the card the next time. **Declined for now: one lock order everywhere** — it changes how confirming a day and a trip lock, and needs a review of its own.

---

## 14. The invariant enforcement map

Every invariant in `user-flows.md` §5, and where it actually lives.

| INV | Enforced by | Level |
|---|---|---|
| 1 one arrangement per vehicle-day | `one_arrangement_per_vehicle_day` unique index | **DB** |
| 2 earned ≠ received | `day_record.earned_minor` vs `obligation.settled_minor` (§1.3) | **Schema shape** |
| 3 two driver balances, offset only | `obligation.direction` + `offset_record` | **Schema shape** |
| 4 held money never income | `deposit`, `advance` are separate tables, absent from every P&L query | **Schema shape** |
| 5 borne-by ≠ us excluded from profit | `expense_profit` partial index; every P&L filters `borne_by='us'` | **Query + index** |
| 6 did-not-run raises zero | `CHECK (state <> 'did_not_run' OR earned_minor = 0)` | **DB** |
| 7 rent fixed, mileage one-directional | `CHECK (excess_km >= 0)`; rent on `billing_period` | **DB** |
| 8 allowance = limit × days | `days_count` generated column; allowance written at generation | **DB** |
| 9 combined ≤ separate excess | Property test — arithmetic, not storage | **Test** |
| 10 closed period immutable | `assert_period_open()` trigger + `belongs_to_period_id` | **DB** |
| 11 one message per trigger | `one_message_per_trigger` unique index | **DB** |
| 12 re-check at dispatch | `message.suppressed_reason` + dispatch job | **App + audit** |
| 13 message log append-only | RULEs + revoked grants on `message_event` | **DB** |
| 46 no automatic resend of a possibly-delivered attempt | `message_attempt_one_in_flight` partial unique index + claim transaction + sweep to `unknown` (§11.1) | **DB + App** — *specified, unbuilt* |
| 47 final send checks | queue consumer, immediately before creating an attempt | **App + audit** — *specified, unbuilt* |
| 48 verification bound to the number | `verified_number` compared with the current `mobile`; set only from a delivery report for a matching destination | **App** — *specified, unbuilt* |
| 49 deterministic reversal round | stage suffix `#c:<payment_correction.id>` under `one_message_per_trigger` | **DB** — *specified, unbuilt* |
| 50 immutable attempt snapshot | `message_attempt_guard` trigger | **DB** — *specified, unbuilt* |
| 51 webhook events stay inside the receiving business | `business_whatsapp_account.phone_number_id` UNIQUE + an event applied only when its attempt's `business_id` matches | **DB + App** — *specified, unbuilt* |
| 14 waiver ≠ write-off | Two separate tables, never unioned | **Schema shape** |
| 15 recovery links to write-off | `write_off_recovery.write_off_id` NOT NULL | **DB** |
| 16 shares total 100%, dated | Exclusion constraint + `assert_shares_total()` | **DB** |
| 17 no close with open advance | `assert_advances_settled()` trigger, from `0051` live advances of the trip's own business only | **DB** |
| 18 outstandings before deposit | Call ordering — `getLeaseClosureSummary` (step 4) is the wizard's own step before `settleLeaseDeposit` (step 6); ⚑ not a stored-flag gate, corrected 19 Aug 2026, §13 | **App** (§13), **not server-enforced** |
| 19 reading records its source | `odometer_reading.source NOT NULL` + CHECK | **DB** |
| 20 integer minor units | `bigint` columns; codec at both edges | **DB + app** |
| 21 append-only money records | `voided_at`/`voided_reason`/`voided_by` on all 13 money-fact tables; `payment.status`; `payment_correction` | **Schema shape** |
| 22 reversal restores everything | Transaction in `payment_correction` handler | **App + test** |
| 23 pooled shortfall on the event | `banking_event.discrepancy_minor` generated | **DB** |
| 24 every record has a business | `business_id NOT NULL` everywhere; `vehicle_id` nullable | **DB** |
| 25 driver sees only his own | `driver.linked_user_id` scoping in the data layer | **App** |
| 26 splits sum to the whole | `assert_split_sums()` trigger | **DB** |
| 27 borne_by ≠ paid_by | Two columns on `expense` | **DB** |
| 28 audit trail on money tables | `audit_log` table + index exist; **the writer is not yet built** (D-8) | **Pending** |
| 29 one rental per vehicle-day *(corrected v1.1.34)* | `assert_lease_days_free()` on `lease`, from `0047` (§13.3). Not INV-1's index, which it was said to fall out of. Overlaps older than `0047` remain | **DB** |
| 30 trip in exactly one period | `CHECK (status <> 'closed' OR (closing_date IS NOT NULL AND posted_period_id IS NOT NULL))` | **DB** |
| 31 business always has an active owner | `assert_business_has_owner()` constraint trigger on `business_member` | **DB** |
| 32 no record hard-deleted | `voided_at`/`voided_reason`/`voided_by` on every table, including occupancy and child rows | **Schema shape** |
| 33 a cost's vehicle/trip/incident are mutually consistent | Composite FK — `UNIQUE (id, vehicle_id)` on `trip`/`incident`, referenced with `MATCH SIMPLE` — plus two `CHECK`s (§9); `post_closure_charge` alone at the handler, since it writes `obligation` rather than owning its own table | **DB**, one named exception **App** |
| 34 owner-manager/manager scope | `listVehicleIdsOwnedByUser`/`listVehicleIdsManagedByUserForPeriod` (`api/src/queries/vehicle-scope.ts`), reading `ownership_share`/`management_fee_agreement` after `requireCapability` has already confirmed the role holds the capability at all | **App** |
| 35 archive refused while money is open | Live check against `obligation`/`deposit`/`advance` in the archive handler, naming every open figure (INV-3 still applies — never netted) | **App** |
| 36 void cascades only into what the same write minted | Per-table cascade logic in each void handler — the one test, "did the same write mint this row, or was it entered separately" | **App** |
| 37 ending a daily-lease assignment never refuses on balance | Deliberate absence — no check exists, because nothing about the driver's visibility changes | **N/A by design** |
| 38 platform admin never reads business money *(added v1.1.10)* | `platformAdminMiddleware` never resolves a `businessId`; `queries/platform/` barred from importing money-table schema by a `check-forbidden.mjs` rule | **App**, structural |
| 39 business outside the resolved set is unreachable *(added v1.1.10)* | `authMiddleware`'s five-step header rule (§2.4, `user-flows.md`) — 404 for anything not in the identity's own resolved membership set | **App** |
| 40 platform always has an active admin *(added v1.1.10)* | `assert_platform_has_admin()` constraint trigger on `platform_admin` | **DB** |
| 41 at most one pending business-creation request per identity *(added v1.1.10)* | `business_creation_request_one_pending` partial unique index | **DB** |
| 42 a business is created only via allowance or approval *(added v1.1.10)* | The allowance check plus `business_creation_request.status`; no third code path calls the business-creation transaction | **App** |
| 53 an archived vehicle takes no new work *(added v1.1.30)* | `assert_vehicle_not_archived()` on six tables (§13). The other half, no archive while a rental or daily lease is running or a trip is not closed, is a live check in `archiveVehicle` under the vehicle's row lock | **DB**; the archive check **App** |

**23 of 31 original invariants are enforced by Postgres; INV-32 to INV-42 add eleven more, six of them (32, 33 mostly, 40, 41) at the database level.** The eight that are not are either arithmetic (9), workflow ordering (18, 22), scoping (25), or cross-cutting discipline (5, 12, 20, 28) — and each has a named test in `user-flows.md` §9.

---

## 15. The queries that must be cheap

The report definitions in UC-70…UC-79, as the shape they take against this schema. These are the access patterns the indexes above exist for.

**UC-76 lost days — the report UC-06 calls the only protection**

```sql
SELECT driver_id,
       COUNT(*) FILTER (WHERE state = 'did_not_run')                   AS lost,
       COUNT(*) FILTER (WHERE state LIKE 'ran_%')                      AS ran,
       COUNT(*) FILTER (WHERE state = 'did_not_run'
                           OR state LIKE 'ran_%')                      AS lease_eligible,
       SUM(expected_minor) FILTER (WHERE state = 'did_not_run')        AS lost_value_minor,
       EXTRACT(dow FROM business_date)                                 AS weekday
  FROM day_record
 WHERE business_id = $1 AND business_date BETWEEN $2 AND $3
   AND state <> 'paused_for_trip'          -- §1.2 A: charter days are not lost
 GROUP BY driver_id, weekday
HAVING COUNT(*) FILTER (WHERE state = 'did_not_run' OR state LIKE 'ran_%') > 0;
```

Off-pattern days have no row (§7), so `not_scheduled` is excluded by construction — but `state <> 'paused_for_trip'` alone does not exclude the other four surviving states, and `day_record.state` has six, not two: `open` (still unconfirmed) is a live row this `WHERE` clause lets through. **Corrected 20 August 2026 (GAP-147/REV-2026-08-19-03) — `lease_eligible` was `COUNT(*)` over that whole surviving set** (`ran + lost + open`, not `ran + lost`), reading better than the confirmed facts support for as long as the window contains an unconfirmed day; found by the 19 August backend review, which is also where this paragraph's own prior claim — *"cannot be inflated by either exclusion"* — is the thing that was wrong, not the code, which faithfully implemented what this sentence said. `lease_eligible` is now filtered to exactly the two counted states, and the `HAVING` clause drops a (driver, weekday) bucket that is *entirely* still-open — a bare `lease_eligible = 0` is a number, not the "not available" W-56 asks for, so the row is absent rather than shown as `0 / 0`.

⚑ **One vehicle-day can be two rows here** *(GAP-276, 30 Dec 2026; the owner's to overrule)*. A driver change dated on a day already recorded as `did_not_run` leaves that row live under the old lease, and the next driver's day can be `ran_%` under the new one (F-4.7). The query is unchanged: it counts one `lost`, with its `expected_minor` in `lost_value_minor`, for the first driver and one `ran` for the second. The rows are per driver and each is right; a total across drivers counts the day twice in `lease_eligible`. UC-79 reads only the `ran_%` row, so utilisation counts the day once.

**⚑ This query alone satisfies only the weekday half of what UC-76 asks for, and this document never gave the other two their own SQL.** UC-76's own words: *"Per driver, **per month**, with reasons… Shows: the count, the money it represents, **the reason breakdown**, and the **weekday distribution**"* — four things, and the block above computes exactly one of them (weekday) at business-wide-window granularity, with no month dimension and no reason dimension at all. UI §11.1 independently specifies "column per month" as the report's primary form, which this section gave it no query to be built from. Found by the `B4-REPORTS-DESIGN.md` verification pass (§8.2, 7 August 2026) as a missing reason breakdown, and found again, larger, building Web-P9/B4 Wave 1 against this section as it stood: `LostDaysRow` (the shipped response shape) carries `weekday` and nothing else, so a report literally cannot be grouped by month from what this query returns — Wave 1 shipped "one column per driver" as the honest reading of a contract with no month in it, rather than the "column per month" UI §11.1 and UC-76 both actually specify.

Per UC-78's own reasoning just above for the identical shape of problem — a party's balance bucketed on its oldest item overstates the old buckets — collapsing month, weekday and reason into one `GROUP BY` would either explode into one sparse row per distinct combination (a driver active across six months and six reasons produces up to 36 rows to reassemble client-side) or silently pick one dimension to aggregate away. Three sibling queries, each answering one of UC-76's four "shows" in the shape a chart can read directly, following the same principle:

```sql
-- Column per month (UI §11.1's primary form)
SELECT driver_id,
       to_char(business_date, 'YYYY-MM')                               AS month,
       COUNT(*) FILTER (WHERE state = 'did_not_run')                   AS lost,
       COUNT(*) FILTER (WHERE state LIKE 'ran_%')                      AS ran,
       COUNT(*) FILTER (WHERE state = 'did_not_run'
                           OR state LIKE 'ran_%')                      AS lease_eligible,
       SUM(expected_minor) FILTER (WHERE state = 'did_not_run')        AS lost_value_minor
  FROM day_record
 WHERE business_id = $1 AND business_date BETWEEN $2 AND $3
   AND state <> 'paused_for_trip'
 GROUP BY driver_id, month
HAVING COUNT(*) FILTER (WHERE state = 'did_not_run' OR state LIKE 'ran_%') > 0;

-- Reason breakdown — day_record.lost_reason is CHECK-constrained
-- non-null whenever state = 'did_not_run' (§7), so every lost day this
-- query touches already carries one; nothing here can be NULL by construction.
SELECT driver_id, lost_reason,
       COUNT(*)                                                        AS lost,
       SUM(expected_minor)                                             AS lost_value_minor
  FROM day_record
 WHERE business_id = $1 AND business_date BETWEEN $2 AND $3
   AND state = 'did_not_run'
 GROUP BY driver_id, lost_reason;
```

`to_char(business_date, 'YYYY-MM')` rather than `date_trunc` — the report reads a plain string bucket, not a timestamp, and W-56 already governs how zero and unknown must never collapse: a driver with no lost days in a given month simply has no row for it, which is the correct absence, not a zero to be manufactured — the same reasoning behind the weekday query's own 20 August `HAVING` clause above. Structurally, the weekday query above and this one join as siblings, not replacements — GAP-147's `lease_eligible`/`HAVING` correction applies to both, not one.

**UC-74 who owes us** — one row per party, ordered by size or by age.

```sql
SELECT party_type, COALESCE(party_customer_id, party_driver_id) AS party_id,
       SUM(amount_minor - settled_minor - waived_minor - written_off_minor) AS outstanding_minor,
       MIN(effective_due_on)                            AS oldest
  FROM obligation
 WHERE business_id = $1 AND direction = 'owed_to_us'
   AND status IN ('pending','part_paid')
 GROUP BY 1,2;
```

**UC-78 ageing** — a **separate** query, because the bucket belongs to each obligation, not to the party.

```sql
WITH aged AS (
  SELECT party_type, COALESCE(party_customer_id, party_driver_id) AS party_id,
         amount_minor - settled_minor - waived_minor - written_off_minor AS outstanding_minor,
         CASE WHEN $2::date - effective_due_on <= 0  THEN 'current'
              WHEN $2::date - effective_due_on <= 30 THEN '1-30'
              WHEN $2::date - effective_due_on <= 60 THEN '31-60'
              WHEN $2::date - effective_due_on <= 90 THEN '61-90'
              ELSE 'over-90' END AS bucket
    FROM obligation
   WHERE business_id = $1 AND direction = 'owed_to_us'
     AND status IN ('pending','part_paid')
)
SELECT party_type, party_id, bucket, SUM(outstanding_minor) AS outstanding_minor
  FROM aged
 GROUP BY 1,2,3;
```

*Why these cannot be one query.* Bucketing on `MIN(effective_due_on)` puts a party's **entire** balance in the bucket of their oldest unpaid item — so a customer 5 days late on this month's rent and 45 days late on last month's reports both amounts as 31–60. The ageing report then overstates the old buckets, which is the direction that makes it alarming and therefore ignored. Each obligation ages on its own date; the party total is the sum of its buckets, not a bucket of its sum.

`effective_due_on` rather than `due_on` is UC-78's other rule in one column: a driver who settles every Friday by agreement is not overdue on Thursday.

`$2::date` is **the business date, passed in** — never `CURRENT_DATE`. Postgres would evaluate that in the server's timezone, and `TS §5` already establishes that "today" is a business-timezone fact computed by the caller. An ageing bucket that flips five and a half hours early is the same off-by-one bug in a different place.

**⚑ The SQL above specifies the bucketing rule; the shipped implementation applies it in the Worker.** `listAgeingBuckets` (`api/src/queries/reports.ts`, P11) selects the raw obligation rows and buckets them in application code rather than in a `CASE`. Recorded here rather than corrected, on the same reasoning §1.1 uses in the other direction: **§1.1's argument is that a rule guarded in application memory is forgotten in the next code path — which applies to a rule that *constrains a write*, not to a projection computed inside one read.** No second code path can bypass this one, and rewriting working money code to match a document is the riskier of the two directions available.

Three things this note exists to prevent, in order of likelihood:

- **Someone "fixing" the divergence by rewriting the query.** The three rules above — per-obligation bucketing, `effective_due_on`, the passed-in business date — are all satisfied by the implementation. There is no defect here to fix.
- **Someone assuming the boundary arithmetic is equally safe in either language.** It is correct today because both operands arrive as bare `YYYY-MM-DD` strings and therefore parse identically; it would stop being correct the moment a timestamp reaches either side. The SQL form has no such failure mode, which is why it remains the specification.
- **Forgetting the scale caveat.** This reads every open obligation into the Worker before bucketing. That is nothing at the few hundred rows a business of this size carries, and it is the first query in §15 that would need to become real SQL if that ever changed — the index in §8 supports either form.

Found by the `B4-REPORTS-DESIGN.md` verification pass, 7 August 2026, which had cited the document's own SQL as evidence that bucketing happens in Postgres.

**UC-56 the driver's two balances, unmerged**

```sql
SELECT direction, SUM(amount_minor - settled_minor - waived_minor - written_off_minor) AS balance_minor
  FROM obligation
 WHERE party_driver_id = $1 AND status IN ('pending','part_paid')
 GROUP BY direction;
```

Two rows out. There is no query in this system that returns one netted number, because W-2 says the net is information and only an `offset_record` may move both.

**UC-75 where is our cash — held per partner**

The join is across four tables and the arithmetic is not obvious, so it belongs here rather than being reinvented three times.

```sql
SELECT u.id, u.display_name,
       COALESCE(r.total,0) - COALESCE(p.total,0) - COALESCE(b.total,0) - COALESCE(a.total,0)
         AS held_minor
  FROM app_user u
  LEFT JOIN (SELECT handled_by_user_id uid, SUM(amount_minor) total
               FROM payment
              WHERE direction='received' AND status <> 'reversed'  -- payment has no voided_at
              GROUP BY 1) r ON r.uid = u.id
  LEFT JOIN (SELECT handled_by_user_id uid, SUM(amount_minor) total
               FROM payment
              WHERE direction='paid' AND status <> 'reversed'
              GROUP BY 1) p ON p.uid = u.id
  LEFT JOIN (SELECT from_user_id uid, SUM(amount_counted_minor) total
               FROM banking_event WHERE voided_at IS NULL GROUP BY 1) b ON b.uid = u.id
  LEFT JOIN (SELECT issued_by_user_id uid, SUM(amount_minor) total
               FROM advance
              WHERE status <> 'settled' AND voided_at IS NULL
              GROUP BY 1) a ON a.uid = u.id
 WHERE u.id IN (SELECT user_id FROM business_member
                 WHERE business_id = $1 AND revoked_at IS NULL);
```

Four things this query encodes that prose kept getting wrong:

- It subtracts `direction = 'paid'` payments too, not only `'received'` — UC-50 "pay the driver" is the same handled-cash event as collecting a customer payment, just outbound (GAP-201, 30 August 2026: this direction existed in `payment` since P4 and was never read here, so cash a partner handed straight to a driver read as though he still held it)
- It reads `status <> 'reversed'`, not `status = 'active'` — a `'corrected'` payment's `amount_minor` already holds the true remaining figure (§10.2/§14); filtering on `'active'` alone understated held cash by the whole original amount rather than just the corrected-away difference (GAP-201)
- It subtracts `amount_counted_minor`, not `amount_recorded_minor` — when the bank counted less, the partner is still holding the difference until `discrepancy_bearer` decides otherwise (INV-23)
- It subtracts **unsettled advances**, because that cash is with a driver, not the partner — which is why `advance.issued_by_user_id` had to exist at all

**Deposits held are not in this figure**, nor is a `partner_payout`. Deposits are cash the business holds but does not own (§6.13), reported as a liability *beside* the cash position, never netted into it. A `partner_payout` is real cash already paid to a partner, but UC-67 states "Holding" and "Taken out" as two separate lines, not one netted against the other — a payout is drawn against the business's broader cash position, not against this one partner's own field float, and is instead subtracted where `use-cases.md`'s UC-109 ("how much can we safely take out") composes its own total (`domain/reports.ts`'s `getDistributableCashReport`, which sums this query's own `held_minor` across every partner, adds `banked` back in, and now also subtracts `SUM(amount_minor) FROM partner_payout WHERE voided_at IS NULL`, business-wide, all three `kind`s — GAP-201). Subtracting a payout here instead would also contradict the shipped behaviour this section otherwise follows verbatim, which `api/tests/integration/partner-summary.test.ts` locks in directly: `holdingMinor` stays unmoved by a payout or settlement recorded against the same partner.

**⚑ Held-per-partner is only the first third of UC-75, and the other two subtrahends need their own queries to reappear anywhere.** UC-75 itself is explicit — *"What each partner is holding, **what is in each account**, and what is out with drivers as advances"* — and F-7.5 repeats it step for step: *"Held by each partner, **in each account**, plus advances outstanding with drivers."* The query above computes `held = received − paid − banked − advanced` correctly, but banked and advanced only ever existed as subtrahends inside one arithmetic expression — this document never gave either its own row, so a report built strictly to this section could not say *where* the missing money went, only that it was missing. Found by the `B4-REPORTS-DESIGN.md` verification pass (§8.1, 7 August 2026), and confirmed against the shipped implementation: `listPartnerCashPositions` (`api/src/queries/reports.ts`) follows this section faithfully, including the omission.

```sql
-- Banked, by destination — the same banking_event rows the held-per-
-- partner query above already subtracts, regrouped so the money is
-- traceable rather than merely absent.
SELECT destination, SUM(amount_counted_minor) AS held_minor
  FROM banking_event
 WHERE business_id = $1 AND voided_at IS NULL
 GROUP BY destination;

-- Outstanding with drivers, by driver — the same unsettled-advance rows,
-- regrouped by who is holding the cash rather than who issued it.
SELECT d.id, d.name, SUM(a.amount_minor) AS outstanding_minor
  FROM advance a
  JOIN driver d ON d.id = a.driver_id
 WHERE a.business_id = $1
   AND a.status <> 'settled' AND a.voided_at IS NULL
 GROUP BY d.id, d.name;
```

**Both queries must stay arithmetically consistent with the held-per-partner query's own simplification, not a corrected version of it.** The held figure treats a `part_settled` advance as fully outstanding — `status <> 'settled'` on the *full* `amount_minor`, not `amount_minor` net of whatever `advance_settlement` rows already exist against it. The driver-advances breakdown above uses the identical filter and the identical unreduced amount for exactly that reason: if the breakdown quietly became more accurate than the total it is supposed to explain, the two would stop reconciling, and a partner comparing "what I'm short" against "what's outstanding across drivers" would hit a number that doesn't add up. Correcting the *underlying* simplification — netting a part-settled advance against its own `advance_settlement` rows — is a real question, but a separate one, and it is not this section's to decide as a side effect of giving the existing figure somewhere to point.

`banked`'s destination groups are exactly `banking_event.destination` (`text NOT NULL`) — no enum, no lookup table, because F-7.4 never asked for one: destinations are free text a manager types once and reuses.

**UC-70 what a vehicle earned and cost this month — the queries most likely to be written wrong**

A month's costs are **not** `SELECT SUM(amount_minor) FROM expense`. A charter's driver fee is money owed to a person, so it lives on `obligation`, and a cost query that reads only the expense table under-reports every month containing a trip by exactly that fee. In §7.1 that is 9,000 of a 46,000 total — the month would read 9,000 more profitable than it was.

```sql
SELECT COALESCE(SUM(amount_minor), 0) AS costs_minor
  FROM (
    SELECT amount_minor FROM expense
     WHERE vehicle_id = $1 AND posted_period_id = $2
       AND borne_by = 'us' AND voided_at IS NULL        -- INV-5
    UNION ALL
    SELECT amount_minor FROM obligation
     WHERE vehicle_id = $1 AND posted_period_id = $2
       AND direction = 'owed_by_us' AND kind IN ('driver_fee','management_fee')
       AND voided_at IS NULL                            -- W-53
    UNION ALL
    SELECT amount_minor FROM write_off                  -- M-1/D1, 31 Aug 2026
     WHERE vehicle_id = $1 AND posted_period_id = $2
       AND voided_at IS NULL
  ) c;
```

**M-1/D1, 31 Aug 2026: `write_off` joins the union.** A write-off is a loss you were handed (W-28), never netted against the obligation that earned it — booked as its own cost, in the period it was written off, the same "separate line" reasoning UC-99's own export already applied (§16.1) before this cost query caught up to it. Before this fix a written-off receivable looked fully collected here and abandoned only in the year's export — the two could never reconcile.

Verified against G-1 (no write-off in that fixture, so unmoved): `37,000` of expenses + `9,000` of driver fee = **`46,000`**.

**The earned half was never given its own SQL block here — an omission, not a design choice, found resolving M-1.** It is the mirror of the costs query above, `direction = 'owed_to_us'`, and — **M-1/D1, 31 Aug 2026: net, not gross** — subtracts `waived_minor`, the way §15's UC-74/UC-56/UC-78 queries already subtract it from *outstanding*. A waiver is a discount decision on what was ever really collectible (FL §5.73), not income this report should count and then never receive.

```sql
SELECT COALESCE(SUM(amount_minor), 0) AS earned_minor
  FROM (
    SELECT amount_minor - waived_minor AS amount_minor FROM obligation
     WHERE vehicle_id = $1 AND posted_period_id = $2
       AND direction = 'owed_to_us'
       AND kind IN ('rent','daily_amount','mileage_excess','customer_contribution')
       AND voided_at IS NULL
    UNION ALL
    SELECT agreed_amount_minor FROM trip
     WHERE vehicle_id = $1 AND posted_period_id = $2 AND status = 'closed'
    UNION ALL
    SELECT ic.received_amount_minor FROM insurance_claim ic
      JOIN incident i ON i.id = ic.incident_id
     WHERE i.vehicle_id = $1 AND ic.received_period_id = $2
       AND ic.received_amount_minor > 0
       -- GAP-393: the live claim only (§9.1)
       AND NOT EXISTS (SELECT 1 FROM insurance_claim later
                        WHERE later.incident_id = ic.incident_id AND later.id > ic.id)
       AND EXISTS (SELECT 1 FROM incident_recovery r
                    WHERE r.incident_id = ic.incident_id
                      AND r.source = 'insurer' AND r.voided_at IS NULL)
  ) e;
```

`customer_contribution` (GAP-175, the customer half of an incident recovery) and the insurer settlement (recognised on `received_on`/`received_period_id`, never on the date claimed — W-11: expected money is not earned money) were both already in UC-99's own export before this fix, and neither reached this query — the exact drift D1 exists to close. `insurance_claim` carries no `vehicle_id` of its own; the incident it belongs to does, hence the join.

Verified against a scratch scenario (not G-1, which carries neither a waiver nor an incident): a 50,000 rent obligation with a 10,000 waiver reads `earned_minor = 40,000`, and an 8,000 customer contribution plus a 12,000 insurer settlement both reach `earned_minor` for the first time.

Giving G-1's own `180,000 − 46,000 = 134,000`, unmoved — none of G-1's obligations carry a waiver, and G-1 has no incident, no write-off.

**UC-70's late-fact lines — GAP-188, F-8.1's aggregate half**

Every source the two queries above read that has a `belongs_to_period_id` (`obligation` twice, `trip`, `expense`, `write_off`), one extra predicate. A row this finds is one already counted inside `earnedMinor`/`costsMinor` — this never re-derives the total, only lists which of its own inputs are late.

**The rule it must keep (GAP-250, 25 Dec 2026): for every vehicle and period, the listed lines, added up with their signs, equal the late part of `earned_minor` and of `costs_minor`.** A source or a kind added to either sum is added here in the same change. `reports.test.ts` walks the same two kind lists as the sums, so it fails on a new obligation **kind** missing here; it cannot see a new **source** (another table) until the fixture is given a late row of its own for it.

```sql
-- Earned: obligation half
-- One line at amount_minor, and where waived_minor > 0 a second at -waived_minor.
SELECT id, vehicle_id, kind, amount_minor, waived_minor, belongs_to_period_id
  FROM obligation
 WHERE vehicle_id = ANY($1) AND posted_period_id = $2
   AND direction = 'owed_to_us'
   AND kind IN ('rent','daily_amount','mileage_excess','customer_contribution')
   AND voided_at IS NULL AND belongs_to_period_id IS NOT NULL;

-- Earned: trip half
SELECT id, vehicle_id, agreed_amount_minor, belongs_to_period_id
  FROM trip
 WHERE vehicle_id = ANY($1) AND posted_period_id = $2 AND status = 'closed'
   AND belongs_to_period_id IS NOT NULL;

-- Costs: expense half
SELECT id, vehicle_id, category, amount_minor, belongs_to_period_id
  FROM expense
 WHERE vehicle_id = ANY($1) AND posted_period_id = $2
   AND borne_by = 'us' AND voided_at IS NULL AND belongs_to_period_id IS NOT NULL;

-- Costs: obligation half
SELECT id, vehicle_id, kind, amount_minor, belongs_to_period_id
  FROM obligation
 WHERE vehicle_id = ANY($1) AND posted_period_id = $2
   AND direction = 'owed_by_us' AND kind IN ('driver_fee','management_fee')
   AND voided_at IS NULL AND belongs_to_period_id IS NOT NULL;

-- Costs: write-off half
SELECT id, vehicle_id, amount_minor, belongs_to_period_id
  FROM write_off
 WHERE vehicle_id = ANY($1) AND posted_period_id = $2
   AND voided_at IS NULL AND belongs_to_period_id IS NOT NULL;
```

**A waived charge is two lines, never one netted line** — FL F-2.4: "the month shows the 340 charged and the 340 waived". **The waiver is listed when its charge is, whatever date it was given on**, and its amount is `obligation.waived_minor`, not the `adjustment` rows: that column is what `earned_minor` subtracts, and today it subtracts it in the charge's own period. That is what happens, not what W-35 asks: a waiver given after the charge's month closed changes that closed month's figure (GAP-259), and this list follows the sum until that is decided. A waiver dated in June against July's own rent is therefore not a late line, and one given in July against June's late rent is. (UC-99's export dates a waiver by `occurred_on` instead, because it lists transactions, not a month's inputs.) A write-off is a separate cost line and never offsets a charge here (INV-14).

**The insurer settlement is not listed.** `earned_minor` counts it by `received_period_id`, the period covering `received_on`, open or closed, and `insurance_claim` has no late flag to list it by. A claim filed in one month and paid in the next is the ordinary case and not late. A settlement recorded after the month it was received in has closed is a late fact under W-35, and today it is written into that closed month and changes its figure instead of posting to the open one (GAP-259).

`belongs_to_period_id` resolves to its own `period_start` for display the same way `listTransactionsForDateRange`'s export query already does (a `LEFT JOIN accounting_period`) — never a second, independent lookup. On an ordinary month every one of these five returns zero rows; the cost is a query most requests pay for nothing, which is the trade this makes rather than growing the two sum queries above into row-fetch-and-reduce ones (GAP-179/B26 moved them to SQL-side `SUM()` on purpose).

**When a vehicle was in the fleet — its first entry (GAP-251, 26 Dec 2026)**

`vehicle` has no acquisition date, and `created_at` is when the row was typed. The owner's rule: a vehicle was in the fleet from the first thing recorded about it.

```sql
SELECT v.id, MIN(e.on_date) AS first_on
  FROM vehicle v
  JOIN (
    SELECT o.vehicle_id, GREATEST(p.period_start, LEAST(o.due_on, p.period_end)) AS on_date
      FROM obligation o
      JOIN accounting_period p ON p.id = COALESCE(o.belongs_to_period_id, o.posted_period_id)
     WHERE o.voided_at IS NULL
    UNION ALL SELECT vehicle_id, spent_on       FROM expense              WHERE voided_at IS NULL
    UNION ALL SELECT vehicle_id, start_date     FROM trip                 WHERE status IN ('booked','in_progress','closed')
    UNION ALL SELECT vehicle_id, start_date     FROM lease                WHERE status <> 'draft'
    UNION ALL SELECT vehicle_id, effective_from FROM daily_lease
    UNION ALL SELECT vehicle_id, occurred_on    FROM incident
    UNION ALL SELECT vehicle_id, written_off_on FROM write_off            WHERE voided_at IS NULL
    UNION ALL SELECT vehicle_id, contributed_on FROM capital_contribution WHERE voided_at IS NULL
    UNION ALL SELECT vehicle_id, started_on     FROM vehicle_loan
    UNION ALL SELECT l.vehicle_id, lp.paid_on   FROM loan_payment lp JOIN vehicle_loan l ON l.id = lp.loan_id
                                                                          WHERE lp.voided_at IS NULL
    UNION ALL SELECT vehicle_id, read_on        FROM odometer_reading
    UNION ALL SELECT vehicle_id, unavailable_from FROM vehicle_unavailability WHERE voided_at IS NULL
  ) e ON e.vehicle_id = v.id
 WHERE v.business_id = $1 AND v.id = ANY($2)
 GROUP BY v.id;
```

One query for the fleet, never one per vehicle. **What the report does with it**, `until` being the period's end or the year window's:

| The vehicle | UC-70 and UC-73 |
|---|---|
| First entry on or before `until` | Listed with its figures. In a later month with nothing in it, Rs 0 is a fact |
| First entry after `until` | Left out, the open month included: a vehicle booked for August is not on July |
| No entry at all | Listed with `noEntriesYet` if the report covers the open month, and no figure is shown; otherwise left out |

"No entries yet" belongs to the open month alone: that is where someone who has just added the vehicle looks for it, and in an earlier month it would say something about a time nobody recorded. The year's window ends today unless a date is chosen, so a vehicle whose first entry is dated later this month is on the month and not yet on the year. **A vehicle with any money in the period is never left out, whatever its dates say**, so every total and every partner's share is the same with this rule as without it.

**What counts, and why.** A table that gains a `vehicle_id` is added to this list in the same change.

| Table | Counts | Date | Why |
|---|---|---|---|
| `obligation`, every kind | yes | `due_on`, held inside the period the charge belongs to | Money charged or owed for the vehicle, a charge waived in full included. It has no other date, and `due_on` can fall after the month it is counted in |
| … an opening balance | yes | as above, so the period the books began in | It shows the vehicle was there at the start. The old due date says nothing about months before the business kept its books here |
| `expense`, whoever bears it | yes | `spent_on` | Fuel the driver bore still went into this vehicle |
| `trip` booked, in progress or closed | yes | `start_date` | The vehicle was promised or out |
| `trip` on hold or cancelled | no | — | An enquiry does not occupy the vehicle (ST-5), and a cancelled trip did not happen. An advance kept from one is an `advance_settlement`, which names no vehicle |
| `lease`, not a draft; `daily_lease` | yes | `start_date`; `effective_from` | Someone recorded that it was out on hire from that day |
| `day_record`, `billing_period`, `mileage_assessment`, `lease_day_exception`, `lease_extension`, `vehicle_day_allocation` | through the lease or trip | — | None exists without one. Counting day cards on their own would let a night the job failed decide when a vehicle joined |
| `incident` | yes | `occurred_on` | It happened to this vehicle |
| `insurance_claim`, `incident_recovery` | through the incident | — | Neither exists without one |
| `write_off` | yes | `written_off_on` | The loss is the vehicle's |
| `capital_contribution` naming a vehicle | yes | `contributed_on` | Money put into it, often the purchase itself |
| `vehicle_loan`; `loan_payment` | yes | `started_on`; `paid_on` | It was being paid for |
| `odometer_reading`; `vehicle_unavailability` | yes | `read_on`; `unavailable_from` | Someone read it, or took it off the road |
| `payment`, `adjustment`, `deposit`, `advance`, `offset_record` | no | — | None names a vehicle. What they settle or belong to does, and counts |
| `opening_balance_entry` | through its obligation | — | A draft is not an entry yet; committing it writes the obligation |
| `ownership_share`, `management_fee_agreement`, `vehicle_arrangement`, `vehicle_document` | no | — | They say how the vehicle is set up, not that anything happened. `vehicle_arrangement` is written with the vehicle, so with it no vehicle could ever have no entries. A management fee, once charged, is an obligation |

**A voided row is not an entry** (W-50: it stays visible, and says the thing did not happen), so a vehicle whose only entry was voided has no entries yet. **An entry recorded late counts from the month it is about**, so a closed month can gain a vehicle at Rs 0, and lose it again if that entry is voided; its figures do not move, because the money posts to the open month (W-35). F-8.1 states the exception.

**UC-98 pre-close checklist — unconfirmed days**

```sql
SELECT vehicle_id, business_date, expected_minor
  FROM day_record
 WHERE business_id = $1 AND state = 'open'
   AND business_date BETWEEN $2 AND $3
 ORDER BY business_date;
```

**Plus the days that have no card** *(GAP-276)*: cards are made before this is read, and any operating day (§4.1) up to today that still has no live card is added to the count, from `planLeaseDays` in the application, not from SQL.

The other four checklist items are the same shape: open trips, unsettled advances, obligations with no decision, and incidents with no bill.

**Every query in this section has been executed** against the populated fixture branch and returns the §7 figures: UC-76 gives `lost 4 / ran 24 / lease-eligible 28 / 20,000`; UC-74 gives the driver's `2,000` in the 1–30 bucket; UC-56 returns **two rows** (`owed_by_us 9,000`, `owed_to_us 2,000`) and never a net; UC-70 gives `46,000`. Running them found one defect — the UC-75 query filtered `payment.voided_at`, a column that does not exist because payments are corrected through `status` instead (§10.2).

**The four queries GAP-70/GAP-71 added were executed the same way, 9 August 2026** (§16.1 has the fixture-script fix this required first). UC-76's month and reason breakdowns reproduce the identical underlying fact two ways: one row, `2026-07`, `lost 4 / ran 24 / lease-eligible 28 / 20,000`; and three rows by reason — `breakdown 2 / 10,000`, `driver_day_off 1 / 5,000`, `no_passengers 1 / 5,000` — which sum to the same total, as they must. UC-75's banked and driver-advances queries needed data the golden fixture has never seeded — no `business_member`, `banking_event` or `advance` row exists in it, a **separate, pre-existing gap this pass found but did not fix**, since fixing it is `golden.py`'s own concern, not this section's. Supplemented on the scratch branch only, verification-side: one `business_member`, one `banking_event` of `30,000`, one `advance` of `15,000`. The two new queries returned `Sampath savings: 30,000` and the driver's `15,000`; held-per-partner moved from `118,000` to `73,000`, reconciling exactly (`118,000 − 30,000 − 15,000`).

---

## 16. Validation against the user flows

Every flow in `user-flows.md` §6, and the tables it reads or writes. A flow with no home in the schema is a schema defect.

| Flow | Tables |
|---|---|
| F-0.1 create business | `business`, `app_user`, `business_member`, `business_settings`, `accounting_period` (§3.1) |
| F-1.13 change the business settings *(added v1.1.25)* | `business_settings` (§3); `audit_log` via `0042`'s trigger (§12) |
| F-0.2 opening balances | `opening_balance_batch`, `opening_balance_entry`, `obligation`, `deposit`, `advance` |
| F-1.1 add vehicle | `vehicle`, `vehicle_arrangement`, `vehicle_document` |
| F-1.2 change arrangement | `vehicle_arrangement` (exclusion constraint prevents overlap) |
| F-1.3 ownership | `ownership_share`, `capital_contribution` |
| F-1.4 bring in a partner or a manager | `business_member`, `business_member_invite`, `management_fee_agreement` |
| F-1.5 vehicle calendar | `vehicle_day_allocation` |
| F-1.6 add driver | `driver` |
| F-1.7 set up daily lease | `daily_lease`, `daily_lease_rate` |
| F-1.8 link driver account | `driver_link_invite`, `driver.linked_user_id` |
| F-1.9 mileage packages | `mileage_package`, copied to `lease` |
| F-1.12 correct details | `driver`, `customer` (`number_verified_at` cleared when the mobile changes) or `vehicle` — one row; `audit_log` via `0041`'s triggers. No money table |
| F-2.1 start rental | `lease`, `customer`, `billing_period`, `odometer_reading`, `deposit`, `attachment`, `vehicle_day_allocation` |
| F-2.2 collect rent | `payment`, `payment_allocation`, `obligation`, `message` |
| F-2.3 odometer & excess | `odometer_reading`, `mileage_assessment`, `mileage_assessment_split`, `obligation` |
| F-2.4 adjust / waive | `adjustment` |
| F-2.5 renew | `lease`, `billing_period` |
| F-2.6 close lease | `lease`, `billing_period`, `mileage_assessment`, `attachment`, `deposit_movement` |
| F-2.7 release held deposit | `deposit`, `deposit_movement` |
| F-2.8 customer statement | `obligation`, `payment`, `adjustment`, `mileage_assessment`, `deposit_movement` |
| F-3.1 record expense | `expense` |
| F-3.2 no-vehicle cost | `expense` (`vehicle_id` NULL) |
| F-3.3 fuel fill | `expense` (`litres`), `odometer_reading` |
| F-3.4 incident | `incident`, `expense`, `incident_recovery`, `insurance_claim`, `lease_extension`, `obligation` (GAP-10 — customer-sourced recoveries only) |
| F-3.5 maintenance | `expense`, `odometer_reading` |
| F-4.1 pending | `day_record`, `obligation`, `vehicle_document`, `message` |
| F-4.2 confirm day | `day_record`, `obligation`, `payment`, `payment_allocation` |
| F-4.3 adjust + going forward | `day_record`, `daily_lease_rate` |
| F-4.4 didn't run | `day_record` (CHECK forces `earned = 0`) |
| F-4.5 settle several days | `payment`, `payment_allocation`, `obligation` |
| F-4.6 confirm a week in one pass | `day_record`, `obligation`, `payment`, `payment_allocation` — one transaction |
| F-4.7 change driver | `daily_lease` |
| F-5.1 book trip | `trip`, `vehicle_day_allocation`, `day_record` → `paused_for_trip` (inside the horizon only — §4.1) |
| F-5.2 trip costs / advances | `expense`, `advance` |
| F-5.3 customer money | `payment`, `obligation` |
| F-5.4 close trip | `trip`, `odometer_reading`, `advance` (INV-17) |
| F-5.5 cancel trip | `trip`, `vehicle_day_allocation`, `day_record` |
| F-6.1 pay driver | `payment`, `obligation` |
| F-6.2 part / lump | `payment`, `payment_allocation` |
| F-6.3 advance | `advance`, `advance_settlement` |
| F-6.4 offset | `offset_record`, `offset_allocation` |
| F-6.5 driver statement | `obligation`, `payment`, `advance`, `offset_record`, `deposit_movement`, `day_record` |
| F-6.6 printed slip | same as F-6.5 |
| F-6.7 driver deposit | `deposit`, `deposit_movement` |
| F-6.8 driver's own view | same as F-6.5, scoped by `driver.linked_user_id` |
| F-7.1 vehicle month | `expense`, `obligation`, `ownership_share` |
| F-7.2 payouts | `partner_payout` |
| F-7.3 owned vs managed | `ownership_share`, `management_fee_agreement` |
| F-7.4 bank cash | `banking_event` |
| F-7.5 where is our cash | `payment.handled_by_user_id`, `banking_event`, `advance.issued_by_user_id`, `deposit` — query in §15 |
| F-7.6 partner account | `capital_contribution`, `expense.paid_by_user_id`, `partner_payout`, `ownership_share` |
| F-8.1 late fact | `belongs_to_period_id` on every money table |
| F-8.2 payment reversal | `payment_correction` (incl. `receipt_message_id`), `payment`, `obligation`, `message` |
| F-8.3 write off | `write_off`, `write_off_recovery` |
| F-8.4 post-closure charge | `obligation` (`kind='post_closure_charge'`) |
| F-8.5 fix a mistake | `voided_at` on 13 money tables, `payment.status`, `audit_log` |
| F-8.6 who changed what | `audit_log` |
| F-9.1 close the month | `accounting_period` — close **and create the successor** (§3.1) |
| F-9.2 reports | §15 queries |
| F-9.3 export | all, filtered by `business_member.role` |
| F-10.1 paperwork | `vehicle_document`, `driver.licence_expiry` |
| F-10.2 messaging config | `messaging_config`, `business_settings`, `business_whatsapp_account` |
| F-10.3 automatic sends | `message`, `message_attempt`, `message_template` |
| F-10.4 message log | `message_event`, `message_attempt`, `message_webhook_inbox` |
| F-0.3 request an additional business *(added v1.1.10)* | `app_user.business_allowance`, `business_creation_request` |
| F-0.4 switch between businesses *(added v1.1.10)* | none — client-side selection only, filtered against `business_member`/`driver.linked_user_id` server-side (§2.4, `user-flows.md`) |
| F-11.1 approve or reject a request *(added v1.1.10)* | `business_creation_request`, `business`, `app_user`, `business_member`, `business_settings`, `accounting_period` (approval runs F-0.1's own transaction) |
| F-11.2 grant or revoke platform admin *(added v1.1.10)* | `platform_admin`, `platform_audit_log` |
| F-11.3 connect WhatsApp | `business_whatsapp_account` |

**Result: 66 of 66 flows have a home** *(62 original, plus F-0.3, F-0.4, F-11.1, F-11.2 — added v1.1.10)*. **No flow requires a fact the schema cannot hold.**

### 16.0 What has been verified

**The schema has been executed against Neon Postgres 17** on a disposable branch, and the invariants were then tested behaviourally — not by reading the DDL, but by attempting the writes each one is supposed to refuse.

**Structural:** all 74 statements execute clean on an empty database, in document order — no reordering needed, so the document reads in dependency order. What lands:

| | |
|---|---|
| Tables | 53 |
| Foreign keys | 177 |
| Check constraints | 107 |
| Indexes | 79 |
| Exclusion constraints | 5 |
| Triggers | 18 |
| Rewrite rules (append-only) | 4 |

**Behavioural — each of these was attempted and correctly refused:**

| Invariant | Test |
|---|---|
| INV-1 | A second allocation for the same vehicle-day → rejected. A **hold** on that same day → accepted (ST-5) |
| INV-6 / W-4 | `did_not_run` with `earned > 0` → rejected · with no reason → rejected · `on_charter` as a reason → **rejected**, so §1.2 A is enforced rather than merely documented |
| INV-7 | `excess_km = -50` → rejected |
| INV-10 | A write to a closed period → rejected. The same write to the open period with `belongs_to_period_id` set → accepted. W-35 works in both directions |
| INV-11 | A duplicate `(trigger, subject, stage)` → rejected |
| INV-13 | `UPDATE` and `DELETE` on `message_event` → silently ignored, row unchanged |
| INV-16 | An overlapping share → rejected by the exclusion constraint. A lone 60% share → **rejected at commit**. 60 + 40 in one transaction → accepted |
| INV-17 | Closing a trip with an open advance → rejected; after settling it, or voiding it → accepted |
| INV-23 | `discrepancy_minor` computed 300,000 from 30,000,000 − 29,700,000 |
| INV-24 | An expense with `vehicle_id` NULL → accepted |
| INV-26 | Split 380,000 + 370,000 = 750,000 → accepted; 380,000 + 369,000 → **rejected** |
| INV-27 | `borne_by = 'driver'` with no driver → rejected |
| Categories | `category = 'diesel'` → rejected (R-3) |
| One open period | A second open period → rejected |

**§7.3's arithmetic reproduces against real Postgres.** The generated `days_count` column returns **31, 28, 31, 30** for the four billing periods from 12 January, and the allowances derive as 3,100 / 2,800 / 3,100 / 3,000. That was the number most at risk from an unstated convention, and it is now checked by the database rather than by agreement.

**One gap was found and fixed: the triggers were never attached** (§13.1). Four functions existed, zero triggers referenced them, and four invariants that §14 called database-enforced were inert. Executing the schema is what surfaced it; no amount of reading would have.

**Still unproven:** the audit-log triggers (§12) have no implementation here — `audit_log` is a table with no writer. That is application work, tracked as D-8.

### 16.1 Golden fixtures against real Postgres

The three walkthroughs seed a Neon preview branch (`tech-stack.md` §9) and assert against SQL, not a mock:

**All three have been run against the live schema. 39 of 39 assertions pass.**

| Fixture | Asserts | Result |
|---|---|---|
| **G-1** §7.1 | Days decompose `31 = 0 + 3 + 24 + 4`; lease-eligible `28`; lost-day value `20,000`; driver earned `120,000` / received `118,000`; arrears `2,000` **from a day that ran**; both balances `2,000` / `9,000` unmerged; charter profit `26,000`; costs `46,000`; driver's own fuel `40,000` below the line; **net profit `134,000`**; deposit `25,000` in no P&L | 19/19 |
| **G-2** §7.2 | Spent `95,000`, recovered `80,000`, **net `15,000`**; repairs split July `70,000` / August `25,000`; recoveries land August `20,000` / September `60,000`; pending `60,000` visible in July *and* August, zero by September; lease extended 12 days | 12/12 |
| **G-3** §7.3 | `days_count` `31/28/31/30`; allowances `3,100/2,800/3,100/3,000`; excesses `3,500`, nothing, `7,500` on a combined allowance of `6,100`; rent never moves; split sums to `300` | 8/8 |

**The seed walks the real period lifecycle** — open July, write July, close July and open August, write August, and so on — because there is no way to write into a closed period (§3.1). So the fixtures test UC-98's close-and-succeed as a side effect of testing the figures.

**What running G-2 exposed.** The month-by-month table in §7.2 was not computable as the schema stood: `incident_recovery` had no accounting period at all, so "recovered `20,000` in August, `60,000` in September" collapsed into whichever month the recovery was first written down, and the *pending recovery* line — the one that makes a catastrophic month visibly temporary — could not be produced. Two columns fixed it (§9.1). This was invisible to every structural check; only building the fixture surfaced it.

**One correction to this document's own claim.** An earlier draft asserted these fixtures were "derivable from the schema". Two of the figures are not derivable from any single table: **July's `46,000` of costs is `expense` plus the trip's driver fee**, which lives on `obligation`, not `expense`. A cost query that reads only the expense table under-reports every month containing a charter by exactly the driver's fee. The report definitions in §15 must union the two, and UC-70's implementation should be checked against this fixture before it is trusted.

**Re-run for GAP-70/71's verification, 9 August 2026 — and it did not run.** Migration `0004` (1 August) added `business_id NOT NULL` to seven tables, three of which this script writes to (`deposit_movement`, `insurance_claim`, `incident_recovery`); `golden.py` was never updated to match. Nothing caught it, because the script runs by hand and carries no CI wiring — `docs/README.md` calls it "supporting material" for exactly that reason. Fixed in `golden.py` itself, three `INSERT`s gaining the column; the **39/39 above is that fix's own re-run, not the original.** The number never moved — only the script's ability to prove it did. **A second, smaller gap found in the same pass and left as found:** `golden.py` never writes a `business_member` row at all, so the UC-75 held-per-partner query has no fixture row to select — its own verification (§15) must already have supplemented this by hand, the same way GAP-70's queries just did.

---

## 17. Open items

| # | Item | Recommendation |
|---|---|---|
| **D-1** | Should a posting ledger sit under the domain tables? | **Not yet.** The obligation/payment/deposit tables answer every question UC-70…UC-79 asks. Add a derived ledger when a real accountant needs a trial balance, not before |
| **D-2** | Postgres RLS as a second line behind app-level `business_id` scoping | **Worth doing** — `SET LOCAL app.business_id` per transaction. Note Hyperdrive resets `SET` between queries (`tech-stack.md` §3), so this requires the Neon pool path |
| **D-3** | `pattern_weekdays smallint[]` vs a child table | Array is fine at this scale; revisit if patterns need per-date exceptions beyond skipping |
| **D-4** | Retention for `audit_log` and `message_event` | Both grow forever. Partition by month once either passes ~1M rows |
| **D-5** | `obligation.effective_due_on` maintenance | **Built, 12 Sept 2026 — migration `0040` adds `driver.settlement_weekday` (0..6, paired with `settlement_rhythm` by a `CHECK`: `'daily'` requires NULL, `'weekly'` requires a real weekday), and `confirmDay`'s `daily_amount` obligation derives `effective_due_on` as the next occurrence of that weekday on or after `due_on` (`nextOccurrenceOfWeekday`, `packages/shared/src/dates.ts`) — "on or after", not strictly after, so a day confirmed on the settlement day itself is due that same day. `SETTLEMENT_RHYTHM_UNSUPPORTED` is retired with it: the guard bought correctness while the derivation didn't exist, and keeping a dead refusal path after it does would only mislead the next reader. **Scoped to `owed_to_us` alone** — what the business owes the driver (`driver_fee`, `trip.ts`) is its own obligation to pay, not his rhythm to settle, and stays due the date it was earned. **Opening-balance arrears are deliberately excluded**: `originalDueDate` there is an explicitly supplied historical deadline (UC-09's "real original due dates"), not a day this ledger scheduled, so applying today's rhythm to it would silently overwrite a stated fact with a computed one — `effective_due_on = due_on` unconditionally for that path. **No effective-dating on the weekday itself**: a driver who changes rhythm keeps his existing obligations' stored `effective_due_on` unchanged (money is append-only); only obligations written after the change use it. A late-confirmed historical day uses the rhythm in force *at confirm time*, not at the business date it names — recorded as a known limitation rather than solved, since a plain current-value column has no history to derive an as-of answer from (unlike `management_fee_agreement`'s own effective-dated shape); revisit if a driver's rhythm changing while backlogged days are unconfirmed turns out to matter in practice. **Verified against both live environments before the migration, not assumed from "no endpoint writes this"**: production's `driver` table held zero rows, QA's six were all `'daily'` — no backfill needed. Settable at driver creation only (`createDriverRequestSchema`); no driver-edit endpoint exists yet for any field. Closes GAP-135 |
| **D-6** | Allocation horizon length (§4.1) | 90 days is a guess. Long enough that a trip booked "next quarter" is inside it; short enough that an open-ended lease does not materialise years. Revisit once real booking lead times are known |
| **D-8** | `audit_log` has no writer (INV-28) | The table and its index exist; nothing populates them. Either a generic `AFTER INSERT OR UPDATE` trigger over the money tables writing `to_jsonb(NEW)`, or the application writes the row inside the same transaction. **The trigger is the safer choice** — it cannot be forgotten in a new code path, which is the whole argument of §1.1. **Build it as the first implementation task**, before any money table holds live data: §11.2 moved audit into phase one precisely because retrofitting it later means backfilling history that was never captured, and an audit trail with a gap at the beginning is the one stretch someone will eventually need |
| **D-7** | `lease_extension` vs the audit log | An independent review argued the audit log plus `incident.rent_treatment` was sufficient traceability. A table was chosen instead because "why does this lease run 12 days long" is a dispute question, and inferring the answer from two timestamps is not an answer |
| **D-9** | GAP-88: daily-lease (B) materialisation moved off the cron (§4.1) | **Synchronous, inside `startDailyLease`'s own transaction** — one bulk `INSERT … SELECT`, the same query shape `generate-day-cards` already runs, so the cron keeps extending the horizon rather than originating it. Two alternatives declined: *derive occupancy at read time* in `findVehicleCalendar` — rejected because the trip-conflict check and the lost-days report would each need their own separate fallback, and the close-checklist (GAP-94) a fourth, instead of fixing the one write path once; *keep the cron and patch only the calendar/report symptoms* — rejected because it leaves the ~24h blind window in place, which is exactly what CLAUDE.md's "no cron is a prerequisite for a user action" forbids, not a smaller version of it |
| **D-10** | GAP-107: `attachment` retention — undecided since the table's own creation | **Resolved 11 Aug 2026 — kept indefinitely.** No archival column, no purge job. §12 carries the full reasoning; distinct from **D-4**, which is about `audit_log`/`message_event` growing without bound and still wants a partitioning answer this row does not supply |
| **D-11** | `use-cases.md` **W-58**: void coverage widened beyond money-bearing tables | **Resolved 12 Aug 2026 — every table, no exceptions.** `vehicle_day_allocation`, `payment_allocation`, `day_record`, `opening_balance_entry` and the two new tables below all take the trio; the four `no-restricted-syntax` exemptions permitting a hard delete are revoked. Full reasoning at §4.1's own note and §12 |
| **D-12** | GAP-119: a charter cannot be booked on a daily-leased vehicle | **Resolved 12 Aug 2026 — `bookTrip` voids the daily lease's own allocation for the trip's range before inserting its own, synchronously.** §4.1 carries the full account; the "inside the horizon" behaviour was already this document's own specification, only unimplemented |
| **D-13** | GAP-7: `trip.hold_expires_on` — duration and release mechanism | **Resolved 12 Aug 2026 — explicit date, seven-day business default, released synchronously by the next booking attempt on that vehicle, never only by cron.** §8 carries the full reasoning; `user-flows.md` ST-5 for the flow-level statement |
| **D-14** | GAP-59: an `expense` can name a vehicle, a trip and an incident that have nothing to do with one another | **Resolved 12 Aug 2026 — composite FKs from `expense` to `(trip.id, vehicle_id)` and `(incident.id, vehicle_id)`, `MATCH SIMPLE`, backstopped by two `CHECK`s so a null `vehicle_id` cannot be used to dodge the composite check when a trip or incident *is* named.** §9 carries the full reasoning; `post_closure_charge` (§10.1) gets a handler-level check instead, since it is an `obligation.kind`, not a table of its own |
| **D-15** | GAP-5: forward allocation of a payment surplus has no concurrency guard | **Resolved 12 Aug 2026 — `SELECT … FOR UPDATE` on the payment row for the duration of the allocating transaction.** The design itself (§10.2) was already correct and needed no change; this closes the one race two concurrent allocations against different obligations could otherwise create |
| **D-16** | GAP-60: a void and its replacement are not linked anywhere in the schema | **Shape decided 9 Aug 2026, recorded here 12 Aug 2026 — a nullable, self-referencing `replaces_id uuid` on each of the twelve money tables**, not one shared polymorphic correction table: typed, indexable, and enforceable as a real per-table FK. Scoped to the money tables only — the two new occupancy/exception tables (§4.2, §7) and the three tables D-11 widened (§4.1, §10.2, §10.6) carry the void trio but not `replaces_id`; a structural cause is text in `voided_reason` there, not a second FK concept |
| **D-17** | GAP-1: `use-cases.md` UC-03's matrix has carried "own vehicles" (owner-manager) and "shared vehicles" (manager, UC-70) since it was written, with no record of which table decides either, or a manager's read as of when | **Resolved 13 Aug 2026 — no migration, an access-control interpretation of tables that already exist.** An owner-manager's `managePartnerCapital` scope is the vehicles his `ownership_share` (§6) names as of the write — a present-tense read, the same one UC-02 already does. A manager's UC-70 (`viewReports`) scope is the vehicles whose `management_fee_agreement` (§7) **overlapped the reported accounting period** — `effective_from <= period_end AND (effective_to IS NULL OR effective_to >= period_start)`, never the agreement's row state today. Two alternatives declined: *as of period end*, which would agree with `sumManagementFeeAsOfDate`'s own basis but let a manager granted on the period's last day see a month he took no part in; *as of today*, simplest but lets a later revoke retroactively hide a month he actually worked. Resolved at the handler that calls `getVehicleMonthReport` (queries/reports.ts), never inside that function itself — it is also called by `sumAllTimeEarnedForUser` (partner.ts) for the unrelated partner-summary figure, and baking scope into the shared function would have silently changed money there. UC-71/72/74/76/78 take no scope — confirmed, not merely left, since `use-cases.md` W-59 records the same pass considered and declined widening them. §15/UC-70's own query is otherwise unchanged; `user-flows.md` INV-34 carries the property test |
| **D-18** | P14: how a send attempt is recorded | **Specified 13 Sept 2026, unbuilt — a `message_attempt` table (§11.1)**, one row per try, carrying its own provider id and an immutable snapshot. Declined: a single mutable `message.provider_message_id` (a late report for a replaced attempt becomes unattributable), and widening `message_event` to carry the snapshot (a log row per status change would repeat it, and its immutability would rest on convention rather than a trigger) |
| **D-19** | P14: how the new transitions are audited | **Specified 13 Sept 2026, unbuilt — every change to `message.status` or `message_attempt.outcome` writes exactly one `message_event` in the same transaction**, named for the state reached (`claimed` and `released` the two exceptions), with `attempt_id` and `actor_id` added. `0041` replaces the event `CHECK` and refuses to run if `message_event` already holds a row, since nothing has ever written one |
| **D-20** | `messaging_config`'s `UNIQUE (business_id, scope_type, scope_id, message_type)` does not bind at business scope | **A defect in `0001`, harmless only because nothing writes the table.** `scope_id` is NULL for a business default and Postgres treats NULLs as distinct, so two conflicting defaults for one message type are both accepted. `0041` replaces it with `UNIQUE NULLS NOT DISTINCT` (Postgres 15 and later) |
| **D-21** | P14: what `message.stage` may hold, and whose number sends | **Stage grammar specified 13 Sept 2026 (§11.1)** — free text with no `CHECK` today, deliberately kept so, and enforced by the single builder that mints stages. **Sending identity decided 13 Sept 2026 by the owner — per business (`use-cases.md` W-74).** `business_whatsapp_account` holds each business's account and number ids; the access token is one FleetSettle system-user token in the environment, never per business in Postgres. Declined: one FleetSettle number for every business (the sender is not recognised, it breaks Meta's display-name rule, one business's blocks slow all, and an unverified account holds two numbers), and self-service signup built now (a build and a Meta app review for one live business). **Connecting a business FleetSettle does not own requires Meta app review for advanced access — a gate before the second business, not the first** |
| **D-22** | GAP-239 review: `vehicle`'s `UNIQUE (business_id, registration)` compares bytes, so one plate typed two ways (`nb-9999`, `NB 9999`) is two vehicles | **Open, 23 Dec 2026 — enforced in the application for now** (§4: a normalised comparison under a per-business advisory lock, on create and edit). The constraint-level fix is a unique index on `(business_id, lower(regexp_replace(registration, '[[:space:]–—-]', '', 'g')))`, then dropping the per-request check so the index is the truth again (CLAUDE.md → Writes). **The expression must be character-for-character the one `normalisedRegistration` (`api/src/queries/vehicle.ts`) uses** — en and em dashes count as hyphens since the second review (a phone keyboard autocorrects `-` to `–`), and the hyphen stays last in the bracket so it is literal. A registration that normalises to empty (only spaces, hyphens or dashes) is refused at the request schema, so the index never meets an empty key. **Not written, deliberately:** it fails to build if any business already holds such a pair, so the first step is a read of every environment for duplicates under the normalised form, and a decision about any found (merge is not possible — each carries its own history; one would be renamed). Production is internal testing only, which makes this cheap now and expensive after go-live. Declined: normalising the stored value itself (uppercasing on write) — it rewrites what a person typed, and the comparison is the only place the difference matters |
| **D-23** | GAP-240: `business_settings` changes are not audited | **Done, 25 Dec 2026 — migration `0042` (GAP-242).** `write_audit_log()` (migration `0002`) attaches by discovering `posted_period_id`, which this table lacks, and could not be attached by hand as `business_member_audit` was (§12): it reads `NEW.id`, and this table's key is `business_id`, so every write would have failed. `0042` adds a purpose-built `write_business_settings_audit()` with `record_id = business_id`, on INSERT and UPDATE; §12 has the detail. **Declined: teaching the shared function to find its key through `to_jsonb(NEW)`** — a money table created without an `id` fails loudly on its first write today, and a fallback would file its trail under the wrong key instead. **Declined: `CHECK`s matching F-1.13's day ranges**, which this entry had suggested for the same migration. A plain `CHECK` is validated against every existing row, and existing rows do violate it: the shared test branch carries `deposit_hold_days = 3650`, and the QA and production rows were not measured. `NOT VALID` would skip that scan but still checks every later insert and update, so it would reject the fixture that writes 3650 (`deposit-release.test.ts`, which needs a release date years away), and would refuse any change to a settings row already out of range, even to a different figure. What it would add is small: the request schema already guards the only writer. Revisit if a second writer appears |

---

## 18. Change control

This document follows `use-cases.md` and `user-flows.md`, never the reverse. A schema change that is not traceable to a `W-nn` decision or an `INV-n` invariant is a schema change without a reason.

When a decision changes: update the use cases, update the flows, update §14 and §16 here, and re-run the §16.1 fixtures. **If a fixture number moves, stop** — that is the signal the model changed rather than the schema.

---

## 19. What changed

### v1.1.7 — 13 August 2026

**One decision, no schema change, no fixture-figure change.** §17 **D-17** resolves GAP-1's own open mechanism question, closing planning for Wave 3 (tenancy): which record decides "own vehicles" (owner-manager, `managePartnerCapital`) and "shared vehicles" (manager, UC-70's `viewReports`), and for the manager half, as of when. `ownership_share` and `management_fee_agreement` — both already exist, since P7/A10a — decide the two capabilities respectively; the manager half binds to whether the agreement **overlapped the reported period**, not its status today or at the period's end. Matching decision in `use-cases.md` v1.2.8 (**W-59**) and `user-flows.md` v1.1.9 (**INV-34**, §2.3, §8).

### v1.1.6 — 12 August 2026

**Decisions only — schema unbuilt, no migration written yet, no fixture-figure change.** Twenty-one open questions were put to the owner in one sitting while planning the remaining phase-one queue; six landed here. Full reasoning for each in its own `⚑` note and its §17 row.

| | |
|---|---|
| **D-11** | `use-cases.md` **W-58** widens void coverage from money-bearing tables to every table. `vehicle_day_allocation` (§4.1), `payment_allocation` (§10.2), `day_record` (§7) and `opening_balance_entry` (§10.6) all gain the trio; the four hard-delete call sites this reverses are named at §4.1's own note |
| **D-12** | GAP-119 — found checking D-11 against source: a charter cannot currently be booked on a daily-leased vehicle, because D-9's own synchronous horizon materialisation collides with `bookTrip`'s insert. §4.1 already specified the intended behaviour ("takes the allocation from the daily lease"); the fix is `bookTrip` voiding that allocation first |
| **D-13** | GAP-7's `trip.hold_expires_on` — explicit date, seven-day default, released synchronously by the next booking attempt, never only by cron (§8) |
| **D-14** | GAP-59 — `expense` gains composite FKs to `(trip.id, vehicle_id)` and `(incident.id, vehicle_id)`, `MATCH SIMPLE`, backstopped by two `CHECK`s (§9). `trip` and `incident` each gain `UNIQUE (id, vehicle_id)` to support it |
| **D-15** | GAP-5 — `SELECT … FOR UPDATE` on the payment row during forward allocation (§10.2). The credit design itself needed no change; only the concurrency guard was missing |
| **D-16** | GAP-60's `replaces_id` shape (decided 9 Aug 2026) formally recorded here for the first time — a nullable, self-referencing column on each of the twelve money tables, not written down until now |

**Also folded in: GAP-118**, closing a daily lease never freed its future occupancy — the mirror case to GAP-119, found the same pass, fixed by the same D-11 primitive rather than a seventh decision of its own (§4.1). **Two new tables**: `lease_day_exception` (§7, GAP-20, F-1.7's own long-unmet promise) and `vehicle_unavailability` (§4.2, GAP-26, UC-79's own long-unmet report bucket) — both outside `assert_period_open()`'s array, neither carrying `posted_period_id`, the same standing `attachment` already has. **`user-flows.md` v1.1.8** carries the flow-level statement of all six decisions plus the two live defects; **`use-cases.md` v1.2.7** adds W-58 itself.

### v1.1.5 — 11 August 2026

Two decisions, no schema change, no fixture-figure change. **§17 D-10**: `attachment` retention (GAP-107) resolved as kept indefinitely — no archival column, no purge job; §12 carries the reasoning. **§12's `insurance_claim` comment** corrected from "optional, off by default" to "optional, always visible" — GAP-11, matching `use-cases.md` v1.2.6's W-11 correction; the table's own DDL never had an `enabled` column, so this was always a comment describing a switch that did not exist, not a behaviour change.

### v1.1.2 — 9 August 2026

**§15's UC-75 and UC-76 blocks gain the queries this document had omitted — GAP-70 and GAP-71, both documents-travel-together corrections rather than new decisions.** UC-75 asks for cash broken down by account and by driver advance, not only the held-vs-liability total; UC-76 asks for the lost-day reason breakdown and a per-month grouping alongside the existing per-weekday one. Both use cases, and F-7.5/FL §9.2 for UC-75, already specified all of it — this section's own SQL just never carried the rest down. Four new blocks: banked-by-destination and advances-by-driver (UC-75), per-month and per-reason lost days (UC-76), each kept arithmetically consistent with the totals they explain rather than correcting those totals' own known simplifications as a side effect. `UI §11.1`'s matching two rows were corrected in the same pass (v1.2.3). No schema, constraint or behaviour change; §16.1's three fixtures untouched.

**All four verified against real Postgres, not assumed** — and doing so surfaced a second, unrelated defect: `golden.py` had not run since migration `0004` (1 August) added `business_id NOT NULL` to three tables it writes to, silently, since the script carries no CI wiring. Fixed in `golden.py`; full details and figures in §15's own verification paragraph and §16.1.

### v1.1.1 — 8 August 2026

One note, no schema change. **§15's UC-78 ageing block now records that `listAgeingBuckets` applies the bucketing rule in application code rather than in the `CASE` expression printed there.** The implementation satisfies all three of the block's stated rules — per-obligation bucketing, `effective_due_on`, the passed-in business date — so this is a divergence in *form*, not in behaviour, and the note says so explicitly to stop it being "fixed."

Recorded because the divergence was found by someone citing this document's SQL as evidence of what the code does (`B4-REPORTS-DESIGN.md`, 7 Aug). **An owning document describing a query the code does not run is a trap regardless of which one is right** — this document stays the specification, and now says which part of it is executed where. None of §16.1's three fixtures move; no invariant, index or constraint changes.

### v1.1

Driven by `use-cases.md` v1.2.4 and `user-flows.md` v1.1.4 (W-57, A11 — member and driver access). None of it touches a money table, so none of §16.1's three fixtures move.

| | |
|---|---|
| §3 | `business_member`'s table-level `UNIQUE (business_id, user_id)` replaced by the partial index `business_member_active_pair` (`WHERE revoked_at IS NULL`) — **GAP-52**. The prior comment above `one_active_business_per_user` claimed a revoked row could be re-granted; the pair-unique it sat next to still blocked exactly that, and the comment never checked |
| §3 | `business_member_invite` — the F-1.4 counterpart to the existing `driver_link_invite` (§5, W-42), same shape: a hashed code, shown once, scoped to a business and a role |
| §12 | `business_member_audit`, an explicit attachment of `write_audit_log()` — **GAP-53**. `business_member` carries no `posted_period_id`, so the discovery loop that attaches audit triggers to every money table has never covered it; who granted or revoked a role was recorded nowhere |
| §5 (`user-flows.md`) | **INV-31** — a business always retains at least one active `owner`/`owner_manager`. Enforced by `assert_business_has_owner()`, a deferred constraint trigger shaped exactly like `assert_shares_total()`, for the same reason: a role change is revoke-then-grant in one transaction, and an immediate check would reject the revoke half before the grant half lands |
| §14 | INV-31 added to the enforcement map — 23 of 31 invariants now DB-enforced |
| §16 | F-1.4's table list gains `business_member_invite` |

**One correction found reading UC-03 closely while writing this:** its invite-role list named only `manager` and a second `owner_manager` — the passive `owner` role this project's own two-partner example is built around had no invite path at all. Fixed in `use-cases.md` v1.2.4 and `user-flows.md` v1.1.4 (F-1.4); `business_member_invite.role` and `business_member.role` both already admitted `owner`, so no schema change was needed for that half, only the flow text and the endpoint's accepted values.
