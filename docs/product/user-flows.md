# Key User Flows

**Status:** v1.1.76 — **F-4.6: where one day of several is answered differently, 2 Jan 2027 (GAP-398).** Step 3 has always said that such a day is adjusted first and left out of "Confirm all". Home had no way to do it: with two or more days waiting, the only button recorded every one as paid in full, so a day the driver did not drive, or paid short, could not be recorded truthfully. The steps are unchanged; F-4.6 now says what an answered day does to the count, the total and the request, and what the last day left looks like. No schema change and no golden-fixture figure moves.

**v1.1.75** — **F-2.1, F-2.6, F-3.4: a rental refused over a daily lease is told what works, 2 Jan 2027 (GAP-396).** The refusal always ended "or end the daily lease first". That was refused in turn when the daily lease had ended, or when the day was its first. It never said what would work. After a driver change dated back its dates could leave out the day in the way, and the day could be put to the next driver although it ran for the one before. F-2.1 now says which day a refusal names, whose it is, and the one thing it suggests in each case. Which rentals are accepted and refused is unchanged. No schema change and no golden-fixture figure moves. ⚑ *Decided here:* one suggestion, not all that would work, so that the message stays short: the days are skipped; the daily lease is ended only when the rental would leave it no later day, because ending cannot be undone. ⚑ It suggests only what the app offers: the server would also skip a day of a daily lease that has ended, and record one of several days waiting as not run, and no screen offers either. **Declined:** *suggesting a way out for the first day when something else has a later one*: the person would change the record and be refused again. *Suggesting to record each of several days as not run*: for those Home can only confirm them all as paid.

**v1.1.74** — **F-2.1, F-2.6, F-3.4, ST-5: a daily lease keeps its days from a rental when they are on hold too, 1 Jan 2027 (GAP-396).** A rental that is started, closed late or extended is refused over a daily lease's days. Those on hold were missed: the calendar shows them as held and nothing more. So a rental closed late took a day whose money the driver had paid, and that day was charged twice; where only the first days were on hold, the closing date offered was too late. The rule is the same as before, and F-2.1 now says which days it covers. A hold with no daily lease beneath it still stops nothing. No schema change and no golden-fixture figure moves. ⚑ *Decided here:* a day on hold that the driver did not run does not refuse the rental, because nothing is charged twice, and once its daily lease has ended there would be no way out in the app. A day with no hold still refuses it, as before. ⚑ A day on hold, today or later, of a driver who has been archived does not either: releasing the hold would not give it back to him (F-5.5). **Declined:** *refusing a rental over any hold* — a hold is an enquiry (ST-5). *Repairing a day already charged twice* — whether the customer or the driver had the car is for the owner to say.

**v1.1.73** — **F-3.4, INV-36: voiding the insurer's recovery voids its claim too, 1 Jan 2027 (GAP-393).** INV-36 says a void takes what the same write made, and a claim is submitted together with its recovery. Nothing told the claim, so it stayed on the incident, hid the action to submit the right one, and could still be settled; its money was then added to the income of the claim that replaced it. Step 5 now says what a live claim is. A recovery with the insurer's money recorded on it, or on its claim, is still not voided. An insurer's money is recorded by settling the claim and nowhere else. No golden-fixture figure moves. ⚑ A closed month can read less after this release, where money was recorded only on a voided claim: DM v1.1.46 says which rows, and the repair. ⚑ *Decided here:* settling a voided claim is refused as already voided (409). **Declined:** *voiding a settled claim together with its money* — INV-36 has the receipt corrected first, by settling the claim again at what really arrived. Versions 1.1.70 to 1.1.72 belong to changes made alongside this one.

**v1.1.72** — **F-2.2: where the money went is told even if the payment was closed, 1 Jan 2027 (GAP-392).** A payment held with no connection, closed, and then saved against another due than the preview named was told to nobody. The app now says it on whatever screen is open, or, where that one is being filled in, on the next. It also says when the rest of a due was waived or written off since, and a payment cannot be confirmed by a tap that came before its preview could be read. No rule about money changes and no golden-fixture figure moves. Screens: UI M-57. Versions 1.1.70 and 1.1.71 belong to changes made alongside this one.

**v1.1.71** — **F-4.2, F-5.1: a trip has its day even when a hold is on it too, 1 Jan 2027 (GAP-390).** A hold can share a day with a booked trip. A confirm and the making of day cards each looked at one of the two, whichever they came to, so the trip's day could be recorded as a paid daily-lease day, or get an open card. The rule is the same as before; F-4.2 and F-5.1 now say it for a day that has both. No schema change and no golden-fixture figure moves. ⚑ **Declined:** *refusing a hold over a booked trip* — ST-5 lets a hold share any day, and whether it should is GAP-324's question. *Repairing a day already recorded over a trip* — whether the driver did pay that day is for the owner to say.

**v1.1.70** — **F-5.1: the warning on booking a trip counts a day on hold, 1 Jan 2027 (GAP-345).** A hold leaves a day with the daily lease (ST-5), and a trip booked over it takes it. But the calendar shows such a day as held and nothing more, so the warning passed over it and said nothing. F-5.1 now says which days the warning counts and what each is worth, which is what the booking then takes. The calendar looks the same. No schema change and no golden-fixture figure moves. ⚑ **Declined:** *giving the day a second row on the calendar, the daily lease's own* — the last row of a date is who has the day (F-1.5), so it would stop showing as held. *Sending the amount with the day* — the vehicle's daily leases already come with the amount for every date, and a second copy could disagree. Version 1.1.69 belongs to a change made alongside this one.

**v1.1.69** — **F-2.2: a payment tried again says what it settled, and a payment left open looks again at what is owed, 1 Jan 2027 (GAP-317, GAP-319).** A second try after a lost answer was previewed on the newest dues, so the person could be told that August was settled by the payment that settled July. It is now shown as it was first sent, and the answer says where the money went. What is owed is read again when the person comes back to the app. No rule about money changes: what a payment settles is still decided when it is saved, oldest first, and no golden-fixture figure moves. ⚑ **Still declined:** *a dues version sent with the payment* (v1.1.47); where somebody else changed the dues in between, the person is told after it is saved instead. Screens: UI M-57.

**v1.1.68** — **F-2.2: an entry refused because the sign-in had lapsed is told again, 1 Jan 2027 (GAP-347 with GAP-343).** The refusal could be on screen for a moment before the screen was put away, and the entry then counted as told. It is now among those named at the next sign-in. No rule about money changes and no golden-fixture figure moves. UI M-61 has the rest.

**v1.1.67** — **F-2.2: a waiting entry is not lost without a word, 31 Dec 2026 (GAP-347).** An entry saved with no connection was thrown away by signing out or changing business, and nothing said so. F-2.2 now says the person is asked first, and is told at the next sign-in about what was lost when nobody could be asked. It also says a waiting entry goes only to the business it was saved under. No rule about money changes and no golden-fixture figure moves. ⚑ **Declined:** *sending the waiting entries before signing out* — it cannot be done without a connection, and with one they go by themselves in a moment. *Sending them after the next sign-in* — somebody else may be the one signing in. UI M-61 has the rest. Versions 1.1.62 to 1.1.66 belong to changes made alongside this one.

**v1.1.66** — **F-1.7, F-4.3, F-4.7, F-4.8: a change says which daily lease it is for, 31 Dec 2026 (GAP-323).** With the next daily lease already agreed, changing the driver or the amount, skipping a day and ending did not say which one they acted on, and with two agreed and none running they took the last to start. Each now names it, and F-1.7 says how it is chosen: ⚑ the one running, with another one tap away; with none running and more than one agreed, the person chooses. ⚑ On one that has not begun, the date offered is the earliest that can be saved, except that ending one asks for the date. Skipped days are listed for every daily lease not yet ended. What the server accepts has not changed, and no golden-fixture figure moves. **Declined:** *asking every time there is more than one* — its case is real: the one running is saved if nobody reads the line. But next month's is agreed for weeks before it starts, and all that time a skip would take 3 taps instead of 1, a change of driver 5 instead of 3, a change of amount 9 instead of 7. *Offering the first day when one that has not begun is ended* — it is one tap fewer, but somebody ending today's driver, whose last day is today, would cut the next one to a single day unless they read the name, and a last day cannot be moved later. *Working it out from the date* — the date is offered filled in, so it would choose without anybody being asked. Placing a change before one agreed ahead, and cancelling one not begun, wait for the owner (GAP-322). Versions 1.1.63 to 1.1.65 belong to changes made alongside this one.

**v1.1.65** — **F-2.2: the app now sends what "tried again" needs, 31 Dec 2026 (GAP-279).** v1.1.57 gave the server the rule for every money entry, and the app sent the key for six sheets only. It now sends one from every sheet whose entry F-2.2 names, so a save whose answer was lost can be tried again from the same sheet and is recorded once. ⚑ Changing the entry before trying again does not make it a new one: it is refused as already saved, and closing the sheet and opening it again starts a new entry. One place is left: the closing of a rental settles its deposit without a key, and F-2.2 says so. No golden-fixture figure moves. **Declined:** *a new key when the details are changed* — the first may have been recorded, and the two would then both stand. Versions 1.1.62 to 1.1.64 belong to changes made alongside this one.

**v1.1.64** — **F-2.2: coming back to the app keeps an entry that may have been saved, 31 Dec 2026 (GAP-343).** The step said this was not yet true. It now is: until the service answers, nothing on screen is replaced, and the screen says that it is old. A part of the screen that then cannot be read again keeps its last figures and says when they were read (UI M-28). No golden-fixture figure moves. Versions 1.1.62 and 1.1.63 belong to changes made alongside this one.

**v1.1.63** — **F-5.1: a refused trip names what refused it, never a hold, 31 Dec 2026 (GAP-342).** A hold has never refused a trip, but the refusal read a day on hold like a day booked. With a hold on the day before a rental, a trip over both was rightly refused and blamed the hold. A daily lease was blamed in the same way, though a trip takes its days. F-5.1 now says what a refusal names. It also says that the date offered is not held up by a hold that has run out, which ST-5 already gives no days. No schema change; no golden-fixture figure moves. ⚑ **Left as it was, for the owner:** the next free date found on the calendar still passes over a day on a live hold. ST-5 says that a hold "reserves the calendar", and nothing here says whether that is meant to keep another trip off; GAP-324 asks that. **Declined:** *offering the held day now* — it would send a second customer to days the first is waiting for, before that is decided. Version 1.1.62 belongs to a change made alongside this one.

**v1.1.62** — **F-1.2, F-1.7, F-4.2, F-4.3: the daily lease amount shown is the one in force, and a day is never recorded on a daily lease that has just lost it, 31 Dec 2026 (GAP-315, GAP-316).** An amount agreed from a later date was shown as the amount now, on the vehicle's history and in what a trip would pause, and an ended daily lease could show one that was never charged. F-4.3 now says which amount is shown. F-4.2 already said a confirm and a driver change arriving together are settled in the database; that did not hold for a day with no card and no reservation, nor for a move or an end, and F-1.2 now says the same of a daily lease started during a move. A single confirm that arrived while the daily lease amount was being changed recorded the day at the old amount; F-4.2 now says it is the new one. No figure already recorded changes, and no golden-fixture figure moves. ⚑ A daily lease that has not begun is shown at its first day's amount. **Declined:** *closing an amount's dates when its daily lease ends* — the amount agreed is a fact, and the last day already says it never applied. *Showing only the amount in force* — an amount just agreed would seem not to have been saved.

**v1.1.61** — **INV-17, F-5.4, F-5.5: a voided advance does not hold a trip open, 30 Dec 2026 (GAP-353).** F-8.5 lets an advance entered by mistake be voided, and nothing here said what that means for its trip. The trip could then never be closed: the database still counted the voided advance, and a voided advance cannot be settled. ⚑ INV-17 now says only live advances count, for closing and for cancelling; one recorded in its place counts like any other. No golden-fixture figure moves. **Declined:** *refusing to void an advance while its trip is open* — a wrong amount has to be correctable before the close, which is when it is noticed. Versions 1.1.57 to 1.1.60 belong to changes made alongside this one.

**v1.1.60** — **F-2.6, F-2.3: closing a rental takes off the rent already raised for later months, 30 Dec 2026 (GAP-310, the half the owner approved).** Closing changed only the billing period that holds the closing date. The next period's rent is raised the night the last one ends, so an ordinary next-morning close left a whole month owed for time after the last day, and a rental closed months late left several. Every period that begins after the closing date is now taken to nothing in the same step as the close, by the entry a cancelled rental already uses. ⚑ Money already paid for such a month, or for more of the closing month than is now charged, does not stop the close: it becomes the customer's credit in the same step, and pays what they still owe first. F-2.6 has the rest. A reading entered after the close no longer brings an allowance for those months (F-2.3). **F-8.3, INV-15, a correction toward this document:** money paid back on a written-off debt was spent on the customer's next due as if it were credit, by the nightly rent as well as by a close. It no longer is. No schema change; no golden-fixture figure moves. **Declined:** *refusing the close until the money is moved by hand, as a cancellation does* — a rental has nearly always been paid for by the time it is closed, only an owner may correct a payment, correcting one lowers the cash its holder is shown with, and three kinds of entry could never be moved, so the rental could never be closed on its true last day. *Changing a cancellation to match* — F-2.6 leaves that to the owner. *Voiding the later dues* — refused for good once the month they were entered in has closed. *Correcting rentals closed before this* — a due left standing may since have been paid, reduced or agreed, and only a person knows; each can be reduced by hand (F-2.4). **Not decided here:** whether rent stops at an agreed last day nobody acted on. Version 1.1.59 belongs to a change made alongside this one.

**v1.1.59** — **F-2.1: no month of a rental is billed before it begins, 30 Dec 2026 (GAP-350).** Asking for the next month twice billed the month after it as well, and so did two overlapping runs of the nightly job. The extra rent counted as income in the month open now, stayed owed after the rental was closed, and used up money the customer had paid ahead. F-2.1 now states when a month is billed. No schema change; no golden-fixture figure moves. **Declined:** *letting somebody bill a month ahead by hand* — no document asks for it, no screen offers it, and money paid early is already held as credit (F-2.2). *Taking back months already billed early* — nothing stored tells one from a month that was due when it was billed; each is corrected by a person (W-50), and nothing more is billed on that rental until the month it has reached is over. Versions 1.1.57 and 1.1.58 belong to changes made alongside this one.

**v1.1.58** — **F-2.6, F-3.4, F-5.1: a rental is not given more days over a booked trip, 30 Dec 2026 (GAP-346, GAP-320, GAP-348).** F-5.1 keeps a trip off a rental's days, but nothing kept a rental from growing over a trip already booked. A rental left open past its agreed last day could be closed on a later one, and a rental could be extended for off-road days, with a trip on the days in between: they were charged as rent and as the trip's fare. Both are now refused, and the refusal names the trip; for a close it also gives the latest closing date that would be accepted. The closing date may still be the trip's first day, because that is the handover day (W-46). ⚑ An extension may not end on it: the rental is still running, and keeps its last day against a trip (F-5.1). ⚑ A daily lease on the added days is refused in the same way. The days a late close or an extension adds now show as the rental's on the calendar at once; after a late close they used to look free while booking them was refused. And no refusal of a trip suggests another date that would be refused too (F-5.1). No schema change; no golden-fixture figure moves. **Declined:** *moving the closing date back to the trip's first day by itself* — the car may have come back on another day, and only the manager knows which date is wrong. ⚑ *Letting the close through when it charges the full month or an agreed amount, since the added days then change nothing* — the rental would still say it had the car on the trip's days. *Refusing a close over a hold* — a hold bills nothing, and confirming it looks (ST-5). *Refusing to close a rental that overlaps a trip already* — it could then never be closed; one that adds no days is not asked. *Changing rentals already closed over a trip* — nobody but the owner can say which of the two charges is right. Versions 1.1.55 to 1.1.57 belong to changes made alongside this one.

**v1.1.57** — **F-2.2: trying again records nothing twice, for every money entry, 30 Dec 2026 (GAP-279, GAP-288).** The rule covered a payment, a cost, a driver's pay and a banking. An advance, a payout, a contribution, a deposit top-up, a late charge, a loan or a recovery could still be recorded twice by trying again after an answer that never came; a settlement, an offset or a loan payment could be, until its limit was reached. The server now keeps F-2.2's rule for all of them. ⚑ And it keeps it whatever has happened since: a month closed, a customer archived or the last of the loan paid no longer makes the repeat of something already saved read as refused. **The app does not send what this needs for the new entries yet**; until it does they behave as before. No golden-fixture figure moves. **Declined: treating two equal entries as one** — two equal advances on one day are ordinary. `data-model.md` §10.2 has the mechanism. Version 1.1.56 belongs to a change made alongside this one.

**v1.1.56** — **F-1.7, F-4.1, F-4.7: Home leaves out a day a tap would be refused on, and a day the vehicle ran for the driver before cannot be skipped, 30 Dec 2026 (GAP-340, GAP-341).** Home listed today's card, and counted its amount in today's expected total, on a day outside the daily lease's pattern and on a day the vehicle was out on a trip. F-4.1 already said neither appears. The list now follows the rule a tap follows (F-4.2), so a day with a rental on it is left out too, and a day only on hold is not. And after a driver change dated back over a recorded day, that day could be skipped on the next driver's daily lease: a skip was saved for a day that had been paid for. It is now refused as a tap on it is (409 `DAY_ALREADY_RECORDED`). ⚑ A day recorded as "did not run" for the first driver can still be skipped for the next, because it still waits for him (F-4.7). ⚑ A day recorded before a trip was booked over it stays on Home as recorded. No schema change; no golden-fixture figure moves. **Declined:** *showing the day on Home marked "on a trip" or "off day"* — there is nothing to do about it there, and the vehicle's calendar shows a trip. *Refusing the driver change when it finds a skip saved over a recorded day* — the change is right and the skip is not; the skip stays behind. *Undoing such skips already saved* — they move no figure, and a record is corrected by a person (W-50); each can be undone on the vehicle's screen. Versions 1.1.54 and 1.1.55 belong to changes made alongside this one.

**v1.1.55** — **F-2.2: an entry saved with no connection is recorded as it was saved, 30 Dec 2026 (GAP-280).** It was sent as whatever the sheet held when the connection returned, so a cost could be lost, or replaced by the next one typed, and an advance could be settled against the wrong one. F-2.2 now says what is kept, in what order entries are sent, and how the person knows one is waiting. No rule about money changes and no golden-fixture figure moves. **Declined: holding the next entry until the first is sent** — somebody with no signal has the next receipt in hand; ⚑ collecting a payment is the exception, because the split shown would name dues the waiting payment is about to settle, and the opening balance is the other, because each save replaces the whole list. Versions 1.1.52 to 1.1.54 belong to changes made alongside this one. UI M-61 has the rest.

**v1.1.54** — **F-2.1, F-5.1, ST-5: a trip is not booked over the days of a rental since closed, 30 Dec 2026 (GAP-334).** Booking a trip and confirming a hold looked for a rental that was running or being closed, and passed over a closed one. A closed rental's rent stands, so a trip entered late over its days was billed beside it. The calendar refused some of these, but it has no days of a rental before the month that was open when it was entered. Both now ask which days the rental has by the same rule that keeps a second rental off them (F-2.1): a closed one keeps its days up to its last. ⚑ Its last day goes to the trip, as it goes to the next rental (W-46); the calendar used to refuse that. ⚑ A rental that ran for one day only keeps that day against a trip: it is all the rent was for, so a trip there would charge the same day twice. Another rental may still start on it, as before. ⚑ A rental running or being closed keeps its last day against a trip, as before. No schema change; no golden-fixture figure moves. **Declined:** *giving a trip the last day of a rental not yet closed* — the car may not be back, and days can still be added to that rental. *Refusing to place a hold over a closed rental's days* — a hold bills nothing, and confirming it looks (ST-5). *Suggesting the next free date when the calendar does not hold the rental's days* — the next rental usually follows at once, and a trip entered late has the dates it had. *Changing trips already booked over a closed rental* — nobody but the owner can say which of the two charges is right.

**v1.1.53** — **F-1.5, F-3.1, F-4.2, F-4.7: a day the vehicle ran is asked of its own record first, 30 Dec 2026 (GAP-314).** A driver change dated back over a recorded day rightly leaves the day with the first driver, but his daily lease then ends before it, and three places asked only which daily lease covers the date. A cost on that day was suggested to the next driver. The vehicle's calendar showed the day under the next driver, not yet confirmed. A second tap on it was refused as a day the daily lease does not operate on. All three now look for the record first (F-4.7). ⚑ For a cost and for the calendar, a day recorded as "did not run" does not count as the first driver's: the next one may have had the vehicle. The calendar also shows a recorded day the next daily lease does not operate on, which used to look free. No schema change; no golden-fixture figure moves. **Declined:** *moving the first driver's last day to after the recorded day* — two daily leases would cover the days between. *Answering a tap made on the next driver's daily lease with the first driver's record* — it would report one driver's day as another's; it is still refused (F-4.2). *Changing costs already saved with the wrong driver* — nobody can tell a suggestion accepted from one meant. Version 1.1.52 belongs to a change made alongside this one.

**v1.1.52** — **F-1.7, F-4.1, F-4.7: Home leaves out a day that was skipped, and undoing a skip undoes only its own copies, 30 Dec 2026 (GAP-336, GAP-337).** Home drew today's card for a daily lease skipped today and counted its amount in today's expected total, though a tap on it was refused. It no longer does either (F-4.1). And undoing a skip looked for the copy a driver change had made by vehicle and date, so it could also undo a skip somebody had made separately on a later daily lease, and the day came back to be recorded. A copy now remembers the skip it was made from, and the undo follows only that (F-4.7). No golden-fixture figure moves. **Declined:** *showing the day on Home marked "skipped"* — nothing is to be done about it there, and the vehicle's screen lists it with *Undo skip*. *Matching copies made before this change by their date and reason* — two separate skips can share both; such a copy stays skipped until it is undone itself. *Undoing the original when a copy is undone* — the first assignment's record is its own. Versions 1.1.48 and 1.1.50 belong to changes made alongside this one.

**v1.1.51** — **F-1.7, F-4.7, F-5.1, ST-5: a skipped day follows the vehicle to the next driver, and a hold is not confirmed over a rental, 30 Dec 2026 (GAP-312, GAP-309).** A driver change left the skipped days behind on the assignment it ended, so a day that had been called off came back under "Earlier days", and "Confirm all" recorded money for it. ⚑ The skipped days from the change date on now go to the new assignment, with their reasons (F-4.7). And confirming a hold never looked for a rental, although a hold does not stop one from being started over its days: the vehicle was promised twice and both were billed. Confirming now makes the check booking a trip makes (F-5.1). No schema change; no golden-fixture figure moves. **Declined:** *asking at each driver change which skipped days to keep* — one more question on every change, when undoing a skip is already one tap on the vehicle's screen. *Moving the skip to the new assignment instead of copying it* — the old one would lose its record of a day it called off. *Carrying skipped days to a daily lease started after an earlier one was ended (F-4.8)* — that is a new agreement, set up from the start. *Refusing to start a rental over a hold* — a hold reserves nothing firmly, and whether it should is GAP-324's question. Version 1.1.50 belongs to a change made alongside this one.

**v1.1.50** — **INV-29, F-2.1: a vehicle is rented to one customer at a time, 30 Dec 2026 (GAP-278).** INV-29 said so and nothing enforced it: two rentals could be started for the same dates, and pressing Start again after a lost answer made a second rental with its own rent due and its own deposit. The database now refuses the second one (409 `LEASE_OVERLAPS`), and starting a rental takes its days in the same step, so it cannot start on a day a trip or a daily lease has. The refusal names what is there. The handover day still belongs to the incoming rental. F-2.1 has the rule, F-2.6 and F-3.4 point at it, and A-51 to A-61 are added. **A rental that has not started can be cancelled** (F-2.6), because one entered for a wrong date could be neither closed nor removed. No golden-fixture figure moves. ⚑ **Awaits the owner's confirmation:** the cancellation, and that money recorded against the rental is moved by hand before it (F-2.6); that the next rental cannot be entered in advance while the current one has no end date; a rental may start on the last day of the one before it, neither rental's charge for that day changes, and the earlier rental's last day is left as it was typed; and a hold does not stop a rental (ST-5). **Declined: refusing a start on the other rental's last day** — it is the same-day handover W-46 describes. **Declined: letting a hold block a rental** — a hold is an enquiry, and ST-5 gives it no such power. **Declined: repairing rentals that already overlap** — which of the two is real is for the owner to say; both stay as they are and either can be closed. **Declined: a request key on Start** — that is GAP-279. Versions 1.1.47 to 1.1.49 belong to changes made alongside this one.

**v1.1.49** — **F-1.2, F-1.7, F-4.3, F-4.7, F-4.8, F-5.5: a daily lease with an agreed last day is running until that day has passed, 30 Dec 2026 (GAP-292, GAP-293).** Several places read "has a last day" as "has ended". A vehicle moved to rental kept such a daily lease, and both billed the same days; Home had no card for it today; its driver and amount could not be changed; a cancelled trip did not give it its days back. F-1.7 now holds the one rule and the other flows use it. The move (F-1.2) brings the last day forward, and ⚑ is refused when a day from then on is already recorded for the vehicle, under any daily lease. ⚑ Ending any daily lease before a day already recorded on it is refused too (F-4.8). A new driver keeps the agreed last day (F-4.7). Home lists only daily leases running today, each at today's daily lease amount. No schema change; no golden-fixture figure moves. **Declined:** *letting the new driver's daily lease run on with no last day* — it would bill days nobody agreed to. *Moving the vehicle and leaving a recorded day where it is* — that day would be billed twice. *Ending a daily lease that has not started, as part of the move* — F-4.8 has no way to cancel one, and doing it silently would drop an agreement. Versions 1.1.47 and 1.1.48 belong to changes made alongside this one.

**v1.1.48** — **§1.1: today is today when it is used, and F-2.2: a save with no answer may have been saved, 30 Dec 2026 (GAP-271).** A tab left open past midnight went on using the day it was opened on: a report ended a day early, and a fuel fill was saved on the day before without showing it. §1.1 now says when "today" is read and what an entry open across midnight keeps. F-3.3 shows its date and takes a past one, as §1.1's back-dating rule always asked. F-2.2 says what the person is told when no answer comes. No golden-fixture figure moves. **Declined: moving the date of an entry that is open at midnight** — the person has read it. UI M-58 has the rest. Versions 1.1.46 and 1.1.47 are held by work made alongside this.

**v1.1.47** — **F-2.2 and F-2.6: what is shown as owed is what is still owed, and the preview is what gets saved, 30 Dec 2026 (GAP-263, GAP-290).** After a partial write-off, the preview of a payment and the closing summary still counted the written-off part. And a payment pays the customer's oldest due first, wherever it is from, while a preview opened from a lease or a trip listed only that lease's or trip's dues, so the money could land on a due nobody was shown. The preview now lists the customer's dues, all of them, and one piece of code works out both the preview and what is saved. A due just collected could also be collected again before the list was read again; Confirm now waits for that. What is saved has not changed; no golden-fixture figure moves. **Declined: asking the server for each preview** — the client already has a read of exactly the dues the server pays off, and a preview that needs a connection could not be shown offline. **Declined: paying only the lease or trip the sheet was opened from** — §6.5's oldest first is the rule, and changing it is the owner's to decide. **Declined: a dues version sent with the payment, refused if someone else changed the dues meanwhile** — two people collecting from one customer in the same seconds is rare here, the saved split is still right, and it would refuse real money. Version 1.1.46 belongs to a change made alongside this one.

**v1.1.46** — **F-1.7, F-4.1, F-4.2, F-4.6, F-4.7, F-5.1, F-9.1: every day a daily lease operates on has a card, 30 Dec 2026 (GAP-276, GAP-277, GAP-281, GAP-282).** From a daily lease's second month the nightly job made no cards, because the lease's own reservation of a day, written up to 90 days ahead, was read as "already done". A day not tapped on the day then vanished: nothing asked about it and the month closed saying no day was waiting. Cards are now made for every operating day of the open month, from its first day, by the job, by opening Home and by the close itself (F-4.2). The close checklist also counts a day that has no card (F-9.1). A single confirm is refused on a day the vehicle is out on a booking, and on a day still to come (F-4.2). A card voided as it is being confirmed takes no money. Because days already gone now get cards, four things that used to go unnoticed on them are settled too: each day keeps its own daily lease amount through a driver change (F-4.7), a skip can be undone (F-1.7), a day the vehicle ran is recorded under one daily lease only (F-4.7), and a rental's days are its own whether or not the calendar shows them (F-4.2). ⚑ A day the driver before did not run can still be recorded for the next one, and the lost-days report then counts it for both (F-4.7, §4.1). An amount dated back into a closed month re-prices its unrecorded cards, those paused for a trip too (F-4.3). ⚑ A driver change, an end or an arrangement change dated back into a closed month that still has unrecorded days is refused in words, where it used to fail with no reason given (F-4.7). ⚑ A card that cannot be made never stops a month being closed (F-9.1). No golden-fixture figure moves. **Declined**, with reasons in F-4.2 and F-9.1: making cards for months already closed, and showing how far cards reach on the closing screen.

**v1.1.45** — **F-9.3: the transactions file is written by the same rules as a report's file, 29 Dec 2026 (GAP-270).** It had no UTF-8 mark, so Excel could show a Sinhala or Tamil registration as noise, and its guard missed a formula sign typed full-width or behind spaces. One piece of code now writes both files, by UI M-51's "Safe to open". Every amount is written as it was before. No access rule and no figure moves; no golden-fixture figure moves. **Declined: fixing the server's own copy of the rule** — two copies are how the gap opened. **Declined: a leading `'` on a minus amount** — no amount in this file is negative today, and one that was would become text that a sum leaves out. **Declined: dropping the mark for programs that do not expect it** — such a program may read the first heading as `\uFEFFDate`; the file is for a person opening a spreadsheet.

**v1.1.43** — **ST-1: an archived vehicle takes no new work, 29 Dec 2026 (GAP-264).** ST-1 has always said "no new allocations" and nothing enforced it: a rental, a daily lease or a trip could start on an archived vehicle, a vehicle could be archived in the middle of a rental, and the fuel sheet could fill one in by itself. The owner's decision: **block new work, allow late entries.** ST-1 now holds the whole rule, and marks with ⚑ what was decided while building it and **awaits the owner's confirmation** — chiefly that a booked trip stops the archive and that an incident's later bills are taken whatever their date. **INV-53** states it for testing, A-46 to A-50 are added, **F-4.8 lets a daily lease with an agreed last day be ended sooner** (without it such a vehicle could not be archived until that day), and F-1.1, F-1.5, F-1.7, F-2.1, F-3.1, F-3.3, F-3.4, F-4.2, F-5.1 and F-10.1 point at it. **Declined: refusing every entry on an archived vehicle** — the last repair bill and the last fine arrive after the vehicle has gone, and refusing them would leave its costs too low for good. **Declined: allowing any date with a warning** — a cost dated after the vehicle left is nearly always the wrong vehicle picked. **Declined: the same allowance for a trip's later costs as for an incident's** — a trip has to be closed before the archive, so none are left to arrive. **Declined: unarchiving, in the migration, a vehicle archived earlier with a trip still open** — somebody chose to archive it. No golden-fixture figure moves.

**v1.1.42** — **F-2.2: one payment is recorded once, 29 Dec 2026 (GAP-274).** A second tap, or a second try after an answer that never came, recorded the same money twice. Trying again from the same sheet now finds the first record instead of adding another, for a payment, a cost (F-3.1, F-3.3), a driver's pay (F-6.1) and a banking (F-7.4). If the details were changed between tries, it is refused and says so. `data-model.md` §10.2 has the mechanism. No golden-fixture figure moves. **Declined: warning when a payment looks like an earlier one** — equal payments on one day are ordinary, and a warning seen often is tapped through. Versions 1.1.39 (GAP-260), 1.1.40 (GAP-275) and 1.1.41 (GAP-262) belong to changes made alongside this one.

**v1.1.41** — **F-4.6: "Confirm all" names its days, 29 Dec 2026 (GAP-262).** The server used to record every open day before its own today, at the moment it handled the request. Tapped before midnight and handled after it, that included a day the person had not seen, recorded as paid in full: "Confirm all 2" came back as 3 days. The request now lists the days that were on screen and no other day is recorded. Naming a day that has not ended refuses the batch (409 `DAY_NOT_YET_ELIGIBLE`), and so does naming one that has no card (400). No schema change; no golden-fixture figure moves. **Declined**, with reasons in F-4.6: a "through" date, dropping a day that has not ended and recording the rest, creating a missing card, and still accepting a request that names no days.

**v1.1.40** — **F-9.1: the close names the month it closes, 26 Dec 2026 (GAP-275).** Closing a month twice — an ordinary double-tap, or a retry after a lost reply — also closed the successor month, permanently, and nothing in the app could reopen it: the close acted on whichever period happened to be open when the request arrived, not on the month the screen was showing. The close request now carries that month's id, and the server refuses (409 `PERIOD_NOT_OPEN`) any close that does not name the currently open period. A repeat therefore names the month the first close already closed, so it is a safe, explained no-op (W-35: nothing reopens), never a silent close of the next month. The screen disables its confirm while the close is in flight (defence in depth) and shows the refusal if one comes back. Mechanics only; no schema change; no golden-fixture figure moves.

**v1.1.39** — **F-9.3: each report as a spreadsheet and as a printed page, 26 Dec 2026 (GAP-260, owner's decision).** F-9.3 covered the transactions file alone. It now covers the reports too, with what must be true of a file or a page: the table's rows and figures in the report's own order, a missing figure in words, and no way round the report's own access rule. A PDF made by the server stays deferred. No figure moves; no golden-fixture figure moves.

**v1.1.38** — **F-9.2: a vehicle is on the month and the year from its first recorded entry, 26 Dec 2026 (GAP-251, owner's decision).** Both reports listed every vehicle for every period, so one added in July read Rs 0 for May, as if it had been there and earned nothing (W-56). It is now left out of a period that ends before its first entry. A vehicle with no entries at all is listed for the open month as not available, "no entries yet", and nowhere before it. Rs 0 now always means the vehicle was in the fleet and that is what it came to. `data-model.md` §15 says what counts as an entry. **Declined: asking for the date it joined** — one more field, wrong whenever it is left empty. **Declined: the date the vehicle was typed in** — that is not when it was bought. No total and no partner's share moves; no golden-fixture figure moves.

**v1.1.37** — **F-9.2's late lines must add up, 25 Dec 2026 (GAP-250).** The list covers every source UC-70's totals read, customer contributions and write-offs included, and a waived charge shows as two lines, the charge and the waiver as a minus, as F-2.4 already asked of the month. An insurer settlement is not listed: it is counted in the month it was received and has no late flag, so one recorded after that month closed changes the closed month's figure (GAP-259). No total moves; no golden-fixture figure moves.

**v1.1.36** — **UC-71's profit per km is stated as an amount of money, 26 Dec 2026 (GAP-249).** F-9.2's row now gives its unit and rounding: whole minor units per kilometre, half-up (§1.2), a loss rounded by the same size as the matching profit. The report had been sending cents and printing them as a bare number beside rupees, so it read a hundred times too large. The row also names every case with no answer, in the screen's own words, "no distance recorded": an odometer reading missing, or a closing one not above the opening. No rule changes; no golden-fixture figure moves.

**v1.1.35** — **A change to the business settings is now recorded, 25 Dec 2026 (GAP-242).** F-1.13 drops its "not yet audited" flag: each change records who made it, when, and the figures before and after (`data-model.md` D-23, migration `0042`). It is not yet shown on a screen; F-1.13 says so. No rule changes; no golden-fixture figure moves.

**v1.1.34** — **GAP-231's second review, 24 Dec 2026: nothing refills an archived party's deposit.** v1.1.33 refused a void that would put money back into an archived party's deposit but not a top-up, and a deposit left open at Rs 0 does not stop archiving — so an archived customer's Rs 0 deposit on hold could be topped up to 20,000. A top-up is now refused the same way (409 `PARTY_ARCHIVED`), and INV-35 says so: once archived, nothing puts money back into his deposit until he is unarchived. The refusals say "unarchive them first", the interface's own word, not "restore". ST-3's diagram gains the top-up of a deposit on hold, which v1.1.33 allowed without drawing it. Mechanics only; no schema change; no golden-fixture figure moves. **Declined:** *refusing to archive a party whose deposit is open at Rs 0* — it holds nothing, so INV-35's "never net, name every open figure" has nothing to name; with both refill paths refused the Rs 0 deposit cannot become money held behind an archived party. Left open, not decided here.

**v1.1.33** — **A customer's deposit can be corrected, GAP-231, 23 Dec 2026.** Recording or voiding a movement on a customer's deposit (the one a lease takes at handover) failed outright — both endpoints assumed every deposit was a driver's — so a mistaken closure refund, partial retain or release on a lease had no correction. F-2.7 now says where it is corrected: the customer's screen lists every deposit the customer has handed over, open ones first, finished ones too, each with its movements and a Void per live movement, under the same rules as the driver's (ST-3's status rule, INV-36's refusals). A customer may hold more than one deposit at once — one per lease — and DM §10.4 makes no one-held promise for a customer (migration 0038's index is the driver's only), so a void that reopens one beside another is not refused; this document invents no rule the schema does not have. F-6.7: a finished deposit names how it ended only when a live movement says so — one whose own `taken` was voided and whose opening balance was corrected ends `released` with nothing live, and reads "Nothing held", never "paid back". Mechanics and screen only; no schema change; no golden-fixture figure moves. **Corrected the same day after independent review:** the first pass offered a Void the screen could not follow up — void the closure refund after close-out and the deposit was `held` on a `closed` lease that no screen could reach; void the `taken` of a deposit on hold and it sat on Deposits to release at Rs 0 with every exit refused. The rule F-2.7 now states: **no Void is offered unless a screen can enter the corrected movement again, no open deposit is left with no way out, and nothing at Rs 0 is on a release list.** The customer's deposit card therefore gains a **Top up** (any open deposit; `topped_up` is now accepted on a deposit on hold, which is how a voided handover amount is entered again) and a **Settle** (an open deposit with money in it that closure no longer reaches — on hold, or `held` on a lease already closed out, the latter through closure's own `settle-deposit`, which already accepted a closed lease); no Void for `applied` or `reduced`, which this screen has no way to enter again; and Deposits to release drops a deposit holding nothing. A void that would put money back into an archived party's deposit is refused (409 `PARTY_ARCHIVED`, "restore them first") — INV-35's archive assumed nothing could refill an archived party's deposit, and a void could — and no Void is drawn for an archived customer or driver. Each card names its vehicle and lease dates and, on hold, when it is due back. **Declined:** (1) ~~*recording a new movement (top up, reduce) on a customer's deposit from the customer screen*~~ — first declined, then **adopted on review for top-up only** (above): a voided `taken` had no other way back in. *Reduce* stays declined — nothing in UC-16 asks for it, and closure (F-2.6) and release (F-2.7) are a lease deposit's disposal paths; (2) *putting the deposits on the lease hub instead* — Deposits to release opens the party's own detail "where the deposit already lives" (UI M-37), and F-2.8's statement is "from the customer or the lease"; the customer screen is where a deposit list across leases fits, and the lease hub's closure already reads its own deposit; (3) *adding the deposits to `GET /api/customer/{id}`* — that read feeds the customer list and pickers under `manageEntities`; deposits are a sub-read beside `/obligation` and `/payment`, gated `dailyOperations` like the void it leads to. (4) *withholding Void from closure's refund and retain rather than adding Settle* (review) — the smaller change, but it leaves a mistaken closure refund with no correction at all, the gap this entry exists to close; Settle reuses F-2.6's own deposit step. (5) *a top-up offered only on a deposit at Rs 0* — a top-up on a running lease is a real movement the endpoint already accepts; restricting the button would be a rule no document states.

**v1.1.32** — **F-1.13 added, with INV-52 and A-43 to A-45: the business settings become changeable (GAP-240, 24 Dec 2026).** Mechanises `use-cases.md` v1.2.21's **W-75**. Four figures the system already read from `business_settings` — the waiver limit for small extra-mileage charges, the deposit hold window, the paperwork warning window and the trip hold length — had no writer. §2.3 gains its row (owners only); INV-52 is the forward-only rule, checked per figure against the code that reads it, which found every reader already behaves that way: each writes the figure's effect onto the record at the moment it is made, except the paperwork window, which is a live view and changes Home at once by design. ⚑ Not yet audited — `business_settings` is not on `write_audit_log()` (`data-model.md` D-23) *(closed in v1.1.35)*.

**v1.1.31** — **INV-45 states its two exceptions, and F-12.2 says what its split is** (GAP-238 fourth review, 24 Dec 2026). v1.1.30 called the running-total rule a departure from the shared split and said the lifetime sums were exact "by construction … never carried"; neither was quite true. The rule **is** W-54's largest-remainder `split()` — applied to the running total, each payment's parts being the increments (checked: for two shares it equals rounding principal half up, over every small case and 20,000 random ones). And the sums are exact for a loan whose history has no void of an earlier payment and no payment recorded before this rule; INV-45 now names both exceptions, marked ⚑ for the owner to confirm. No mechanism changes.

**v1.1.30** — **F-12.2's split is rounded on the running total, so INV-45 holds for every loan paid to term; F-12.3 gains its premise check** (GAP-238 third review, 24 Dec 2026). v1.1.29 had amended F-12.3 to let a loan paid off by its instalments close with its rounding "left where its instalments put it" — which contradicted INV-45, and the drift was not a cent: rounding each payment's split on its own runs the same way every time on equal instalments (60 × Rs 77,000 on 3,500,000 / 4,620,000 left 20 cents of principal outstanding; 48 × Rs 31,250 on 1,000,000 / 1,500,000 left 16). INV-45 is kept and the mechanism changed instead: each ordinary payment's principal part now brings principal repaid up to the loan's ratio of **everything paid so far**, rounded half-up once on that running total, so the final instalment absorbs at most a cent and the lifetime sums are exact *(corrected in v1.1.31: exact within INV-45's two stated exceptions — a void of an earlier payment, and payments recorded before this rule)*. **A settlement can now carry the remaining-to-pay it was decided on**, and is refused (`LOAN_REMAINING_CHANGED`, naming the server's figure) when that has changed — a paid-in-full close on a stale screen would otherwise waive whatever a voided instalment had put back. One review remedy declined, recorded under F-12.2.

**v1.1.29** — **F-12.2, F-12.3, F-12.4 and INV-36 gain the three loan rules the server enforces and this document did not say** (GAP-238 review, 23 Dec 2026). A **closed loan has nothing left to pay** — F-12.4's subtraction alone would read a settled loan's waived principal and never-incurred interest as still owed. **On a closed loan, only the closing payment can be voided**; any earlier one is refused, naming it, until the closing payment is undone. **A loan payment's own minted records — its interest expense, or the owner's `loan_on_behalf` payout — are voided only through the loan payment**, never from the expense or the payouts list. And **closing a loan its own instalments already paid off** is stated: it closes through F-12.3 at Rs 0, waives nothing, and writes no money record, whatever per-payment rounding left in principal outstanding — the server previously recorded a cent waived, or a cent of interest against a Rs 0 close. Mechanises `use-cases.md` W-69 as written (a loan paid in full is not a lender forgiving anything); no intent changes. One alternative declined, below F-12.3.

**v1.1.28** — **FL §7's Vehicle row gains F-12.1–F-12.4** (GAP-238, 23 Dec 2026). The vehicle-loan flows were mechanised in v1.1.17 but never placed on a screen in the map; `ui-ux-guidelines.md` v1.12 §7.12/M-41 puts them on the vehicle's own overview, which is where UC-106 already says they start (*"open the vehicle, add a loan"*). No flow, invariant or acceptance criterion changes.

**v1.1.27** — **F-1.12 corrected after review, 23 Dec 2026 (GAP-239):** the fee line now says only the driver trip fee pre-fills anything (the driver day fee is read by nothing yet — F-1.6's intent, not the build); both fees can be removed; the trail is readable from the record through **Change history**; registrations compare ignoring case, spaces, hyphens and en/em dashes, and one with no letter or number is refused; a disposed vehicle and an empty request each refuse in their own words; unstorable input is a 400; an archived driver raises no licence warning.

**v1.1.26** — **F-1.12 added, 23 Dec 2026 (GAP-239): correct a driver's, customer's or vehicle's details after creation.** F-8.5 already licensed editing non-money fields with the change in the audit trail; nothing did it. The editable field list is decided here (⚑), with what is deliberately left out and why — chiefly a driver's settlement rhythm, which needs an effective-dated history before it can safely change. An archived record is refused rather than edited. `data-model.md` v1.1.22 attaches the audit trigger to `driver`, `customer` and `vehicle` (migration `0041`). No golden-fixture figure moves — no money table is written.

**v1.1.25** — **GAP-232's third review, 23 Dec 2026: two refusals corrected.** v1.1.24's opening-balance refusal also fired when the opening posting's own `taken` had been voided — nothing drawn, nothing to void, and because a correction reverses the whole batch, every opening figure locked behind it. INV-36's table now says what happens instead: no reversing refund for a posting already voided, and a deposit left open at Rs 0 is `released`, the same end the ordinary reversal gives an emptied opening deposit (chosen over leaving it `held` because that would block the replacement deposit the same correction writes). The refusal that remains names its draws in words. The one-held-per-driver void refusal no longer claims the deposit in the way is the newer one (F-6.7). Mechanics only; no schema change; no golden-fixture figure moves.

**v1.1.24** — **GAP-232's second review, 23 Dec 2026: a finished deposit stays visible, early release is reachable, and two refusals gain words.** ST-3's diagram now draws the path its text already stated — a `reduced` that hands back the last of the deposit ends it `released` — and marks it ⚑: no document defined `reduced`'s end state, the choice was made in code, and the owner should confirm it. F-6.7/F-6.8: once his deposit is finished the driver screen and his own view still show it, labelled as his last deposit and "Nothing held" in words, with its movements, so an emptying movement made by mistake can still be voided — and a finished deposit is never shown as money held. A void that would reopen it while he holds a newer deposit is refused (409 `VOID_BLOCKED`, naming the newer one) instead of failing. F-2.7: Deposits to release lists deposits on hold whose date has not come, in their own group below the due ones, with the same Release action; Home's alert stays due-only. F-2.6: no step shows before the lease is read; the deposit step opens with nothing chosen; Back always leaves the flow (a `closing` lease resumes, GAP-233); and a deposit marked finished with money still in it is said in words, never as "nothing left". F-8.5/INV-36: correcting an opening balance whose deposit has had money drawn out of it is refused, naming those draws. Mechanics only; no schema change; no golden-fixture figure moves. **Declined:** (1) *showing every past deposit on the driver screen* — the least change that keeps the history and the Void reachable is the current deposit, else the most recent finished one; older finished deposits stay in the audit trail. (2) *an early-release entry on Home's alert* — an alert for money not yet due back is noise; early release lives on the list only. (3) *letting a void that reopens an older driver deposit merge into the newer one* — two deposits are two agreements; the manager settles the newer one first.

**v1.1.23** — **A deposit is settled only when nothing is left in it, GAP-232, 23 Dec 2026.** ST-3 gains the rule its arrows never stated: a refund or retain of *part* leaves the rest held, and whichever draw empties the deposit finishes it — `released`, `retained` or `applied` after that draw; a void recomputes by the same rule, and is refused for a `taken`/`topped_up` money has already been drawn out of (GAP-234, F-8.5's table). **Corrected the same day after independent review:** the first pass of this entry left an apply that empties a deposit open, so whether an empty deposit stayed `held` depended on the order of its last two movements, and a driver's Rs 0 `held` deposit blocked his next one through `deposit_one_held_per_driver` — the original declined item (2) is withdrawn and the rule now covers every draw. F-2.6 also gains resumption of an interrupted closure (GAP-233). F-2.6 step 6 stays open after a partial retain; F-2.7's "one operation settles a held deposit" is narrowed to the action that empties it. Until now any retain — 5,000 of 20,000 — marked the whole deposit `retained` and the 15,000 still owed back vanished from the cash position, the distributable-cash figure and the release list, with no action left that could move it: the opposite of INV-4. Mechanics only; `use-cases.md` UC-16 step 6 already says "retain a portion" and §6.13 already says why held money is never income. No schema change — `data-model.md` §10.4's `CHECK` already allows every status used. **Declined:** (1) *retain part and refund the rest in the same operation* — F-2.7's own "records the refund and any amount … retained" reads that way, and the first label on `ReleaseDepositSheet` ("Retain and release the rest") assumed it; rejected because it records cash leaving on a date the manager never said it left — the rest may be handed back days later, applied to a charge that arrives in the meantime (F-8.4), or put on hold at closure — and a refund recorded early understates the cash on hand and hides a liability that is still real. (2) *~~making `applied`-to-zero final too~~* — first declined, then **adopted** on review (see above): the lease-closure apply tests had pinned "stays open" only because nothing had questioned it, not for any flow that needs an empty deposit open. (3) *a backfill migration for deposits already wrongly `retained`* — not written: production is internal testing only and disposable, and the void recompute now repairs any such deposit the moment one of its movements is voided (void the partial retain and record it again — possible today for a driver's deposit only; a customer's waits on GAP-231). `TRACKER.md` GAP-232 carries the read-only query that finds them. No golden-fixture figure moves.

**v1.1.22** — **F-10's messaging mechanics specified for build (P14), 13 Sept 2026: ST-8 redrawn, INV-46 to INV-51 added, F-8.2's re-arm given a mechanism, A-34 to A-42 added.** Carries `use-cases.md` v1.2.20's W-71 (the verification hold), W-72 (no automatic resend of an attempt that may have arrived), W-73 (reversal rounds) and W-74 (each business sends from its own WhatsApp account; F-11.3 connects one). Owner answers on the template wording add UC-110's driver receipt to F-10.3 and drop the odometer-photo request from the rent reminder. **INV-11 is restated as what a unique index can actually promise** — one message *row* — with the delivery-side guarantee moved to INV-46, because a queue that delivers at least once can turn one row into two sends. Confirmations no longer depend on the 15-minute dispatcher (EC-09-004). Schema: `data-model.md` v1.1.21 §11.1. No golden-fixture figure moves.

**v1.1.21** — **F-4.5's weekly-settler criterion is built, GAP-135 closed, 12 Sept 2026.** `driver.settlement_weekday` derives `effective_due_on` for real now (`data-model.md` D-5); `SETTLEMENT_RHYTHM_UNSUPPORTED` retires. **F-9.3's PDF deferral is re-recorded, not lifted**: `tech-stack.md` §7 now records an off-Worker rendering option, so the deferral's original runtime-limits premise no longer settles the question by itself — it now rests on its stronger, always-true reason instead: nothing has asked for a document, and the spreadsheet plus a printed screen already get the numbers out. Also corrects a stale citation this note carried since 17 Aug 2026: `TS §7` ("Platform constraints"), not `TS §8` (the environment-bindings table). Neither closure moves a golden fixture.

**v1.1.20** — **F-3.4 step 2 states one rent treatment per incident (D3 of the backend accuracy review, 30 Aug 2026).** Re-recording `credit_days`/`extend` while one is already live is refused, not silently re-applied — void the prior one first, where a void path exists (`credit_days` does, via `POST /api/adjustment/{id}/void`; `extend` does not yet). `continue` never blocks a later real choice, since it has no lasting effect to double-apply.

**v1.1.19** — **F-8.3 states a write-off can be partial (D2 of the backend accuracy review, 30 Aug 2026, mirroring `use-cases.md` v1.2.16's UC-90).** The amount need not equal the whole outstanding balance; the remainder stays a genuine receivable until collected or written off separately. Schema in `data-model.md` §10.1/§10.3.

**v1.1.18** — **GAP-188 settled: F-8.1's aggregate half gets a mechanism.** "Reports for the open month show the item flagged as belonging elsewhere" (v1.0's own Accept clause) never said how — `vehicleMonthRowSchema` (UC-70) returns per-vehicle **sums**, so a late fact folded into `earnedMinor`/`costsMinor` had nothing to attach a flag to. **Settled: the late fact becomes its own line** — dated and labelled the same way `IncidentScreen`/`DriverActivitySections` already show one inline (INV-10) — listed beside the sums, never blended into their arithmetic without being separately shown. Scoped to UC-70 alone, matching GAP-188's own filing: UC-73 (the year report) sums across many periods by construction and carries no single "this period" for a fact to be late *against*, so it is out of scope here, not silently widened. F-8.1 and F-9.2 updated. Decided 26 Aug 2026.

**v1.1.17** — **vehicle loans mechanised: new Group F-12, new INV-43 to INV-45, and UC-109 added to F-9.2's report catalogue.** Mechanises `use-cases.md` v1.2.15's **W-68 to W-70** / **UC-106 to UC-109**. The three invariants are the ones that fail silently if missed: **principal repayment never writes an expense and a lender's forgiveness writes no money record at all** (INV-43); a payment and its finance cost are **one transaction** (INV-44); and the parts always add back, with per-payment rounding absorbed by the closing payment rather than carried (INV-45). F-12.2 records explicitly that a loan payment **does not inherit W-35's late-fact flag for free** and must set it. §8's traceability updated. Decided 23 Aug 2026.

**v1.1.16** — **F-5.1 corrected: arrangement is a default, not a precondition.** GAP-87 had `bookTrip` refuse any vehicle not currently standing on arrangement B or C — a rule this flow never actually specified. F-5.1 carries no `Pre` line at all, unlike F-2.1/F-1.7, and its own INV-1 clause is dates-scoped ("a car on a monthly rental **for those dates** is refused"), the same date-arbitrated shape already established for the B/C mixed-use case below. Found during manual QA (21 Aug 2026) when the gate refused a charter on an arrangement-A vehicle sitting idle between rentals — a state `resolveBorneByDefault` (`data-model.md`, `api/src/domain/expense.ts`) already treats as ordinary. New Accept bullet states the corrected rule; the real conflict (a vehicle genuinely occupied on the requested dates) stays fully enforced via INV-1's own double-booked check, untouched. Closes GAP-158.
**v1.1.15** — **a platform tier above the business, and one identity able to belong to more than one — mechanised.** New **INV-38 to INV-42**, new **F-0.3/F-0.4** and new **Group F-11**. **F-0.1 noted, F-1.4 amended**: F-0.1 is now the mechanism for every business under an identity's allowance, not only the first; F-1.4 states explicitly that redeeming an invite while already a member elsewhere is unremarkable — a second membership, never a merge, never a block. Mechanises `use-cases.md`'s **W-63 to W-67**/**UC-102 to UC-105**. §7's screen map and §8's traceability updated to match. Decided 17-18 Aug 2026.
**v1.1.14** — **three flows given honest delivery status, none weakened.** **F-6.6** splits: the printed slip is phase 1, the no-login share link phase 2 — it would be the first route in the client outside the login, carrying a full financial position, so it earns W-49's isolation class and its own expiry and revocation tests rather than a corner of a release. "Not optional" stands; print satisfies it, and F-6.8/UC-59 already gives a linked driver the same figures. **F-9.3** splits the same way: CSV ships, PDF defers — no renderer has a home in this runtime (`TS §8`), and the alternatives are a dependency inside the money-write runtime or an outside service that would see every figure. **F-4.5's weekly-settler criterion is recorded as unmet**: nothing derives `effective_due_on` from `driver.settlement_rhythm`, so confirming a day for a non-`'daily'` driver now **refuses** (`SETTLEMENT_RHYTHM_UNSUPPORTED`) rather than writing a due date that reads as overdue — W-56's rule applied to a write. All three criteria stay as written; what changed is that the documents now say which are built. Mirrors `use-cases.md` v1.2.13; see `data-model.md` D-5. Decided 17 Aug 2026.
**v1.1.13** — **F-4.8** added, arrangement B's own closure flow, with a new **INV-37**: ending a daily-lease assignment never refuses on an open driver balance, unlike F-1.11's archive — the debt stays exactly where it was, on the driver's own page. Mechanises `use-cases.md`'s **W-62**/**UC-101**, closing GAP-25 for Wave 5 Track 5A. **F-3.5** corrected the same sitting: the maintenance prompt's own mechanism is now specified — an optional per-vehicle service interval, prompting on the vehicle's own page only once one is set, never a guessed figure. Mechanises `use-cases.md`'s corrected **UC-13**, closing GAP-68 for Wave 5 Track 5B. §8's traceability updated to match. Both decided 15 Aug 2026, ahead of Wave 5's remaining build.
**v1.1.12** — **INV-36** and **F-8.5** extended: the nine remaining void-cascade tables (`adjustment`, `offset_record`, `deposit_movement`, `advance`, `advance_settlement`, `write_off`, `write_off_recovery`, `incident_recovery`, `obligation`) each get their exact mechanics — which cascade, which recompute a status, which refuse and on what, naming the blocking rows. Mechanises `use-cases.md`'s **W-61**, closing GAP-12 for Wave 5 Track 5B — the nine void endpoints are unblocked by this. §8's traceability updated to match. Decided 14 Aug 2026. **v1.1.11** — **F-1.11** corrected: its Steps and Writes now say a reason is required, matching `use-cases.md` v1.2.10's UC-100 correction — migration `0023`'s own `CHECK` on `driver`/`customer` already required it (`voided_at` set with `voided_reason` null or empty is refused), the flow just hadn't said so. **v1.1.10** added **INV-35** and **F-1.11** themselves: archiving a driver or customer is refused while any obligation, deposit or (driver only) advance tied to him is still open, naming every open figure separately and never netting a driver's two balances (INV-3). §8's traceability updated to match. Mechanises `use-cases.md`'s **W-60**/**UC-100**, closing GAP-36's Step 0 — Wave 5 Track 5B's A9b archive endpoints are unblocked by this. Decided 14 Aug 2026
**Date:** 2 January 2027
**Purpose:** the validation spine. Every entity, every screen and every test is checked against this file.

> **What changed in v1.1.** Every flow now cites a real use case — v1.0 had nine marked *(new)* because the behaviour existed only here. All nine open questions are resolved and carry the decision that settled them. Four invariants were added, two flows written, the report catalogue built out, and the phasing corrections in §11.2 became confirmations once v1.2 adopted them. §13 lists it all.

---

## 0. How to use this document

This document exists to be *checked against*, three times:

| Phase | What you check | How |
|---|---|---|
| **Data model** | Can every flow in §6 be executed, and every invariant in §5 enforced, on the schema you drew? | Walk each flow's **Writes** line. If a flow needs a fact the schema cannot hold, or an invariant the schema cannot enforce, the schema is wrong — not the flow |
| **Implementation** | Does the screen do the **Steps**, honour the **Defaults**, and offer the **Alternates**? | One flow ≈ one vertical slice. A flow is done when its **Accept** clauses pass |
| **Testing** | Do the **Accept** clauses pass, and do the §5 invariants hold under the §9 adversarial cases? | §9.1 golden fixtures are the regression suite; §5 invariants are property tests |

**Rule of precedence.** Where this document and the use-case document differ, the use-case document wins on *intent* and this one wins on *mechanics* — except for the items in §11, which are open and where neither document is authoritative yet.

**ID scheme.** `F-n.m` flows · `INV-n` invariants · `ST-x` state machines · `OQ-n` open questions. Every flow cites its source `UC-nn` / `W-nn` so traceability runs both ways (§10).

---

## 1. Conventions that must be settled before any table is created

These are not design decisions — they are the off-by-one bugs, and they belong at the top of the document rather than in a code review six weeks from now.

**Now settled as W-54 and §6.16 of the use-case document.** They were unsourced assertions in v1.0; the tables below are the working form of that decision.

### 1.1 Dates, periods, days

| Rule | Value |
|---|---|
| Business timezone | **Single fixed timezone for the whole business** (`Asia/Colombo`, UTC+05:30). Not per-user, not per-device |
| "Today" | The current **local business date**. The daily card, the sending window and period boundaries all use it. **Read when a screen or an entry is opened, never once for the life of the app** *(v1.1.48)*: it turns over at midnight without a reload, and never between a tap and what the tap does. An entry open across midnight keeps the date it shows and what was chosen in it, and is saved on that date |
| Storage | Timestamps in **UTC**; pure dates (due dates, period ends, lease start/end) as **date-only**, never as a timestamp — a timestamp date silently shifts under timezone conversion |
| A "day" | Midnight-to-midnight local. A charter departing 18:00 consumes the **whole** vehicle-day (INV-1) |
| Period boundaries | **Inclusive start, inclusive end.** `days_in_period = end − start + 1` |
| Worked check | `12 Jan – 11 Feb` = 31 days · `12 Feb – 11 Mar` = 28 · `12 Mar – 11 Apr` = 31 · `12 Apr – 11 May` = 30. These are the §7.3 figures and they must reproduce exactly |
| Adjacency | Period *n* ends the day before period *n+1* starts. Two periods never share a date |
| Back-dating | Every flow accepts a **past** date (U-8). No flow may hard-code "today" as the only option |
| Future-dating | Refused by default for money movements; allowed for schedules (lease start, trip dates, expiry dates) |

### 1.2 Money

| Rule | Value |
|---|---|
| Currency | **Single currency** (LKR). No multi-currency anywhere. If that ever changes it is a new project, not a column |
| Storage | **Integer minor units.** Never a float, never a language-level decimal that round-trips through JSON as a float |
| Display | Grouped thousands, no decimals where the minor unit is always zero |
| Rounding | **Half-up** to the minor unit |
| Splitting | Any split of an amount across parts (pro-rata rent, mileage excess across two periods, profit across owners) uses **largest-remainder**: compute exact shares, floor them, then hand the remaining minor units to the largest fractional parts. **The parts must sum to the whole, always.** This is the rule that keeps §7.3's `152 / 148` from being `152 / 147` |
| Signs | Amounts are stored positive with an explicit direction/type. No "negative payment" to mean a refund |

### 1.3 Distance

Kilometres, whole numbers. Odometer readings are **monotonic per vehicle** — a reading lower than a prior one is a warning, not a block (U-7), with the reason recorded, because clusters get replaced and readings get mistyped.

### 1.4 The two kinds of period (W-40)

The single most load-bearing distinction in the model, and the one v1.0 of this document inherited as ambiguous:

| | **Billing period** | **Accounting period** |
|---|---|---|
| Example | 12 Jan – 11 Feb | 1 Jul – 31 Jul |
| Comes from | The customer's agreement | The calendar |
| Drives | Rent charged, mileage allowance (INV-7, INV-8) | What is reported and closed (F-9.1, INV-10) |
| Ends | Automatically, when the cycle rolls | Only when somebody closes it |
| Reopens | n/a | **Never** |

**A billing period routinely spans two accounting periods.** Any code, column or variable named just `period` is a defect — it will eventually be read as the wrong one, and W-35's entire rule is written in terms of the accounting one.

### 1.5 Vocabulary that is reserved

The use-case document is right to guard this (§6.13, W-27). These words have exactly one meaning each, in the schema and in the UI:

| Word | Means | Never means |
|---|---|---|
| **Deposit** | Security money held from a customer or driver — a liability | Money moved to the bank (that is **banking**, F-7.4) |
| **Advance** | Money handed to a driver for road expenses, to be reconciled | A payment of his fee |
| **Earned** | What the other party owes for that day/period | What arrived |
| **Received** | What actually arrived | What was owed |
| **Waiver** | A discount you chose to give | A **write-off**, which is a loss you were handed (W-28) |
| **Lost day** | A lease-eligible day that did not run | A day the pattern never scheduled, or a day paused for a trip |
| **Borne by** | Who ultimately bears a cost | Who paid the money out (that is the **funding source**) |

> **Borne-by and paid-by are two different fields.** The manager can pay for the driver's fuel out of his own pocket and still record it as borne by the driver. Collapsing them into one column breaks both §6.1 and UC-60 at once.

---

## 2. Actors and the access model

### 2.1 Actors

| Actor | Logs in | Enters data | Sees |
|---|---|---|---|
| **Owner (passive)** | Yes | Rarely / never | His vehicles' monthly and yearly numbers, his share, his balances |
| **Owner-manager** | Yes | Everything | Everything for the vehicles he owns or manages |
| **Manager (non-owner)** | Yes | Everything operational | Operations for vehicles shared with him; **not** the ownership/capital block |
| **Driver** | Optional, **view-only** (W-13) | Never (W-3) | Only his own record — his two balances, his days, his trips, his advances, his deposit, his statement |
| **Customer** | No | Never | Nothing in-app. Receives messages and statements (Group I) |
| **Platform admin** (added v1.1.15) | Yes | Approves/rejects requests, grants/revokes admin | Requester names, emails, business names and counts — **never a balance, a report or an export from inside any business** (INV-38) |
| **The system** | — | Generates dues, day cards, reminders, warnings | — |

### 2.2 The scope unit *(now W-39, UC-08)*

The use-case document scopes almost everything to a vehicle, but three things have no vehicle and therefore no home: **costs belonging to no vehicle** (UC-66), **the cash position** (UC-75), and **partner current accounts** (Group G). They need a parent.

**Therefore: a `Business` exists above vehicles.** Every record belongs to exactly one business; `vehicle_id` is *nullable*, `business_id` never is (INV-24). A vehicle belongs to one business. Ownership shares are recorded per vehicle (UC-02), so a business can hold vehicles with different owner splits — which is exactly User A + User B's situation.

This is the smallest change that makes UC-66 and UC-75 expressible. **Settled as W-39**; one business holds vehicles with different ownership splits, since shares live on the vehicle (UC-02).

### 2.3 Permission model *(now W-49, UC-03)*

Not stated anywhere in v1.1 of the use-case document, and it blocked row-level design:

| Capability | Owner | Owner-manager | Manager | Driver (linked) |
|---|---|---|---|---|
| Daily cards, trips, expenses, collections | ✓ | ✓ | ✓ | — |
| Start/close a lease, close a trip | ✓ | ✓ | ✓ | — |
| Write-off, waiver above threshold | ✓ | ✓ | **✗** | — |
| Reverse a receipt (F-8.2) | ✓ | ✓ | **✗** | — |
| Close a period (F-9.1) | ✓ | ✓ | ✗ | — |
| Ownership shares, capital, payouts | ✓ | ✓ (own vehicles — INV-34) | **✗** | — |
| Messaging config + kill switch | ✓ | ✓ | ✓ (kill switch only) | — |
| Business settings (F-1.13) — waiver limit, hold and warning days *(added v1.1.32)* | ✓ | ✓ | **✗** | — |
| Invite, revoke or change a member's role (F-1.4) | ✓ | ✓ | **✗** | — |
| See another driver's data | ✓ | ✓ | ✓ | **✗ — hard boundary** |
| Any write at all | — | — | — | **✗ (W-3)** |

The driver boundary is the only one that is a security requirement rather than a preference: a linked driver account must be unable to read any record not tied to his own driver record, including via a report, an export or a shared link.

**One row this table has no place for: UC-70 alone, of every report in Group H, scopes a manager to "shared vehicles" (INV-34).** UC-71/72/74/76/78 carry no such qualifier and stay whole-business for him — deliberate (W-59), since a manager runs operations and those are his working set; what he is denied is capital and the two owners-only reports. UC-75 has no vehicle dimension to scope by at all.

### 2.4 The platform tier and cross-business selection *(added v1.1.15, now W-63 to W-67, UC-102 to UC-105)*

Everything in §2.1 to §2.3 answers "what may this identity do inside the one business it is scoped to." This section is the layer above and beside that: how a business comes to exist at all, and how one identity holding membership in more than one picks which is in scope for a given request.

**The platform tier is not a fifth row on the capability table above.** A platform admin has no business selected, ever — the concept does not apply to it, the same way "shared vehicles" does not apply to a driver. Its own capabilities:

| Capability | Platform admin |
|---|---|
| Approve or reject a business-creation request (F-11.1) | ✓ |
| Grant or revoke another platform admin (F-11.2) | ✓ |
| See a business's name, creation date, member count | ✓ |
| See a business's money — any balance, report or export | **✗ — no route reaches one (INV-38)** |
| Read `audit_log` (any business's) | **✗ — it is tenant-scoped and not the platform's** |

**Business selection is a header, never a grant.** An identity holding more than one membership sends `X-Business-Id` on every request; the server treats it strictly as a filter over memberships it already derived from the verified token, never as a claim to trust:

1. Verify the token.
2. Resolve every membership this identity holds, from the database — never from the token.
3. Header present, and it names a membership in that set → use it. Header present, naming anything else → **404, never 403** (§2.3's rule, unchanged: a 403 would confirm the business exists).
4. Header absent, exactly one membership → use it, unremarked — this is every identity that has never needed to select anything, and nothing about its experience changes.
5. Header absent, more than one membership → refused, `BUSINESS_NOT_SELECTED` — the picker (F-0.4), never a guess.

**Two businesses are never compared, combined, or visible to each other, by anyone — including a platform admin, including a linked driver who is also a member elsewhere.** Revoked from one, that business becomes unreachable the next time it is opened — 404, exactly as if it had never existed, the identical boundary §2.3 already draws for a driver reading another driver's record, drawn again one level up.

---

## 3. Entity state machines

Every state below must be *reachable* and *leavable* in the flows of §6. A state with no exit flow is a bug in this document.

### ST-1 Vehicle

```
draft ──► active ──► disposed
             │
             └─► archived        (kept for history, no new allocations)
```

**What `archived` means** *(added v1.1.43, GAP-264 — INV-53)*. **The owner's decision, 29 Dec 2026: block new work, allow late entries.** Its four rules: no new rental, daily lease, trip or daily work on an archived vehicle; a late cost or incident is allowed when dated on or before the day it was archived; a vehicle with a running lease cannot be archived; what is already recorded stays readable, and paying and correcting it keep working. **A line marked ⚑ below is a choice made while building it, where those rules are silent, and awaits the owner's confirmation.**

| On an archived vehicle | |
|---|---|
| A rental, a daily lease, a trip | **Refused**, whatever date it carries. Unarchive first |
| ⚑ A new driver on a daily lease (it starts a new one, F-4.7); a hold; confirming a hold | **Refused**, as new work |
| A cost (fuel included), an incident, a daily-lease day with no card yet | **Allowed when dated on or before the day it was archived**, refused after it. Both are business dates (§1), never a device's or a server's |
| ⚑ A cost recorded against an incident that happened on or before that day | **Allowed whatever its date** — an incident's bills arrive over the following weeks (F-3.4). The incident must be this vehicle's own. An ordinary cost gets no such allowance, and nor does a trip's. **What this lets in, for the owner to weigh:** an incident already closed still counts; so does one entered after the archive but dated before it; and the cost may be of any category, not only a repair |
| ⚑ Correcting a cost already recorded | Allowed, provided the correction does not move it to a date later than both the archive and the original |
| Payments, waivers and write-offs on money already owed; closing or cancelling a trip; ending a daily lease; confirming a card already made; the later steps of an incident already open; voids | **Unchanged.** None of it is new work |
| ⚑ The interest part of a loan payment | **Unchanged**, whatever its date: a payment on a loan that already exists |
| ⚑ Home's paperwork warnings | Not raised (F-10.1) |

**Archiving is refused while the vehicle is out**, and the refusal says what to do first:

| | |
|---|---|
| A rental that is running | Refused. ⚑ One in `closing` counts as running |
| A daily lease with days still to come | Refused. End it first (F-4.8) — ⚑ sooner than agreed, if it has a last day. ⚑ One whose last day is today does not count. **A limit:** one that has not started can end on its first day at the earliest, so the vehicle cannot be archived before then; the refusal says so |
| ⚑ A trip that is booked or in progress, whatever its dates | Refused. Close or cancel it first: its later costs would be refused, so it would close with costs missing and its profit too high |
| ⚑ A hold | Does not stand in the way. It holds no money and expires by itself (ST-5) |
| An open loan | Refused, as before (F-12) |

**Archiving twice changes nothing** — the day stays the first one. **Unarchiving** is always possible, clears the day, and opens the vehicle to new work again. **A vehicle archived before this rule with a trip still open** keeps it: the trip can be closed or cancelled as it is, and a cost of it dated after the archive needs the vehicle unarchived first.

`active` is a *lifecycle* state. **Availability is not stored — it is derived** from the allocation calendar (F-1.5), because a stored "available" flag and a booking table will disagree within a month. Derived day-state per vehicle-day:

```
not_scheduled | on_lease_A | on_daily_lease_B | on_trip_C | lost_day | off_road
```

Exactly one, always (INV-1).

### ST-2 Lease — arrangement A (monthly rental)

```
draft ──► active ──► closing ──► closed
                        │            │
                        │            └─► (may still receive post-closure charges — F-8.4)
                        └─► (early closure, UC-16)
```

`closing` exists because UC-16 is a six-step sequence that is routinely interrupted (the customer leaves before the odometer is read). It is not cosmetic: a lease in `closing` **generates no new dues** (step 1 already ran) but is **not yet settled**.

### ST-3 Deposit (customer or driver)

```
held ──► hold_window ──► released
  │           │
  │           ├─► applied (against an outstanding balance)
  │           ├─► retained (partly or wholly, with reason)
  │           └─► topped_up ──► hold_window   (a voided handover amount entered again — F-2.7)
  ├─► topped_up / reduced ──► held
  └─► reduced to nothing ──► released   ⚑ owner to confirm (GAP-232)
```

⚑ **`reduced` to nothing ends `released`** — a decision made in code (GAP-232's review), not by any document: `reduced` hands part of his money back while the arrangement goes on, so reduced to nothing all of it is back with him, which is what `released` means. If the owner reads it otherwise, this arrow is the one to change.

`hold_window` is W-29's fortnight-or-month after closure. It has an explicit **release date** and its own reminder (F-2.7).

**A deposit leaves `held`/`hold_window` only when nothing is left in it** *(GAP-232, 23 Dec 2026)*. The arrows above are what can happen to the money, not each a step that ends the deposit: a refund or retain of *part* leaves the rest still held — still a liability, still in the cash position (INV-4), still on the release list once on hold, still movable by the next action. Whichever draw empties the deposit finishes it, and names its final status — `released` for a refund (or a `reduced` that hands back the last of it), `retained` for a retain, `applied` for an apply; the order of the last two movements never decides whether an empty deposit stays open. A void recomputes by the same rule from what is left live — balance first, so voiding the draw that emptied it reopens it — and **a void of a `taken` or `topped_up` that money has already been drawn out of is refused**, naming those draws (INV-36's "cascade or refuse"; GAP-234).

### ST-4 Daily-lease day record — arrangement B

```
                    ┌─► ran_paid_full
generated ──► open ─┼─► ran_paid_short   (raises arrears)
                    ├─► ran_unpaid       (raises arrears)
                    └─► did_not_run      (reason; raises nothing — W-4)

paused_for_trip     ← set by the system when a trip covers the day (UC-30, UC-41)
not_scheduled       ← the pattern does not include this day (UC-05)
```

**`paused_for_trip` and `not_scheduled` are system-set and are not pickable reasons.** See §4.2 — this resolves a contradiction in the source document.

### ST-5 Trip — arrangement C (charter and short hire)

```
hold ──► booked ──► in_progress ──► closed
  │         │            │
  └─────────┴────────────┴─► cancelled  (daily cards restored — UC-45)
```

`hold` is an addition. UC-40 creates a trip on enquiry, and creating it immediately suppresses lease income for those days. A `hold` reserves the calendar **without** suppressing the daily cards, so a tentative enquiry cannot quietly erase a week of expected income. It expires or is confirmed. It does not stop a rental being started over its days, so confirming looks for one first, closed ones included (F-5.1, GAP-309, GAP-334). Nor does it let one through: a daily lease's day is still the daily lease's while it is on hold (F-2.1, GAP-396).

**GAP-7, resolved 12 Aug 2026 — "it expires" had no duration or mechanism anywhere.** Two facts, decided together:

- **The expiry date is explicit, not computed at read time.** `hold` gains a business-date column, pre-filled from a business-wide default of **seven days** and editable per hold — the same shape as the deposit's own `hold_window` (F-2.7), not a fresh pattern. A wedding enquiry that needs longer is one field, not a workaround.
- **Release never depends on the cron running.** CLAUDE.md is explicit that no scheduled job is ever a prerequisite for a user action, and a hold that only releases overnight leaves a vehicle blocked on days it is actually free if that job fails. So: booking a trip or a lease first releases any of that vehicle's own expired holds, synchronously, in the same transaction, before it checks for a conflict — the identical relationship D-9 already gives the daily-lease horizon and the cron. The nightly job then only tidies up holds nobody happened to book around, which is an optimisation, not the mechanism.

**`in_progress` is derived, not written.** Nothing transitions a `booked` trip to `in_progress` — no user action, no job, no column. A `booked` trip whose `start_date` has arrived **reads** as `in_progress` wherever the state is shown; `closed` and `cancelled` still take priority once written. Needs no migration and matches the shape already implied by this document's own test-plan note ("`booked` (or `in_progress` if dates have started)").

### ST-6 Incident

```
open ──► repairs_recorded ──► recovery_pending ──► closed
   └────────────────────────────────────────────────┘   (may close with no recovery)
```

An incident may stay open across a lease closure (UC-16 variation) and across a period close (§6.14). It closes only when repairs are final and every expected recovery has either arrived or been abandoned.

### ST-7 Due (rent, daily amount, driver fee, post-closure charge)

```
pending ──► part_paid ──► paid
   │           │            │
   │           │            └─► reversed ──► back to pending / part_paid (F-8.2)
   ├─► waived (in part or full)
   └─► written_off ──► recovered (links back — INV-15)
```

### ST-8 Message

```
queued ──► suppressed            (a condition failed — at enqueue, dispatch or the final check; always with a reason — INV-12, INV-47)
   ├────► superseded             (a payment reversal started a new round of reminders — INV-49)
   ├────► deferred_verification ──► queued     (verification delivered to this exact number — INV-48)
   │                          └──► expired    (the hold could not be released; surfaces like a failure)
   └────► sending ──► sent ──► delivered ──► read      (outcomes only move forward — INV-50)
             │          └────► failed ──► resend | sent_other_channel | handled_manually
             └────► unknown ──► resend | handled_manually          (never resent automatically — INV-46)
```

**Each `sending` is one attempt** (`data-model.md` §11.1) — its own provider id, its own immutable snapshot of number, template, language, text and configuration, and its own outcome. A resend is a person's decision and makes a new attempt under the same message, back through `sending`; the earlier attempt keeps its record and may still be delivered. A late delivery report for an `unknown` attempt moves it forward to what actually happened. *Redrawn v1.1.22: the previous diagram had no state for a send whose outcome is unknown, so a lost reply could only be read as a failure — and a failure invites exactly the retry that duplicates a message.*

### ST-9 Period

```
open ──► closed
```

**One direction only.** A closed period is never reopened (W-35). Late facts post to the currently open period with a back-reference (F-8.1).

---

## 4. Two contradictions, resolved

**Both are now fixed in the use-case document at §1.2** — this section is kept for provenance, because the reasoning is what stops either being reintroduced, and because the acceptance criteria in §6 depend on it.

### 4.1 Charter days must not be a pickable lost-day reason

UC-06 lists `on charter` among the reasons a day was lost. UC-30 says the system *"never shows days when the bus was on a charter — those are paused, not missing"*, and UC-41 says those days are *excused*. §7.1's metrics then count `lost 4` from 31 days while 3 days were on charter — so charter days are counted as **operated**, not lost.

If `on charter` stays in the pickable list, a manager confirming a backlog will select it, and the same day will be both `paused_for_trip` (system) and `lost_day` (manual). The lost-days report — described in UC-06 as *"your only protection"* — is then wrong in the one direction that matters.

**Resolution.** `paused_for_trip` is system-set only. The pickable reasons are: breakdown, driver's day off, driver ill, public holiday, no passengers, other. The month decomposes as:

```
days_in_month = not_scheduled + paused_for_trip + ran + lost
lease_eligible_days = ran + lost              ← the denominator for the lost-days report
```

§7.1 check: `31 = 0 + 3 + 24 + 4` ✓ · lease-eligible 28, ran 24, lost 4, lost value `4 × 5,000 = 20,000` ✓.

⚑ **The sum is for one daily lease.** When the driver changes from a day already recorded as "did not run", and the next driver runs it (F-4.7), that calendar day is one lost day for the first driver and one day that ran for the second. Added across drivers, `ran + lost` is then one more than the days in the month, and the lost value includes a day the vehicle did earn on. Each driver's own line is right. Left so on purpose *(GAP-276; the owner's to overrule)*: the report is about drivers, and dropping the first record would hide a day that driver did not work.

### 4.2 The pattern must not inflate lost days

UC-05 allows a pattern (every day / alternate days / chosen weekdays). §7.1 assumes every day. If a pattern is set, days outside it must be `not_scheduled` — generating **no card**, counting as **neither operated nor lost**. Otherwise an alternate-day arrangement reports ~15 lost days a month and the report becomes noise the manager learns to ignore.

---

## 5. Invariants — the test backbone

Each is a property test, not a unit test. Each cites its source.

| ID | Invariant | Source |
|---|---|---|
| **INV-1** | A vehicle-day has exactly one earning arrangement. Creating an overlap is warned at the moment of conflict and refused if confirmed anyway would double-count income | §6.3, UC-20, UC-40 |
| **INV-2** | `earned` and `received` are stored as separate facts on every day and every due. No code path writes one from the other | §6.8, W-1 |
| **INV-3** | A driver's two balances never move together except via an `Offset` record carrying a date, an amount and an actor | §6.4, W-2, UC-56 |
| **INV-4** | Deposits and advances never appear in income, in any period, in any report | §6.13, W-8, UC-58 |
| **INV-5** | A cost with `borne_by ≠ us` is excluded from profit and appears only below the line | §6.1, UC-34 |
| **INV-6** | A `did_not_run` day raises `earned = 0`. No configuration can make it non-zero | W-4, UC-33 |
| **INV-7** | Rent for a period is the agreed amount regardless of days or kilometres. Mileage only ever **adds** | W-25, §6.12 |
| **INV-8** | `allowance = daily_limit × days_in_period`, recomputed per period, never carried forward | W-24 |
| **INV-9** | For any two adjacent periods, `excess(combined) ≤ excess(p1) + excess(p2)`. A missing boundary reading can never increase the bill | UC-14 |
| **INV-10** | No write ever mutates a closed period. A late fact posts to the open period carrying `belongs_to_period` | W-35, §6.14 |
| **INV-11** | At most one message exists per `(trigger, record_id, stage)`. Enforce with a unique constraint, not with application logic | §6.10 |
| **INV-12** | A queued message re-evaluates its condition at dispatch; failing that check produces `suppressed` **with a logged reason**, never a silent drop | §6.10, UC-87 |
| **INV-13** | The message log is append-only. No update, no delete, at the database level | UC-87 |
| **INV-14** | Waivers and write-offs never share a category, a total or a report line | W-28, UC-90 |
| **INV-15** | Every recovery links to the write-off it reverses and nets against it; it is never income | UC-90, §9.2 |
| **INV-16** | Ownership shares total exactly 100% and are effective-dated. Recomputing an old month never yields a different split | UC-02, §9.2 |
| **INV-17** | A trip cannot reach `closed` while a driver advance against it is unreconciled. A voided advance is not against it *(v1.1.61)* | UC-44 |
| **INV-18** | A deposit cannot be settled until the closure summary of outstandings has been rendered | UC-16 |
| **INV-19** | Every odometer reading stores its source: `photo` / `in_person` / `reported` / `at_return` | W-18, §9.2 |
| **INV-20** | All amounts are integer minor units. No float touches a money value at any layer, including the API | §1.2 |
| **INV-21** | Money records are append-only; a correction writes a new record referencing the original. Nothing is destructively edited | U-5, W-36 |
| **INV-22** | Reversing a receipt restores the due, restores the arrears, restores the party balance, **and re-arms the reminder** | UC-93 |
| **INV-23** | An unattributable banking shortfall attaches to the banking event, never to a guessed receipt | W-37, UC-65 |
| **INV-24** | Every record carries `business_id`. `vehicle_id` is nullable; `business_id` is not | §2.2, UC-66 |
| **INV-25** | A linked driver account can read only records tied to its own driver record | §2.3, W-13 |
| **INV-26** | Any split of an amount sums exactly to the original (largest-remainder) | §1.2, W-54 |
| **INV-27** | `borne_by` and `paid_by` are separate fields on every cost and are never derived from one another | W-48, §6.1 |
| **INV-28** | Every money-bearing record carries an audit trail readable from the record itself, not only from a global log | W-50, UC-97 |
| **INV-29** | A lease ends the day before the next begins; a vehicle-day is never claimed by two leases. Where one lease's last day is the next one's first, that day is the incoming lease's. Refused by the database, for a new lease and for any change that gives a lease more days (F-2.1) | W-46 |
| **INV-30** | Trip income recognises on the trip's closing date, in exactly one accounting period | W-41 |
| **INV-31** | A business always retains at least one active `owner` or `owner_manager`. Revoking or demoting the last one is refused, never merely warned | §2.3, W-49, W-57 |
| **INV-32** | No record is ever hard-deleted at the database level. Every table is voided, never removed — not only the money-bearing ones W-50 already named | W-58 |
| **INV-33** | A cost naming more than one of vehicle, trip and incident must name a mutually consistent set — a trip's own vehicle, an incident's own vehicle — never independently-valid but unrelated ids | §6.1, GAP-59 |
| **INV-34** | An owner-manager's ownership/capital scope is exactly the vehicles his `ownership_share` names as of the write. A manager's UC-70 scope is exactly the vehicles whose `management_fee_agreement` overlapped the *reported* period — never the agreement's status today or at the period's end | §2.3, W-59, UC-02, UC-70 |
| **INV-35** | Archiving a driver or customer is refused while any `obligation` (either direction), `deposit` or — driver only — `advance` tied to him is not fully settled; a deposit counts while it holds money. The refusal names every open figure separately; INV-3 still applies, so a driver's two balances are never netted into one. **Once he is archived, nothing puts money back into his deposit** — a top-up, and a void of a draw, are refused (409 `PARTY_ARCHIVED`) until he is unarchived *(GAP-231 reviews, 23–24 Dec 2026; F-8.5, F-6.7)* | W-60, UC-100 |
| **INV-36** | Voiding a record cascades only into a row the same write minted; a record entered separately, on its own, beneath the one being voided blocks the void and is named in the refusal. Per-table mechanics: F-8.5 | W-61 |
| **INV-37** | Ending a daily-lease assignment never refuses on an open driver balance. Unlike INV-35's archive, nothing about the driver's visibility changes, so there is no report the debt could silently leave | W-62, UC-101 |
| **INV-38** | A platform admin can never read a business's money — no balance, no report, no export, by any route. Enforced structurally (separate middleware, separate query directory, a forbidden-import guard), not by a check that could be forgotten | W-65, §2.4 |
| **INV-39** | A business not in an identity's resolved membership set is unreachable — 404, never 403 — whether the identity has zero, one, or several other memberships. Revoked access is indistinguishable from access that never existed | W-49, W-66, §2.4 |
| **INV-40** | The platform always retains at least one active admin. Revoking or demoting the last one is refused, never merely warned — the identical shape INV-31 already takes for a business's last owner, one level up | W-65, UC-105 |
| **INV-41** | At most one business-creation request is outstanding per identity at a time. A rejected request may be replaced by a new one; a pending one may not | W-64, UC-102 |
| **INV-42** | A business is created exactly two ways: immediately, below the requester's allowance, or by an admin's explicit approval at or above it. No third path exists, and nothing but the allowance check and the admin's decision stands between a request and a business | W-63, W-64, UC-102, UC-103 |
| **INV-43** | Repaying loan principal never writes an expense, never enters profit, and never appears in any report as a cost. Only the finance portion does. A lender forgiving principal writes **no money record at all** — the fact is stored on the loan, and nothing in income or expense moves | W-69, UC-107, UC-108 |
| **INV-44** | A loan payment writes its `loan_payment` row **and** its finance cost — or its `partner_payout` when the liability is a named owner's — in one transaction. A partial write would reduce a balance with no cost recorded, or record a cost against a balance that never moved | W-68, W-69, UC-107 |
| **INV-45** | The principal and finance parts of a payment always add back to the payment and are never negative, and across the loan's whole life the principal parts sum exactly to the amount borrowed and the finance parts to the difference between total repayable and amount borrowed — each payment's parts are the increments of one split of the running total (F-12.2), so no rounding is carried from payment to payment. ⚑ **Two stated exceptions, for the owner to confirm:** **(a)** after an *earlier* payment is voided, the finance recorded on the loan's rows can differ from its finance total by **at most one cent per such void, permanently** — the later payments' finance records were right when posted and are never rewritten (INV-21); the loan still closes at Rs 0 with nothing waived and no money record (e.g. 1,000,000 / 1,500,000: pay 100,000, 100,000, 500,000; void the second; pay 900,000 → finance rows total 499,999). **(b)** a payment recorded *before* this rule (v1.1.30) keeps whatever drift its own split carried — up to about 20 cents on a long equal-instalment loan; the rule reads no stored parts, so it neither worsens nor corrects that drift, and an early settlement no longer absorbs it into the closing finance. No screen could record a loan payment before this branch (GAP-238), so only loans entered through the API by hand can carry it | W-68, UC-107, UC-108 |
| **INV-46** | An attempt that may have reached the provider is never retried automatically. Claiming a message, creating its attempt and writing its first log event commit together; a claim abandoned mid-send becomes `unknown`, never `queued`. A resend is always a person's decision and is logged as one | W-72, UC-87 |
| **INV-47** | Immediately before an attempt is created, every send condition is re-checked against current data: the scheduled time has arrived, the send window is open unless the message is a confirmation, the recipient is still opted in, the business still has a connected WhatsApp account, neither the business nor the person is paused, the party is not archived, the destination is verified for a money message, and the trigger's own condition still holds. A message released from a verification hold passes the same checks; nothing bypasses them | W-71, §6.10, INV-12 |
| **INV-48** | A number is verified only by a successful delivery report for an attempt whose destination equals the party's current number. A report for a number the party no longer has verifies nothing | W-71 |
| **INV-49** | The reminder round a payment reversal starts is determined by the correction itself, so re-running the same correction's re-arm yields the same round, never another. The same transaction stops every unsent reminder of the round it replaces | W-73, UC-93 |
| **INV-50** | An attempt's snapshot — destination number, template and language, rendered text, transport, and the configuration that allowed it — never changes once written. Delivery reports only move an outcome forward, and a duplicate report changes nothing | UC-87, U-9 |
| **INV-51** | A webhook event is applied only inside the business that owns the receiving number. The business is found from the receiving phone-number id against the stored connection, never from anything else in the payload, and a provider id that belongs to another business's attempt is recorded and ignored, not applied. A business with no connected account has no message rows written for it at all | W-74, W-49 |
| **INV-52** *(added v1.1.32)* | A change to a business setting never rewrites a record already written. Each reader writes the setting's effect onto the record at the moment it is made — the deposit's release date, the hold's expiry, the excess's waived amount — and never re-reads the setting for a record that already exists. The paperwork warning window alone is read live, because it is a view of documents, not a record | W-75, UC-08 |
| **INV-53** *(added v1.1.43)* | An archived vehicle takes no new rental, daily lease or trip, and no cost, incident or daily-lease day dated after the business date it was archived. The later bills of an incident that happened by that date are the one exception. A vehicle with a running rental or daily lease, or a trip not yet closed, cannot be archived. Nothing already recorded is affected (ST-1, which marks the parts awaiting the owner) | ST-1, UC-10, UC-05, UC-40, UC-60 |

---

## 6. The flows

**Template.** *Actor · Source · Phase* → **Pre** → **Steps** → **Defaults** → **Writes** → **Alternates** → **Accept**.

**Phase** follows §9.1 of the source document, with three corrections argued in §11.2.

---

### F-0 — Getting started

#### F-0.1 Create the business and the first user
*Actor:* Owner · *Source:* UC-08, W-39, W-54 · *Phase:* 1
**Pre** none.
**Steps** 1. Sign up. 2. Name the business, confirm timezone and currency. 3. Land on an empty home screen with one action: *Add a vehicle*.
**Writes** `Business`, `User`, `UserBusinessRole`, **`BusinessSettings`**, **the first `AccountingPeriod` (open)**.
**Accept**
· A new business has exactly one owner
· Currency and timezone are set once and are not editable from any operational screen
· **The settings row and the first accounting period are created in the same transaction.** Neither is optional and neither defaults itself into existence: settings is a one-row-per-business table keyed on the business, and *every money record requires an open period to post to*. Without both, the first expense the user records fails on a constraint and the app appears broken on day one
· Defaults applied: auto-waive threshold **zero** (W-43), send window 08:00–20:00, paperwork warning 30 days, deposit hold 30 days, trip hold 7 days — the last four changeable afterwards through F-1.13.

**⚑ Noted, v1.1.15 — this is now the mechanism for any business under the requester's allowance, not only the identity's first.** An identity below its allowance (W-64, default five active owner/owner-manager memberships) runs this exact flow again for a second, third, fourth or fifth business — same steps, same writes, same Accept clauses, unremarked. Nothing here changes; what changes is that it is no longer the *only* way a business comes to exist — see F-0.3 for what happens at or above the allowance.

---

#### F-0.3 Request an additional business *(added v1.1.15)*
*Actor:* Owner (any identity, signed in) · *Source:* UC-102, W-63, W-64 · *Phase:* 1
**Pre** none — first business or additional, the form is identical (F-0.1 step 2).
**Steps** 1. Name the business, confirm timezone and currency — same fields as F-0.1. 2. System counts the requester's current active owner/owner-manager memberships. 3. **Below the allowance** → F-0.1 runs exactly as written, unqueued. **At or above it** → a `pending` request is held instead; nothing is created yet.
**Writes** below the allowance: identical to F-0.1, plus an `approved` request row alongside it, for a uniform audit trail. At or above it: a `pending` `BusinessCreationRequest` only.
**Alternates** · A **rejected** request may be replaced by requesting again, with the rejection reason shown on the retry (INV-41) · a **pending** request may not be duplicated — the "get started" screen renders it as *"being reviewed"* rather than offering the form again.
**Accept**
· A request never creates a business by itself — only F-0.1's own transaction does that, whether triggered directly or by an admin's approval (F-11.1)
· The allowance counts *active* owner/owner-manager memberships, never businesses ever created — leaving one frees a slot rather than consuming it permanently (INV-42)
· Invite redemption (F-1.4) is never subject to this — it is not this flow, at any count.

#### F-0.4 Switch between businesses *(added v1.1.15)*
*Actor:* Anyone holding more than one membership, including a linked driver who is a member elsewhere · *Source:* UC-104, W-66 · *Phase:* 1
**Pre** more than one resolved membership (§2.4).
**Steps** 1. Open the switcher. 2. Pick a business. 3. Every screen, report and write from that point belongs to it alone, until switched again.
**Writes** none — a client-side selection only; the server never trusts it as anything but a filter (§2.4 step 5).
**Alternates** · Exactly one membership → the switcher never appears; F-0.1's original single-business experience is unchanged (§2.4 step 4) · access revoked from the currently-selected business mid-session → the next request 404s, `BUSINESS_NOT_SELECTED` is shown, and the picker replaces it, never an error screen.
**Accept**
· Two businesses are never shown side by side, compared, or combined, by anyone (INV-39)
· Switching clears every cached figure from the previous business before the new one renders — a stale balance rendering under the new business's name is the single highest-severity failure this flow exists to prevent
· A linked driver's isolation (INV-25) is unaffected: whichever business is selected, he reads only his own driver record within it, exactly as if the other business did not exist.

#### F-0.2 Go live mid-stream — opening balances
*Actor:* Owner-manager · *Source:* UC-09, W-51 · *Phase:* 1

Every real deployment starts on a Tuesday with a bus already leased, a car already rented, and a driver already 12,000 behind. Without this flow the first month is a lie and the whole ledger inherits it.

**Pre** business exists.
**Steps**
1. Set a **go-live date**. Everything before it is opening balance; everything after is transactional.
2. Per vehicle: current arrangement, current odometer, current lease/daily-lease terms with their **original start date** (so period boundaries land correctly — §7.3's cycle runs the 12th because the lease started the 12th).
3. Per driver: opening arrears, opening amount owed to him, deposit held, advances outstanding.
4. Per customer: opening unpaid dues with their original due dates (so ageing is truthful from day one), deposit held.
5. Opening cash held by each partner.
6. Confirm. The system writes one dated `OpeningBalance` batch.
**Writes** `OpeningBalanceBatch` + one entry per party/vehicle.
**Alternates**
· **Save as a draft and come back.** The batch is draft until committed, so the go-live date can be set, a vehicle or two entered, and the rest finished after a day of real use. This matters more than it looks: a twenty-field form at first launch, before the user has seen the app do anything, is the highest-friction moment in the product. Nothing needs to be complete on day one — only correct by the time the first month closes.
· Correct an opening balance later — allowed until the first period is closed, then it becomes an ordinary adjustment.
**Accept** · Opening entries never appear as income or expense in any P&L · a driver statement (F-6.5) starting before go-live shows one "brought forward" line, not fabricated days · the ageing report dates opening dues from their **real** due dates.

---

### F-1 — Setup

#### F-1.1 Add a vehicle
*Actor:* Owner or manager · *Source:* UC-01, UC-92 · *Phase:* 1
**Steps** 1. Registration, type. 2. Default arrangement (A / B / C). 3. *While the documents are in your hand:* insurance and registration expiry.
**Defaults** arrangement drives which cards the vehicle shows later.
**Writes** `Vehicle`, `VehicleDocument[]`.
**Accept** · A vehicle set to `daily lease` produces daily cards; one set to `lease out` does not · blank expiry dates produce a home-screen prompt, not an error. · putting a vehicle away afterwards, and what it then refuses, is ST-1.

#### F-1.2 Change a vehicle's arrangement
*Actor:* Owner or manager · *Source:* UC-94 · *Phase:* 1
**Pre** no open lease/trip conflicting with the effective date.
**Steps** 1. Pick the new arrangement and an **effective date**. 2. System lists what ends on that date (daily cards stop / lease must be closed first). 3. Confirm.
**Writes** `VehicleArrangement` (effective-dated, never overwritten).
**Accept** · History before the effective date keeps its old arrangement, including its borne-by defaults (§6.7) · a report for a past month uses the arrangement that was in force then, not the current one · **moving off arrangement B frees every future day the closed daily lease had already claimed**, in the same transaction — see F-4.7's own Accept clause, GAP-118, for why this is stated explicitly rather than assumed · **the daily lease ends the day before the move, whether or not a last day was agreed** *(GAP-292)*: a last day on or after the move is brought forward, or the vehicle would be billed under both arrangements · ⚑ **the move is refused, and nothing changed, when a day on or after its date is already recorded for the vehicle** *(GAP-292, 30 Dec 2026; the owner's to overrule)*, run or not run, under any daily lease: one whose driver was changed since, or that has ended, counts too. Choose a later date · it is refused too while a daily lease is agreed to start on or after that date · a daily lease started at the same moment as a move is settled in the database *(GAP-316)*: if the move is first the start is refused (409 `VEHICLE_ARRANGEMENT_MISMATCH`), and if the start is first the move finds the new daily lease and treats it as any other.

#### F-1.3 Record ownership and contributions
*Actor:* Owner · *Source:* UC-02 · *Phase:* 1
**Steps** 1. Add co-owners with percentage shares. 2. Record what each actually paid toward the purchase.
**Writes** `OwnershipShare` (effective-dated — INV-16), `CapitalContribution`.
**Accept** · Shares not totalling 100% are refused · a share change dated today does not alter last year's profit split · the gap between contribution and share persists and never nags.

#### F-1.4 Bring in a partner or a manager
*Actor:* Owner or owner-manager · *Source:* UC-03, W-57 · *Phase:* 1
**Pre** none — the invitee need not have signed in before.
**Steps** 1. Choose the role — **owner** (reports only), **owner-manager** (a second person entering everything), or **manager** (operational, no ownership/capital block). 2. System generates an **invite code**, scoped to that role and this business. 3. Hand it over out of band — the same "however you'd normally reach them" as a driver's own code (F-1.8). 4. Invitee signs in and enters the code: joins the business in that role, creating their account if this is their first time. 5. **If the role is manager:** grant manage rights on the vehicle and, optionally, a monthly fee — the owner/owner-manager roles skip this step, since they are not scoped to a vehicle at all.
**Alternates** · Revoke — access ends, everything they entered stays · a code not yet redeemed can be reissued, which invalidates the old one.
**Accept** · **A second owner-manager is possible, not just a manager** — F-0.1 grants the *creator* the role; this is how anyone after the first person gets in · **a plain `owner` is reachable too, and it is the more common of the two for a real two-partner business** (⚑, corrected 7 Aug 2026 — v1.2.3's own text named only manager/owner-manager and left the passive partner this project is built around with no way in at all, the same shape of bug A0 fixed for the creator) · a revoked manager's records remain attributed to them · the management fee appears in UC-64's "managed" block, not as a vehicle cost of the owner's block · redeeming a code never lets the invitee pick their own role · **⚑ amended v1.1.15 — redeeming a code while already a member of one or more other businesses is unremarked.** It adds a second (or further) membership exactly as F-0.3 would for a request, never merges the businesses, never asks which is "primary," and is never subject to the allowance (W-63) — the inviting owner already vouched for the person, which is precisely why invite redemption sits outside the threshold at all.

#### F-1.5 See a vehicle's calendar
*Actor:* Manager · *Source:* UC-95 · *Phase:* 1
**Steps** Open a vehicle → month view, each day coloured by its derived state (ST-1). Booking any new allocation starts here.
**Accept** · Every day shows exactly one state · a `hold` (ST-5) is visually distinct from a `booked` trip · **an off-road outage (F-1.10) is its own visible state, distinct from a free day** — the calendar's whole promise is answering "is the bus free" honestly, and a vehicle in for repair is not free even though nothing has claimed it · the calendar is the screen that answers "is the bus free on the 12th" without opening the trip form · **tapping a free day opens F-5.1 or F-2.1 with that date filled in, and tapping to mark a vehicle off the road opens F-1.10** — otherwise the calendar answers the question and then makes you go somewhere else to act on it. · **an archived vehicle's calendar is still readable and offers neither F-5.1 nor F-2.1** (INV-53) · **a day the vehicle ran is shown as recorded, under the driver it was recorded for** *(GAP-314)*, whoever has the daily lease since (F-4.7).

#### F-1.6 Add a driver
*Actor:* Manager · *Source:* UC-04 · *Phase:* 1
**Steps** Name, phone, default per-day rate, default per-trip rate, licence expiry, and how he settles: Daily or Weekly, with the agreed weekday when Weekly. Optionally assign as default driver for a vehicle for a date range.
**Accept** · Rates pre-fill trips and daily cards (U-3) · licence expiry joins the paperwork warnings (F-10.1) · Daily is the default and needs no choice (U-2) · Weekly requires the weekday, which F-4.5 derives his day-fee obligations' due date from (GAP-135).

#### F-1.7 Set up the daily lease
*Actor:* Manager · *Source:* UC-05, W-7 · *Phase:* 1
**Steps** 1. Driver. 2. Pattern (every day / alternate / chosen weekdays), with individual days skippable. 3. Amount owed per operating day. 4. Effective date, optional end date.
**Writes** `DailyLeaseArrangement`, `DailyRate` (effective-dated), a **skip exception** per individually-skipped date.
**Accept** · Cards generate from the effective date forward, on pattern days only (§4.2) · borne-by defaults come from W-7 with no per-vehicle configuration · setting an end date stops generation without deleting past cards · refused on an archived vehicle, and no card is generated for one (INV-53).

**When a daily lease is running** *(GAP-293)*. On a given day, when it has started by that day and either has no last day or its last day is that day or later. An agreed last day is not an end: the daily lease has ended only once that day has passed. Every flow uses this one rule. Home asks about the daily leases running today (F-4.1), so not about one that starts tomorrow, and shows the daily lease amount in force today. A day after the last day cannot be skipped, because there is nothing to skip.

**Which daily lease a change is for** *(GAP-323)*. Changing the driver (F-4.7), changing the daily lease amount (F-4.3), skipping a day and ending (F-4.8) each name the daily lease they act on: its driver, whether it is running or when it starts, and its last day or that none is agreed. Only one whose last day has not passed can be changed, and one that ends today cannot be ended sooner. ⚑ When one is running it is that one, and any other can be chosen instead. When none is running and one is agreed, it is that one. When none is running and there are more, the person chooses, and nothing can be saved before that. They are listed first to start first. If a save has made the list out of date, the choice waits until it has been read again. A list only being read again, or that could not be, is used as it is, so an entry can still be made and held without a connection.

**The dates it can take** *(GAP-323)*. On one that has not begun, ⚑ the date offered is the earliest that can be saved: its first day not yet skipped, for a skip; its second day, for a driver; the day after the newest amount agreed starts, for the amount. ⚑ To end it no date is offered: nothing can be saved until the person sets the last day, its first day at the earliest, and that day stays part of it (F-4.8). On one that is running it is today. The app says what the days before the date keep, and refuses, with the reason, a date the daily lease cannot take: outside its own days, already skipped, or on or before the start of the newest amount. Sometimes no date can be saved: one that lasts a single day takes no new driver and cannot end sooner, and an amount agreed from the last day cannot be changed again. The app then says so. A skip dated before the first day is refused by the app alone, because it would skip nothing.

**Undoing a skip gives the day back** *(GAP-281)*. If the skip voided a card, that card stays voided, and the day is unanswered again: it gets a fresh card and can be recorded, once. Only the skip that was undone lets go of its card; a card voided for any other reason gets no other. A skip carried to the next driver (F-4.7) is undone in the same way. The vehicle's screen lists the skipped days of every daily lease whose last day has not passed, so one skipped on a daily lease that has not begun can be undone too *(GAP-323)*. A day skipped on two of them is listed once.

**A skipped day is nobody's to answer** *(GAP-336)*. While the skip stands, the day has no card on Home or under "Earlier days", its amount is in no expected total, and recording it is refused.

**A day the vehicle already ran cannot be skipped** *(GAP-341)*. Not on the daily lease it is recorded on, and not on another: after a driver change dated back the day is still the first driver's, so skipping it on the next one's is refused as a tap on it is (409 `DAY_ALREADY_RECORDED`, F-4.2) and nothing changes. ⚑ A day the first driver did not run still waits for the next one (F-4.7), so it can be skipped.

**GAP-20, resolved 12 Aug 2026 — "individual days skippable" had no mechanism.** UC-08's own promise (§8) and this flow's own step 2 both named it; nothing said where a skip lives. **A skip is an exception the card generator checks before it writes anything, never a state on a generated card.** This is the same principle §4.2 already applies to off-pattern days: `not_scheduled` is not written down, its absence is the record (data-model.md §7). An individually-skipped date behaves identically — it never becomes a `day_record` — so it cannot reach `lease_eligible_days = ran + lost` (§4.1) by any route, exactly as CLAUDE.md's "the lost-day denominator is `ran + lost`" requires. Un-skipping a date voids the exception (W-58) rather than deleting it, the same as every other correction in this document.

#### F-1.8 Link a driver's own account
*Actor:* Manager · *Source:* UC-07, W-13, W-42 · *Phase:* 1 *(moved from 2 in v1.1.3 — §11.2)*
**Pre** none — the driver need not have signed in before, the same shape F-1.4 uses (W-57).
**Steps** 1. On the driver's page, *Link account*. 2. System generates a **linking code**, scoped to this driver record and this business. 3. Hand it over out of band — however you'd normally reach him. 4. Driver enters the code at his own sign-in: linked, creating his account if this is his first time. 5. Driver's view opens read-only.
**Alternates** · Unlink — his access ends, his record and history are untouched · a code not yet redeemed can be reissued, which invalidates the old one (the same alternate F-1.4 offers).
**Accept** · **INV-25 holds** · the driver record works identically whether or not it is ever linked · an unlinked driver loses nothing but sight · redeeming a code never lets the driver pick which driver record it links to — that comes from the code.

> **OQ-2 — resolved as W-42, reconciled with the steps above 7 Aug 2026.** An earlier draft of this flow still described matching by the driver's phone number; that was never the resolution — W-42 rejected phone matching outright, because it lets anyone who knows a number attach himself to a balance. The manager generates a linking code on the driver's page; the driver enters it at his own sign-in. Manager-initiated only, same reasoning as F-1.4's invite code (W-57), which is why the two now share one mechanism rather than two.

#### F-1.9 Keep the mileage packages
*Actor:* Manager · *Source:* UC-18, W-19 · *Phase:* 1
**Steps** Name a package, set kilometres per day and excess rate per km. Selected at F-2.1 step 4.
**Writes** `MileagePackage`; `Lease.mileage_terms` as an **independent copy**.
**Accept** · Editing a package never reprices an existing lease — the terms belong to the rental from the moment it starts, which is also what the customer was told in writing (UC-80) · a rental matching no package is normal, not an exception · deleting a package leaves every lease using it untouched.

#### F-1.10 Mark a vehicle off the road
*Actor:* Manager · *Source:* UC-79 · *Phase:* 1 *(new, GAP-26, resolved 12 Aug 2026)*
UC-79's own utilisation report already named an "off-road" bucket beside earning and idle (§9.2); nothing wrote the fact it reports. **A separate mechanism from an incident's own `off_road_from`/`off_road_to` dates** (data-model.md §9.1), which already cover downtime an incident caused — this flow is for every other reason a vehicle sits still: routine service, being prepared for sale, an owner's own use.
**Steps** From the vehicle's calendar (F-1.5), pick a date range and a reason (service, sale preparation, other). Works regardless of the vehicle's current arrangement — a monthly-rental car between rentals, a bus between charters, and a daily-lease vehicle (where it sits alongside an existing driver assignment, which is the manager's to pause separately if there is one) are all the same write.
**Writes** an outage record, effective-dated like every other occupancy fact in this document, voided rather than deleted when it ends early (INV-32/W-58).
**Accept**
· The range shows on the calendar (F-1.5) as its own state, never as merely "free"
· **Feeds UC-79's off-road bucket only** — it does not re-partition §4.1's `days_in_month` formula and does not touch UC-76's `lease_eligible_days`, both of which stay exhaustively defined by `day_record`'s own states for arrangement B. A vehicle marked off the road *while* it also carries an active daily lease still needs each affected day confirmed through F-4.4 in the ordinary way, picking `breakdown` there if that is the reason — this flow records the vehicle-level fact for reporting and the calendar; it is additive, not a replacement for the driver-facing one
· An incident's own `off_road_from`/`off_road_to` already covers incident-caused downtime and is not duplicated here — UC-79's bucket reads both sources.

#### F-1.11 Archive a driver or customer
*Actor:* Manager · *Source:* UC-100, W-58, W-60 · *Phase:* 1 *(new, GAP-36, resolved 14 Aug 2026)*
A9a proved the `voided_*` mechanism on `expense`; this is the entity-lifecycle half W-58 promised and never mechanised — `driver` and `customer` have carried the same void trio (INV-32) since migration `0023`, with no endpoint that ever sets it.
**Pre** the check below — INV-35 — passes.
**Steps** From the driver's or customer's own page, **Archive**, give a reason, confirm.
**System** checks, live, for anything still open against him:
· any `obligation` row naming him, of **either** `direction`, with `status IN ('pending','part_paid')`
· any `deposit` row naming him with `status IN ('held','hold_window')` — money still on hand, not yet released, applied or retained
· **driver only** — any `advance` row with `status IN ('open','part_settled')`
Voided rows (`voided_at IS NOT NULL`) never count — a voided obligation was already taken off the books by its own correction, and counting it again would refuse an archive over money that no longer exists.
**Writes** `voided_at`/`voided_reason`/`voided_by` on the driver or customer row — archived, not deleted, the same mechanism as every other W-58 table. **The reason is required, not optional** — migration `0023`'s own `CHECK` on both tables refuses `voided_at` set with `voided_reason` null or empty, the identical audit discipline W-50 already requires of a money void, matched at the API boundary rather than left to surface as a raw constraint failure.
**Alternates** · **Refused** — none of the above is empty. The refusal lists each nonzero figure by kind (a due, an advance, a deposit held), never netted into one number (INV-3/INV-35) — a driver owing an unsettled advance while also owed unpaid fees sees both named, not the difference · **Unarchive** — clears `voided_at`; nothing about his history is touched by either direction.
**Accept**
· A party with every obligation, deposit and advance settled, waived, written off or voided archives cleanly
· A party with even one `pending`/`part_paid` obligation, an unreleased deposit, or an unreconciled advance is refused, and the refusal names it
· An archived driver or customer still resolves by id — a voided expense that names him, a closed month's rent that names him, keeps rendering exactly as before (W-58); archiving removes him from pickers and "new record" lists, it does not touch anything already written
· A closed month's totals never move because someone archived a driver or customer afterward — nothing about archiving is a money write against any period
· Archiving is never offered as "Delete" (U-6) — the interface says which one it means.

#### F-1.12 Correct a driver's, customer's or vehicle's details
*Actor:* Manager (any role holding the capability that adds the record — owner, owner-manager, manager) · *Source:* UC-01, UC-04, UC-10, UC-96, U-5, W-50 · *Phase:* 1 *(new, GAP-239, 23 Dec 2026)*
F-8.5 already said "non-money fields may be edited with the change captured in the audit trail (F-8.6)", and U-5 says nothing is a one-shot decision — but there was no way to change a driver, a customer or a vehicle after creating one. A mistyped name, phone number, NIC or registration stayed wrong forever, and a renewed driving licence kept its old expiry on Home's paperwork warnings (F-10.1) with no way to clear it. ⚑ The field list below is this flow's own decision; nothing upstream named one.
**Steps** From the record's own page, **Edit details** → the form opens filled in with what is on file → change what is wrong → save. Only the fields that changed are sent and written.
**Editable**
· **Driver** — name, mobile, licence expiry (set, change or remove), **driver day fee** and **driver trip fee** (each set, change or **remove** — a fee entered on the wrong driver must be removable, not only lowered to Rs 0, because a Rs 0 driver trip fee pre-fills Rs 0 on every trip booked for him and zero and unknown must look different). Neither fee is ever read back by anything already recorded, so changing one never moves a recorded figure. *Corrected after review, 23 Dec 2026:* this line first said both fees "pre-fill what is entered from now on". Only the **driver trip fee** does — booking a trip (F-5.1) pre-fills his fee from it, and the trip keeps its own copy from then on. The **driver day fee** is read by nothing outside its own create and edit today: F-1.6's "rates pre-fill trips and daily cards" is the intent for it, not yet the build, and the edit sheet says so in its own words rather than promising a pre-fill that does not happen.
· **Customer** — name, mobile, address, and the identity fields of its own type: **NIC** for a person; **registration number** and **contact person** for an organisation. A person must keep an NIC or a mobile, an organisation its registration number (DM §5's two `CHECK`s), checked against the record as it will be after the edit, not the request alone.
· **Vehicle** — registration and type.
**Not editable here, and why**
· **A driver's settlement rhythm and weekday** (F-1.6, F-4.5). The column is a plain current value with no history, and a day's due date is derived from the rhythm in force when the day is *confirmed* — so changing it today would silently re-date the dues of any day confirmed late for a business date before the change. F-4.5 already records that gap as acceptable only while the rhythm never changes; making it editable needs an effective-dated rhythm first, which is its own change.
· **A customer's type.** A person does not become an organisation; that is a second customer.
· **A vehicle's arrangement, documents, service interval, purchase cost and lifecycle** — each already has its own flow (F-1.2, UC-92's renew paperwork, F-3.5, F-12.1, archive), and a second door into any of them would bypass that flow's own rules.
· **Linking, messaging consent and the archive trio** — F-1.8, F-10, F-1.11.
**Writes** the one `driver`, `customer` or `vehicle` row, and its `audit_log` entry (who, when, from what to what — F-8.6). A changed mobile number also clears `number_verified_at` — a new number is unverified (A-39). Creating a driver or customer, and unlinking a driver's account, write their own `audit_log` entries naming the actor too — every write to these three tables runs inside a transaction for that reason (DM §12).
**Reading the trail** · **Change history**, from the same record page's actions menu, lists every entry newest first in plain words — "Name changed from “Kamal Slva” to “Kamal Silva”", "Driver day fee changed from Rs 1,500 to Rs 2,000", "Archived — “Left us”" — with who and when. Field names are the form's own labels; money goes through the money formatter; no column name or raw value ever reaches the screen. It is the partner who reads but does not enter who needs this most: an edit takes no reason, so the trail is the only account of it. Offered to the roles that may read the audit trail (F-8.6's `dailyOperations`), archived or not — the trail is most wanted after the fact.
**Alternates** · **Refused — archived.** An archived driver or customer, or an archived vehicle, is not edited: unarchive, change, archive again (F-1.11). The conservative reading of F-1.11's "removes him from pickers and new-record lists" is that his details are frozen with him; the remedy is always available, since nothing can be charged to an archived party (W-60) and re-archiving therefore cannot newly fail · **Refused — duplicate registration.** Another vehicle in the same business already has it; the message says so in those words. Two registrations are the same plate when they differ only in **case, spaces, hyphens or en/em dashes** — `nb-9999`, `NB 9999`, `NB-9999` and `NB–9999` are one vehicle, refused on create (F-1.1) and on edit alike; a vehicle's own registration may change case. **A registration made only of those characters** (`-`, `–`) is no plate and is refused on the field: "A registration needs at least one letter or number". *Decided 23 Dec 2026, after review:* no two real plates differ only in those, so refusing such a pair costs nothing real and admitting one splits one vehicle's ledger in two. Enforced in the application under a per-business lock until a unique index on the normalised value replaces it (DM §4) · **Refused — disposed.** A disposed vehicle has left the business and its details stand as they were; it is refused in those words, never told to "unarchive" · **Refused — nothing named.** A request naming no field — an empty body, or a body that did not arrive as JSON — is the same "Nothing to change" refusal, never a silent success.
**Accept**
· An edit writes exactly the changed fields, and an edit that changes nothing writes nothing — no empty entry in the audit trail
· The audit trail records the actor, the old values and the new ones, readable from the record itself (F-8.6)
· **No money row moves** — every `obligation`, `payment` and allocation, and both of a driver's balances, are identical before and after any edit, including an edit to a default fee
· A linked driver cannot edit any record, his own included (W-3) — and cannot read the trail an edit leaves
· Another business's record is 404, never 403 (CLAUDE.md → Tenancy); a role without the capability is 403
· A rule the edit would break is refused in words a non-technical person can act on — never a raw constraint failure
· After saving, no screen keeps the old name or number — lists, detail pages, pickers, Home's cards and the reports all re-read.
· A value the system cannot store — an amount beyond 15 digits of minor units (DM §1.6's `MAX_MONEY_MINOR`), a NUL character in text, a body that is not valid JSON — is a 400 in words, never a 500; the amount pad stops accepting digits at the same bound
· An archived driver raises no licence warning on Home (F-10.1) — he is not driving, and his details cannot be edited while archived; unarchiving brings the warning back

#### F-1.13 Change the business settings *(added v1.1.32)*
*Actor:* Owner or owner-manager · *Source:* UC-08, UC-03, W-75 (with W-29, W-31, W-43, ST-5) · *Phase:* 1 *(GAP-240)*
**Pre** none — the settings row exists from F-0.1.
**Steps** More → Settings. Change any of the four figures; save once for the screen.

| Figure | Default | Allowed | What reads it |
|---|---|---|---|
| Waiver limit for small extra-mileage charges (W-43) | 0 — waive nothing | whole minor units, 0 to Rs 100,000 | F-2.3: an excess **at or below** it is recorded as waived automatically. F-2.4: a manager may waive up to it himself; above it needs an owner (§2.3) |
| Deposit hold days (W-29) | 30 | whole days, 1 to 365 | F-2.6 step 6 "hold": the release date is the day the deposit is held plus this many days — and the closing message tells the customer that date |
| Paperwork warning days (W-31) | 30 | whole days, 1 to 365 | F-10.1: Home warns this many days before an expiry |
| Trip hold days (ST-5) | 7 | whole days, 1 to 365 | F-5.1 "hold": the hold expires this many days after the booking date |

**System** writes only the figures sent; a request that names none of them is refused as "Nothing to change". The business is the signed-in one — never named in the request (§2.2).
**Writes** `business_settings`, and its entry on the audit trail.
**Alternates** · Refused for a manager and a linked driver (§2.3) · a figure out of range is refused with what is allowed, and nothing is written.
**Accept**
· **INV-52** — a change applies to records made after it and never rewrites one already made: a deposit already in its hold window keeps its release date, a hold keeps its expiry, an assessed excess keeps its waived or charged amount, a waiver already given stays given
· The paperwork window is a view, not a record: a change moves which documents Home warns about at once, and no document row changes
· Raising the waiver limit lets a manager waive more from that moment; lowering it does not reopen a waiver he already gave
· A change in one business never touches another business's settings
· Currency, timezone and the business name are not on this screen and no request can change them (W-54, W-75)
· Each change is on the audit trail (F-8.6): who made it, when, and all the settings before and after. A refused change, or one that leaves every figure as it was, records nothing. A business created before migration `0042` has no entry for its starting figures; its first change carries them as the "before"
· ⚑ **Recorded, but not yet shown in the app.** No screen or endpoint lists a settings change, so "who changed the waiver limit" is answered from the database for now. When one is built it is owners only, like the settings themselves (§2.3)
**Not taken** · a manager reading the screen — the figures are owner decisions and the screen is hidden from him entirely; he meets the waiver limit only as the point where his waiver needs an owner · the messaging settings (send window, pause, second language, verification hold) — they are F-10.2's, built with P14 · per-vehicle or per-lease overrides of any figure — nobody has asked for one, and the trip hold is already editable per hold (ST-5)

---

### F-2 — Arrangement A: car on monthly rent

#### F-2.1 Start a monthly rental
*Actor:* Manager · *Source:* UC-10, W-15/16/19/24/30 · *Phase:* 1
**Pre** vehicle active, arrangement A, free for every day of the rental (F-1.5, INV-1, INV-29). The server refuses an archived vehicle (INV-53).
**Steps**
1. **Customer** — pick existing or create: name, NIC, mobile, address.
2. **Money** — monthly amount, due day-of-month, deposit.
3. **Term** — start date; fixed term or open-ended.
4. **Mileage** — daily km limit + excess rate per km, from a saved package or custom; **odometer at handover** with source (INV-19). *Leaving the limit blank means unlimited and suppresses every mileage prompt thereafter.*
5. **Reminders** — days before due (default 3) and on the day.
6. **Condition photos** — optional paired set (W-30).
7. Confirm.
**Defaults** due day = start day-of-month · rate package = last used · reminder settings = business default.
**Writes** `Customer`, `Lease`, `MileageTerms`, `PaymentSchedule` (generated), `OdometerReading`, `Deposit(held)` **+ `DepositMovement(taken)`**, `ConditionPhotoSet(handover)`.
**System** generates the first billing period and its rent due; marks the car allocated; queues the confirmation message (UC-80) carrying the **daily** limit and rate, plus the condition photos.
**System, monthly thereafter — the step that was invisible.** A billing period on its own owes nobody anything. The scheduled job that rolls each new billing period **also raises its rent due**, and *that* is what appears on the home screen and what F-2.2 taps. Without it the lease exists, the schedule exists, and no money is ever asked for.
**When a month is billed** *(added v1.1.59, GAP-350)*. **No billing period is created while the latest one still covers today, or has not begun.** The next is created on the day after the latest one ends, which is its own first day and the day its rent falls due. Doing it again, by hand or by the job, changes nothing and answers with the period already there. A rental that is several periods behind gets each one it missed, up to the one that covers today and no further. ⚑ A rental that has not started yet has its first period, written with it, and no second until the first is over. ⚑ Nobody can bill a month ahead by hand. ⚑ A month that was billed early before this rule stays as it is: a person corrects it, and nothing more is billed on that rental until that month is over.
*The deposit is two records, not one:* the deposit itself, which tracks the lifecycle, and the movement that records the money arriving. Every later change — a top-up, a part-application after an accident (W-44), a refund — is another movement, and the balance is their sum. There is no stored balance to disagree with the history.
**Alternates** · Repeat customer — everything pre-fills from his last rental · no deposit taken · no photos.
**Accept**
· A 12 Jan start bills the 12th of each month and each period runs 12th→11th (§1.1)
· On 11 Feb that rental has one rent due, whatever is pressed or run; on 12 Feb it gets its second, and only one however often it is asked for. A customer's credit is not spent before that day
· First period's allowance = `daily_limit × days_in_first_period`, never a typed monthly number
· Blank limit ⇒ no odometer prompt anywhere in the lease
· The confirmation message states km **per day**, not per month (UC-80)
· Creating this while the car is on a trip for those dates is refused (INV-1), and so is creating it over a daily lease. The refusal names the trip or the driver, with its dates, and for a daily lease the day in the way and what would free it (below)
· Creating this while the car is rented for any of those dates is refused (INV-29). The refusal names that customer and those dates, and offers to open that rental. **Nothing of the refused rental is recorded**: no rental, no rent due, no deposit

**One rental at a time** *(added v1.1.50, GAP-278)*. A rental has every day from its start to its last day, and with no end date every day from its start on.

- **The handover day.** A rental may start on the last day of the one before it, and that day is then the new one's (W-46). ⚑ Neither rental's charge for that day changes, and the earlier rental keeps the last day it was given.
- **A rental being closed** has its days up to its closing date. **A closed one** keeps the days it had, so a rental entered late cannot be laid over them. A rental closed on the day it started leaves that day free, so one started by mistake can be closed and entered again. That is for another rental only: a trip is refused on it (F-5.1).
- **An open-ended rental** has to be closed before the next one can be entered, even one for a later date. A closing date cannot be in the future (F-2.6), so while the current rental has no end date the next one **cannot be entered in advance**: it is entered on the day the current one is closed, or after. ⚑ Whether a running rental should be able to take an agreed last day is the owner's to decide.
- **A rental that has not started yet** can be in the way too: a wrong year, or a customer who no longer wants it. The refusal says it has not begun and to open it to cancel it (F-2.6).
- **Pressing Start twice.** If the first press was saved and its answer was lost, the second is refused and says the rental is already started, for whom and from when, and that nothing was recorded a second time. The rental that is there may not have today's typing in it, so the message asks for the monthly amount and the deposit to be checked.
- **How far ahead.** Against another rental the rule has no limit. The calendar shows a rental's days for 90 days ahead and moves on by one each night. A trip or daily lease already entered is found at any distance. A trip entered later is refused over the rental's dates at any distance, and after the rental is closed too (F-5.1).
- **A daily lease's days** *(v1.1.74, GAP-396)* are the ones it operates on: between its own dates, in its pattern and not skipped (F-4.2). One that is on hold counts as well, because a hold leaves the day with the daily lease (ST-5), ⚑ unless it is recorded as not run, or is still to come and the driver has been archived. Once the hold is cancelled or released, a day recorded as not run refuses the rental again. A day recorded as run always counts, whichever driver it was recorded for (F-4.7). A late closing date (F-2.6) and an extension (F-3.4) go by the same days.
- **What a refusal over a daily lease says** *(v1.1.75, GAP-396)*. It names the driver, the daily lease's dates and the first day in the way. A day recorded as run is named for the driver it was recorded for, by its own date when that daily lease ends before it (F-4.7). Then it suggests one thing, and only one that the app offers and that lets this rental through once it is done. ⚑ In any doubt it says only what the person can always do, which is to choose other dates; for a close it gives the latest that is accepted:
  - *Skip the day* (F-1.7), or each of the daily lease's days from the first in the way to the last, while its last day has not passed. Every one of them must be a day that can be skipped: none skipped already, recorded, or past the 90 days the calendar holds.
  - *End the daily lease* the day before (F-4.8), ⚑ only when the rental would leave it no later day: ending cannot be undone and takes every later day away. Not for a single day that can be skipped. Not when the first day in the way is its own first day, when its last day is today or has passed, or when it has a day recorded from then on. A late closing date is therefore never answered with it: the days it adds are gone, and the daily lease still has today or later.
  - *Record the day as not run* on Home (F-4.4), when neither of those is open and one day is in the way, on a hold that has not run out. ⚑ Only while Home shows "Didn't run" for it: a day before today has that only while it is the one day of its daily lease waiting, because two or more can only be confirmed together there (F-4.6).
  - *Nothing but other dates* otherwise. So it is whenever anything else would still refuse the rental: a trip, another daily lease, or a day the vehicle ran. An unrecorded card in a month already closed can be neither skipped nor ended, only recorded.
- **What it does not do.** ⚑ A hold does not stop a rental (ST-5); the rental takes the day and confirming the hold is then refused (F-5.1). A daily lease started while the car is rented is not refused; it is given no day of the rental. Rentals that already overlapped before this rule are left as they are, and either can be closed.
- **Days in a month already closed** are looked at and not reserved, so a rental entered late does not write into that month (F-4.2).

#### F-2.2 Collect the month's rent
*Actor:* Manager · *Source:* UC-11 · *Phase:* 1
**Steps** Tap the due → confirm amount and date → record who received the cash.
**Defaults** amount = full due · date = today · received-by = whoever is tapping (U-3).
**Writes** `Receipt`, `DueAllocation`, `HeldCash(+)` for the receiver.
**Alternates**
· **Part payment** — balance stays outstanding and ages
· **Late** — appears on the home screen from the due date
· **Two months together** — one receipt covering both dues, oldest first with a preview (§6.5)
· **Overpayment** — surplus held as customer credit against the next due.
· **Dues on more than one lease or trip** *(added v1.1.47)* — the preview lists every open due the payment will reach, oldest first, whichever screen it was opened from, and says which are settled and which are part paid. It is worked out by the same code that saves it
· **What is owed changes while the payment is open** *(added v1.1.69)* — it is read again when the person comes back to the app. If the preview is no longer right they go back to the amount, kept as it was, and are told. ⚑ If it changes after that, unseen, the payment is still saved, oldest first, and the person is then told where the money went *(v1.1.72: also if they had closed the payment before it was answered, as long as the app is still open on the same business and they have not signed out; if they are filling in something else by then, once they leave it)*
· **Tried again** *(added v1.1.42)* — a second tap, or another try after no answer came, records nothing new and shows the first as saved. If the details were changed in between, it is refused: *"already saved, with different details"*. If the first was cancelled or corrected in between, in whole or in part, it is refused too: *"saved, then changed or cancelled"*, so nobody is told it is saved when it no longer counts. ⚑ One exception, not yet put right: money recovered from a write-off (F-8.3) whose payment was corrected afterwards is still shown as saved; nothing is recorded twice. The same holds for F-3.1, F-3.3, F-6.1 and F-7.4, and *(added v1.1.57)* for a contribution (F-1.3), a waiver or a late fee (F-2.4), settling or releasing a deposit (F-2.6, F-2.7), an advance and its settlement (F-6.3), an offset (F-6.4), a driver's deposit topped up or drawn on (F-6.7), a payout (F-7.2), a correction (F-8.2), a write-off and money recovered from one (F-8.3), a charge after closing (F-8.4), and a vehicle loan and its payments (F-12.1, F-12.2). A loan and its down payment are one entry. ⚑ *(added v1.1.65)* It holds for as long as the sheet stays open, whatever is changed on it between the tries; to record a different entry, close the sheet and open it again. Two exceptions. The closing of a rental (F-2.6) sends its deposit step without what this needs, so a second try there after a lost answer is not recognised (settling the same deposit later, from the customer's screen, is). A late charge whose note alone was changed is shown as saved, because its note is not kept. An entry not named here, such as a cancelled entry or a loan settled early, is not recognised either, and the sheet goes on saying that it may have been saved. ⚑ The first record answers whatever has changed since it was saved: a limit it used up itself, a month since closed, a party since archived. ⚑ *(added v1.1.69)* **A customer's payment tried again unchanged is previewed as it was first sent**, not on what is owed by now, and once it is answered the person is told which dues it settled, by the service's answer: each as it stands then, *(v1.1.72)* with the rest of one waived or written off since named as that and never as settled, and anything held as credit. If the first had not been saved, it is the second that is, on the dues as they are. ⚑ Closing the sheet and entering the payment again is a new entry and is recorded as one.
· **No answer came** *(added v1.1.48)* — the person is told it may have been saved and to check what is recorded before saving it again, and what is on screen is read again once the server can be reached and still knows who is asking; until then nothing on screen is replaced. The same holds when the person leaves the app and comes back *(v1.1.64)*. A part of the screen that then cannot be read again keeps what it showed, and says when that was read. This holds for every entry, not only a payment, and for closing a month. A fault reported by something between the person and the service is no answer. An answer that did come, whether a refusal or the service's own fault, is shown as it was.
· **No connection** *(added v1.1.55)* — an entry saved with no connection waits, and is sent when the connection returns exactly as it stood when Save was tapped, whatever has been typed or opened since. The person can close the sheet, open it again and save another: each is recorded once, with its own details, in the order they were saved. The sheet says an entry is waiting, or that an earlier one was not saved and why. ⚑ The next payment from the same customer cannot be confirmed until the waiting one is answered, because it decides which dues are left. This holds for every entry, not only a payment. An entry waits only while the app is open.
· **Leaving while an entry waits** *(added v1.1.67)* — signing out or changing business discards what is waiting, so the person is asked first: how many entries, which kinds, and that they will not be recorded. Staying keeps them. ⚑ One sent and not answered is named apart, because it may still be saved. That holds when another try of the same entry is waiting: it is one entry, and it is never called unrecorded, here or when its sheet is opened again. Nor is an entry that was saved and tapped twice. If nobody could be asked (the sign-in lapsed, or the app was reloaded or closed), the entries are not sent later. The next time the same person signs in on that device they are told which were not saved, to enter again, and which may have been, to check first. ⚑ One the service refused because the sign-in had lapsed is among them, even if the person saw it refused, unless the sign-in was found good again after the refusal, or they tapped Save again on the same opening: then the last try counts, and one that was saved is never called unrecorded *(v1.1.68)*. Anybody else who signs in is told nothing and sends nothing. An entry waiting is sent only for the person and the business it was saved under, whichever business has been opened since, and its photo goes with it. This holds for every entry, not only a payment.
**System** stops the reminder (UC-81) — INV-12.
**Accept** · Recording payment cancels a queued reminder and logs the cancellation with its reason · a part payment leaves the due `part_paid` and the reminder armed · the receiver's held cash increases (feeds UC-75 and F-7.4). · **the receipt states any credit held** — its credit version is used only when a surplus is held (UC-82) · **the preview and the saved split agree** on a due that is part written off, part waived or part paid, on a surplus held as credit, and across two leases or a lease and a trip *(GAP-263)* · a due just collected cannot be collected again before the dues have been read again *(GAP-290)* · a payment whose answer was lost is never shown as settling the next due, and its second try says which it did settle *(GAP-317)* · somebody else's collection is seen on coming back to the app, before Confirm *(GAP-319)* · two quick taps on the amount's Save send nothing *(GAP-392)* · a payment sent after it was closed says where the money went if the preview did not *(GAP-392)*

#### F-2.3 Read the odometer and charge excess
*Actor:* Manager · *Source:* UC-14, W-12/16/18/24 · *Phase:* 1
**Steps** 1. Enter reading + **source**. 2. System shows km used, allowance, excess at the agreed rate. 3. Charge, waive (F-2.4) or let the auto-waive threshold absorb it.
**Writes** `OdometerReading(source)`, `MileageAssessment(period, provisional|final)`, `Due(excess)` if any.
**Alternates — the one that will actually happen: no boundary reading.**
· Periods either side are assessed **together** against their combined allowance
· The per-period split is shown **estimated**, apportioned by days, using largest-remainder (INV-26)
· When a later reading arrives, prior provisional assessments are **reconciled**, not rewritten (INV-10, INV-21).
**Accept**
· §7.3 reproduces exactly: `3,500` · `nothing` · combined `7,500` split `152 / 148` marked estimated
· **INV-9 as a property test:** for random `d1, d2, A1, A2`, combined excess ≤ separate excess
· Unused km never reduce rent and never carry forward (INV-7, INV-8)
· A rental extended by 12 days (F-3.4/UC-12) gains `12 × daily_limit` with no recalculation
· A final period cut short is allowed only the days actually used. A period that begins after a closed rental's last day is allowed nothing, and a reading entered later is not measured against it *(v1.1.60, GAP-310)*.
· ⚑ **A reading dated after a closed rental's last day** is measured from the last reading to it, against the days of the rental alone. On a rental at 100 km a day and Rs 50 a km from 12 Jan to 11 Feb, 6,100 km driven by a reading on 15 Apr is 3,000 over the 3,100 allowed: Rs 150,000. Before this it was given the 9,000 km of three months and charged nothing. Kilometres driven after the last day cannot be told apart in such a reading, so the closing reading is best entered with the close
· If a reading already covers the rental's last day, a later one is refused, and says the rental has ended and its mileage is settled. ⚑ If the customer did drive on, that is a late charge (F-8.4)

#### F-2.4 Adjust or waive
*Actor:* Manager · *Source:* UC-15, W-17, §6.11 · *Phase:* 1
**Steps** On any due: adjustment ± with a reason (goodwill / rounding / agreed discount / late fee / extra charge), or waive in full or part.
**System** an excess below the auto-waive threshold **never surfaces** — and is still recorded as waived.
**Accept** · A waiver is a recorded adjustment, never a deletion — the month shows the 340 charged and the 340 waived · auto-waived amounts appear in the annual "goodwill given" total (the number this feature exists to produce) · **INV-14**: a waiver never lands in the write-off bucket.

> **OQ-3** — the auto-waive threshold has no default (§8). It must be filled on day one. A blank threshold must mean *zero* (waive nothing), never *unbounded*.

#### F-2.5 Renew at a new rate
*Actor:* Manager · *Source:* UC-17 · *Phase:* 1
**Steps** Same customer, new agreed amount from a date.
**Accept** · Old periods keep their old figure · the period cycle does not shift unless the start day is deliberately changed.

#### F-2.6 Close the lease
*Actor:* Manager · *Source:* UC-16, W-26/29/30 · *Phase:* 1
**The order is the feature.** Implement it as a wizard; do not let steps be skipped forward past step 4.

1. **Stop the clock** — set the closing date. No further dues generate. Lease → `closing`.
2. **Decide the final period** — charge the full period / charge the days used (pro-rated, largest-remainder) / an agreed figure with a note.
3. **Final mileage** — closing odometer, allowance on days actually covered, excess billed or waived.
4. **Closure summary** — unpaid dues from earlier periods, each at what is still owed (less anything settled, waived or written off) so they add up to the total, this period's amount, excess, **and any open incident** (F-3.4) still awaiting a repair bill or recovery.
5. **Return condition set** — the paired return photos, shown side by side with the handover set.
6. **Settle the deposit** — refund in full / apply against what is owed / retain part with a reason / **hold** for the configured window (ST-3). **No action is pre-chosen** — the step opens with none selected, so a tap carried over from "Next" cannot pay anything out *(GAP-232 review)*. **Retaining part leaves the rest held, and this step stays open until the rest is refunded, retained or put on hold** *(GAP-232)* — moving on to close-out with money still held would leave it with no screen that could pay it back. No action is pre-chosen for the rest: the manager picks one again. **An interrupted closure resumes** *(GAP-233)*: a lease already `closing` reopens the wizard at step 4 (the closure summary, INV-18), never at step 1, and a deposit already on hold or settled is shown as it stands rather than offered for settling again — keyed on what is left in it: one marked finished that still has money recorded in it says so in words, never "nothing left". **No step shows until the lease is read** (a failed read is the ordinary failure notice with a retry), and **Back always leaves the flow** — there is no stepping back over a posted step, but leaving is safe because the closure resumes *(GAP-232 review, 23 Dec 2026)*.
7. **Close out** — vehicle available, final statement, closing message (UC-83).

**Writes** `Lease(closed)`, `Due(final period)`, `MileageAssessment(final)`, `ConditionPhotoSet(return)`, `DepositSettlement`, `Statement`.
**Alternates**
· **Extend instead** — schedule continues, each added period brings its own allowance (W-24)
· **He disappears owing money** — close, apply deposit, leave the remainder outstanding **against the customer** (not the lease), mark the vehicle recovered or missing
· **Incident still open** — closure allowed, incident stays open, summary says so.
**Accept**
· **INV-18** — the deposit cannot be settled until step 4 has been rendered. It does not block; it refuses to let you do it blind
· A lease in `closing` generates no dues
· **Rent already raised for a billing period that begins after the closing date is no longer owed** *(v1.1.60, GAP-310)*, whichever of the three choices is made for the final period, and that period is charged as if there were no later ones. Each later due is kept, reduced to nothing by an entry that gives the closing date; ⚑ the entry is dated the day the close is entered, not the closing date. It is an agreed reduction and not a waiver, as for a cancellation below. The close and these entries are saved together or not at all. With no month open the close is refused (`PERIOD_CLOSED`). ⚑ A due entered in a month since closed lowers that month's income, as any later change to a due does
· ⚑ **It takes everything still owed on that due**: a late fee or an extra charge added to it goes with the rent, less any off-road days already credited. An amount already waived stays waived
· ⚑ **Money already paid for a later month is the customer's credit from then on**, an earlier overpayment included, which goes to a new due by itself (F-2.2). The close is not refused. The payment stays as it was entered, so nobody's cash changes and no owner is needed; it only stops counting towards that month. It is never income, and what is left of it pays for whatever the customer is charged next
· ⚑ **It pays what the customer still owes first**, in the same step, oldest due first: a mileage charge, a late fee, a final month agreed above the rent. Otherwise the deposit step would take their deposit for a debt they had already paid. It reaches what credit always reaches (F-2.2): **every due of the same customer, on another rental or a trip too**, and nobody else's. Credit they had before is used with it, but never money recovered on a written-off debt (F-8.3). The close says how much went to what they owed, the closing reading's charge included, and how much is left. ⚑ A close that gives nothing back moves no credit of its own and says nothing about credit; a closing reading's charge raised in it still draws on credit the customer already had, as any new charge does (F-2.2)
· ⚑ **The closing reading is saved with the close or not at all**, so that its charge is among what is paid. A reading that is refused, for being lower than the last one or on a rental with no mileage limit, refuses the close, and nothing is changed. The rental can always be closed without one; the refusal says so where no other reading would do, and a rental with no mileage limit is not asked for one
· ⚑ **The same for the month closed in**: when the days used, or a lower agreed figure, come to less than was already paid, the difference is credit. It cannot be charged less than what was already waived, written off or taken from the deposit on it; the refusal gives that figure
· ⚑ **A deposit used for a later month is held again**, by undoing that use of it. **Not built: when the month it was used in has since closed.** An entry there cannot be undone, and no entry in the open month can say a deposit was put back, so the close is refused (`PERIOD_CLOSED`) and says so
· ⚑ **A loss already recorded on a later month stands**: a write-off, or a payment corrected as a loss you took (F-8.2). Only what is still owed is taken off, and the close says what was left. Such a month keeps counting as income, with a write-off beside it as a cost: rent of 70,000 with 30,000 written off still counts 30,000 earned. **The 30,000 lost is beside it only if the write-off named the vehicle**; the form offers one and does not insist, and without it the vehicle's month shows 30,000 of profit nobody made. A payment taken as a loss has no cost beside it either way. ⚑ **Undoing the write-off (F-8.3) is the way out, and brings no rent back:** the loss goes, and the same amount is taken off the due in the same step, by an entry dated that day
· **Not affected:** what is left of the deposit, a late charge (F-8.4), and ⚑ a mileage charge from a reading taken after the closing date, which is for kilometres really driven and is left for a person to settle (F-2.4)
· **What was taken off stays off**, as for a cancellation below: no entry on such a month can be undone, whatever is owed on it, and none can be added that raises what is owed. ⚑ Rent still standing on one, on a rental closed before this, can be reduced by hand
· The transactions file still lists each such month's rent, at what is left of it, usually 0.00, as it does for a cancelled rental (F-9.3: it is every charge, not a summary). It changes no total
· The answer to the close says how much rent for later months is no longer owed, how much of the customer's credit went to what they owed and how much is left, how much of a deposit is held again, and each loss left standing. The rental's own screen shows a month with nothing left on it as **Not charged**, never as paid, and leaves it out of its billing periods
· A closing date later than the start of the next rental is refused; that day is somebody else's (INV-29)
· **A closing date after the agreed last day is refused when a booked trip has one of the days it adds** *(v1.1.58, GAP-346)*, because those days would be charged as rent and as the trip's fare. ⚑ That is so whatever the final period is charged at, the full period and an agreed figure included, although the added days do not change those two: the rental would still say it had the vehicle on the trip's days. Nothing is recorded. The refusal (`VEHICLE_DOUBLE_BOOKED`) names the trip, its customer and its dates, and gives the latest closing date that would be accepted. ⚑ A daily lease on those days is refused in the same way, with the driver named, and whether or not they are on hold *(v1.1.74, GAP-396; which days, and what the refusal suggests, F-2.1)*. When it was the customer who had the vehicle, a day on hold that nobody has recorded can be recorded as not run (F-4.4), and the later date is then accepted; Home offers that while it is the one day of its daily lease waiting (F-2.1). ⚑ That lasts only while the hold does: once it is cancelled or has expired and been released (ST-5), the same closing date is refused again
· **The closing date itself may be the trip's first day**: it is the handover day and stays the trip's (W-46). Closing on the agreed last day or before it, over a hold with no daily lease beneath it, over a cancelled trip, and closing an open-ended rental are not affected. A rental that overlaps a trip already can still be closed on any date that adds no more of the trip's days
· **The days a late close adds are the rental's on the calendar at once** *(GAP-346)*, except any before the month that is open (F-2.1)

**Cancelling a rental that has not started** ⚑ *(added v1.1.50, GAP-278; the owner's to confirm)*. The steps above need a closing date that has come, so a rental whose first day is still ahead could not be closed, and it kept every later day from anybody else. It has its own action, **Cancel this rental**, on its own screen, for whoever may close a rental. In one step:

- **The amount due** is reduced to nothing by an entry dated today that says the rental was cancelled before it started. The due is kept and shows as cancelled (W-50). An amount already waived on it stays waived. The entry is an agreed reduction and not a waiver: a waiver counts as goodwill given (UC-77), and nobody was let off money that never fell due. With no month open it is refused (`PERIOD_CLOSED`); if nothing is left to take off, because all of it was waived, there is no entry to make and no month is needed. ⚑ If the month the rental was entered in has closed since, that month's income falls, as it does for any later change to a due.
- **The deposit** is still money you hold. It goes to **Deposits to release** on Home, due today, and is given back from there or from the customer's page (F-2.7).
- **The days** are free at once. The rental is closed with no days, so no report, first entry or odometer history counts it, and it leaves the vehicle's history.
- **Refused**, with nothing changed, if any money has been recorded against it. This includes a customer's earlier overpayment, which is put towards a new due by itself (F-2.2). The way through is by hand: correct the payment it came from by that amount (F-8.2), then cancel. If the payment was a mistake, that is all. If the customer really paid it, record it again afterwards: it is then theirs in advance and goes towards what they owe next. ⚑ Whether the app should move the money by itself is the owner's to say; today it does not.
- **Refused** also if part of it was written off (undo that first), if its first day has come (then it is closed), or if it was never started.
- **It stays cancelled.** Nothing puts its days or its due back: the entries on its due cannot be undone and none can be added, it cannot be renewed or extended, and it takes no reading, no new incident and no later charge. Each is refused with the words that the rental was cancelled before it started. An incident already opened against it goes on, with the rent unaffected.

**Declined: letting the closing steps take a future rental** — they ask for a final month, a reading and return photos of a car that never left. **Declined: voiding the due** — once the month it was entered in has closed, a void is refused for good, and the rental could never be cancelled.
· Missing handover photos ⇒ step 5 explains that there is nothing to compare against, and records that the return set was taken anyway
· A held deposit produces a dated release reminder (F-2.7) · the closing message states the held amount and the date the hold ends, and **releasing it sends its own message** — refunded in full, or part kept with the reason (UC-83)

#### F-2.7 Release a held deposit when the window expires
*Actor:* System → manager · *Source:* UC-16 step 6, W-29 · *Phase:* 2
**Steps** On the release date, the deposit appears on the home screen. Release, or apply against a charge that arrived in the meantime (F-8.4). **Early release is allowed** (the owner, 13 Sept 2026): Deposits to release also lists the deposits on hold whose date has not come, in their own group below the due ones ("On hold, not due yet"), with the same Release action *(GAP-232 review, 23 Dec 2026)*. Home's alert stays due-only.
**Accept** · A deposit in `hold_window` is still a liability, still in the cash position, and still not income (INV-4) · releasing it is not an expense (§6.13) · **one operation settles a held deposit** *(review, 13 Sept 2026)* — it accepts only a `hold_window` deposit and, in one transaction, records the refund and any amount applied or retained, sets the deposit's final status, and (once P14 exists) queues the release message (UC-83); a retried settlement is refused · **GAP-230, closed 13 September 2026 (PR #193) — `POST /api/deposit/{id}/release`** · **retaining part is not a settlement** *(GAP-232, 23 Dec 2026)* — the rest stays in `hold_window`, stays on the home screen with its smaller figure, and is released by a further action; the final status is set only by the action that empties the deposit (ST-3). "A retried settlement is refused" holds for the action that empties it; a second partial retain is a continuation, the same as a partial apply. A mistaken one is corrected by voiding it, like any deposit movement (INV-36) · **a customer's deposits are on the customer's screen** *(GAP-231, 23 Dec 2026)* — every deposit the customer has handed over, open ones first then newest, finished ones included, each with its held figure while open, how it stands in words, and every movement (a voided one struck through with its reason) with a Void per live movement it can enter again; a void recomputes the deposit by ST-3's rule and is refused by INV-36's cases exactly as for a driver's. **No Void is offered unless a screen can enter the corrected movement again afterwards, and no open deposit is left with no way out** *(GAP-231 review, 23 Dec 2026)*: an open deposit can be topped up from its card (a voided `taken` is entered again this way, including on a deposit on hold); one with money in it on hold, or `held` on a lease already closed out — a closure refund or retain voided after close-out — is settled from its card, refund or retain, the latter through F-2.6's own deposit step; a `held` deposit on a lease still running or being closed is closure's alone; `applied` and `reduced` get no Void there. **A deposit holding nothing is never on Deposits to release** — there is nothing to release, and every action on it would be refused. A customer may hold one deposit per lease at once — DM §10.4 makes no one-held promise for a customer — so reopening one beside another is never refused for that

#### F-2.8 Customer statement
*Actor:* Manager · *Source:* UC-19 · *Phase:* 2
**Steps** From the customer or the lease: every due, every receipt, adjustments, mileage assessments, deposit movements, closing balance. Printable and shareable.
**Accept** · Mirrors the driver slip (F-6.6) in structure · reconciles to the same figures the customer was messaged.

---

### F-3 — Costs, incidents, paperwork

#### F-3.1 Record an expense
*Actor:* Any partner or manager · *Source:* UC-60, §6.1, §6.7 · *Phase:* 1
**Steps** Amount, vehicle *(optional)*, category, date, photo. **Two owner fields, both defaulted:** *paid by* (whoever is entering) and *borne by* (derived from arrangement + category per §6.7).
**Writes** `Expense(paid_by, borne_by, vehicle_id nullable, business_id)`.
**Accept** · **§6.7 matrix reproduces exactly**, including tolls flipping between B (driver) and C (us) · `borne_by = us` is the only case that touches profit (INV-5) · out-of-pocket spend increases what the business owes that person, with no extra step. · **an archived vehicle can still be chosen, is labelled "Archived", and takes a cost dated on or before the day it was archived** (INV-53); the form says so before saving, and a later date is refused with the reason · trying again after a lost answer returns the cost already saved, even if the vehicle was archived in between · **"the driver" is the one who had the vehicle on the cost's date** *(GAP-314)*: on a day it ran, the driver that day is recorded for; on any other, the driver whose daily lease covers it (F-4.7).

#### F-3.2 Record a cost belonging to no vehicle
*Actor:* Any partner or manager · *Source:* UC-66, W-32 · *Phase:* 1
Same screen as F-3.1 with the vehicle blank.
**Accept** · Appears as a **separate block beneath** per-vehicle totals, never spread across vehicles · consolidated vehicle profit reads as *vehicle* profit; business profit is stated beneath it after overheads · optional allocation across vehicles exists but is **off by default** · **INV-24** — this is the record that proves `vehicle_id` must be nullable.

#### F-3.3 Log a fuel fill
*Actor:* Manager · *Source:* UC-34, W-20 · *Phase:* 1
**Steps** Litres, odometer, amount if known, date (today unless changed), borne-by (defaulted).
**Accept** · Arrangement B with `borne_by = driver`: cost excluded from profit, litres and odometer still recorded, shown below the line as "costs borne by the driver" · arrangement B **never prompts** for a reading (W-20) · arrangement C computes km/l per trip · a report with no litres says **"not available"**, never `0`. · **the fuel sheet lists only vehicles in use**; a late fill on an archived vehicle is entered through F-3.1 (INV-53) · **the sheet shows the date it will save**, today when it was opened, and a past date is accepted *(v1.1.48)*.

#### F-3.4 An accident — the incident container
*Actor:* Manager · *Source:* UC-12, W-9/10/11 · *Phase:* 1
The incident is a **container** that stays open for weeks and gathers everything (§6.6).

1. **Open it** — date, description, photos.
2. **Off-road days and the rent** — enter the dates, then choose *for this incident only*: **rent continues** (default) / **credit the days** pro-rata / **extend the rental** by the lost days. **One treatment per incident (D3, decided 30 Aug 2026)**: once *credit the days* or *extend the rental* has been recorded, re-recording is refused rather than silently applying a second time — void the prior one first (§9.2, `POST /api/adjustment/{id}/void`), where a void path exists. *Extend* has none yet, so a wrong extension needs support's help to correct until one is built. *Rent continues* has no lasting effect, so it never blocks a later real choice.
3. **Repairs** — one cost or several, added as invoices arrive over following weeks, all attached.
4. **Customer contribution** — negotiated *after* the repair cost is known: agreed amount + note; payable in one go, in instalments, or from the deposit. **⚑ Agreeing the amount opens an obligation the customer can pay against** — otherwise "payable in one go, in instalments, or from the deposit" has nothing for a payment to allocate to. An insurer's contribution (step 5) opens none; an insurer is not a payer in `POST /api/payment`, only a source `IncidentRecovery` records against.
5. **Insurance** — optional, always visible (major damage only, at the manager's judgement — **⚑ corrected 11 Aug 2026, GAP-11**: no setting ever backed "hidden unless enabled," so the claim action was always offered; see `use-cases.md` W-11): amount claimed, excess borne, status, amount received. Until it arrives it is **pending recovery, not income**. **An incident has at most one live claim** *(v1.1.73, GAP-393)*. Voiding the insurer's recovery voids the claim submitted with it (INV-36): the claim is no longer shown as the incident's, cannot be settled and is added up nowhere, and another can be submitted in its place. What the insurer pays is recorded by settling the claim, never on the recovery by itself: the reports count it on the claim.
6. **Bottom line** — total repairs, total recovered, still expected, **net cost to you**.

**Writes** `Incident`, `IncidentCost[]`, `IncidentRecovery[]`, `RentTreatment`, `InsuranceClaim?`, `LeaseExtension` when the treatment is *extend*, and an `Obligation` when a recovery's source is the customer (⚑ GAP-10, 9 August 2026 — see below).
*Not a wizard.* The incident is created at step 1 and everything after it is a separate edit, days or weeks apart — a repair invoice in three weeks, an insurance settlement in three months. A six-step form that must be completed in one sitting would be the wrong shape for a record whose entire purpose is to stay open (§6.6).
*Why the extension is its own record:* choosing *extend* moves the lease end date, and a year later "why does this lease run twelve days long" has exactly one answer. Leaving that to be inferred from two timestamps is leaving it unanswered.

**⚑ Corrected 9 August 2026 — GAP-10.** This step previously left `IncidentRecovery.obligation_id` unset for every source, on the reading that this flow's own **Writes** line never named `Obligation`. That reading was faithful to the line as written but left a hole the line itself hadn't noticed: with no obligation, a customer's agreed contribution has nothing for `POST /api/payment` to allocate against, so "payable in one go, in instalments, or from the deposit" was true in the step's prose and false in the product. Migration `0001`'s own comment on the column — `-- customer contributions become receivable` — already recorded the original intent; this correction just makes the flow document agree with it. **Scope stays narrow**: only `source = 'customer'` opens an obligation. An insurer is never a payer in this product's payment system, so `source = 'insurer'` opens none, and nothing about insurance claims (step 5) changes.

**Accept**
· §7.2 reproduces: 95,000 spent, 80,000 recovered, **net 15,000**, spread July/August/September with `60,000 pending recovery` visible in July and August — *verified end-to-end against live Postgres*
· Pending recovery **never** enters profit (INV-4-adjacent — money expected is not money earned)
· **A recovery carries two dates, not one**: the month it was agreed and became expected, and the month the money actually arrived. They are routinely different — the customer's contribution was agreed and paid in August, the insurer's settled in September. With a single date the two collapse into one month and the *pending recovery* line, which is what makes a bad month visibly temporary, cannot be produced at all
· Costs and recoveries land in different months and the incident still answers "what did this crash cost" years later (§9.2)
· Choosing *extend* adds the days to the lease term and the allowance follows automatically (F-2.3)
· Extending into the next rental's days is refused (INV-29); the incident can still be recorded with another treatment
· **Extending over a booked trip is refused too** *(v1.1.58, GAP-320)*, or over a daily lease, on hold or not *(v1.1.74, GAP-396)*, however far ahead. The refusal names what is there and suggests crediting the days instead, and for a daily lease what would free its days, when the app has a way to (F-2.1); nothing is recorded, the off-road dates included. ⚑ The new last day may not be a trip's first day either, although a closing date may (F-2.6): the rental is still running, the vehicle may not be back, and until it is closed its last day is its own against a trip (F-5.1). A hold with no daily lease beneath it, or a cancelled trip, does not stop it. The added days are on the calendar at once
· **Extending is only for a rental still running** *(v1.1.50, GAP-278)*. One closed or being closed is refused: the car is back and its last charge is decided, so more days would give the customer nothing and would take them from the next rental. *Credit the days* is still open to it. A rental cancelled before it started is refused both (F-2.6)
· Claims-per-vehicle-per-year is derivable (useful at renewal)
· **On an archived vehicle**, an incident that happened on or before the day it was archived can still be opened, and one already open runs its course: its repair bills are taken whatever their date (INV-53)
· **A customer's agreed contribution is payable through `POST /api/payment`** — the obligation `recordCustomerContribution` now opens is what the allocation resolves against. §7.2's `60,000`/`80,000`/`95,000`/`15,000` are unchanged: the obligation routes an existing amount to a payment, it does not create or duplicate one.

#### F-3.5 Scheduled maintenance
*Actor:* Manager · *Source:* UC-13 · *Phase:* 1
**Steps** Same screen as F-3.1: amount, vehicle, category, date, odometer *(optional)*, not tied to an incident.
**Writes** `Expense`, `OdometerReading?` when a reading is given — no separate mechanism from any other odometer entry (§6.9).
**Accept** · A reading recorded here is ordinary odometer history, nothing special about it · the prompt below is informational only — it never blocks or pre-fills this form.

**⚑ Decided 15 Aug 2026, closing GAP-68 for Wave 5 Track 5B — the prompt itself had never been specified.** The vehicle carries an optional **service interval, in kilometres**, editable on the vehicle's own page and never required to save the vehicle (U-2). With an interval set, the vehicle's page shows a prompt once the latest odometer reading on file exceeds the last maintenance reading by that interval; recording a new maintenance expense with a reading clears it. **With no interval set, there is no prompt at all** — never a guessed figure, the same reasoning W-56 already applies to a report going quiet instead of lying (§6.9). **Declined: deriving the interval from the gap between the vehicle's last two same-category services.** Predicts nothing until a vehicle has actually been serviced twice through this system — months of the feature staying dark for a business starting at zero rows. **Declined: surfacing the prompt on Home.** Not time-critical the way an unconfirmed day is, and Home's own item list (F-4.1, UI §3.2) is already at documented risk of becoming a wall nobody reads to the bottom of — it stays on the vehicle's own page instead.

---

### F-4 — Arrangement B: the daily lease

#### F-4.1 See what's pending
*Actor:* Manager · *Source:* UC-30, U-1, U-4 · *Phase:* 1
Home screen: today's card (none on a day that is not the daily lease's to record, and nothing expected from it: see below), then earlier unhandled days oldest-first, then everything else outstanding (rent due, driver balances, trips in progress, paperwork expiring, failed messages).
**Accept** · `paused_for_trip` days never appear (§4.1) · `not_scheduled` days never appear (§4.2) · **nothing about successful messaging appears** — only failures (UC-87).

**Today's cards are the days a tap would be accepted on** *(GAP-336, GAP-340)*. One rule decides both, and the expected total adds up the same cards. So there is none for a day outside the pattern (§4.2), a day skipped (F-1.7), a day a trip or a rental has (F-5.1), or a day the vehicle already ran for the driver before (F-4.7). A day only on hold has its card (ST-5). A day already recorded keeps its card, ⚑ even when a trip is booked over it afterwards: the record stands, and a tap gives it back (F-4.2).

#### F-4.2 Confirm the day
*Actor:* Manager · *Source:* UC-31, W-1/W-5, §6.8 · *Phase:* 1

```
Bus — Tue 30 Jul
Expected from [driver]: 5,000

   [ Paid in full ]      ← one tap, 90% of days
   [ Something else ]    ← received less / different rate / note
   [ Didn't run ]        ← pick a reason (F-4.4)
```

**Steps** One tap for the normal case. *Something else* opens **both** figures — earned and received — and any shortfall becomes arrears automatically.
**Writes** `DayRecord(earned, state)`, the day's `Obligation`, and — on the one-tap path — a `Payment` and its `Allocation`.
**Accept**
· **INV-2** — a cheap day (`earned` reduced) and an unpaid day (settled short) are distinguishable in storage and in reports forever
· One tap writes all of it **in a single transaction**. This is four inserts, and it is the most frequent operation in the product (U-1); a partial write here leaves a day that is confirmed but unpaid, which is a debt the driver does not owe
· The card is reachable without navigating (U-1).
· **On an archived vehicle** a day dated on or before the archive can still be confirmed, whether or not its card exists; a later day with no card is refused (INV-53)

**If today's card does not exist, confirming creates it.** The cards are generated by a scheduled job, and a job that fails or runs late would otherwise leave the manager with nothing to tap and no way to record the day — the single most-used screen in the app, dark, for a reason he cannot see or fix.
So the day is derivable rather than dependent: the arrangement, the pattern and the rate in force are all known for any date, and confirming a day with no card generates it first. The scheduled job stops being a prerequisite and becomes an optimisation, which is the only safe relationship to have with something that runs unattended.
*Same rule for the catch-up stack* (U-8): a week of missing cards is generated on demand when the week is opened.

**Which days have a card** *(GAP-276)*. Every day the daily lease operates on, from the first day of the open month to its last: in its pattern (§4.2), between its own dates, not individually skipped (F-1.7), and not taken by a trip or a rental (F-5.1). A rental's days are the ones between its own dates, even where the calendar does not show them: it reserves them when it starts (F-2.1), but not beyond the 90 days ahead and not in a month already closed. A day on **hold** keeps its card (ST-5). A day the vehicle already ran for the driver before (F-4.7) is not asked about twice. A card asks for the daily lease amount in force on its own day, not on the day it was made. That the lease has reserved the day says nothing about whether it has a card. The nightly job, opening Home, opening the close checklist and closing the month each make whatever is missing, so a night the job failed cannot be seen. If making them fails, Home and the checklist still answer with what there is, and the failure is logged. An open card whose day has since become another lease's, a trip's or a rental's is not listed. A day after the open month's end gets its card when that month opens, which the close does itself.

**A single day is refused, and nothing recorded** *(GAP-277)*: when a trip or a rental has the vehicle that day (409 `DAY_HELD_BY_BOOKING`), since the day earns from the booking, its paused card included, and whether or not the day is on hold for somebody as well *(GAP-390)*; a day with nothing but holds is recorded as usual (ST-5); when the vehicle already ran that day under the daily lease before (409 `DAY_ALREADY_RECORDED`, F-4.7); and when the day is after the business's today (409 `DAY_NOT_YET_ELIGIBLE`). Today itself can be recorded. A booking and a confirm arriving together are settled in the database: whichever is first stands, and the other sees it. The same holds for a day skipped, a driver changed, a daily lease ended or a vehicle moved at that moment, whether or not the day has a card: if the change is first the confirm is refused (409 `DAY_RECORD_VOIDED`, GAP-282, GAP-316), and if the confirm is first the day stands as recorded, so an end or a move from before it is refused. A daily lease amount changed at that moment (F-4.3) refuses neither: if the change is first, the day is recorded at the new amount, as "Confirm all" records it (GAP-316).

**A second tap on a day already recorded gives back what was saved** *(GAP-314)* and records nothing, even when the daily lease has since been ended before that day by a driver change (F-4.7).

**Not settled: days of a month already closed that never had a card.** ⚑ None is made. Such a card would have to post to the open month and say which month it belongs to (W-35), and "Confirm all" would then record months of old days as paid in full in one tap, on a guess. The owner decides whether to list them, to make the cards, or to leave them.

#### F-4.3 Adjust the amount, and change it going forward
*Actor:* Manager · *Source:* UC-32, §6.2 · *Phase:* 1
**Steps** Adjust for that day. Optional: **"make this the new daily amount from …"**, on the daily lease F-1.7 says.
**Accept** · Past days keep their figure; future cards use the new one · **the effective date is editable, not hard-coded to today** — during a week's catch-up (U-8) the change usually took effect days ago · **every unrecorded card from that date on takes the new amount** *(GAP-276)*, in a month since closed too, and while the card is paused for a trip: if the trip is cancelled the card comes back, and "Confirm all" and one day by itself must record the same figure · expected-vs-actual variance survives the change (§6.2) · a daily lease with an agreed last day can be changed until that day has passed, from a date no later than it *(GAP-293)*.

**The amount shown is the one in force** *(GAP-315)*. Today's, wherever a daily lease is shown; the last day's, for one that has ended; ⚑ the first day's, for one that has not begun. One agreed from a later date is shown beside it on the vehicle's history, with the date it starts, unless the daily lease ends before that. What a trip would pause (F-5.1) is added up at each day's own amount. A further change has to start after the newest amount agreed does; the refusal gives that date.

#### F-4.4 Didn't run
*Actor:* Manager · *Source:* UC-33, W-4, UC-06 · *Phase:* 1
**Steps** Pick a reason, done.
**Accept** · **INV-6** — `earned = 0`, no configuration can change it · the day counts as a **lost day** against `lease_eligible_days` (§4.1) · `on charter` is **not** in the pickable list (§4.1) · repeated reasons per driver per month are reportable — the "quietly not running on Fridays" detection UC-06 calls the only protection.

#### F-4.5 He settles several days at once
*Actor:* Manager · *Source:* UC-37, UC-35, §6.5 · *Phase:* 1
W-5 says daily handover; UC-31 admits weekly payers. It is now a first-class use case rather than a variation.
**Steps** Enter the amount → preview of which days it settles, **oldest first** → confirm or change allocation.
**Writes** `Receipt`, `DayAllocation[]`, driver arrears movement.
**Accept**
· Preview before save, always (§6.5) — the arrears figure is what he is most likely to dispute, and "which days did that 30,000 cover" must be answerable weeks later
· Surplus becomes credit against his coming days, not an unexplained overpayment
· **A weekly settler is not in arrears on Thursday.** The arrangement records his agreed rhythm and ageing measures from that point (UC-78), or a perfectly reliable driver sits permanently in a late bucket and the report stops being read.

> **Built, 12 Sept 2026 (GAP-135).** `driver.settlement_weekday` (0=Sunday..6=Saturday, required exactly when `settlement_rhythm` is `'weekly'`, `data-model.md` D-5) is the agreed day; the day-fee obligation's `effective_due_on` is the next occurrence of that weekday **on or after** `due_on` — a Friday settler confirmed on a Wednesday is due that Friday, confirmed on the Friday itself is due that same day, not the following one. Scoped to what he owes **us** alone: what we owe **him** (a `driver_fee` obligation, F-5's arrangement-B cost) is our own obligation to pay and stays due the date it was earned, not his settlement day. `SETTLEMENT_RHYTHM_UNSUPPORTED` (17 Aug 2026's interim guard) is retired with it. **Not solved**: a driver who changes rhythm keeps his existing obligations' stored due dates (money is append-only); a day confirmed late uses the rhythm in force at confirm time, not at the business date it names — a plain current-value column has no history to answer "which rhythm applied then" the way `management_fee_agreement`'s own effective-dated shape does. Revisit if that gap is ever felt in practice.

#### F-4.6 Confirm a week in one pass
*Actor:* Manager · *Source:* UC-38, U-8, §4.3 · *Phase:* 1
§4.3 promises "days missed while away appear as a stack; bulk-confirm at the expected amount" and a two-minute weekly catch-up. Per-day confirmation (F-4.2) cannot deliver that — seven cards at one tap each, with a round trip between them, is not two minutes.
**Steps** 1. The stack shows every open day, oldest first, each at its expected amount. 2. **Confirm all** — one action. 3. Any day needing a different answer is adjusted individually first, then excluded from the bulk action.
**Writes** one `Payment` covering the batch (or one per day, if he paid daily), `DayRecord` + `Obligation` per day, allocations oldest-first.
**Accept**
· Days already adjusted are **not** overwritten by the bulk action
· **Any one of the days can be answered by itself, from where "Confirm all" is** *(GAP-398)*, with the three answers a single day has (F-4.2, F-4.4). From the tap it is out of the count, the total and the request; "Confirm all" waits until it is saved. ⚑ The day left last can still be confirmed in that one tap, which then names it by its date
· A single confirmation step shows the list and the total before writing — the same preview discipline as §6.5, for the same reason
· One transaction; a partial failure confirms nothing
· A `did_not_run` day cannot be bulk-confirmed — it needs a reason, and a reason is a decision (W-4)
· **Only the days that were on screen are recorded** *(GAP-262)*. The request names them, as they stood at the tap; the server never adds one, however late the request arrives
· A named day already confirmed, paused for a trip or voided is left as it is and is not in the answer. If another request confirms one while this one runs, it is recorded once, and this answer gives it as the other recorded it
· **The whole batch is refused, and nothing recorded**, if any named day is today or later in the business timezone, falls when no accounting period is open to take it, or has no card. The stack holds only days with cards, so such a request did not come from it; and a missing card can mean the day belongs to a trip (F-5.1), so none is created here. F-4.2's "confirming creates it" is for one day at a time. Opening Home makes the missing cards first (F-4.2, GAP-276), so the stack still covers every day of the open month
· If a trip has taken one of the days since the stack was shown and its card is still open, the batch is refused the same way (409 `DAY_HELD_BY_BOOKING`)

**Declined (GAP-262).** *A "through" date instead of a list* — a day inside the span that was paused for a trip when the person looked, and is waiting again when the request arrives, would be recorded unseen. *Dropping a day that has not ended and recording the rest* — it only happens when the phone's clock is ahead, and then the rest of what it showed is in doubt too. *Creating a card for a named day that has none* — built first and removed on review: a charter day booked before its cards were generated could have been recorded as a paid daily-lease day on top of the trip. *Accepting a request that names no days, for an app not yet updated* — that is the fault itself; it is refused, and works once the app is reloaded. **Not settled here:** the same day sent twice by two different actions. The first to arrive is recorded and the second changes nothing.

#### F-4.7 Change the driver
*Actor:* Manager · *Source:* UC-36 · *Phase:* 1
**Steps** New driver from a date, on the daily lease F-1.7 says; previous assignment ends.
**Accept** · History stays attached to whoever was actually driving · **long downtime** needs no new machinery: assign him to a spare vehicle for a date range (a second arrangement while the first idles), or pay a retainer with no trip attached (F-6.1) · **the previous assignment's own future occupancy is freed in the same transaction the new one is opened, then re-materialised for the new driver** — the same rolling-horizon write D-9 already gives `startDailyLease`, applied to a close-and-reopen rather than a fresh start · **each day keeps the daily lease amount agreed for it** *(GAP-276)*: the new assignment takes over the dated amounts, so a change of driver dated before the last change of amount asks for the old amount until the day it changed · **a day the vehicle ran stays with the driver it was recorded for** *(GAP-276)*: it is not offered for the new driver, and confirming it is refused · **an agreed last day is kept** *(GAP-293)*: the new assignment ends on the same day, and a change dated after it is refused · **a skipped day stays skipped** *(GAP-312)*: see below

⚑ **Skipped days follow the vehicle** *(GAP-312, 30 Dec 2026; the owner's to overrule)*. Every day skipped (F-1.7) from the change date on is skipped for the new assignment too, with its reason, in the same transaction. No card is made for it, neither Home nor "Earlier days" offers it, and the month's checklist does not count it. Skips before the change date, and skips already undone, stay behind. The old assignment keeps its own record of every one. A day skipped only because the first driver was away may be one the second can run: *Undo skip* on the vehicle's screen gives that day back. Until a change agreed ahead takes effect that screen lists such a day once, from the assignment about to end, so undoing a skip there undoes the carried one as well, through however many driver changes, with the same reason and the same person's name *(⚑ GAP-337)*: it is one decision. It never undoes a skip somebody made separately on a later daily lease for the same day, nor changes one already undone. A skip saved on a day the vehicle ran, from before that was refused (F-1.7), is not carried *(GAP-341)*; the change goes ahead. The alternative, leaving skips with the driver, would ask for money on a day that was called off, without a word to anyone; a day wrongly left skipped is listed on the vehicle's screen.

⚑ **Who had the vehicle on a day is asked of the day's record first** *(GAP-314, 30 Dec 2026; the owner's to overrule)*. After a change dated back, the first driver's daily lease ends before a day that is still his. So on a day the vehicle ran, a cost is suggested to the driver the day is recorded for (F-3.1), and the calendar shows that record (F-1.5). A day recorded as "did not run" is different: the change says the next driver had the vehicle from that date, so a cost is suggested to him, and the calendar shows the day under him, waiting to be confirmed until he records it. Only where his daily lease does not operate on the day does the calendar show the first record.

⚑ **A day the driver before did not run can still be recorded for the new one** *(GAP-276, 30 Dec 2026; the owner's to overrule)*. The driver fell ill, "did not run" was recorded, and somebody else then took the vehicle out: that day's money is real, so Home offers the day and it can be recorded, once. The first record stays as it was. The lost-days report then shows that one vehicle-day twice, as a lost day for the first driver, at its daily lease amount, and as a day that ran for the second (§4.1). If the second driver did not run it either, it is a lost day for each. The alternative, one record for each vehicle-day whatever it says, would keep the report to one line a day and leave the second driver's day impossible to record.

⚑ **A change that reaches back into a closed month which still has unrecorded days is refused** *(GAP-276, 30 Dec 2026; the owner's to overrule)*: 409 `PERIOD_CLOSED`, nothing changed, and a later date is asked for. A month can be closed with days nobody recorded (F-9.1). Their cards belong to that month, and moving them to another driver means voiding them there, which a closed month does not allow (W-50). The same holds for ending the daily lease (F-4.8) and for moving the vehicle to another arrangement (F-1.2). Until this was written all three failed with no reason given. Whether such a change should be possible is not decided here.

**GAP-118, resolved 12 Aug 2026 — this Accept clause was previously silent on what happens to days already generated for the previous assignment.** F-2.6/UC-16 frees a closed lease's (arrangement A) future occupancy explicitly; F-5.5/UC-45 frees a cancelled trip's (arrangement C) explicitly; this flow never said the daily-lease (arrangement B) equivalent, and the omission meant a driver change inside the horizon left tomorrow's card carrying **yesterday's driver** — confirming it would have credited the wrong person. **Ending an assignment must free its own future allocation before the replacement opens**, symmetrically with the other two arrangements, and the freed rows are voided (W-58), not deleted, since a future day already generated once is itself worth a record of having been reassigned.

#### F-4.8 End a daily lease
*Actor:* Manager · *Source:* UC-101 · *Phase:* 1 *(new, GAP-25, resolved 15 Aug 2026)*
F-4 has run F-4.1 through F-4.7 with no closure flow at all — arrangement A has F-2.6, arrangement C has its own cancellation (F-5.5), and arrangement B has had nothing symmetrical since this document was first written.

**Distinct from F-4.7.** F-4.7 *replaces* the driver — a new assignment opens the same day the old one closes, so the vehicle never stops earning. F-4.8 is for when nothing replaces it: the vehicle goes idle, moves to a different arrangement (UC-94), or the driver relationship itself has ended.

**Steps** From the vehicle's page, **End**, an end date, confirm. It ends the daily lease F-1.7 says, and names it. When the one running ends today there is nothing left of it to end, so it is for one agreed ahead, which asks for the date *(GAP-323)*.
**Writes** `DailyLease.effective_to` — and, in the same transaction, voids (W-58) every future `VehicleDayAllocation` and open `DayRecord` this assignment had already generated past that date. This is the identical GAP-118 write F-4.7 already makes on its own close-and-reopen; F-4.8 is that same write with nothing reopening behind it. An end date that reaches back into a closed month with unrecorded days is refused, as in F-4.7.
**Accept**
· **INV-37** — ending an assignment never refuses on an open driver balance. Past days, their figures, and whatever the driver still owes or is owed stay exactly where they were, on his own page and in every report that already includes him
· ⚑ **A daily lease agreed with a last day can be ended sooner, until that day has passed** *(added v1.1.43, GAP-264; awaiting the owner's confirmation)* — on the last day itself too, never moved later, and never before a day already recorded as run or not run. One whose last day has passed has ended
· ⚑ **No daily lease is ended before a day already recorded on it, last day agreed or not** *(GAP-292, 30 Dec 2026; the owner's to overrule)*. Until now only one with an agreed last day was refused. The recorded day was left outside its own daily lease, and the vehicle could then be rented out over it and billed twice. Choose that day or a later one
· **A last day is never before the first day.** So a lease that has not started cannot be cancelled outright: the earliest it can end is its first day
· A future card or occupancy day already generated for a date past the end date is voided, never left standing to render a day that will now never happen
· The driver's deposit (F-6.7), if any, is untouched — it belongs to him independent of any one assignment, and is settled on its own terms whenever that comes up separately.

**Why this does not mirror F-1.11's refusal (INV-35).** The two look like the same guard from a distance and are not: archiving a driver or customer *hides* him — he drops out of every picker and every list — so a due left open behind him would silently leave a report. Ending an assignment hides nothing: the driver's own record stays exactly as reachable as before, on exactly the same pages, so there is no report that could go quiet. Refusing here would strand the single most ordinary reason an assignment ends — a driver who leaves still owing money — behind a check protecting against a risk that does not exist for this action (W-62).

---

### F-5 — Arrangement C: trips (bus charter **and** short car hire)

> UC-20 is the highest-leverage decision in the source document: a short car hire *is* a trip. One screen, not two. Every flow below applies to both.

#### F-5.1 Book a trip
*Actor:* Manager · *Source:* UC-20, UC-40, UC-41, W-6 · *Phase:* 1
**Steps** 1. Vehicle, dates, customer, destination, agreed amount. 2. Driver — **the lease driver is pre-selected**, his default trip rate fills in; change either. 3. System warns what those dates cost: the daily lease pauses and its expected income disappears. 4. Confirm → `booked`, or **hold** (ST-5) if the enquiry is tentative.
**Writes** `Trip` (driver and fee are columns on it — W-47 means no junction table), `VehicleDayAllocation` for the whole range, and day records → `paused_for_trip` *where they exist*.

**The trap: a future trip has no day records to pause.** Cards are generated on a rolling horizon, so a charter booked three months out has nothing to mark. Booking therefore does one of two things depending on the date, and both end in the same place:

| Trip dates | What booking does |
|---|---|
| Inside the horizon | **Takes the allocation from the daily lease** and sets the existing day records to `paused_for_trip` |
| Beyond the horizon | Writes only its allocation. Card generation later reaches that date, finds it already taken, and creates no card at all. Confirming that day as a daily-lease day is refused (F-4.2, GAP-277) |

A developer who assumes booking always updates day records will write code that silently does nothing for future trips — and the daily cards will surface weeks later as though the charter had never been booked, quietly re-claiming income that belongs to the trip.

**GAP-119, resolved 12 Aug 2026 — "takes the allocation from the daily lease" was always the specification; the code never did it.** The row above already says a trip inside the horizon takes the daily lease's own allocation — this was not new scope, it was a description the implementation had not caught up to, found because the daily lease's rolling 90-day horizon (D-9) materialises its allocations synchronously, so by the time a charter is booked against a leased vehicle, the days it wants are **already** occupied by rows the lease itself wrote. Booking must therefore **release the daily lease's own allocation for the trip's date range before writing its own** — voided under W-58, never deleted, since "this day moved from the lease to a trip" is exactly the kind of structural cause a later investigation needs to find. Cancelling the trip must restore both halves in the same transaction it always restored day records in: the daily lease's allocation re-materialises, not only its `day_record`, per F-5.5's Accept clause below — leaving it to the nightly cron would repeat the exact defect D-9 was written to close.

**Accept**
· **INV-1** — a car on a monthly rental for those dates is refused, stated before the conflict can be created
· **A vehicle's own arrangement is a default, not a precondition** (GAP-158, corrected 21 Aug 2026) — unlike F-2.1/F-1.7, this flow has no `Pre` on it. A car simply set up for arrangement A but free on the requested dates may take a trip the same as any other; INV-1 alone decides
· A `hold` reserves the calendar but does **not** suppress daily cards. A booked trip does, and a hold on the same day, placed before the trip or after it, does not bring them back *(GAP-390)*. If the trip is cancelled the day goes back to the daily lease, and the hold stays
· **The warning counts the days the trip takes from the daily lease, and each is worth the daily lease amount agreed for that day** *(v1.1.70, GAP-345)*. Those are the days the daily lease operates on that nobody has recorded. One with no card yet counts, because it will now get none, and so does one on hold. A day already recorded, skipped, or outside the daily lease does not; ⚑ a day off the road does, because it is still the daily lease's until somebody says otherwise (F-1.10). If the amount for any of them is not known, the days are given and no amount is, never Rs 0 (W-56). **Not covered:** a day past the 90 the calendar is filled for (DM §4.1) is not counted unless it is on hold, though the daily lease loses it too
· **Confirming a hold is refused when the vehicle is on a rental on any of its days** *(GAP-309)*, however far ahead, with the refusal booking gives (`VEHICLE_DOUBLE_BOOKED`) and the rental's customer named. The hold stays a hold and no fare is due
· **A closed rental counts, for booking a trip and for confirming a hold** *(v1.1.54, GAP-334)*. It has its days up to its last one, so a trip entered late is refused over them, in a month already closed as well. ⚑ Its last day is the handover day and goes to the trip (W-46); its charge for that day does not change. ⚑ A rental closed on the day it started keeps that day against a trip, because nothing is left to hand over; only another rental may start on it (F-2.1). One closed early has nothing after the day it closed on, and one cancelled before it started has no days (F-2.6). Until it is closed, a rental keeps its last day too. Placing a hold over a closed rental's days is still allowed: it bills nothing. A refusal suggests no other date when the next free one it finds is a day of a rental that the calendar does not hold. *(v1.1.58, GAP-348)* This is so on every route: when the refusal comes from a rental's own dates, the day after that rental is suggested only if the whole trip would be accepted from there
· **A refused trip is told what refused it** *(v1.1.63, GAP-342)*: the rental or the booked trip on those days. It never names a hold, which refuses nothing, or a daily lease whose days the trip would have taken. ⚑ Where the calendar gives the next free date, it passes over days on a live hold; a hold that has run out (ST-5) keeps none
· Lease days covered are **excused** for the regular driver — his statement shows them as excused, not as debt (UC-41)
· If someone else drives, the regular driver simply loses those earning days
· The fee is recorded as money owed to the driver whether or not it is paid now
· **Booking a charter against a vehicle already on daily lease succeeds** — it is the core mixed-use case this document is built around, not a conflict. INV-1 refuses two *simultaneous* claims on the same day; it was never meant to refuse a trip taking over a day the lease's own rolling materialisation had already, and separately, claimed.

#### F-5.2 Costs and advances during the trip
*Actor:* Manager · *Source:* UC-42, UC-21 · *Phase:* 1
Fuel (litres + odometer), tolls, permits, crew food, en-route repairs. Money handed to the driver up front is an **advance, not a cost** (§1.5).
**Accept** · An advance never appears as a trip cost · it appears in the cash position as money he holds (UC-75) · borne-by on a trip defaults to **us** for everything including tolls (§6.7 — note the flip from arrangement B).

#### F-5.3 Customer money
*Actor:* Manager · *Source:* UC-43 · *Phase:* 1
Advance at booking, balance at the end, or the whole thing afterwards. Partial payments accumulate as owed by the customer.

#### F-5.4 Close the trip
*Actor:* Manager · *Source:* UC-44, UC-22 · *Phase:* 1
**Steps** Closing odometer → remaining costs → close. Trip shows income, costs by type, profit, distance, km/l, profit per km.
**Accept** · **INV-17** — will not close while a driver advance against it is unreconciled. *This is the one place friction is correct*, because unreconciled advances turn trip profit into fiction · **a voided advance does not count** *(v1.1.61, GAP-353)*: once voided (F-8.5) it holds nothing up, and the one recorded in its place does until it is settled · km/l shows "not available" if litres are missing, never `0`.

#### F-5.5 Cancel a trip
*Actor:* Manager · *Source:* UC-45 · *Phase:* 1
**Accept** · Daily cards for those dates **come back automatically**, up to the daily lease's last day; if the lease has ended since, the cards after it are voided, never reopened *(GAP-264, v1.1.43)* · **each day goes back to the daily lease that covers that day** *(GAP-293)*, past days too: one with an agreed last day, and one that has ended since for its days up to the end. The same holds when a hold runs out (ST-5). **If that daily lease's driver is archived**, that driver can be given no new card. A day whose card already existed goes back to the daily lease with that card, whether it is past, today or later. For a day with no card, one already gone goes back without a card and is reported in the system's log like the days of a closed month; today and later stay free. The cancellation still goes through · **if the vehicle was on daily lease before the trip, its allocation for those dates is re-materialised in the same transaction, not only the day records** (GAP-119) — the lease resumes owning the days, not merely showing them as no longer paused · any advance is refunded or retained as income (a choice, recorded); a voided one asks for no choice and is left as it is *(v1.1.61)* · a cancelled trip's costs already incurred remain as vehicle costs.

> **OQ-4** — a trip spanning a month end (28 Jul – 3 Aug): does its income and profit belong to July, August, or split by days? §6.12 sets a recognition rule for rent and is silent on trips. **Blocks monthly reporting.** Recommendation: recognise on the **closing date**, with the trip's own P&L unaffected — simplest, and matches "the trip shows its own profit".

---

### F-6 — Driver money, both directions

#### F-6.1 Pay the driver
*Actor:* Manager · *Source:* UC-50, W-34 · *Phase:* 1
One tap on the trip's driver fee → paid. **Not everything is a trip:** a retainer during a long repair, a bonus, or goodwill is entered the same way with **no trip attached**, categorised for what it is.
**Accept** · No invented trips — forcing every payment onto a trip corrupts trip profitability, the one report you most want to trust · a no-trip payment is visible as such in the statement.

#### F-6.2 Pay part / pay a lump across trips
*Actor:* Manager · *Source:* UC-51, UC-52, §6.5 · *Phase:* 1

```
Paying 15,000 to [driver]
   Trip #14  12 Jun   8,000   → settled in full
   Trip #17  28 Jun  10,000   → 7,000 paid, 3,000 still pending
                              [Confirm]  [Change allocation]
```

**Accept** · Preview **before** saving, always · manual re-allocation available · overpayment held as credit against his next trip · history answers "which trips did that payment cover" months later.

#### F-6.3 Advance before a trip, settle after
*Actor:* Manager · *Source:* UC-53 · *Phase:* 1
Record the advance → afterwards: what he spent, what he returned, anything agreed to keep as fee. **The advance closes at zero.**
**Accept** · Feeds INV-17 · an unclosed advance is visible on the home screen and in the cash position.

#### F-6.4 Offset what he owes against what you owe him
*Actor:* Manager · *Source:* UC-56, W-2, §6.4 · *Phase:* 1

```
[Driver]
   He owes you        8,000    (6 days of shortfalls, oldest 14 Jul)
   You owe him       12,000    (Trip #21 fee, unpaid)
   ─────────────────────────
   Net: you owe him   4,000            [ Offset... ]
```

**Accept** · **INV-3** — the net is *information*; both balances move only through an explicit `Offset` record with date, amount and note · nothing nets automatically anywhere in the system, including in reports · partial offsets allowed.

#### F-6.5 Driver statement
*Actor:* Manager (or driver, read-only) · *Source:* UC-55, UC-59 · *Phase:* 1
Every day owed and paid, every excused day, every lost day, trips and fees, advances, offsets, deposit, and **both balances** at the bottom.
**Accept** · §7.1's driver ends the month at `he owes 2,000 / you owe 9,000`, with the four lost days and the three excused days both visible and distinguishable.

#### F-6.6 The printed slip
*Actor:* Manager · *Source:* UC-57, W-3 · *Phase:* **1 (print)** · **2 (share link — split out 17 Aug 2026, see below)**
**Not optional.** You chose to be the single source of truth; that works only if the other party can see what you see.
**Accept** · Same figures as F-6.5 · printable · shareable without a login via a **signed link that expires** — it carries someone's financial position, so it is not a guessable URL.

> **The share link is deferred; the slip is not.** ⚑ 17 Aug 2026. "Not optional" above is unchanged and still binding — the driver must be able to see what you see, and **print delivers that**. What is deferred is only the link, and the reason is that it is not the small addition it looks like: **every route in the client sits behind the login, so this would be the first that does not.** That is a security boundary being opened for a page carrying someone's whole financial position, and it needs W-49's linked-driver isolation class, its own expiry test and its own revocation test — a deliberate build, not a corner of a release.
>
> **Nothing is unreachable meanwhile:** a *linked* driver already reads these exact figures himself (F-6.8/UC-59), and an unlinked one is handed paper, which is what this flow describes first. **The acceptance criterion is not withdrawn** — it is unmet, deliberately, and stays here so it is not quietly lost. Tracked as GAP-65/A14.

#### F-6.7 The driver's deposit
*Actor:* Manager · *Source:* UC-58, W-8 · *Phase:* 1
Record it. Later: refund in full, apply against arrears he leaves behind (**deliberate, recorded, never automatic**), or top up — never once he is archived (INV-35: the screen offers no new movement, and the server refuses a top-up). **Once nothing is left in it the deposit stays on his screen** *(GAP-232 review, 23 Dec 2026)* — as his last deposit, "Nothing held" in words with how it ended (named only by a live movement that ended it: a deposit whose own `taken` was voided and whose opening balance was then corrected ends `released` with nothing live, and reads only "Nothing held", never "paid back" — GAP-231 follow-up), and its movements, so an emptying movement made by mistake can still be voided. A finished deposit is never shown as money held, and no new movement can be recorded against it. If he already holds another deposit, voiding a movement that would put this one back to held is refused, naming the one he holds — settle that first. (It may be the older of the two: void A's apply, then try to void B's refund.)
**Accept** · **INV-4** — never income, in any month · appears in the cash position as money held that is not yours · §7.1: the deposit stays untouched while he owes 2,000, because it is not a debt-collection tool unless he leaves.

#### F-6.8 The driver's own view
*Actor:* Driver (linked) · *Source:* UC-59, W-13 · *Phase:* 2
Both balances, days owed and paid, trips, fees, advances, offsets, deposit, excused days. **Read only, no entry anywhere.** The deposit is the same one F-6.7 shows — his current one, else his last, finished one with its history.
**Accept** · **INV-25** · every figure matches F-6.5 exactly — two people looking at one number instead of two memories.

---

### F-7 — Partner money and cash

#### F-7.1 What each vehicle made and my share
*Actor:* Owner · *Source:* UC-62, §4.5 · *Phase:* 1
One screen per vehicle: earned, spent, profit, my share. **60 seconds, no entry, no navigation.**
**Accept**
· Uses the ownership share **in force for that month** (INV-16)
· Below-the-line costs (INV-5) are visible but outside profit
· A vehicle with patchy odometer data shows "not available", never a confident wrong number
· **"Spent" is not one table.** A month's costs are the expenses borne by us **plus** the driver fees and management fees owed for that month, which are obligations rather than expenses. Reading only the expense table under-reports every month containing a charter by exactly the driver's fee — 9,000 of 46,000 in the §7.1 walkthrough, which would make the month read 9,000 more profitable than it was. The query is in `data-model.md` §15 and is verified against that fixture.

#### F-7.2 Payouts and partner settlement
*Actor:* Owner · *Source:* UC-63 · *Phase:* 1
**Accept** · A payout is never a cost of the vehicle · settlement between partners moves the current account, not the P&L.

#### F-7.3 Owned vs managed
*Actor:* Owner-manager · *Source:* UC-64 · *Phase:* 1
Two blocks: profit from vehicles I own; fees from vehicles I only manage.

#### F-7.4 Bank the cash you are holding
*Actor:* Manager or partner · *Source:* UC-65, W-27/W-37 · *Phase:* 1
**Why phase 1 despite looking like an afterthought:** every handover and every rent collection adds to held cash. Without this, the cash position climbs forever and the one report answering "where is our money" is the first one people stop believing.
**Steps** Amount, date, where it went, reference.
**Alternates — the bank counts less than you recorded.** Days later, after a week of handovers is pooled into one bag, **you generally cannot tell which handover was short.** So:
· Record the discrepancy against the **banking event** (INV-23), with the same two choices as F-8.2 about who bears it
· Correct at source **only** when the receipt is genuinely identifiable — one payment banked alone, a cheque that bounced.
**Accept** · Banking is not income, not an expense, not a payout — the same money in a different place · it is **never** called a deposit (§1.5) · attributing a pooled shortfall to a remembered driver is refused by design.

#### F-7.5 Where is our cash
*Actor:* Owner or manager · *Source:* UC-75 · *Phase:* 1
Held by each partner, in each account, plus advances outstanding with drivers.
**Accept** · Deposits held appear as a liability against the cash, so the report distinguishes *cash we have* from *cash that is ours* (§6.13) · **a driver's unpaid arrears are a receivable, not held cash** — UC-75's phrasing "held by each driver" means **advances only**; fares he collected on a daily lease were never yours (W-1) and must never appear here.

---

#### F-7.6 What each partner put in and is owed
*Actor:* Owner · *Source:* UC-67, W-52, W-53 · *Phase:* 1
**Steps** Per partner: put in (contributions + out-of-pocket spend) · taken out (payouts, settlements) · earned (profit share + management fee) · holding (business cash in his pocket).
**Writes** read-only; derived from `CapitalContribution`, `Expense.paid_by`, `Payout`, `OwnershipShare`, `HeldCash`.
**Accept**
· **W-52** — paying in more than your share creates a **claim, not a bigger slice**. A owns half and paid 70% ⇒ owed the extra 20%, profit share stays at half. Silently adjusting the split would rewrite last year's profit every time somebody paid an invoice, which is what INV-16's effective dating exists to prevent
· **W-53** — the management fee reduces the owner's vehicle profit before shares, and nets to zero across the business when the manager is also a partner
· This is the line the passive owner actually reads in his 60 seconds (§4.5 of the use cases).

### F-8 — Corrections, late facts, losses

#### F-8.1 A fact arrives after its period closed
*Actor:* Manager · *Source:* W-35, §6.14 · *Phase:* 1 (rule) / 2 (period close)
**The general rule, applied everywhere:** a late fact posts to the **currently open period**, carrying `belongs_to_period` as a reference. It never silently reopens a settled month.
**Accept** · **INV-10** · the record it belongs to shows it inline, dated correctly · reports for the closed month are unchanged, with one exception *(GAP-251, still to be confirmed by the owner)*: when the entry is the vehicle's first, or is later voided or cancelled (a trip booked in that month and cancelled afterwards, if it was the vehicle's only entry), the closed month starts or stops listing that vehicle at Rs 0. No figure, total or share changes, only whether the vehicle is listed. It follows from the owner's rule of 26 Dec 2026 that a vehicle is in the fleet from its first entry (F-9.2). GAP-259 is a different defect: there a closed month's money changes; **a report for the open month lists the item as its own line, dated and labelled with the period it actually belongs to** (GAP-188, F-9.2/UC-70) — never folded into an aggregate total without being shown separately.

#### F-8.2 A payment that turned out not to have arrived
*Actor:* Owner / owner-manager · *Source:* UC-93, W-36/W-37 · *Phase:* 1
**Steps** Open the receipt → correct the amount (partial is the normal case: a 50,000 handover counting out at 48,000 needs **2,000** undone, not 50,000) → choose where the difference lands:

| Choice | When it fits |
|---|---|
| **Back to his arrears** | The count was wrong and he still owes it |
| **Absorbed as a cash-handling loss** | A bad note, or you cannot fairly push a weeks-old discrepancy onto him |

**Accept**
· **INV-22 — all of it undoes:** due returns to unpaid/part-paid, arrears reappear, the party balance returns, **and the reminder re-arms**. The stateful rule running in reverse — the direction nobody remembers to build, so it gets its own test — the reminders come back as a new round tied to this correction, and every unsent reminder of the old round stops in the same write (INV-49, W-73)
· **A correction consumes the payment's unallocated credit first** *(review, 13 Sept 2026)* — only the part of the difference larger than that credit reopens settled dues (`back_to_arrears`) or is absorbed (`absorbed_loss`); the credit part is simply less credit. *Example:* 45,000 owed, 50,000 paid, 5,000 credit, corrected to 49,000 → **0 owed, 4,000 credit**. Every correction message states the credit that remains, even when it is `0`. **GAP-229, closed 13 September 2026 (PR #192) — `correctPayment` now reads this credit before unwinding anything and produces exactly that**
· **INV-21** — the original receipt is not edited away; a correction record references it (§9.2)
· There is **no silent default** to "his arrears" — defaulting there quietly turns every counting error into the driver's debt, which is how you lose a good driver over 2,000
· **The one thing it cannot undo:** if a receipt message already went out (UC-82 to a customer, UC-110 to a driver), the log is append-only (INV-13) and the message stands. The correction records **which** receipt message it contradicts — `payment_correction.receipt_message_id`, the payment's receipt whose latest attempt was sent, delivered, read or unknown — and a correction message goes out straight away (W-73) — to a driver, with both his balances (W-2). An `absorbed_loss` correction re-arms nothing, since nothing is owed again, but still sends the receipt correction if a receipt went out

#### F-8.3 Write off what you will not collect
*Actor:* Owner / owner-manager · *Source:* UC-90, W-28 · *Phase:* **1** (moved from 2 in v1.1.6, mirroring `use-cases.md` v1.2.5)
**Steps** Amount, party, reason, date. **The amount need not be the whole outstanding balance** (D2, decided 30 Aug 2026) — a partial write-off is a real business act, and the remainder stays a genuine receivable, chased normally, until it is either collected or written off in an entry of its own.
**Accept** · **INV-14** — never pooled with waivers, never in the same report line · clears the balance from the home screen and receivables **once settled, waived and written-off together reach the full amount** · records the loss against the vehicle it arose from · party history stays intact, and a written-off customer returning next year **arrives with that visible at F-2.1 step 1** · **INV-15** — later payment is a **recovery** linked to the write-off, netting against it, never fresh income. ⚑ **Nor is it the customer's credit** *(corrected v1.1.60, GAP-310)*: it pays for the loss already taken, so it goes to no due, on a close, a new month's rent or anything else. It used to, which cleared a second debt nobody had paid. With 70,000 given back by a close, 90,000 owed and 30,000 recovered on an older rental, the close said 90,000 was covered and 10,000 kept; 70,000 is covered and **20,000 is still owed**. ⚑ A due already paid that way before this is left as it is.

#### F-8.4 Charge something after everything has closed
*Actor:* Manager · *Source:* UC-91, W-29 · *Phase:* **1** (moved from 2 in v1.1.6, mirroring `use-cases.md` v1.2.5)
A camera fine or toll arrives three weeks after the car went back.
**Steps** Log the charge against the **closed** lease or trip → it creates an outstanding balance for that party even though nothing is active → optionally send it with a photo of the ticket.
**Accept** · Who bears it follows the arrangement (§6.7): customer's on a lease, driver's on a daily lease, ours on a charter with one tap to deduct from his fee · survivable because of **the deposit hold window** (F-2.7) and **a route to write-off** (F-8.3) · posts per F-8.1.

#### F-8.5 Correct an ordinary data-entry mistake
*Actor:* Manager · *Source:* UC-96, W-50 · *Phase:* 1
Wrong vehicle, duplicate day confirm, fuel logged against the wrong trip, a day confirmed that never ran.
**Steps** Open the record → edit or void → reason (optional for non-money fields, required for money).
**Accept**
· **INV-21** — money records are voided-and-replaced, not overwritten. Every money-fact table carries `voided_at` / `voided_reason` / `voided_by`; payments use their status field for the same purpose
· **A day record correcting its own state (`did_not_run`) is not voided** — it moves state, because a day that was confirmed and did not run is still a day, and `did_not_run` is the honest record of it. A duplicate day cannot arise at all: one record per lease per date is a uniqueness constraint. A day record superseded wholesale by a driver or arrangement change (F-4.7, F-1.2, GAP-118) **is** voided — a different situation from correcting its own outcome
· **INV-32/W-58** — void coverage is no longer money-tables-only. `vehicle_day_allocation` (freed by a closed lease, a cancelled trip, or a trip taking over a leased day — GAP-118/GAP-119) and `payment_allocation` (undone during a correction) are voided rather than deleted, the same as every money table, because a deleted row leaves no trace for a later investigation to find — migration `0002`'s audit trigger only ever fired on insert and update
· Non-money fields may be edited with the change captured in the audit trail (F-8.6)
· A voided record never disappears from the audit trail.

**INV-36 — cascade or refuse, per table** *(added v1.1.12, GAP-12)*. Voiding a parent record moves only what that same write minted — a row nobody ever entered on its own screen. A record entered separately, in its own right, beneath the one being voided blocks the parent's void instead, so the manager undoes what he actually did, in the order he did it:

| Table | On void |
|---|---|
| `adjustment` | Reverses the effect exactly: a waiver lowers `waived_minor`; a `+1` type (`late_fee`, `extra_charge`) unwinds `payment_allocation` newest-first until the total fits, and the surplus becomes ordinary unallocated credit (§9.2/DM §10.2) — the receipt itself is never touched, because the cash genuinely arrived |
| `offset_record` | Unwinds both allocation sides symmetrically — never one balance without the other (INV-3) — recomputing each affected `obligation`'s status |
| `deposit_movement` | Voids; `deposit.status` recomputes from what is left live *(GAP-232, 23 Dec 2026)*: anything still held means `hold_window` (if `hold_release_date` is set) or `held`; an emptied deposit takes the final status of its newest live draw (ST-3). **A `taken`/`topped_up` whose void would take the balance below zero is refused**, naming the live draws (GAP-234) — so INV-35's open-deposit check never reads a status the void left stale. **A void that would put a driver deposit back to `held` while he holds another is refused**, naming the deposit he holds (one held deposit per driver, DM's `deposit_one_held_per_driver`). **Correcting an opening balance (F-0.2) whose deposit has had money drawn out of it is refused too**, naming those draws in the message and the details — its reversing refund would otherwise take the deposit below zero; void the draws first *(GAP-232 review, 23 Dec 2026)*. **If the opening posting's own `taken` was already voided there is nothing to reverse**: no refund is written and the correction goes through; a deposit that leaves at Rs 0 and still open is `released` — it holds nothing, and staying `held` would block the replacement deposit the correction writes. A deposit finished by a later draw keeps that status, and one topped up since stays `held` *(third review)*. **A void that would put money back into an archived driver's or customer's deposit is refused** (409 `PARTY_ARCHIVED`, "unarchive them first") — INV-35 let him be archived because his deposit held nothing, and the archive check never runs again *(GAP-231 review, 23 Dec 2026)*; so is a top-up of it (INV-35, second review) |
| `advance` | **Refused** while any `advance_settlement` against it is live, naming each and their total — a settlement is its own entered act |
| `advance_settlement` | Voids; `advance.status` recomputes from the live settlements, restoring INV-17's trip-close block against cash the driver still holds |
| `write_off` | Restores the linked `obligation`'s prior status exactly — nothing is stored to replay, `status` is re-derived the same way it always is; **refused** while any `write_off_recovery` against it is live |
| `write_off_recovery` | Cascades — the `payment` it minted is marked reversed with it (INV-15), because that receipt was never entered as a thing on its own |
| `incident_recovery` | **Refused** once `received_amount_minor` is set — the receipt behind it is its own entered act, undone through its own correction (F-8.2), not through voiding the recovery it settled. An insurer's is undone by settling the claim again at what really arrived, and the claim's own amount blocks the void as well. Otherwise **cascades**: a customer's `obligation`, or the insurer's claim, goes with it (F-3.4 step 5) *(claim added v1.1.73, GAP-393)* |
| `loan_payment` | Cascades into what it minted — its `finance` expense, or its `loan_on_behalf` payout (F-12.2); a settlement also clears `closed_on` (F-12.3). **Refused** on a closed loan for any payment but the closing one, naming the closing payment — it was computed from every payment beneath it |
| `expense` (`finance`) / `partner_payout` (`loan_on_behalf`) | **Refused** directly, naming the live `loan_payment` that minted it — the payment is what was entered; void it and these go with it |
| `obligation` | Direct void only where a person raised it directly with nothing else to correct instead — today, a post-closure charge (F-8.4). Every other source corrects at its source: close the lease, void the day, cancel the trip, so a figure never detaches from the event that caused it. `opening_balance` obligations are the one exception to *that* exception — they correct through their own batch reversal (F-0.2), not a direct void |

Every refusal in this table names the blocking rows and their total, the same `details` shape `F-1.11`'s already uses — U-5's "every figure can be corrected later" has to stay true in the client's hand, not only in the API.

**Two answers considered and declined.** Reversing a `+1` adjustment by voiding the receipt behind it, or by recording a waiver for the difference, were both considered and declined for the same reason: the cash genuinely arrived, so a reversed receipt misdescribes what happened and a waiver misrecords a typo as a chosen discount (INV-14/W-28) — unwinding the allocation is the only description that matches the event. And for `deposit_movement`, the equal-and-opposite `refunded` row that already corrects a mistaken opening-balance movement (its own path, separate from this flow) was considered and declined as the *general* fix: `movement_type` is a business fact, and a fake `refunded` row on an ordinary mistyped movement would make the history claim a refund that never happened. The opening-balance case is unaffected — reversing it genuinely is a giving-back.

**Closed periods, stated explicitly rather than left implicit.** A void is refused once its own record's month has closed (INV-10/W-35, via the same check every other post to that record goes through) — a mistake found after close is corrected by an adjustment posting to the open period (F-8.1), not by reaching back into a settled one. Recomputing `obligation.settled_minor`/`status` from an unwound allocation **is** allowed even when the obligation itself posted to a now-closed period, because `listReceivables` and the ageing report (F-9.2) are as-of-now views, not period-scoped — unwinding current outstanding never rewrites what a closed month reported as income.

#### F-8.6 See who changed what
*Actor:* Owner / owner-manager · *Source:* UC-97, W-50 · *Phase:* 1
Two partners share this ledger and one of them does all the entry. An edit history is not a nicety here — it is the thing that makes the arrangement in §2.1 workable.
**Steps** From any money record: who created it, who changed it, when, from what to what.
**Accept** · Every money-bearing table has an audit trail · the trail is append-only and readable from the record, not only from a global log · a passive owner can answer "why is this month different from what I saw last week" without asking.

---

### F-9 — Period close and reporting

#### F-9.1 Close the month
*Actor:* Owner / owner-manager · *Source:* UC-98, W-35, W-40 · *Phase:* 1
**Steps**
1. **Pre-close checklist** — unconfirmed days, trips still open, unreconciled advances, dues with no decision, incidents awaiting a bill.
2. Review each vehicle's month (F-7.1).
3. Close → the period becomes read-only (ST-9), **and its successor is created as open, in the same transaction**.
4. Settle with the other partner (F-7.2).
**Writes** `AccountingPeriod(closed)` **and** `AccountingPeriod(next, open)`.
**Accept**
· **INV-10** — after close, no write touches the period. Late facts go to F-8.1
· Closing is **one-way**. There is no reopen, because a month that can change after everyone agreed it is not a settlement
· **The close names the month it closes** *(added v1.1.39, GAP-275)* — the request carries the id of the period the screen is showing, and the server refuses (409 `PERIOD_NOT_OPEN`) if that is no longer the open period. A second tap, or a retry after a lost reply, therefore names the month the first close already closed, not the successor it opened, and is refused rather than silently closing the next month. The refusal reveals nothing about another business: a close naming a period that is not the caller's own open one is refused the same way whatever the named id is, so it is never a cross-tenant existence probe (one 409, not a 404/409 split). Being one-way, the refusal reopens nothing — it is a safe no-op the screen shows
· The checklist **warns and lists**; it does not block (U-7) — except where closing would leave money unaccounted for
· **"Days not yet confirmed" counts days, not cards** *(GAP-276)* — missing cards are made before it is read, and a day with none is still counted: because making it failed, because its card stays voided, because no amount covers it, or because its driver or vehicle was archived, up to the day that happened. It never reads as nothing waiting while something is (W-56). **Declined:** showing how far cards reach (GAP-94's date) on the screen. With the cards made first it would always read the month's end, and with no daily lease it would read as something missing
· ⚑ **A card that cannot be made does not stop the close** *(GAP-276, 30 Dec 2026; the owner's to overrule)* — the closing month's cards are made just before the close and the new month's just after it, each daily lease by itself, outside the close's own transaction. A failure is logged and its days are counted above. The alternative, refusing the close, would let one bad row hold a whole month open; the cost of this one is that a day whose card could not be made is closed without ever having been asked about, except in that count
· The close makes the new month's cards as soon as that month is open. The month is often several days old by then, and until it opened those days had nowhere to post
· A period cannot close while an earlier one is open
· **A period cannot close without creating its successor.** Two reasons, and the second is the one that matters: every money record requires an open period to post to, so a close with no successor stops the business dead — *and* W-35 needs somewhere to put a late fact. A close that leaves nowhere to post is a close that breaks the rule it exists to serve.

#### F-9.2 The report catalogue
*Actor:* Owner or manager · *Source:* UC-70…UC-79, W-56 · *Phase:* 1 (was 1–2; UC-73/77/78/79 moved to 1 in v1.1.6, mirroring `use-cases.md` v1.2.5)

| Report | Counts | Degrades to "not available" when | Phase |
|---|---|---|---|
| **UC-70** this month | Rent by billing period, daily amounts by day, trips by closing date (INV-30). Excludes below-the-line costs, deposits, advances, pending recoveries and opening balances | a vehicle with no entries yet; one whose first entry is later is left out | 1 |
| **UC-71** trips that made money | Profit, and profit per km — the trip's profit over its distance, an amount of money in whole minor units rounded half-up (§1.2); a loss rounds by the same size as the matching profit (−4,500.5 is −4,501) | no distance recorded — an odometer reading is missing, or the closing one is not above the opening — so the trip leaves the per-km ranking rather than ranking at zero | 1 |
| **UC-72** fuel efficiency | Only fuel **you** bought | no complete fill-to-fill pair; always for arrangement B lease days | 1 |
| **UC-73** the year | As UC-70, with overheads (UC-66) beneath vehicle profit, never spread across it | as UC-70 | 1 |
| **UC-74** who owes us | Customers, drivers, trip balances, post-closure charges. Excludes write-offs | never | 1 |
| **UC-75** where is our cash | Held by partner and account, **plus driver advances only** — not arrears, not his fares | never | 1 |
| **UC-76** lost days | `lost` out of `ran + lost`, valued at the rate in force each day, with reasons and weekday distribution | never | 1 |
| **UC-77** goodwill given | Waivers and adjustments including auto-waived ones, **never pooled with write-offs** (INV-14) | never | 1 |
| **UC-78** ageing | Buckets from the **agreed settlement point**, not the calendar; opening balances from their real due dates | never | 1 |
| **UC-79** utilisation | Days earning / idle / off-road, revenue per available day | distance-based figures without odometer readings | 1 |
| **UC-109** distributable cash | Cash on hand and in bank, less deposits held (§6.13), less loan instalments **overdue plus the next falling due**. Seen by a manager too (W-70) — a cash report, not a capital one | **any** input read failing. Never zero: someone acts on this by moving money | 1 |

**Accept**
· **INV-19/W-56** — every report degrades to "not available", never to zero. A testable rule, not a sentiment: assert it per report with empty and partial fixtures
· **UC-70 lists a late fact as its own line** *(added v1.1.18, GAP-188)* — any `obligation`/`trip`/`expense`/`write_off` row the totals read, posted to the requested period but `belongs_to_period_id`-flagged (F-8.1) elsewhere, is returned as a separate, dated, labelled item beside `earnedMinor`/`costsMinor`, which stay exactly the sums they always were — the flag is additive, never a second way of computing the total. **The lines add up, with their signs, to exactly the late part of each total** *(added v1.1.37, GAP-250)*: a charge with a waiver is two lines, the charge in full and the waiver as a minus (F-2.4), and the waiver is listed when its charge is, because the total takes it in the charge's month today, even once that month has closed (GAP-259). A vehicle whose only entry is a late charge waived in full reads Rs 0 with both lines, not as having no activity. Scoped to UC-70 alone; UC-73's year window sums across many periods by construction and has no single "this period" for lateness to be measured against
· **UC-70 and UC-73 tell three cases apart** *(added v1.1.38, GAP-251)*, `data-model.md` §15 defining an entry and its date: **not in the fleet yet**, the period ends before the vehicle's first entry, and the vehicle is not listed, in the open month too (a vehicle whose only entry is a booking for next month); **no entries yet**, nothing recorded for it at all, and a period that covers the open month lists it with "not available" and that reason in place of every figure (an earlier period leaves it out); **a real zero**, first entry on or before the end of the period, and Rs 0 is what it came to, in an empty later month too. A voided entry does not count. A vehicle that money was counted for in the period is always listed, so the totals and each owner's share are what they were before this rule. A manager's list is narrowed to the vehicles shared with them first (W-59). Set beside the month before, a vehicle not listed there has no change and no percentage, never a rise from zero
· **UC-76's denominator excludes not-scheduled and charter days** (§4), and now also individually-skipped days (F-1.7, GAP-20) — none of the three ever become a `day_record`, so none can reach `ran + lost` by any route. ⚑ A day one driver did not run and the next one did is counted once for each (§4.1, F-4.7)
· **UC-79's off-road bucket is written by F-1.10** (GAP-26, resolved 12 Aug 2026) and by an incident's own dates — previously named in this table with no write path behind it
· **UC-78 ages from the agreed rhythm** — a weekly settler is not late on Thursday (F-4.5)
· Below-the-line costs never enter profit but are always reachable (INV-5).

#### F-9.3 Export
*Actor:* Owner; for a report, whoever may read it · *Source:* UC-99, W-49 · *Phase:* **1 (CSV, and print from the browser)** · **2 (PDF made by the server — split out 17 Aug 2026, see below)** (moved from 2 in v1.1.6, mirroring `use-cases.md` v1.2.5)
A year of transactions to CSV, any report to CSV or to paper, for an accountant or a tax filing.
**Accept**
· Exports respect §2.3 permissions · a driver can export only his own statement
· **A report's file and page are made from the figures already on screen** (GAP-260), so a read that was refused, failed or has not finished gives neither
· The file holds the rows and figures of the report's table, in the report's own order whatever sort is showing. Each money column adds up to the total the report shows
· A figure that is not available is written in words, never as 0 (W-56)
· A name or note that would run as a formula in a spreadsheet does not
· **The transactions file keeps the same rules** (GAP-270): it opens with Sinhala and Tamil readable, no registration in it runs as a formula, and every amount stays a number a sum can add. One rule writes both files: UI M-51, "Safe to open"
· A month that is still open, or not known to be closed, says so on the page and in the file. A closed month's are made only from figures read after it was known to be closed
· The page names the business, the report, the dates its figures are for, and when they were read and printed on the business's own clock, and holds every row. The form of both: UI M-51

> **CSV ships; PDF stays deferred, re-recorded 12 Sept 2026 on its stronger reason.** ⚑ 17 Aug 2026. The two halves are work of different kinds. **CSV is an ordinary data dump** and is built as specified, W-49 checks included. **PDF's original technical premise no longer settles the question by itself**: `TS §7` (not §8 as this note previously mis-cited — §8 is the environment-bindings table) argued from the Worker's own runtime limits, and now also records an option that renders off-Worker instead. **The deferral survives on the reason that was always the stronger one**: *"neither is needed to satisfy what UC-99 is actually for, which is getting the numbers out."* CSV does that today, and a statement prints from the screen that already shows it — nobody has asked for a document. Deferred until one is genuinely required, not until the runtime allows it; tracked as GAP-136. **Since 26 Dec 2026 the browser prints or saves any report as a PDF (GAP-260)**; what stays deferred is a document made by the server, and `use-cases.md` UC-99 says when to reopen it.

---

### F-10 — Paperwork and notifications

#### F-10.1 Keep the paperwork alive
*Actor:* Owner or manager · *Source:* UC-92, W-31 · *Phase:* **1** (see §11.2)
Insurance, registration, revenue licence, permits, emissions, plus the driver's licence.
**Accept**
· Warns 30 days ahead on the home screen — the business's own figure, changeable through F-1.13 — and **keeps warning until the new date is entered**
· **Warns again where it counts** — at F-2.1 and F-5.1, when you are about to send out a vehicle whose insurance or registration has lapsed. A home-screen widget is easy to scroll past on the one morning it matters
· **An archived vehicle raises no warning** — it is not going out; unarchiving brings the warning back (⚑ GAP-264, awaiting the owner, ST-1)
· Per U-7 it warns, records that you proceeded anyway, and does not block
· *Why it is the cheapest feature here:* an expired insurance converts the next accident from a claim into an absorbed loss, and F-3.4 will show exactly what the oversight cost.

#### F-10.2 Configure messaging
*Actor:* Owner or manager · *Source:* UC-86, W-14/22/23 · *Phase:* 2
Per vehicle or per person: which messages are on, days before a due date, the sending window.
**Accept** · Window **08:00–20:00** business timezone; a reminder generated at 23:00 waits until 08:00 · **confirmations are exempt** — a message confirming money that just moved is worth nothing an hour later · language per recipient, English default, every template a matched pair · **verification before money**: a number is proven by a first successful delivery before any amount is sent to it · **the kill switch** stops everything immediately, globally or per person. · **every setting here is a write this build must add** — business, vehicle and lease settings; a recipient's opt-in and its withdrawal; language; the business and per-person pauses; starting verification; and each driver's summary cadence, weekly or monthly. None has an endpoint today, and a driver cannot be edited at all yet · withdrawing opt-in or pausing a person stops queued messages at send (INV-47); nothing already sent is recalled · **the business starts paused** — messaging is switched on deliberately after the first QA pass, never by the deploy that ships it · **the business's own WhatsApp account must be connected first (W-74)** — until it is, no message rows are written for that business and its messaging cannot be switched on; connecting is F-11.3

#### F-10.3 Automatic sends
*Actor:* System · *Source:* UC-80…UC-85, UC-110 · *Phase:* 2
Lease confirmation (with terms and condition photos) · rent reminder — before the due date, on the due date, and once overdue, **with no odometer photo request** (UC-81, decided 13 Sept 2026) · receipt · closing figures · driver paid · **driver payment received (UC-110)** · driver settlement summary.
**Accept**
· **INV-11** — at most one message *row* per `(trigger, record, stage)`, enforced by a **unique index**, not by application logic. *Restated v1.1.22:* a row is not a delivery — a queue that delivers at least once can hand one row to two workers, so the guarantee against sending twice is INV-46's claim, not this index. Inside a money transaction the row is written as an insert that skips on conflict, never as an error caught afterwards, which would abort the money write with it (IG §4.3)
· **INV-12** — the condition is re-checked **at dispatch**: rent arriving an hour before the reminder cancels it, and the cancellation is logged with its reason
· The confirmation states km **per day**, never a monthly total
· Reminders stop the moment payment is recorded — getting this wrong is worse than sending nothing.
· **Confirmations go immediately** — UC-80, UC-82, UC-83, UC-84, UC-110, the receipt corrections, the deposit release message and the verification message are published to the queue as soon as the write that caused them commits. If that publish fails the row is still there and the dispatcher's sweep sends it: the sweep is the safety net, not the path (EC-09-004)
· **Reminders and summaries wait for the window** — `scheduled_for` is set to the next opening, and INV-47 checks it again at send, so a reminder queued at 19:59 that reaches a worker at 20:01 waits for 08:00. **A reminder whose moment has passed is suppressed, never sent late:** a before-due reminder still unsent on the due date, or a due-today reminder still unsent at the end of that day, is stopped with reason `stale`, and the overdue message takes over. `overdue` is one stage per due, so it is sent at most once
· **Verification hold (W-71)** — a money message for a recipient not verified on their current number is written `deferred_verification`, keeping its row, and the amount-free verification message is queued unless one is already out for that number. A delivery report for that number releases every held message for the recipient back to `queued`; the sweep also releases any held message whose recipient is already verified, so a report that lands before the held row commits cannot strand it. A hold still unreleased after the business's verification hold window — **3 days by default, set by the owner 13 Sept 2026**, `business_settings.verification_hold_days` — becomes `expired` and surfaces: long enough for a phone that is off over a weekend, short enough that a wrong number is caught early in the rental, while the confirmation of terms still matters
· **Stage names the round** — `on_due`, `overdue`, `before_3d`; a summary carries its period (`summary:weekly:2026-09-18`, `summary:monthly:2026-09`); verification carries its number; a condition photo carries its attachment; a reversal round carries its correction (`overdue#c:<correction id>`). Grammar in `data-model.md` §11.1. **Only an explicit event mints a new stage — a new period, a new number, a correction. A retry never does**
· **Settlement summaries run on their own cadence** — weekly or monthly per driver (F-10.2). A weekly period ends on the driver's settlement weekday when he settles weekly, otherwise on Sunday; a monthly one on the last day of the month; both in the business timezone. The sweep enqueues each summary once its period has ended, and the stage makes a second enqueue a no-op
· **A receipt names what it covered by one rule** — the dues it settled, oldest first; more than two periods are summarised as a count and a date range; credit held is stated only in the credit version (UC-82, UC-110)
· **Archived parties receive nothing** — checked at send (INV-47) and suppressed with reason `party_archived`; nothing blocks the money write that queued the message
· **Condition photos (W-38)** — sent after the lease confirmation, one template message per photo, each its own row and attempt; photos reach WhatsApp by upload from storage, never by a link into this app
· **A reply gets one automatic answer (W-45)** — at most one per sender number per 24 hours; the reply's content is not kept — and gives that business's own monitored number (F-11.3)

#### F-10.4 The message log
*Actor:* Manager · *Source:* UC-87, W-33, §6.10 · *Phase:* 2
Recipient and their number **at the time** · template name, language code and the **final rendered text** · which transport carried it (W-21) · queued/sent/status changes · outcome · the trigger and who configured it.
**Accept** · **INV-13** — append-only at the database level · readable **two ways**: down the log, and from any due, driver or trip (§9.2) · **only failures** surface on the home screen; success is invisible by design · a failed message can be retried, sent by another channel, or marked handled by hand (W-33) · **the record never depended on WhatsApp** — the statement, the slip and the log hold it regardless; an outage costs timeliness, not evidence. · **every attempt is visible, with its own outcome** — a resent message shows both, and the log says plainly when an earlier attempt's outcome is unknown and it might still arrive (W-72) · **`unknown` and `expired` surface on home beside `failed`** — each is a promise the system cannot confirm it kept · delivery reports may arrive twice, out of order, or before the send itself is recorded; the log shows each real change once, in the order it happened, and never moves an outcome backward (INV-50)

---

### F-11 — Platform administration *(added v1.1.15)*

Not a business role (§2.4) — every flow here runs above the business, for an actor who may or may not also hold a membership in one.

#### F-11.1 Approve or reject a business-creation request
*Actor:* Platform admin · *Source:* UC-103, W-63, W-65, W-67 · *Phase:* 1
**Pre** a `pending` request exists (F-0.3).
**Steps** 1. Open the request queue. 2. Approve — runs F-0.1's business-creation transaction exactly as it would have run unqueued — or reject with a reason. 3. Requester sees the outcome on next refresh or re-login (no notification, no email).
**Writes** approve: F-0.1's own writes, plus `decided_by`/`decided_at` on the request. Reject: `decided_by`/`decided_at`/`rejection_reason` only — no business, no membership.
**Alternates** · **Self-approval** — an admin approving their own request — is allowed and rendered visibly distinct from an arms-length decision, to every admin reading the platform log (W-67) · a rejected requester may request again (F-0.3, INV-41).
**Accept**
· The decision is made on the requester's name, email, and current membership count — **never anything from inside a business** (INV-38)
· A rejected request creates nothing — no business, no membership, no partial row
· Every decision, self-approved or not, is logged to the platform's own audit log, never `audit_log` (which is tenant-scoped, §2.4).

#### F-11.2 Grant or revoke platform admin
*Actor:* Platform admin · *Source:* UC-105, W-65 · *Phase:* 1
**Pre** none for granting; INV-40 for revoking.
**Steps** 1. Pick a signed-in identity. 2. Grant, or revoke an existing admin.
**Writes** `PlatformAdmin` row (granted) or its `revoked_at` (revoked) — re-grantable, one row per identity, never a second row for the same person.
**Alternates** **Refused** — revoking the platform's last active admin (INV-40).
**Accept**
· The platform always holds at least one active admin, the same shape INV-31 already takes for a business's last owner
· Every grant and revoke is logged: who did it, to whom, and when
· Granting admin to someone who also holds a business membership changes nothing about that membership — the two are entirely separate, and neither implies the other (§2.4).

#### F-11.3 Connect a business's WhatsApp account *(added v1.1.22)*
*Actor:* Platform admin · *Source:* UC-86, W-74 · *Phase:* 2
**Pre** the business has created its own Meta WhatsApp Business account and number, in its own name, and shared the account with FleetSettle's Meta business.
**Steps** 1. Open the business in the platform panel. 2. Enter the shared account's id, the phone-number id, the number as customers see it, the display name, and the monitored phone number that replies are pointed to (W-45). 3. Save — the ids are checked against Meta before anything is stored.
**Writes** one `business_whatsapp_account` row. Nothing else: the business's messaging stays switched off, and switching it on is the business owner's decision (F-10.2), never the admin's.
**Alternates** · **Disconnect** sets `disconnected_at`; queued messages for that business stop at send (INV-47), and nothing already sent changes · **a number already connected to another business is refused** — one number, one business.
**Accept**
· Connecting reads and writes no money (INV-38)
· A connected number routes webhook events to its own business and no other (INV-51)
· Every connect and disconnect is logged to the platform's own audit log, never `audit_log`
· *Why by hand:* one business is live. Self-service connection through Meta's signup flow is a build plus a Meta app review, worth both once several businesses ask for it (W-74). **Connecting a business FleetSettle does not itself own needs that app review regardless** — a gate before the second business, not the first.

---

### F-12 — Vehicle loans *(added v1.1.17)*

Every vehicle here may be financed. The whole group exists to answer two questions the owner asks out loud — *what is left to pay* and *am I behind* — without ever asking the manager for a figure no document gives him.

#### F-12.1 Record a vehicle loan
*Actor:* Owner (`manageVehicleLoans`) · *Source:* UC-106, W-68, W-70 · *Phase:* 1
**Pre** the vehicle exists.
**Do** enter lender, amount borrowed, total repayable, term. Optionally the monthly instalment, payment day, down payment and who funded it, purchase price, and who carries the liability.
**Post** the loan is open. Finance cost for its whole life is `total repayable − amount borrowed`, and the split ratio every payment will use is fixed from those two numbers.
**Accept**
· **Saves on lender + amount borrowed + total repayable + term alone** (U-2). Everything else is level 2 and cannot be required — this is an automated test, not an intention
· `total repayable ≥ amount borrowed`, `term > 0`, and any stated instalment `> 0`
· `amortisation_method` is `'flat'` and is the only permitted value (W-68). **Immutable once any payment exists** — the finance portion posts as a real cost and money is append-only
· A down payment writes exactly one `capital_contribution`, by exactly one named owner, at registration (W-52). Never split across owners
· One loan, one vehicle. A lease covering two vehicles is a **stated limitation**, refused rather than approximated

#### F-12.2 Record a loan payment
*Actor:* Manager (`dailyOperations`) · *Source:* UC-107, W-68, W-69 · *Phase:* 1
**Pre** the loan is open.
**Do** enter the amount paid and the date paid. Nothing else is asked.
**Post** one transaction (INV-44) writes the `loan_payment` **and** the finance cost.
**Accept**
· The split is W-54's own largest-remainder `split()`, by the loan's fixed ratio, **applied to the running total** — everything paid so far, this payment included — and each payment's principal and finance parts are the **increments** of that split from before the payment to after it. For two shares the largest-remainder rule is the same as rounding the principal share half up, so principal repaid is always `round_half_up(amount borrowed × paid so far ÷ total repayable)`. The two parts always add back to the payment, neither is ever negative (that rounding is monotone, and a payment's principal share is never more than the payment), and **across a loan paid to term the principal parts sum to the amount borrowed and the finance parts to the finance total** — the final instalment absorbs whatever rounding is left, never more than a cent (INV-45, with its two stated exceptions). "Paid so far" is the loan's **live** ordinary payments, read inside the payment's own locked transaction
· **Declined: splitting each payment independently, on its own amount** (as v1.1.17 to v1.1.29 had it). It adds back per payment but not across the loan's life — on equal instalments the rounding runs the same way every time, 20 cents on a five-year lease, and nothing ever absorbed it. **Declined, from the third review: keeping the independent split and giving only the final instalment the whole remaining principal.** It lands the lifetime sums for ordinary schedules, but the final instalment's finance part can go negative: 7,500 payments of Rs 2 on 1,000,000 / 1,500,000 leave the last one with −2,433 cents of interest, and clamping that silently would break the sums it exists to keep. Splitting the running total has neither failure — the unit test checks 5,000 seeded random loans and payment runs, plus every loan up to a total repayable of 40
· **Not exact after a mid-history void, by design** — INV-45's exception (a): a payment's finance part is written when it is recorded, against the live payments at that moment. Voiding an *earlier* payment later leaves the payments recorded on top of it split against a running total that no longer stands, so the loan's lifetime finance can then miss its finance total by at most **one cent per such void** (measured, and pinned by an integration test). A void is itself the correction of a mistake; re-writing the later payments' finance records to recover that cent would rewrite money records already posted, which INV-21 forbids
· **A given payment's split is recorded, not re-derivable.** It depends on the running total when the payment was recorded, so after a later void it can no longer be recomputed from the loan's numbers: for a loan in the business's name it is recoverable only from the payment's own `finance` expense; for a loan in an owner's name nothing records it — the whole payment is his drawing, and only principal outstanding is ever read (DM §4.4)
· The principal part **writes no expense and never enters profit** (INV-43). The finance part is an ordinary `expense`, category `finance`, `borne_by = 'us'` in every arrangement (UC §6.7), attached to the vehicle — so it flows into vehicle profit, owner shares and every existing report **with no report changes at all**
· The generated cost carries `spent_on = paid_on` and the **same** period linkage as its payment, including `belongs_to_period_id` when the payment is a late fact (W-35). It does not inherit that flag for free and must set it explicitly
· **Refused, naming the figure:** a payment against a closed loan; a payment exceeding what is left to pay, pointing at F-12.3 instead
· **Refused in this version:** a personally-funded instalment. Reimbursement runs through `expense.paid_by_user_id`, which would repay only the finance share of what he handed over — silent, and wrong against him. The correct treatment is two records (finance as an expense with `paid_by_user_id`; principal as his `capital_contribution`) and is deferred, not rejected
· **When `liability_owner` is a named owner:** the whole payment is a `partner_payout` of kind `loan_on_behalf` against that owner, **no expense is written**, and the balance is a memo. It is his debt, not the business's cost
· **The record a payment mints — its `finance` expense, or its `loan_on_behalf` payout — is voided only by voiding the payment.** Voiding either one directly, from the vehicle's costs or the owner's payouts, is **refused** (`VOID_BLOCKED`, naming the loan payment): the payment would stay live, still lowering *remaining to pay*, with the money record that described it gone (INV-36)

#### F-12.3 Settle a loan early and close it
*Actor:* Owner or manager · *Source:* UC-108, W-69 · *Phase:* 1
**Pre** the loan is open.
**Do** enter the figure the lender quoted, and the date.
**Post** one closing `loan_payment` marked as a settlement; `closed_on` set.
**Accept**
· Settlement **≥** principal outstanding: the excess is this payment's finance cost. The normal case
· Settlement **<** principal outstanding: finance is zero, the difference is stored as waived by the lender, and **no money record is written** (INV-43, W-69)
· The closing payment assigns principal = whatever principal remains — the amount borrowed less the principal the live ordinary payments repaid (F-12.2's running-total rule) — so the loan's principal lands exactly on the amount borrowed, and its finance on its finance total within INV-45's two stated exceptions. Principal outstanding is therefore never negative, and a settlement of exactly what is left to pay is never below it: **settling for exactly what is left waives nothing**
· **A loan its own instalments have paid off** — *remaining to pay* is zero — stays open; nothing closes a loan by itself. Its principal outstanding is exactly zero (F-12.2), so it closes through this flow at **Rs 0** as a date record only: no money record, nothing waived, and the interface says *paid in full*, never asks anyone to state that the lender let anything go
· **The settlement may state the remaining-to-pay it was decided on** (`expectedRemainingMinor`), and the interface always does — `0` for a paid-in-full close, the figure it showed otherwise. When that no longer matches what is left, checked inside the settlement's own locked transaction, it is **refused** (`LOAN_REMAINING_CHANGED`, naming the server's figure) and nothing is written. Without it, a paid-in-full close on a screen that missed a voided instalment would record the whole amount the void put back as waived by the lender — right after saying nothing is waived. A retried settlement whose first attempt landed is refused already, as `LOAN_CLOSED`
· **A Rs 0 settlement with money still left to pay** is the lender letting the whole loan go — real, and recorded as waived, but never the result of an untouched figure: the interface asks for its own confirmation (UI §7.12)
· **Prior months stand as posted.** A closed period is never rewritten. Because the full finance cost is never booked in advance, settling early simply means total finance lands below the quoted figure — nothing to unwind
· **Voiding a settlement clears `closed_on` and reopens the loan**, voiding its finance cost with it. Otherwise a mistaken settlement leaves a loan permanently closed with a live balance
· **On a closed loan, voiding any payment other than the closing one is refused** (`VOID_BLOCKED`, naming the closing payment). Every earlier payment fed the closing payment's split — principal outstanding, its finance share, what was waived — so undoing one beneath it would leave those figures computed from a payment that no longer stands. Void the closing payment first (reopening the loan), then the earlier one (INV-36)
· Voiding a payment whose finance cost sits in a closed period is refused with `PERIOD_CLOSED`, the same answer every other money record gives

**Declined: closing a loan automatically when its last instalment brings *remaining to pay* to zero.** It would make the common case a step shorter, but a loan closing as a side effect of an ordinary payment is a state change nobody chose, voiding that payment would then have to reopen it too, and a lender's letter can still show a closing fee the instalments did not cover. The owner closes it, in one tap, with the date.

#### F-12.4 What is left, and am I behind
*Actor:* Owner or manager (`viewReports`) · *Source:* UC-106, UC-107, W-70 · *Phase:* 1
**Do** open the loan.
**Post** nothing — every figure here is derived on read.
**Accept**
· **"Remaining to pay"** starts at total repayable and falls by the full payment. It is the figure on the lender's letter. Principal outstanding is internal and is **never shown**
· **Once the loan is closed, remaining to pay is zero.** The subtraction alone would read a loan settled early as still owing its waived principal and the interest an early settlement never incurs. Both reads of it — one loan, and a vehicle's loans — return zero for a closed loan
· **"Behind by"** is `instalments due since the loan started − everything paid`. One subtraction. A part payment leaves a smaller gap and needs no extra field
· **Not modelled:** which specific month was missed, and penalty interest. A late fee is an ordinary payment or an ordinary cost
· Every date comparison uses the `Asia/Colombo` business date passed to SQL as a parameter, never `CURRENT_DATE`
· Both figures **degrade to "not available", never to zero** (W-56)
· Reminders are derived on read against the loan's own schedule, mirroring UC-92's paperwork warnings. **No cron and no notification table** — no scheduled job is ever a prerequisite for a user action. This becomes a sixth source for the home bell (UI §3.2)
· A linked driver reaches none of this by any route — screen, export or crafted request (W-49). Cross-tenant access returns **404**; a capability the role lacks returns **403**

---

## 7. Screen-to-flow map

Because the source document's usability contract is about *where* things live, not just what they do.

| Screen | Flows | U-rule it must satisfy |
|---|---|---|
| **Home** | F-4.1, F-4.2, F-4.4, F-2.2, F-2.7, F-10.1, failed messages from F-10.4 | U-1 (30-second day), U-4 (all truth here), U-7 |

**The home screen aggregates seven flows, so its order is a design decision, not an accident.** U-4 says everything outstanding appears here; without a priority it becomes a list nobody scans to the bottom of:

1. **Failed messages** — someone was told nothing when they should have been told something (UC-87)
2. **Expired paperwork** — an uninsured day is the largest unbudgeted loss available (UC-92)
3. **Today's day card** — the 30-second obligation, and the reason the app is opened at all (U-1)
4. **Earlier unconfirmed days**, oldest first
5. **Rent due and overdue**
6. **Deposits whose hold window has expired** (F-2.7)
7. **Trips in progress**

The ordering principle: *things that are silently getting worse* come before *things that are merely waiting*. A failed message and a lapsed insurance both degrade while unattended; an open trip does not.
| **Vehicle** | F-1.5 calendar, F-1.12 edit details, F-3.x costs, F-7.1 month, F-12.1–F-12.4 loan (added v1.1.28) | U-2 (three levels) |
| **Lease** | F-2.1 → F-2.8 | U-5, U-8 |
| **Trip** | F-5.1 → F-5.5 | U-2, U-7 (INV-17 is the one hard block) |
| **Driver** | F-6.1 → F-6.8, F-1.12 edit details | U-6 (no accounting vocabulary) |
| **Incident** | F-3.4 | §6.6 container |
| **Money/cash** | F-7.2, F-7.4, F-7.5 | U-6 |
| **Reports** | F-9.2, F-9.3 | degradation rule §6.9 |
| **Settings** | F-1.13 (added v1.1.32), F-10.2, thresholds (OQ-3), packages | U-2 level 3, set once |
| **Get started / business picker** (added v1.1.15) | F-0.1, F-0.3, F-0.4 | U-1, M-1 (mobile-first, no exception for this screen) |
| **Admin panel** (added v1.1.15) | F-11.1, F-11.2 | M-1, M-3 (a platform surface reached from within whichever shell the admin already has, or standing alone with none — never a fourth *role* shell, `ui-ux-guidelines.md` §1.1) |

**The level rule is testable:** *nothing at level 2 or 3 is ever required to save a record* (U-2). Every create form must be savable with only level-1 fields. Make it an automated test over every form, not a design intention.

---

## 8. Traceability

| Flow | Use cases | Decisions |
|---|---|---|
| F-0.1, F-0.2 | UC-08, UC-09 | W-39, W-51, W-54 |
| F-1.1–F-1.8 | UC-01…UC-07, UC-92 | W-3, W-13, W-31, W-42, W-57 |
| F-1.2, F-1.5 | UC-94, UC-95 | §6.3, W-46 |
| F-2.1–F-2.8 | UC-10…UC-17, UC-80…UC-83 | W-9…W-11, W-15…W-19, W-24…W-26, W-29, W-30, W-38 |
| F-2.8 | UC-19 | W-44, W-55 |
| F-3.1–F-3.5 | UC-12, UC-13, UC-34, UC-60, UC-66 | W-7, W-32, §6.1, §6.7 |
| F-4.1–F-4.7 | UC-06, UC-30…UC-36, UC-38 | W-1, W-4, W-5, W-20, W-34 |
| F-4.5 | UC-35 variation | §6.5 |
| F-5.1–F-5.5 | UC-20…UC-22, UC-40…UC-45 | W-6, §6.3, §6.6 |
| F-6.1–F-6.8 | UC-50…UC-59 | W-2, W-8, W-13, W-34, §6.4 |
| F-7.1–F-7.5 | UC-60…UC-66, UC-75 | W-27, W-32, W-37, §6.13 |
| F-8.1–F-8.4 | UC-90, UC-91, UC-93 | W-28, W-29, W-35, W-36, W-37, §6.14 |
| F-8.5, F-8.6 | UC-96, UC-97 | U-5, W-50 |
| F-9.1 | UC-98 | W-35, W-40 — **it is the precondition for W-35** |
| F-9.2, F-9.3 | UC-70…UC-75 | §6.9 |
| F-9.3 | **UC-99** | W-49 — *added 17 Aug 2026: F-9.3 has cited UC-99 as its source since it was written, but no row here carried it, so traceability did not close in the use-case direction. Found while splitting F-9.3's CSV and PDF halves.* |
| F-10.1–F-10.4 | UC-80…UC-87, UC-92 | W-14, W-21…W-23, W-31, W-33, §6.10 |

| F-1.9 | UC-18 | W-19 |
| F-4.5 | UC-37 | §6.5 |
| F-7.6 | UC-67 | W-52, W-53 |
| F-9.2 | UC-70…UC-79 | W-56 |
| F-9.2 | UC-70 | W-59, INV-34 |
| F-1.11 | UC-100 | W-60, INV-35 |
| F-8.5 | UC-96 | W-61, INV-36 |
| F-4.8 | UC-101 | W-62, INV-37 |
| F-0.3, F-0.4 | UC-102, UC-104 | W-63, W-64, W-66, INV-41, INV-42 |
| F-11.1, F-11.2 | UC-103, UC-105 | W-63, W-65, W-67, INV-38, INV-40 |
| F-12.1–F-12.4 | UC-106, UC-107, UC-108, UC-109 | W-68, W-69, W-70, INV-43, INV-44, INV-45 |
| F-10.2–F-10.4 | UC-80…UC-87, UC-110 | W-71, W-72, W-74, INV-46, INV-47, INV-48, INV-50, INV-51 — *added v1.1.22* |
| F-11.3 | UC-86 | W-74, INV-38, INV-51 — *added v1.1.22* |
| F-8.2 | UC-93 | W-73, INV-49 — *added v1.1.22* |
| F-1.12 | UC-01, UC-04, UC-10, UC-96 | U-5, W-3, W-50, W-60 — *added v1.1.26* |
| F-1.13 | UC-08, UC-03 | W-29, W-31, W-43, W-75, INV-52 — *added v1.1.32* |
| F-1.5, F-1.7, F-2.1, F-3.1, F-3.3, F-3.4, F-4.2, F-4.8, F-5.1 on an archived vehicle | UC-95, UC-05, UC-10, UC-60, UC-34, UC-12, UC-31, UC-101, UC-40 | INV-53 — *added v1.1.43* |

**Use cases with no flow:** none.
**Flows with no use case:** none. In v1.0 there were nine; v1.2 of the use-case document wrote them all up, so both directions now close.

---

## 9. Test plan

### 9.1 Golden fixtures — §7 becomes the regression suite

The three walkthroughs are already fully specified with real figures. **Encode them verbatim as fixtures.** Any change that alters one of these numbers is a breaking change and should fail loudly.

**G-1 — One month of the bus (§7.1).** Seed: bus, driver, 5,000/day, July, 25,000 deposit.

| Assertion | Expected |
|---|---|
| Days decomposition | `31 = 0 not_scheduled + 3 paused + 24 ran + 4 lost` |
| Driver owed / received | `120,000 / 118,000` |
| Arrears | `2,000`, arising from a day that **ran** and was underpaid — not from a lost day |
| Charter | income `60,000`, costs `22,000 + 3,000 + 9,000`, profit `26,000` |
| Bus July earned | `180,000` |
| Bus July costs | `46,000` (incl. the 12,000 breakdown repair) |
| Bus July net profit | `134,000` |
| Driver's fuel and tolls across his 24 operating days | **below the line, never inside the 46,000** |
| Deposit | in cash position, **not** in any of the above |
| Two balances | `he owes 2,000 / you owe 9,000`, net shown but **not applied** until Offset |
| Lost-day value | `20,000` |
| Fuel efficiency, lease days | **"not available"**, not `0` |

**G-2 — One accident (§7.2).** Car at 70,000/month, accident 8 July, 12 days off road, treatment = **extend**.

| | July | August | September |
|---|---|---|---|
| Repairs | 70,000 | 25,000 | — |
| Recovered | — | 20,000 | 60,000 |
| Pending recovery shown | 60,000 | 60,000 | — |
| Rent | normal | normal | normal, term now ends 12 days later |

Net cost `15,000`, findable as a single number a year later. Insurance: claimed `75,000`, excess `15,000`, received `60,000`. **No revenue lost** — days given back as time.

**G-3 — Mileage on an open-ended rental (§7.3).** From 12 Jan, 100 km/day, 25/km excess.

| Period | Days | Rent | Allowance | Driven | Expected |
|---|---|---|---|---|---|
| 12 Jan–11 Feb | 31 | 70,000 | 3,100 | 3,240 | **3,500** |
| 12 Feb–11 Mar | 28 | 70,000 | 2,800 | 2,650 | **nothing**, 150 km forfeited |
| 12 Mar–11 Apr | 31 | 70,000 | 3,100 | *no reading* | assessed with next |
| 12 Apr–11 May | 30 | 70,000 | 3,000 | 6,400 combined | **7,500**, split `152 / 148`, marked estimated |

The last row is fully derivable and every step is an assertion: combined allowance `3,100 + 3,000 = 6,100` · driven `6,400` · over by `300` · at 25 per km = **`7,500`** · apportioned by days `300 × 31/61 = 152` and `300 × 30/61 = 148`, which **must sum to 300** (INV-26).

**The rent column never moves.** That is the assertion that catches anyone who "fixes" the inconsistency in §6.12.

### 9.2 Property tests

| Test | Property |
|---|---|
| **Mileage inequality** | ∀ `d1,d2,A1,A2 ≥ 0`: `max(0,d1+d2−A1−A2) ≤ max(0,d1−A1) + max(0,d2−A2)` — INV-9. *Verified analytically; the test guards the implementation, not the maths* |
| **Split closure** | Any split of `X` into `n` parts sums to exactly `X` — INV-26 |
| **Period tiling** | Generated periods for any start date and frequency are contiguous, non-overlapping, and cover every date — §1.1 |
| **Allowance** | `allowance = limit × (end − start + 1)` for every generated period — INV-8 |
| **Balance separation** | No sequence of operations moves both driver balances except an Offset — INV-3 |
| **Closed-period immutability** | No operation changes any figure inside a closed period — INV-10 |
| **Message uniqueness** | Concurrent enqueues produce exactly one message row — INV-11; concurrent or redelivered queue jobs for one row produce at most one automatic attempt — INV-46. *Reworded v1.1.22: "exactly one send" was more than a unique index can prove* |
| **No floats** | Static check: no float type reaches a money field, including through JSON — INV-20 |

### 9.3 Adversarial scenarios — the ones that will actually break it

| # | Scenario | Must produce |
|---|---|---|
| A-1 | Book a trip on a car already on a monthly rental for those dates | Refusal **before** the conflict exists (INV-1) |
| A-2 | Confirm 9 days of backlog in one pass, with a rate change 5 days ago | Correct per-day rates via effective dating (F-4.3), not today's rate applied to all |
| A-3 | Reverse a receipt whose confirmation message already went out | Payment reversed, arrears restored, reminder re-armed, message log untouched, correction flagged as owed (F-8.2) |
| A-4 | Close a lease with an incident still open and a deposit held | Closure allowed, incident stays open, summary says so, deposit enters `hold_window` |
| A-5 | Fine arrives 3 weeks after closure, during the hold window | Charge lands on the closed lease, offsets the held deposit (F-8.4 + F-2.7) |
| A-6 | Fine arrives after the deposit was released and the customer has vanished | Outstanding balance, then write-off (F-8.3), no phantom on receivables |
| A-7 | Bank 300,000 that counts as 297,000, from a week of pooled handovers | Discrepancy on the **banking event**, unattributed, with the bearer chosen (INV-23) |
| A-8 | Driver quits owing 30,000 with a 25,000 deposit | Deposit applied deliberately, 5,000 written off, recovery link retained if he ever pays (INV-15) |
| A-9 | Odometer reading missing for two consecutive periods, then one arrives | Three-period combined assessment, estimated split, prior provisional reconciled not rewritten |
| A-10 | Two managers confirm the same day simultaneously | One record; the second sees the first's result, not a duplicate |
| A-11 | Insurance expired, manager starts a rental anyway | Warned at F-2.1, proceeds, and the override is **recorded** (U-7) |
| A-12 | Charter cancelled after the daily cards were already paused | Cards restored for those dates, advance refunded or retained as a recorded choice |
| A-13 | Alternate-day bus, full month | Lost-days report counts only pattern days (§4.2) |
| A-14 | Linked driver opens the app | Sees only his own record; a crafted request for another driver's data is refused (INV-25) |
| A-15 | Same driver: 6 shortfall days and an unpaid charter fee | Two balances, net shown, nothing moves until Offset (INV-3) |
| A-16 | Month closed, then a repair invoice for that month arrives | Posts to the open period with `belongs_to_period` back-reference; closed month unchanged (INV-10) |
| A-17 | Customer pays two months in one transfer, one of them part-paid already | Oldest-first preview, correct residuals, confirm before save (§6.5) |
| A-18 | Excess of 10 km with the auto-waive threshold set | Never surfaces, and still appears in the annual goodwill total (UC-77) |
| A-19 | Go live mid-month with a live lease started the 12th, a driver 12,000 behind and 40,000 in a pocket | Billing periods land on the 12th, arrears age from their real dates, nothing appears in any P&L (W-51) |
| A-20 | One lease ends and another begins on the same date | The changeover day belongs to the incoming lease; neither double-booked nor lost (INV-29) |
| A-21 | Charter runs 28 Jul – 3 Aug, closed 5 Aug | Whole income in August, undivided; the trip's own P&L unchanged (INV-30) |
| A-22 | Manager fills the bus from his own pocket on a lease day | Business owes him the money **and** the cost stays out of profit as borne by the driver (INV-27) |
| A-23 | Auto-waive threshold left blank | Nothing is waived. A forgotten setting must not forgive every excess (W-43) |
| A-24 | Manager attempts a write-off, a receipt reversal and a period close | All three refused; each is an owner action (W-49) |
| A-25 | Mileage package edited after a lease was agreed under it | The lease keeps its own terms — the ones the customer was messaged (F-1.9) |
| A-26 | Driver settling weekly by agreement, checked on a Thursday | Not in arrears; ageing runs from the agreed settlement point (UC-78) |
| A-27 *(added v1.1.15)* | A user in two businesses sends a header naming a third | 404, never 403 (INV-39) |
| A-28 *(added v1.1.15)* | A valid token plus a header naming business A is used to request business B's data | 404 — the header narrows, it never grants (§2.4 step 5) |
| A-29 *(added v1.1.15)* | A header names a business the identity was just revoked from | 404, indistinguishable from a business that never existed (INV-39) |
| A-30 *(added v1.1.15)* | No header sent, and the identity holds two or more memberships | `BUSINESS_NOT_SELECTED`, never a guessed default (§2.4 step 5) |
| A-31 *(added v1.1.15)* | A linked driver in two businesses opens the app with business A selected | Reads only his own driver record in A — his own record in B is unreachable while A is selected, exactly as if B did not exist (INV-25, INV-39) |
| A-32 *(added v1.1.15)* | Two concurrent business-creation requests from an identity at its 4th active ownership (allowance 5) | At most one auto-approves under the allowance; the race is a recorded, accepted gap (`PLATFORM-ADMIN-AND-MULTI-BUSINESS-DESIGN-2026-08-17.md` decision 20) — never both silently exceeding it undetected |
| A-33 *(added v1.1.15)* | A platform admin's own credentials are used against any business endpoint | Refused structurally — `platformAdminMiddleware` never resolves a `businessId`, so there is no request shape by which one is acquired (INV-38) |
| A-34 *(added v1.1.22)* | WhatsApp accepts a send, the reply is lost, and the queue redelivers the job | No second automatic attempt; the attempt reads `unknown` and surfaces (INV-46) |
| A-35 *(added v1.1.22)* | The worker disappears between claiming a message and recording the send | The sweep marks the attempt `unknown`; the message never returns to `queued` (INV-46) |
| A-36 *(added v1.1.22)* | A rent reminder queued at 19:59 reaches a worker at 20:01 | Not sent; waits for 08:00 (INV-47) |
| A-37 *(added v1.1.22)* | A lease is started at 23:00 and the post-commit publish fails | The confirmation still goes — by the next sweep — and the window never delayed it (F-10.3) |
| A-38 *(added v1.1.22)* | The verification delivery report arrives before the held lease confirmation's row commits | The confirmation is released by the next sweep, never stranded (W-71) |
| A-39 *(added v1.1.22)* | A customer's number changes while verification is pending, and the old number's delivery report arrives late | The new number stays unverified; held money messages stay held (INV-48) |
| A-40 *(added v1.1.22)* | The re-arm step for one payment correction runs twice — a retried request or a replayed job | One new reminder round, not two; the old round's unsent reminders stopped once (INV-49) |
| A-41 *(added v1.1.22)* | WhatsApp reports `read`, then `delivered`, then `read` again, for an attempt whose send is not yet recorded | Reports held until the attempt is recorded, then applied; final outcome `read`; one log event per real change (INV-50) |
| A-42 *(added v1.1.22)* | A delivery report arrives on business A's number carrying a provider id that belongs to business B's attempt | Applied to neither business; kept in the inbox as unmatched (INV-51) |
| A-43 *(added v1.1.32)* | The owner shortens the deposit hold from 30 days to 10 while one deposit is already being held | The held deposit keeps its 30-day release date; the next deposit held gets 10 (INV-52) |
| A-44 *(added v1.1.32)* | The owner raises the waiver limit to 5,000 after a 3,500 excess was already charged | The 3,500 stays charged; the next 3,500 excess is waived automatically and counts in goodwill given (INV-52, UC-77) |
| A-45 *(added v1.1.32)* | A manager sends a crafted request to raise the waiver limit | Refused (§2.3); nothing written — otherwise he could raise his own waiver ceiling |
| A-46 *(added v1.1.43)* | A repair bill dated the day before the vehicle was archived arrives a week later | Recorded on that vehicle; the same bill dated the day after the archive is refused, with the reason (INV-53) |
| A-47 *(added v1.1.43)* | A rental is started on one phone while the vehicle is archived on another | Exactly one succeeds; the other is refused and says why (INV-53) |
| A-48 *(added v1.1.43)* | A customer pays the last rent after the vehicle has been archived | Accepted and allocated as usual (INV-53) |
| A-49 *(added v1.1.43)* | A repair bill for an accident of the 8th arrives on the 20th, the vehicle having been archived on the 10th | Recorded, when entered against that incident; the same bill entered without it, or against another vehicle's incident, is refused (INV-53) |
| A-50 *(added v1.1.43)* | A daily lease agreed until June is no longer wanted in January, and the vehicle is to be archived | The archive is refused and says to end the daily lease; it is ended today; the archive then goes through (F-4.8) |
| A-51 *(added v1.1.50)* | A car is rented to Nimal until 31 March and somebody starts a rental for Kamal from 15 March | Refused, naming Nimal and those dates. No rental, rent due or deposit for Kamal exists (F-2.1) |
| A-52 *(added v1.1.50)* | Start is pressed, the answer is lost, and Start is pressed again | One rental, one rent due, one deposit. The second press says the rental is already started and offers to open it |
| A-53 *(added v1.1.50)* | Two phones start a rental on one car at the same moment | Exactly one is recorded |
| A-54 *(added v1.1.50)* | Nimal brings the car back on the 31st, his last day, and Kamal takes it that afternoon | Kamal's rental starts on the 31st and that day is his. Starting it on the 30th is refused (A-20) |
| A-55 *(added v1.1.50)* | A rental is started over a day a trip has, 200 days ahead | Refused, naming the trip |
| A-56 *(added v1.1.50)* | A rental is started on a car a driver has on daily lease | While the car is still set to daily lease: refused, because it is not set to monthly rental, and no driver is named (F-1.2). When it was moved to monthly rental and a daily lease still has some of those days: refused, naming the driver and the day, and, when the app has a way to free them, which: skipping the days, ending the daily lease, or recording the day as not run (F-2.1, v1.1.75) |
| A-57 *(added v1.1.50)* | The wrong car is rented out by mistake, closed the same day, and the right rental started on it that day | It starts |
| A-58 *(added v1.1.50)* | Two rentals already overlap from before the rule | Both stay as they were. Either can be closed; a third over them is refused |
| A-59 *(added v1.1.50)* | A rental is started for next July by a slip, with no end date, and the right one is then started from today | The right one is refused, saying the other has not begun and to open it to cancel it. It is cancelled: nothing is owed, its deposit is in Deposits to release, and the right one starts (F-2.6) |
| A-60 *(added v1.1.50)* | That rental's customer has already paid something towards it | The cancellation is refused and nothing changes. The payment is corrected by that amount and the rental is cancelled; recorded again, the money goes towards what they owe next (F-2.6) |
| A-61 *(added v1.1.50)* | A cancelled rental's cancellation entry is undone, a late fee is put on its due, it is renewed, or an incident opened before extends it | Each is refused, saying the rental was cancelled before it started. Its due stays at nothing and its days stay free (F-2.6) |

---

## 10. What the data model must not lose

§9.2 of the source document lists seven links. All seven, plus what this document adds:

| Link | Breaks if dropped |
|---|---|
| Recovery ↔ write-off | A loss and an unrelated windfall in different months (INV-15) |
| Correction ↔ original receipt | Two unrelated amounts in the audit trail (INV-21) |
| Discrepancy ↔ banking event | A pooled shortfall guessed onto a driver (INV-23) |
| Message ↔ the record it concerned | "What was this person actually told" becomes unanswerable (F-10.4) |
| Incident ↔ its costs and recoveries | The net cost of one crash is unrecoverable (F-3.4) |
| Ownership share ↔ effective dates | Last year's split changes when someone buys in (INV-16) |
| Reading ↔ how it was obtained | A photo and a spoken number carry equal weight in a dispute (INV-19) |
| **Late fact ↔ the period it belongs to** | W-35 collapses; the open month is silently wrong (INV-10) |
| **Cost ↔ borne-by *and* paid-by, separately** | The manager paying for the driver's fuel becomes either his expense or the business's (§1.5, W-48) |
| **Day record ↔ both earned and received** | A cheap day and an unpaid day become indistinguishable forever (INV-2) |
| **Every record ↔ business_id** | Costs with no vehicle have no home (INV-24) |
| **Rate/terms ↔ effective dates** | Recomputing any past month gives a different answer than it did |

---

## 11. Resolved questions and phasing

### 11.1 The nine open questions — all resolved

Every one carried a recommendation in v1.0. All nine were adopted as decisions in use-cases v1.2 and are marked ⚑ proposed there — reversible, but no longer blocking.

| ID | Was blocking | Resolved as |
|---|---|---|
| **OQ-1** | Schema root, permissions | **W-39** — one business, shares per vehicle. `business_id` never blank, `vehicle_id` is |
| **OQ-2** | Sign-up and linking | **W-42** — manager issues a linking code; the driver enters it. Never driver-initiated |
| **OQ-3** | F-2.4, day one | **W-43** — a blank threshold means **zero**, waive nothing |
| **OQ-4** | Monthly reporting | **W-41** — trip income recognises on the closing date (INV-30) |
| **OQ-5** | F-2.1, F-3.4 | **W-44** — customer deposits top up and part-apply like the driver's, with the top-up offered at the moment it is drawn down |
| **OQ-6** | Template submission | **Closed 31 Jul 2026 — Sinhala.** The second template language, supplied by the owner (W-22) |
| **OQ-7** | F-10.3 scope | **W-45** — replies out of scope, with an auto-reply saying so and giving a number that is monitored |
| **OQ-8** | INV-1 | **W-46** — a lease ends the day before the next begins; a same-day handover belongs to the incoming lease (INV-29) |
| **OQ-9** | F-5.1 | **W-47** — one driver per trip in v1. A second is paid as a driver payment with no trip attached |

**Nothing is outstanding.** OQ-6 closed on 31 July 2026: the second language is **Sinhala**. The excess-mileage threshold was never open in the dangerous sense — W-43 gives it a safe default of zero, so a forgotten setting waives nothing rather than everything.

### 11.2 Phasing — corrections adopted

The four corrections proposed in v1.0 were **adopted in use-cases v1.2 §9.1**. They are recorded here because the reasoning is what stops them drifting back:

| Item | Was | Now | Why it could not wait |
|---|---|---|---|
| **Period close (F-9.1)** | Phase 2 | **Phase 1** | W-35 is written in terms of "the currently open period" and "a settled month". Phase 1 had both concepts and no mechanism |
| **Paperwork expiry (F-10.1)** | Phase 2 | **Phase 1** | The use-case document already argued this in its own closing note, then scheduled it second anyway |
| **Condition photo capture (F-2.1, F-2.6)** | Phase 3 | **Phase 1** | UC-80 in phase 2 sends the photos with the confirmation. Only capture moves; side-by-side comparison stays in phase 3 |
| **Audit trail (F-8.6)** | absent | **Phase 1** | Retrofitting audit onto money tables holding live data is materially harder than building it in, and §2's arrangement needs it from the first month |
| **Link a driver's own account (F-1.8)** | Phase 2 | **Phase 1** *(v1.1.3)* | Not a change of mind about the driver's own screen — it moved because **F-1.4 did**. UC §9.1 found that UC-03 (share a vehicle with a manager, always phase one) and UC-07 (a driver's own view, phase two) are the same unanswered question: how does a second person get an account at all. W-57 answers it once, for both, so building one without the other leaves half a mechanism live and the other half stubbed |

## 12. Change control

This document and `use-cases.md` move together. Any change to a **decision** (`W-nn`) or an **invariant** (`INV-n`) requires:

1. The decision updated in the use-case document with its rationale.
2. The affected flows updated here.
3. The affected golden fixture in §9.1 updated — **and if a fixture number changes, that is the signal to stop and re-read why it was that number.**

The three walkthroughs exist to prove the model reconciles. They are the closest thing this project has to a specification that cannot argue back.

---

## 13. What changed in v1.1

Driven entirely by `use-cases.md` reaching v1.2. Nothing here originates in this document.

**Nine flows gained a real use case.** v1.0 marked them *(new)* because the behaviour existed only here:

`F-0.1`→UC-08 · `F-0.2`→UC-09 · `F-1.2`→UC-94 · `F-1.5`→UC-95 · `F-2.8`→UC-19 · `F-8.5`→UC-96 · `F-8.6`→UC-97 · `F-9.1`→UC-98 · `F-9.3`→UC-99

Traceability now closes in both directions: no use case without a flow, no flow without a use case.

**All nine open questions resolved** (§11.1), each as a ⚑ proposed decision in the use-case document. One value remains genuinely open — the second template language — and it blocks nothing in the build.

**Added**

| | |
|---|---|
| §1.4 | The two kinds of period. Any bare `period` identifier is now a defect (W-40) |
| INV-27…INV-30 | borne-by ≠ paid-by · audit trail on money tables · lease boundary day · trip recognition |
| F-1.9 | Mileage packages, with the rule that a lease keeps its own copy of the terms |
| F-7.6 | Partner current account — the page that finally consumes UC-02's stored contribution gap |
| §9.1 G-3 | The combined-allowance derivation spelled out, so every step of the 7,500 is an assertion rather than a result |
| A-19…A-26 | Eight adversarial cases covering opening balances, the boundary day, month-spanning trips, the borne-by/paid-by split, the blank threshold, manager permissions, package edits and weekly settlers |

**Changed**

| | |
|---|---|
| F-4.5 | Was a variation of UC-35; now cites UC-37 as a first-class use case, with the weekly-settler ageing rule |
| F-9.2 | Six one-line reports became the full catalogue, UC-70…UC-79, each with what it counts and when it degrades |
| §4 | Reframed as provenance — both contradictions are fixed at §1.2 of the use-case document |
| §11.2 | Phasing corrections became confirmations; v1.2 adopted all four |
| §1, §2.2, §2.3 | Unsourced assertions now cite W-54, W-39 and W-49 |

**Unchanged: every figure in §9.1.** The three golden fixtures still hold the numbers they held in v1.0, which is the check that all of the above was safe.

---

## 14. What changed in v1.1.1 — independent review

An independent validation pass against the data model found three blockers, six schema-vs-flow gaps and three usability risks. All were valid. What changed here:

**Blockers — the system could not have run without these**

| | Fix |
|---|---|
| No accounting period existed at setup | F-0.1 creates the first period **and** the settings row. Every money record requires an open period; without one the first expense fails on a constraint |
| Closing a month left no open period | F-9.1 creates the successor in the same transaction. A close with nowhere to post next is a close that breaks W-35 |
| Rent dues were never raised | F-2.1 gained the monthly system step that raises each period's due — the invisible step between "lease created" and "tap the due" |

**Gaps**

`F-2.1` deposit writes a movement, not just a deposit · `F-5.1` future trips have no day records to pause, and the two paths are now spelled out · `F-8.5` void coverage stated per table, including why day records move state instead · `F-4.2` the one-tap confirm is four inserts in one transaction.

**Usability**

`F-4.2` a missing day card is created on confirm, so an unattended job stops being a prerequisite for the most-used screen · **`F-4.6` is new** — §4.3 promised a two-minute weekly catch-up that per-day confirmation could not deliver · `F-0.2` opening balances can be saved as a draft and finished later.

**Also** the home screen has a stated priority order (§7), the calendar links into booking, and the printed slip shares via an expiring signed link.

The review's one recommendation not taken: it suggested tracing incident-driven lease extensions through the audit log. A `lease_extension` record was added instead — "why does this lease run twelve days long" is a dispute question, and inferring it from two timestamps is not an answer.
