# UI/UX Guidelines

**Status:** v1.39 — **M-50: one of several waiting days is answered by itself (GAP-398, 2 Jan 2027).** The card with "Confirm all" gains a second button, **Record a day by itself**. It opens the list of days, and the one chosen shows its own day card below the list. The answered day leaves the count and the total, and the group keeps its card, place and height, even with one day left. §7.2 says how this differs from its first drawing. The buttons of every day card now tell a screen reader whose day they are for, and wrap instead of running off the screen at a large text size. **Declined** (reasons in M-50): a day card for each day on Home, a day card for the last one left, closing the sheet by itself, opening it on the oldest day.

**v1.38** — **M-57: a payment is sent only once its preview could be read, and is always told (GAP-392, 1 Jan 2027).** Two quick taps on the pad's Save sent a payment whose preview had only just come up. With many dues the sentence that it may have been saved was off the screen, and so was Confirm. A payment held with no connection and sent after its sheet was closed never said that it went somewhere else. All three are put right, and a due whose rest was waived or written off since says so. §6.4 `Toast` is now above the tab bar, as it was always described; one that stays until it is put away is new, and none is drawn on a screen that takes an entry. **Declined** (reasons in M-57): greying Confirm for the first half second, asking for the whole list to be scrolled before Confirm works, saying it only when the sheet is next opened. **Not done:** the same two taps on other forms (M-57 says which).

**v1.37** — **M-57: a payment tried again shows what it is, and a sheet left open looks again (GAP-317, GAP-319, 1 Jan 2027).** After a lost answer Collect payment previewed the second try on the newest dues, so July's payment read *"12 Aug settled"*. The same payment again now keeps the preview it was first sent with, and when the service answers the sheet says where the money went before it closes. A sheet open when the person comes back to the app reads what is owed again; only a change that alters the preview sends it back to the amount. Nothing looks different while every answer comes and nobody else changes the dues. **Declined** (reasons in M-57): closing on a retry that is saved, naming the payment that changed the dues as certainly this one, holding the retry until the dues are read, sending a version of the dues.

**v1.36** — **M-61 and M-28 together: a session that ends while entries wait (GAP-347 with GAP-343, 1 Jan 2027).** Two gaps showed when the two rules met. An entry refused because the sign-in had lapsed counted as told once its refusal had been drawn, though the screen was put away a moment later; it is now said at the next sign-in. What one person had entered could keep the figures on screen for the next, where the app starts again in the same page; signing out now forgets it. M-61 also says what becomes of the sign-out question and of the sheet of lost entries when the session ends behind them. When that question closes over *"You've been signed out."*, keyboard focus goes to those words, which are now a heading, and the next Tab is **Sign in**. Nothing looks different otherwise. **Declined** (reasons in M-61): keeping the waiting entries for the same person to send after signing in, asking before **Sign in**.

**v1.35** — **M-61, M-12: a waiting entry is not lost without a word (GAP-347, 31 Dec 2026).** Signing out or changing business threw away entries the person had been told were waiting. Both now ask first, naming how many and which, with staying as the main button. An entry lost with nobody asked, because the sign-in lapsed or the page went, is said at the next sign-in, to the person who saved it and nobody else. A waiting entry goes only to the business it was saved under. The fuel sheet has its vehicle at every opening (§7.3). Nothing looks different while nothing waits. **Declined** (reasons in M-61): sending the entries before leaving, keeping them on the device to send later, naming amounts, a third button. Versions 1.31 to 1.34 belong to changes made alongside this one.

**v1.34** — **The sheets that change a daily lease say which one (GAP-323, 31 Dec 2026).** *Change driver*, *Change the daily lease amount*, *Skip daily lease day* and *End daily lease* open with the driver and the dates of the daily lease they act on. ⚑ With one running it is that one, with **Change** beside it when others are agreed; only with none running and more than one agreed is there a choice to make before Save works. §7.10 has the words, and §6.3 the picker it reuses. **Declined:** *asking whenever there is more than one* — it guards against a line nobody read, at 2 more taps on every skip and change (FL v1.1.66 has the counts). *A line in each sheet's title* — a driver's name and two dates do not fit it at 360px. *A new control of two buttons* — `EntityPicker` already shows a name with a line under it, and there can be more than two. ⚑ End leaves the date of one not begun for the person to set, so an untouched tap ends nothing but the one running. *Filling in its first day* — one tap fewer, and the wrong daily lease cut short if the name is not read. Versions 1.31 to 1.33 are held by work made alongside this.

**v1.33** — **M-56, M-61: every money sheet the server can recognise a repeat from sends a repeat key (31 Dec 2026, GAP-279).** After a lost answer, trying again from the same sheet is one entry, and once it is saved the next opening says nothing. Fourteen more requests, on fifteen sheets, join GAP-274's six. Voiding, settling a loan, a driver's first deposit and the closing of a rental carry none and still say that an entry may have been saved. Nothing looks different otherwise. **Declined** (reason in M-61): a new key when the entry is changed. Versions 1.31 and 1.32 are held by work made alongside this.

**v1.32** — **M-28: a read that worked once and then fails keeps what it showed, and says that it is old (GAP-321, GAP-343, 31 Dec 2026).** Good figures, and a filled-in form, gave way to an error when a quiet re-read failed. They now stay, under one row that says when they were read. Coming back to the tab after a save with no answer no longer takes the entry or the sentence away (M-58). Home's list of today's daily leases is kept by its date (GAP-349, part a). **A form that sends a figure it took from a read waits while that read is old**, and says so; every other form saves, with the old figure beside it called old. A read stays old until it works. A filled-in figure that changes says what it was. Signed out, the figures go from the screen. M-51, M-58, M-61, §6.4 and §9.5 follow. **Declined** (reasons in M-28): a line on every section, the row at the top of every screen, old dues in Collect payment, keeping a record the service says is gone, holding every action, or every form, while any figure on screen is old, keeping figures on screen after being signed out. v1.31 is held by work made alongside this.

**v1.31** — **M-62: closing a rental says when rent for later months is no longer owed (GAP-310, 30 Dec 2026).** A line on the closure summary for each thing the close did, and **Not charged** on the rental's screen for a month that began after its last day, which used to read "Paid". Why a closing step was refused is brought into view (GAP-354). No new component. **Declined** (reasons in M-62): a warning before Stop the clock, and hiding the due.

**v1.30** — **M-61: what is saved is what was on screen when Save was tapped (GAP-280, 30 Dec 2026).** An entry saved with no connection was sent as whatever its sheet held when the connection came back. The whole request is now fixed at the tap, on every sheet. A sheet opened again while one waits starts empty with Save working, and says one is waiting; both are sent, in order. M-56's line gains the words for this. M-56 and §9.4 follow. Nothing looks different while nothing waits. **Declined** (reasons in M-61): the offline banner, a line on Home, sending all at once, naming the amount, bringing back a refused entry's details, holding Save everywhere, new repeat keys.

**v1.29** — **M-60: a rental refused because one is already there offers to open it (GAP-278, 30 Dec 2026).** Start answers with whose rental it is and its dates, and an **Open that rental** button. Everything on screen is read again. A rental that has not started can be cancelled from its own screen. §7.4 follows. **Declined** (reasons in M-60): opening it without being asked, and disabling Start after a lost answer. Versions 1.26 to 1.28 and M-57 to M-59 are held by work made alongside this.

**v1.27** — **M-58: today turns over at midnight, and a save with no answer may have been saved (GAP-271, 30 Dec 2026).** A tab left open kept the day it was opened on, and a lost answer looked like a failure. A screen now takes the new date once the next tap has done what it was for; an open sheet keeps its date, its choices and what was typed. The fuel sheet shows its date (§7.3). A save with no answer says it may have been saved, and what is on screen is read again once the server answers (§9.5). **Declined** (reasons in M-58): moving an open sheet's date, a note that the day has changed, a midnight timer, last month's figures under a new month's heading, reading again at once, reading behind an open sheet, separate words where trying again is safe. v1.26 and M-57 are held by work made alongside this.

**v1.26** — **M-57: a due shows what is still owed, and a preview never changes under the thumb (GAP-263, GAP-290, 30 Dec 2026).** A part-paid due on the lease and trip screens reads *"Rs 30,000 still owed of Rs 70,000"*. `AllocationPreview` says **part paid** where a line leaves something owed, and names each due's kind, because the list is now all the customer's dues. Collect payment holds Confirm while the dues are being read, and goes back to the amount if they change. M-56's *"Your last entry was saved."* also covers that wait. **Declined** (reasons in M-57): showing only the original amount, letting the preview follow the new list, filling the amount in from the old list.

**v1.25** — **M-56: a money sheet opened again during a save says what became of the last entry (GAP-274, 29 Dec 2026).** It opens empty with its Save disabled, which alone reads as "it was lost, enter it again". One line now says the last entry is still being sent, then that it was saved. Quick payment, Pay driver and Save banking now open empty, as Record expense and Fuel already did; Collect payment does too while a save is unanswered, and otherwise fills in the due it was opened from. **Declined: keeping the typed entry on screen until it is answered** — once saved, it is there to be saved twice. M-53 to M-55 are held by work made alongside this (GAP-264, GAP-265, GAP-266).

**v1.24** — **M-55: an open tab says when a new version is out (GAP-266, 29 Dec 2026).** One line and a **Reload the app** button under the screen, above the tab bar. It never reloads by itself, and it holds back while something is being entered, saved or sent. A photo that failed to send is named beside the button. §6.4 gains `UpdatePrompt` and §12.5 says how a new version is noticed. Nothing looks different until there is one. **Declined** (reasons in M-55): reloading by itself, a row at the top, a dismiss button, an endpoint that reports the version, guessing from a refused save.

**v1.23** — **M-54: focus goes to the new screen's heading, and is never dropped (GAP-265, 29 Dec 2026).** §10 left three cases open and all three are closed: a change of screen, a control that a slow refresh takes away after focus has gone back to it, and the centred dialog and photo viewer, which gave focus back to nothing. A dialog gives focus back only to a button that does nothing but open it, never to one that saves. §6.1 and §10 follow. Nothing looks different until a heading takes focus from the keyboard, when it shows the ring. M-54 lists what was declined.

**v1.22** — **M-53: an archived vehicle is not offered for new work (GAP-264, 29 Dec 2026).** It leaves New trip, the calendar's booking actions, the vehicle's own start actions, the fuel sheet and Home's paperwork warnings. Record expense still lists it, with the word "Archived", because a late cost is allowed (FL ST-1). **Declined** (reasons in M-53): hiding it there too, a disabled row, and a date limit on the date field.

**v1.21** — **M-50: "Confirm all" records only the days it showed (GAP-262, 29 Dec 2026).** The case M-50 recorded as not covered is closed by the server: the request names its days (FL F-4.6). One part remains and M-50 says so: a card of today's that failed before midnight loses its reason when the date changes. Nothing looks different.

**v1.20** — **M-52: the owner's dashboard (GAP-261, 26 Dec 2026).** On a wide screen, *This month* in Review gains the last 6 or 12 months, profit per vehicle, lost days, money owed and its age, what can be taken out and where the cash is, each from a report that already exists. **§14's "additive" rule is amended, not worked around:** by the owner's decision of 26 Dec 2026 the dashboard may be desktop-only, on condition that every figure on it is a figure from a report the phone can open. M-1, §7.8, §11.1, §14 and §15 follow. **Superseded:** M-49's refusal of more than two months. **Declined** (reasons in M-52): a manager's dashboard, write actions, a new endpoint, lost days per vehicle, a separate screen, a cash total.

**v1.19** — **M-51: every report can be downloaded as a spreadsheet and printed (GAP-260, 26 Dec 2026, owner's decision).** On a wide screen a report gains **Download CSV** and **Print**. The file and the page say what the table says, in the report's own order. §14's print paragraph now says what a printed report must hold. The phone's screens are unchanged. **Declined: an Excel `.xlsx` library** — a CSV opens in Excel, and the library is a large dependency for formatting nobody asked for. **Declined: a PDF made by the server** — the browser makes one from the same page; UC-99 records why the deferral stands. **Declined: downloading or printing the sorted view** — a sort is a view (M-48), and two people with one file name must hold one file. **Declined: the buttons on a phone** — the owner chose wide screens only, and every figure is still on the phone. **Declined: buttons on an empty report** — a file of headings alone cannot be told from one that failed.

**v1.18.6** — **M-48 and M-49: a vehicle that was not there yet no longer reads Rs 0 (GAP-251, 26 Dec 2026).** The API now says when each vehicle's first entry was, so the limit M-49 recorded is gone. Three cases, three wordings: not in the fleet yet, no entries yet, and "Nothing earned or spent" for a real Rs 0, which replaces "No activity yet". **Declined: keeping "No activity yet" for the zero** — it is false of a charge waived in full on time.

**v1.18.5** — **A manager who types an owners' address is sent to Home (GAP-255, 26 Dec 2026, the owner's decision).** §3.1 now says it: Review and the four owner-only reports. Until now it was only a reading of §1.1, §3.1 and UC-03, and the pages opened with a failed read. *Declined:* a "you don't have access" page, as Settings shows (M-42) — the owner chose Home, and a screen no menu offers a manager needs no explanation; changing Settings to match, which was not asked for and is left as M-42 has it; and hiding all of `/reports`, since a manager reads the other reports (W-59).

**v1.18.4** — **The Vehicles list says when a vehicle is archived (GAP-258, 25 Dec 2026).** The row carries the same word and badge as the vehicle's own screen, on a phone and beside the detail (§14). An archived vehicle was in the list already and looked like a working one. **Declined: hiding archived vehicles, or a "Show archived" control** — the owner's decision, 25 Dec 2026: label the row. **Declined: muted text on the row** — the word says it, `ink-muted` is under 4.5:1 on a chosen row in the light theme (4.17:1 measured), and the registration is how the vehicle is found. **Declined: moving archived vehicles to the end** — the list stays in the order vehicles were added, so archiving the open vehicle does not move its row. **Declined: an "Active" badge** — every ordinary row would carry a word that says nothing. No new token or primitive; a row for an active vehicle is unchanged.

**v1.18.3** — **M-50: a day recorded on Home keeps its card in place (GAP-253, 25 Dec 2026).** The card used to leave when the list refreshed, which put another driver's "Paid in full" or "Confirm all" under the same finger. §3.2 says so in one line, §6.2 notes the failure message on `DayCard`, and M-47 now says which half of GAP-253 is fixed and which is open. Nothing changes on a phone before a day is recorded.

**v1.18.2** — **Where keyboard focus goes when a sheet closes and its opener has gone (GAP-252, 25 Dec 2026).** §10 said a sheet restores focus to its trigger, and said nothing about a trigger that is no longer there: a menu item, or a button in a sheet that has since closed. §10 now gives the order focus falls back in, when it goes to a new screen instead, when the page may scroll, and the one case still not covered. No new decision, and nothing looks different until a screen's heading takes focus from the keyboard, when it shows the focus ring.

**v1.18.1** — **M-48 and M-49: late lines now add up to the figures above them (GAP-250, 25 Dec 2026).** A waived charge is two lines, the second a minus with the word "Waiver"; customer contributions and write-offs are listed. The caption is unchanged. The report's phone card says "Earned" or "Spent" before each late line, as the Review screens already did, and a vehicle with only a waived late charge no longer says "No activity yet".

**v1.18** — **Vehicles is the second two-pane list (M-46; GAP-248, 25 Dec 2026).** §14 says which vehicle routes keep the full width, and how a chosen vehicle's row differs from a chosen person's. No new decision. Below `lg` nothing changes.

**v1.17** — **M-49: the Review shell's analytical layout, §14's "desktop dashboard" built (GAP-247, 25 Dec 2026).** On a wide screen *This month* shows the fleet's totals, every vehicle as a small multiple on one shared scale, and this month beside last month; *My money* draws its all-time figures as bars beside the amounts. A phone reaches every one of those figures through **Compare with {month}**. Late entries now keep their "Belongs to" label on *This month*, *Vehicles* and the vehicle's own screen; none of them showed it before. §7.8, §11.1 and §14 updated.

**v1.16** — **M-48: the reports' full form on a wide screen (GAP-246, 25 Dec 2026).** §14 asked for a real table with sortable columns and for charts and tables side by side, and left open at what width, what a sort may and may not do, and what order each report starts in. M-48 answers those. §4.1's container rule decides both widths. Under 480px of table width one thing changes: late lines gain a heading.

**v1.15** — **M-47: Home's two panes at `lg` (GAP-245, 25 Dec 2026).** §3.2 and §14 say which section goes in which pane; the primary pane never moves sideways, whatever is on the page. Nothing changes below `lg`.

**v1.14** — **M-46: a list and its detail sit side by side from `lg`, on People first (GAP-244, 25 Dec 2026).** §4.1 gave the two-pane list to `md` in one row and to `lg` in the next, and §14 gave it to `lg`; it is `lg`, and §4.1's `md` row now says one column. M-46 records why, what each pane owns, and what happens when a window crosses the breakpoint. Below `lg` nothing changes.

**v1.13** — **M-45: the wide-screen shell, finished to what §3.1 and §14 already asked for (GAP-243, 25 Dec 2026).** The `lg` rail and the content measure had shipped with GAP-124a; four things had not. `＋` was still in the middle of the rail rather than at its top; the rail came last in keyboard order though it is drawn first; a toast opened as a third column beside the screen; and every sheet ran the full width of the window. M-45 records the numbers §4.1 left open. Below `md` the layout is unchanged; the one difference there is that a tab bar button now shows the app's focus ring when reached by keyboard.

**v1.12.8** — **M-44 corrected after GAP-231's second review, 24 Dec 2026.** The Settle / Top up row sat one card gap (12px) below the last movement's Void, under §5's 16px beside a destructive target; it now sits 16px below. The driver screen no longer offers "Record deposit movement" for an archived driver — a top-up would refill an archived party's deposit, which FL INV-35 now refuses. No new token or primitive.

**v1.12.7** — **M-44: a customer's deposits are on the customer screen (GAP-231, 23 Dec 2026).** M-37 sent each Deposits-to-release row to "that party's own detail where the deposit already lives" — true for a driver, untrue for a customer, whose screen showed no deposit at all, so a mistaken closure or release movement on a lease deposit had nowhere to be corrected. `/people/customers/:id` gains a Deposits section, built from the same `DepositCard` the driver screen now uses (extracted from `DriverActivitySections`, not copied), in the same words. **Corrected the same day after review:** each card also names its vehicle and lease dates (and, on hold, "Due back …"), each Void button's name says which movement and which deposit, and the card gains **Top up deposit** and **Settle deposit** so that no Void leaves a deposit no screen can move again (F-2.7). No Void for `applied`/`reduced`, and none at all for an archived customer or driver. No new token or primitive.

**v1.12.6** — **M-43 added (24 Dec 2026, GAP-241): condition-photo capture (W-30) is wired into F-2.1 step 6 and F-2.6 step 5 reusing `PhotoCapture`, and a read-only `ConditionPhotos` gallery (§6.4) shows each set at the close as evidence for the deposit decision.** Capture is optional (U-2); the paired side-by-side comparison stays in the second phase (§15) — this ships the grouped gallery, the minimum that makes the photos usable as evidence before P14's WhatsApp send exists. The thumbnail/lightbox fetch-and-decode is extracted and shared with the receipt viewer (one copy). **The M-number collides with other unmerged branches and is reconciled at merge.**

**v1.12.5** — **M-42: the first Settings screen — the business's four working figures (GAP-240, 24 Dec 2026).** `user-flows.md` F-1.13 gave them a writer; this is where it lives. Under More, as §3.1 already listed, at `/settings` — no new tab. §3.3's route map and §7.10 gain their rows; §9.6's vocabulary rule decided the labels, since the column names (`auto_waive_threshold_minor`) are exactly the words §9.6 keeps out of the interface.

**v1.12.4** — **§7.12: a loan sheet that finds its loan closed says so** (GAP-238 fourth review). The server reads Rs 0 left for every closed loan, so the *Close the loan* sheet took a refetched closed loan for a paid-off one — after a settlement whose answer was lost, it read "this loan is fully paid … nothing is waived" with a live button. *Paid in full* is now an open loan's state only; a settle, payment or (for an ordinary payment) void sheet whose loan the latest read shows closed says **{lender} · settled and closed on {date}**, what that means for what it was about to do, and offers only **Done**. Decided 24 Dec 2026.
**v1.12.3** — **§7.12: settling states its premise, and no answer is never "nothing was saved"** (GAP-238 third review). Every *Settle and close* / *Close the loan* sends the remaining-to-pay the sheet showed; if another device recorded or voided a payment meanwhile, the server refuses (FL F-12.3, v1.1.30, `LOAN_REMAINING_CHANGED`) and the sheet says what is left now, in the server's figure, and refetches — a stale *Paid in full* card can no longer close a loan that still owes, waiving all of it. A write that got no answer now says it **may or may not have been saved** and to check the loan first, and refetches the loan, because a lost response looks the same as a lost request and a loan payment sent twice is recorded twice. Decided 24 Dec 2026.
**v1.12.2** — **§7.12: a loan its own instalments paid off, sheets that follow a refetch, and a failed connection in words** (GAP-238 second review). A loan at Rs 0 left to pay stays open (FL F-12.3, v1.1.29 — the server never closes one by itself); its card now reads **Paid in full · nothing left to pay** with one action, **Close the loan**, whose sheet asks only for the date — no figure, no waiver wording, no forgiveness tick, which every loan run to term previously had to tick untruthfully. Once closed it reads **Paid in full and closed on X**. Each loan sheet now shows the loan as the latest read has it, not as it was when the sheet opened, so a refusal's refetch reaches the sheet's own header and the *Settle and close* hand-off. A write that never reached the server gets one sentence instead of the browser's own text. The Rs 0 confirmation clears whenever the figure changes. Decided 23 Dec 2026.
**v1.12.1** — **§7.12 corrected to match the shipped loan screens, after an independent review (GAP-238).** No conclusion of M-41 changes; what changed is what the section *says* about a closed loan and about refusals. A closed loan's card now shows **Settled and closed on X · nothing left to pay** with what was paid to close it and what the lender waived — never a *Remaining to pay* figure, because the server returns `0` for a closed loan and the card no longer has to explain one. On a closed loan **only the closing payment offers Void** (INV-36: the server refuses any other with `VOID_BLOCKED`). *Settle and close* at **Rs 0** needs its own confirmation; the sheet states the waived rule before saving. Each refusal is listed with the sentence it becomes. A loan payment in an owner's name is labelled as such on the partner screen and offers no *Void payout* there (the server refuses it). Two review recommendations were declined, recorded in M-41's row. Decided 23 Dec 2026.
**v1.12** — **M-41 and §7.12 added: the vehicle-loan screens (F-12.1 → F-12.4).** The loan flows had a complete backend (GAP-185) and no surface at all, so UC-109's distributable cash could only be right if loans were typed into the API by hand. §7.12 places them on the vehicle's own overview — one **Loan** section showing *Remaining to pay* and *Behind by* per loan, a payments list with its corrections, and four sheets (record a loan, record a payment, settle and close, void a payment). Role gating follows the API exactly: reading is `viewReports` (W-70, a manager sees it), recording a loan is `manageVehicleLoans` (owners only), paying, settling and voiding are `dailyOperations`. Uses §3.3's fixed loan vocabulary throughout; no new component (§6). Declined alternatives are in M-41's own row. Serves `user-flows.md` v1.1.28, which adds F-12 to FL §7's Vehicle row. Decided 23 Dec 2026 (GAP-238).

**v1.11** — **M-40 added, 23 Dec 2026: correcting a driver, customer or vehicle (FL F-1.12, GAP-239).** "Edit details" and "Change history" join each record's actions menu as sheets — no new screen. Only changed fields are sent; a fee or a licence expiry can be removed, not only zeroed; the history reads in the form's own words through `Timeline`, newest first. §6.4's `Timeline` and §7.10 updated to match. Three alternatives declined, recorded in M-40.

**v1.10** — **M-39: the primary action is no longer `position: sticky`.** GAP-171 (25 Aug) fixed a *plain tap* landing on the CTA instead of a form's own last field by reserving real `padding-bottom` around the scroll region's content, sized to the CTA's footprint. A live pass on 28 Aug found the same mechanism still swallows taps in a different shape it doesn't cover: a **short** list (`Show all (N)`) sitting at rest under the CTA's own band, confirmed with `elementFromPoint` hit-testing rather than assumed from a bounding-box measurement. The root cause both share is the CTA sharing the scroll region's own coordinate system at all — a sticky element paints over whatever normal-flow content occupies its band at the *current* scroll position, and no amount of padding tuning closes that for every possible content shape. §4.2's frame changes from "scroll region with a sticky child, reserving scroll-padding-bottom" to "scroll region and primary action as two ordinary flex siblings" — the primary action's row is sized by its own content (`shrink-0`) and the scroll region simply fills whatever height is left (`flex-1`), so scrolled content can never reach the action's band to begin with. `scroll-padding-bottom` and the reserved `padding-bottom` both become unnecessary, not tuned further. Filed and fixed the same day (GAP-199).
**v1.9** — **M-37 and M-38 added, §3.2 gains item 8, and §3.3 fixes the vehicle-loan vocabulary.** M-36a left three bell rows count-only *"rather than inventing a new destination"*; M-37 supplies them, and gives each a **different** answer because checking per row found the three are in genuinely different states — one destination already exists, one is already on the page, and only one needs building. §3.2 gains **loan instalments due** so the bell counts them (UC-107, F-12.4). M-38/§3.3 fix the loan words: `finance` maps to **"Interest and charges"** at the edge, and none of the banned column is caught by `check-forbidden.mjs`, which is precisely why it is written down. Serves `use-cases.md` v1.2.15 / `user-flows.md` v1.1.17. Decided 23 Aug 2026.

**v1.8** — **§5.1's colour table updated to Tactile Ops Phase 1** (`TACTILE-OPS-REDESIGN-2026-08-21.md` §5D) — full cool-neutral/navy palette replacing House Style's warm/terracotta pair, built and passing `guard`/`lint:css`/`typecheck`/tests. Not yet a numbered `M-35` decision — that lands once Phase 8 closes the whole 9-phase redesign; this bump only keeps the token table from lying about what `tokens.css` ships today. Updated 22 Aug 2026.
**v1.7** — **M-36 added: the app bar merges business name and screen title on true top-level screens, and Home gains a needs-attention bell.** M-33's two-bar chrome (business-name strip above `Screen`'s own title bar) stays exactly as specified on any screen reached with a back button; on the 8 screens that are never reached with one, the two collapse into a single two-line bar, saving the vertical space CLAUDE.md's 360×640 constraint makes scarce. The bell is `Home`'s own `Screen.action` — the one top-level screen where that slot is free — badging the same reads §3.2 already specifies, items 1/2/4–7, never item 3's hero card. No new backend: it aggregates data `HomeScreen.tsx` already fetches. Decided 21 Aug 2026.
**v1.6** — **M-34 added: House Style, the first brand-identity revision since §16 left it open.** The owner-manager found the shipped system generic — a fair read, since §5.1's brand blue and §5.2's system-only type stack were both cost trade-offs, not taste. §5.1's palette, §5.2's typography and §5.3's elevation rule all change; the reasoning and the measured numbers behind each are in M-34's own decisions-log entry rather than repeated at each section. Decided 21 Aug 2026.
**v1.5** — **M-32/M-33 added: the admin panel and the business switcher, neither a fourth shell.** §1.1 and §3.1 gain the explicit sentence the platform-admin design's own §11 flagged as necessary — M-3 (three shells, never a fourth) is not being quietly reversed; the admin panel is a platform surface reached from within whichever shell an identity already has, and the switcher changes which business a shell's numbers describe, never the shell itself. The business name moves into `AppShell`'s app bar (§6.1), separate from `Screen`'s own `title`. Mechanises `PLATFORM-ADMIN-AND-MULTI-BUSINESS-DESIGN-2026-08-17.md` §8. Decided 18 Aug 2026.
**v1.4.1** — GAP-134: `Sheet`'s mobile back-button/gesture mechanism changed from a hand-rolled `history.pushState`/`.back()` scheme to the platform `CloseWatcher` API (§3.3, §6.1, M-27's Why column); no conclusion changes, only how it's answered. M-31: the whole-app visual refresh is now a planned, route-wide design-system pass rather than a Home-only polish item. It keeps the mobile-first contract, uses semantic colour/icon/word pairings, and folds the live QA findings on login, Home and desktop stretch into §7.11, §14 and §15. M-30 still stands for `PhotoCapture`.
**Date:** 2 January 2027
**Companions:** `use-cases.md` (intent) · `user-flows.md` (mechanics) · `data-model.md` (schema) · `tech-stack.md` (platform) · `brand-guidelines.md` (identity)

This document owns **surface**: what the user sees, touches and reads. It does not re-decide behaviour — the use-case document owns intent, the flows document owns mechanics, and every rule below is downstream of one of them. Where a rule here contradicts either, they win and this document is wrong.

It exists because the flows document ends with a screen-to-flow map (FL §7) and a single sentence that the map cannot deliver on its own: *"the source document's usability contract is about **where** things live, not just what they do."* U-1 through U-9 are a contract with no implementation. This is the implementation.

**One constraint reframes all of it.** The app is used on a phone, standing next to a bus, at a fuel pump, in the dark, one-handed, often on a mid-range Android on 4G. The desktop browser is where the passive owner reads a dashboard once a month. So: **every phase-1 flow must complete on a 360 × 640 viewport with one thumb, and desktop is a widening of that same code — never a second application.**

---

## 0. How to use this document

| If you are | Read |
|---|---|
| Building a screen | §3 navigation, §6 components, §7 the flow's own spec |
| Choosing a library | §12 the React stack |
| Writing copy | §8 money and numbers, §9.6 the vocabulary lock |
| Reviewing a PR | §2 decisions, §10 accessibility, §13 performance budget — all testable |
| Designing a report | §11 data visualisation |

**Every rule carries an ID.** `M-n` is a mobile/design decision made here; `U-n`, `W-n`, `UC-n`, `F-n` and `INV-n` are references into the companion documents and are never redefined here. If you disagree with an `M-n`, §2 is one table and reversing one entry is one pass — the same discipline the use-case document uses for `W-n`.

**Section references are prefixed, always.** Four documents number their sections from 1, and three of them have a §6 about different things. So:

| Prefix | Means | Example |
|---|---|---|
| `§n` | **This document** | §5.1 is the colour tokens |
| `UC §n` | `use-cases.md` | UC §6.8 is earned-vs-received |
| `FL §n` | `user-flows.md` | FL §1.5 is the reserved vocabulary |
| `DM §n` | `data-model.md` | DM §15 is the report queries |
| `TS §n` | `tech-stack.md` | TS §6 is money in TypeScript |

A bare `§` always means this document. This matters more than it looks: UC §6.7 (who bears a cost) and UC §6.8 (earned vs received) drive two of the most-used mobile interactions in the product, and an unprefixed `§6.7` sends the reader to §6 here, which is the component inventory.

*The rules those references point at are not restated here.* Copying UC §6.7's cost-owner table into this document would create a second copy to keep in sync, and the whole repository is built on single-sourcing with traceability instead.

---

## 1. The design premise

### 1.1 Two front doors, one set of numbers

UC §2 states the fact that decides the whole information architecture:

> **The workload is wildly asymmetric.** One person does 95% of the entry, and another consumes 95% of the reports.

A single interface serving both is tedious for the owner-manager and bewildering for the passive owner. So there are **three shells over one codebase** (M-2), differing in their home screen, their navigation and their default density — never in their numbers.

| Shell | Who | Opens it | Wants |
|---|---|---|---|
| **Operate** | Owner-manager, manager | Daily, 30 seconds | To confirm the bus and log a fill without navigating (U-1) |
| **Review** | Passive owner | Monthly, 60 seconds | One screen per vehicle: earned, spent, my share, anything odd (UC §4.5) |
| **Mine** | Linked driver | Occasionally | His two balances and his statement. Read-only, no writes anywhere (W-3, W-13) |

An owner-manager is both an owner and a manager, and gets **Operate** with the Review screens reachable as a tab — not a mode switch. Nobody chooses a shell; the role does (W-49).

**Added 18 Aug 2026 — two things sit beside the three shells without becoming a fourth one (M-32, M-33).** An identity holding membership in more than one business switches which business's numbers the current shell shows (`user-flows.md` §2.4) — the *shell* is still chosen by role, exactly as above, only now once per selected business rather than once ever. A platform admin's panel is not a business shell at all: it is reached from within whichever shell the identity already has, or stands alone when they hold none — never a fourth tab, never a mode toggle.

### 1.2 The device and the moment

Designing for the *device* is half the job. The other half is the *moment*, and the moments in this product are unusually hostile:

| Moment | What it forces |
|---|---|
| End of the day, driver standing there with cash | One tap must finish it (U-1). No keyboard, no navigation, no waiting on the network |
| At a pump, phone in one hand, nozzle in the other | Two fields maximum at level 1. Big targets. Camera for the receipt, not typing |
| Sunday morning, catching up on five days from memory | Bulk actions and past-dated entry are the normal path, not a recovery path (U-8) |
| Month end, reconciling with a partner | Density and precision matter more than delight. Tables, tabular figures, no truncation of money |
| Once a month, the owner on a laptop | The only place a wide analytical layout earns its keep |

### 1.3 The hardware and network reality

The primary users are in Sri Lanka. 4G is the practical standard, 5G is limited to parts of Colombo, and mid-range Android — the LKR 30,000–80,000 band — is the device to design against, not an iPhone Pro. ([Sri Lanka device/network context](https://blog.ikman.lk/en/mobile-phone-buying-guide-sri-lanka/), [2026 buying guide](https://lankawebsites.com/blog/mobile-gadgets/best-phone-in-sri-lanka-under-50000-2026))

That produces §13's performance budget, and it produces one design decision earlier than that: **the app must be usable while the network is not** (M-12). Not a full offline-first CRDT — the flows are single-writer and the schema already enforces idempotency (TS §4) — but reads cached and writes queued, with the queue visible.

---

## 2. Decisions log

Each is reversible on its own. Entries marked ⚑ are my judgement rather than something the companion documents already implied.

| ID | Decision | Effect |
|---|---|---|
| **M-1** | **Mobile-first is a hard gate, not a preference.** Every phase-1 flow completes on 360 × 640, one thumb, no horizontal scroll. Desktop is the same routes at wider breakpoints | A flow that "needs a bigger screen" is a flow that is designed wrong. The one exception is the owner's dashboard (M-52), which only a wide screen draws; every figure on it is from a report the phone can open (§14) |
| **M-2** | **Three shells, one codebase** — Operate, Review, Mine — selected by role (W-49), never by a toggle | §1.1. The passive owner never sees a data-entry affordance; the driver's shell has no write path to hide in the first place |
| **M-3** | **Bottom tab bar is the only primary navigation.** No hamburger, no top-level drawer | ~75% of phone touches are the thumb and the reachable arc is the bottom two-thirds ([thumb-zone research](https://parachutedesign.ca/blog/thumb-zone-ux/), [one-handed UX](https://upslidedesignstudio.com/blogs/one-handed-mobile-ux-design-best-practices-for-better-mobile-apps)). A top-left menu is the least reachable pixel on a 6.5″ screen |
| **M-4** ⚑ | **A centre `＋` in the tab bar opens a quick-add sheet** — fuel, expense, payment received, payment made, new trip | §4.1 promises fuel is ten seconds. Ten seconds does not survive Home → Vehicle → tab → Add |
| **M-5** | **Sheets for anything under one screenful; routes for anything multi-step.** Bottom sheets, never centre modals, except for the two hard blocks | The sheet's controls land in the thumb zone; a centre modal's do not. Bottom sheets are the established fintech quick-action pattern ([fintech UX 2026](https://procreator.design/blog/best-fintech-ux-practices-for-mobile-apps/)) |
| **M-6** | **U-2's three levels are a component, not a convention.** `<Disclosure level={2}>` wraps every advanced field; level 3 lives only in Settings | The flows document already demands the test — *"nothing at level 2 or 3 is ever required to save a record… make it an automated test over every form"* (FL §7). §12.6 is that test |
| **M-7** | **Amounts are entered on an in-app keypad, not the OS keyboard.** Other numerics (litres, odometer, km) use the native keyboard with `inputmode` | UC-32 already describes it: *"keypad pre-filled 5,000"*. A custom pad gives 56px digits in the thumb zone, no keyboard-overlap bug, and can carry the expected amount, a `+/−` adjust and "make this the new daily amount" in the same surface |
| **M-8** | **Any write that moves money shows a preview before it writes** | UC §6.5 is a product rule; this makes it a component (`<AllocationPreview>`), so oldest-first allocation looks identical in F-4.5, F-4.6 and F-6.2 |
| **M-9** | **Warnings are inline strips above the primary action; only INV-1 and INV-17 are blocking dialogs** | U-7 says warn, don't block. A modal for a non-blocking warning teaches people to dismiss modals, which is exactly how the two real blocks get dismissed |
| **M-10** | **Irreversible actions get a two-step confirm with the consequence stated in the button** — "Close July permanently", not "Confirm" | UC-98 is one-way by design. A button labelled "Confirm" is a button nobody read |
| **M-11** | **Undo is a 5-second toast, and only for writes that sent no message and settled no obligation** | Anything outside that is UC-96 (void and replace) — a recorded correction, not an undo. W-50 means the ledger never silently forgets |
| **M-12** | **Reads cached, writes queued, queue visible.** A pending write shows a "not yet saved" chip on the exact record | iOS evicts PWA storage after ~7 days of disuse and offers no background sync ([iOS PWA limits](https://www.magicbell.com/blog/pwa-ios-limitations-safari-support-complete-guide)). So the queue is a convenience, never a store of record — the UI nags until it is empty. *(v1.35)* What is not yet sent when the person signs out, changes business or loses the page is not sent later: they are asked first where they can be, and told at the next sign-in where they cannot (M-61) |
| **M-13** | **"Not available" is a component with its own styling**, never a dash, never a zero, never an empty cell | W-56 is the one report rule that a UI can silently break. Making it a component makes it greppable and testable |
| **M-14** | **Two balances are never rendered as one signed number** (UC §6.4, W-2). The net is muted, secondary, and adjacent to an explicit **Offset** action | A single signed figure *is* a silent netting, whatever the storage does |
| **M-15** | **Money amounts are always ink-coloured. Direction and status are carried by a word, a sign and a marker — never by hue alone** | Red/green is non-functional for ~5% of users and identical in greyscale ([colour-blind guidance](https://www.tableau.com/blog/examining-data-viz-rules-dont-use-red-green-together)). It also matches the data-viz rule that text wears text tokens |
| **M-16** ⚑ | **Cents are stored always and displayed only when non-zero.** `Rs 5,000` and `Rs 5,000.50`, never `Rs 5,000.00` | INV-20 keeps minor units; a column of `.00` costs six characters of width on a 360px screen and communicates nothing |
| **M-17** | **Every date field defaults to today and renders one native date picker with a weekday display.** No Today/Yesterday shortcut chips | U-8 makes past-dating normal, but two shortcut buttons beside every field create duplicate date-setting affordances and become confusing once several date fields are on screen. Native date input stays the most accessible and lightest option on mobile ([native vs custom](https://blog.openreplay.com/custom-date-picker/)); a custom calendar earns its place only in the vehicle calendar (F-1.5) and range pickers |
| **M-18** ⚑ | **Photos are captured with `<input capture>`, not `getUserMedia`** | Camera permission is not reliably persisted for iOS home-screen PWAs ([known WebKit issue](https://kb.strich.io/article/29-camera-access-issues-in-ios-pwa)). The file-input path uses the OS camera app, works everywhere, and needs no permission plumbing. Compress client-side before R2 |
| **M-19** | **Body text is 16px minimum and never smaller than 12px anywhere** | Anything under 16px on an input triggers iOS auto-zoom, which breaks a fixed bottom bar and re-lays out the form mid-entry |
| **M-20** | **Dark mode is authored, not inverted**, and both modes ship from day one | Managers work at dusk and in vehicles. An inverted palette breaks the validated chart colours (§11.2) |
| **M-21** ⚑ | **No infinite scroll on any money list.** Date-grouped pages with an explicit "Show older" | A ledger is consulted to find one item and be able to find it again. Infinite scroll makes position unstable, and it fights the "which days did that 30,000 cover" question UC §6.5 exists to answer |
| **M-22** | **Capabilities hide, states disable.** A capability the role can never have (W-49) is absent; an action blocked by state is present, disabled, with the reason next to it | A disabled "Write off" teaches a manager to keep asking. An absent one is honest. The driver boundary is server-enforced regardless — the UI never *relies* on hiding (FL §2.3) |
| **M-23** ⚑ | **Swipe gestures are always a shortcut for something also reachable by tap**, and no horizontal swipe originates within **24dp of either screen edge** | Swipe-only actions are unusable with switch control and screen readers ([gesture accessibility](https://blog.logrocket.com/ux-design/accessible-swipe-contextual-action-triggers/)), and WCAG 2.5.7 covers the dragging case. The edge exclusion is Android's: those strips are the system back gesture, so a swipe starting there is either swallowed or navigates away — and a gesture that works in the middle of a row but not at its edge reads as a broken feature rather than a boundary |
| **M-24** ⚑ | **One primary action per screen**, bottom-anchored, full-width, and it states what it does | Two equally-weighted primary buttons is how the wrong one gets tapped at the end of a long day |
| **M-26** ⚑ | **Landscape is supported, not locked.** Below `md` in landscape the app bar collapses to 44px, the tab bar becomes icon-only at 44px, and the primary action row stays put | Locking orientation is the obvious answer and it is not available: **WCAG 2.1 SC 1.3.4 Orientation** forbids restricting content to one orientation unless it is essential, and a ledger is not essential in that sense. The manifest's `orientation` field is also ignored outside standalone mode and on iOS, so a lock would be a lock in name only. That leaves making landscape work: ~192px of content between the chrome is enough for the day card once the chrome gives back 24px |
| **M-25** ⚑ | **The interface has no accounting vocabulary and no abbreviations of the reserved words** (FL §1.5, U-6). "Daily lease amount" is never shortened to "rate" on a screen where "driver day fee" could also appear | The two words mean opposite directions of money. UC-04 already had to split them once |
| **M-27** ⚑ | **F-2.1 is a route (`/vehicles/:id/lease/new`), the one create flow that is not a sheet.** M-5's own rule already says why — "sheets for anything under one screenful; routes for anything multi-step" — but F-2.1 is also the first *create* flow long enough to hit that line: every other create (vehicle, driver, customer) is short enough to fit M-5's sheet half | A sheet here fails on mechanics, not taste: `Sheet` answers a hardware-back close request by closing outright (§3.3's `CloseWatcher`), so it would discard a multi-step, high-commitment write instead of stepping back one field, which only a route's own history can do; its `max-h-[90svh]` scroll region nests inside `Screen`'s own (§6.1: "the only scrolling element"); and F-10.1's `AlertStrip` warning, specified as sitting "above the primary action," would often sit below the fold of that nested scroll on exactly the screen where missing it costs money. Vehicle-scoped rather than `/leases/new` because F-2.1's own **Pre** is a vehicle precondition (INV-1) and F-1.5's Accept already names the calendar as an entry point with the date pre-filled |
| **M-28** ⚑ | **Every read has three visible outcomes: data, a real nothing, or a stated failure.** A screen that can render only "loading" and "data" is unfinished, whether or not it looks finished. **A read that worked once and then fails keeps its data on screen, and the screen says that it is old** *(added 31 Dec 2026, GAP-321)*. One row speaks for everything on screen: *"Couldn't refresh. What is shown was read on 30 Dec 2026, 10:42 and may have changed."*, with **Try again**. The time is the business's own (Asia/Colombo), and is that of the oldest read that failed. **Once old, a read stays old until it works.** Trying again, a connection that comes back, or closing the sheet and opening it again does not make it new. With no connection it begins *"No connection."* and has no button, because it reads again by itself; signed out, it begins *"You've been signed out."* and offers **Sign in**. **Two limits:** a read with no answer for ten seconds is old, though nothing has failed yet, and the row begins *"Checking the latest figure…"*. Try again leaves such a read to finish, because starting it over would only put the answer off, and says *"Still trying…"*. After thirty seconds it is given up: the row says *"Couldn't refresh."* and Try again asks anew. The full error is only for a read that has nothing to show. **Old figures never look fresh:** the row stays until every read that failed has worked, whatever else is read meanwhile. Figures standing in for others (yesterday's list while today's is read, a month's shared figures while its closed ones are) count as old in the same way, and carry the time they were read themselves. **Where:** at the foot, above the tab bar, so nothing moves under a finger; at the top on a screen that takes an entry, so its save button does not move; under the title in a sheet that shows what was saved before. When the row goes, its place stays empty for a second, so a second tap on Try again cannot land on what was under it. **What replaces the data all the same:** an answer about the record itself, that it is not there (404) or not this person's to see (403). ⚑ **What may be saved. A form that sends a figure it took from a read, filled in or unseen, waits while that read is old, and for no other read on the screen.** An old figure saved there would undo a newer one, or record one nobody chose. **These wait:** Mark received and Settle insurance claim, for the incident; Renew, for the lease; Service interval and Change arrangement, for the vehicle; ⚑ Renew paperwork, for the papers, when it is opened from one (from the menu nothing is filled in, so it waits for none); Business allowance, for the people; Business settings, for the settings; Edit expense, for the costs; Write off a due, for the dues; Settle and close a loan, for the loans; Ownership shares, for the partners; Correct payment, for the payments; Close the month, for its list; the last step of starting a rental, for the mileage packages if one is chosen; and the last step of booking a trip, for the drivers, only while it sends the driver trip fee on file and not one that was typed. The buttons that save wait, and the row in the sheet ends *"Try again before saving."*; while it is being checked *"It can be saved once that is here."*; with no connection *"It can be saved once it has been read again."*; signed out *"Sign in before saving."* On a screen that is itself a form, words that say the same stand over the button. **A dialog that confirms such a save carries the row too**, with its Try again, because the screen behind it cannot be reached. **Everything else saves**, because it sends only what the person entered or chose: Something else, the loan payment, the deposit's movement and release, cancelling a rental, changing a role, the Edit details sheets (they send only what was changed, M-40), archiving, voiding, and every cost, payment and advance. Where such a form shows a figure from an old read, it says beside that figure *"May be out of date: read on 30 Dec 2026, 10:42."* A sheet that only lists shows the row; so does *Record a day by itself*, which lists the days and waits for nothing, like Home. A test names every sheet and what it waits for. **A filled-in figure that changes says so.** When the read works, a field the person has not touched takes the new figure, with *"Changed since you opened this: was Rs 70,000."* beside it. A field they have touched since the sheet opened is theirs, even with the old figure typed again or left empty. What is saved is what is on screen at the tap. **The four sheets that change a daily lease** keep the one they opened with, so the choice does not move under a finger, but say of it what the newest list says: its driver and dates as they are now, with *"Changed since you opened this: was running since 1 Jun 2026, no last day agreed."*, and its newest amount if that has changed. If it is not on the vehicle any more, or no longer has the date shown, the sheet says so, names the driver who has that day, and Save is off. A sheet stays as it was only while its own save is on its way; one opened while another's save on the same daily lease is not answered yet follows the newest list like any other. **This holds for a sheet opened from a row of a list:** it shows the row as the list has it now, not as it was tapped. If a due being written off is then no longer owed, the sheet closes and the screen says *"That due is no longer owed, so there is nothing to write off."* That line goes at the next tap or on leaving the screen, and is announced once. ⚑ **The person's own write-off is never put down to somebody else:** while it is on its way the sheet stays as it is until the answer. If no answer came, the line says *"That due is no longer owed. The write-off you sent may have been saved: check the due before writing off anything else."*; and if the sheet was closed and opened again before the answer, *"Your write-off was saved. Nothing more is owed on that due."* Where their write-off left something owing, because the due had risen, the due is still on the list: the sheet it was sent from closes as after any save, one opened again stays, and both show what is left. Adjust or waive shows no figure, and stays open when its due has gone: the service refuses to take a due below zero. A cost corrected elsewhere closes its Edit sheet, and the list shows it as voided. ⚑ Collect payment has its own rule: its list of dues gives way to the error, and Confirm waits (M-57). ⚑ The opening balance does too, because a save replaces the whole list. ⚑ A report is not handed over (M-51). ⚑ Closing a month sends no figure and waits all the same: its list only warns (U-7), but the warning has to be today's. ⚑ Two places do not follow this yet: the deposit step of closing a rental, and Paid in full on a Home card (GAP-373). ⚑ **Signed out, the figures go:** *"You've been signed out."* and **Sign in** stand in their place, on screen and on paper, until a read works. The next person to pick up the phone may not be the one who was signed in. **Not where something would be lost:** with something put in on the screen or in a sheet, by any means (a key of the amount pad, text, a date even half typed, a choice pressed or picked, a box ticked, a photo), a save waiting, or one that may have been saved (M-58), the screen stays and the row says it. ⚑ **An entry is what the person changed: what changed in a field in answer to their own tap or key, and has not been put back.** A figure, a date or a daily lease's facts that a read filled in again are none, whatever was tapped before or after it. Nor are a pad, picker or list opened and closed again, a note typed and rubbed out, or a choice pressed back, so that the next person sees as little as possible and nothing is lost. These always count, because undoing them cannot be told cheaply: a digit typed in a date, a photo taken, a choice from a list of reasons or categories, a driver or customer just added from the form, and something added to or taken off a list on it. ⚑ **A sheet that is kept shows itself and nothing more.** It is the person's own entry on their own phone, so it stays as they left it, filled-in figures and all; behind it stands *"You've been signed out."*, not the screen, and of sheets opened over one another only the top one is shown. Closed, it goes too, and the figures stay away until a read works. Where the entry is on the screen itself, the screen stays. A vehicle or person picked in Quick add before its sheet opens is not an entry in that sheet. A sheet to look at, or a form nobody has touched, keeps nothing on screen. Whoever signs in next starts from an empty app. A server fault, no answer and no connection never take figures away | Found 10 August 2026 (GAP-101): §9.5 specified the first two and was silent on the third, so nothing in the client could render a failed read as anything but an eternal spinner — or worse, a fallback (`?? []`, `?? 0`) that renders it as a confident wrong answer. W-56 already forbids the second half on reports specifically; this makes it a rule for every read, and gives it a component (`QueryState`, §6.4) rather than 32 hand-rolled branches. **GAP-321:** the last good figures were still held, and were replaced by an error whenever a quiet re-read failed, which on a weak connection is often. **Declined: a line on every section** — Home alone makes seven reads, and seven lines say one thing. **Declined: the row at the top of every screen** — it would push the cards down under a finger. **Declined: old dues in Collect payment** — the split on screen is worked out from them, and a paid month could look owed. **Declined: keeping a record the service says is gone** — that is an answer, not a failure to get one. **Declined: holding every action while figures are old** — a cost or a payment to the driver could not be entered on a weak connection, which is when it is needed. **Declined: holding every form while any figure on screen is old** — it is one rule with no list to keep, and no form could be forgotten. But one read that kept failing stopped a partly paid day, or a loan payment, that never used it, against M-61. **Declined: calling a read good again when it is asked for again** — the figure on screen is still the old one, and Save came back with it. **Declined: letting the server's check stand in for the rule** — it writes a rent, a received amount or a setting as it is sent, so an old figure saved again undid a newer one. **Declined: keeping the figures on screen after being signed out**, under the same row — it is one rule fewer, and nothing leaves the screen, but whoever holds the phone reads a business's money with no sign-in |
| **M-29** ⚑ | **`PhotoCapture`'s upload goes through the Worker's own `R2` binding (`env.R2.put()`), never a presigned PUT the browser sends straight to the bucket** — reversing this table's own prior wording | A presigned PUT needs the S3 API and real credentials signed with `aws4fetch` (a bucket binding cannot presign) — two new secrets with no rotation story in a codebase that has never needed one, and it moves authorisation off the write entirely: the URL is a bearer capability, valid for its whole lifetime, where the binding gets the same per-request `business_id` and capability check every other write already gets. It is also structurally prone to exactly the failure this page already names as the one that matters: sign → PUT → confirm is three steps, and a confirm that never arrives — the manager who taps Save, sees a spinner, and closes the app — leaves an object in R2 with no record of it anywhere, since the row is the only index of what the bucket holds. The binding closes that window: the put and the insert happen in one Worker request, with a compensating delete if the insert fails. The one real cost is byte-level upload progress, since `fetch` gives none — accepted, because `PhotoCapture`'s own status is three states, not a percentage, and nothing here promised more than that. Reads move the same way: IG §10.10 is amended to serve them through the Worker too, re-authorised per request, rather than a presigned GET |
| **M-30** ⚑ | **`PhotoCapture`'s file input drops `capture="environment"`, keeping `accept="image/*"`** | Found 12 August 2026, investigating GAP-112 (a broken-thumbnail bug, unrelated in cause but same component family): `capture` was chosen for M-18's one stated reason — avoiding `getUserMedia`'s iOS PWA permission unreliability — but carries a second, un-discussed effect. On many mobile browsers it skips the OS picker's own choice between "Camera" and "Photo Library", jumping straight to the camera app and leaving no way to attach a photo that already exists (one taken minutes earlier, forwarded on WhatsApp, or scanned by another app). No product document requires a photo be captured live rather than picked from an existing one — W-18, W-30 and W-38's evidentiary language is about a photo outweighing a verbal claim, and about retention once a photo exists, never about how it entered the app. Dropping the attribute restores the OS's native choice; `<input type="file">` still satisfies M-18 since no `getUserMedia` call is added |
| **M-31** ⚑ | **The visual refresh is a system pass, not decoration.** Every phase-1 route gets the same hierarchy model: one focal job, semantic status/action treatment, icon + word for meaning, responsive panes at `lg`, and no new raw palette | Found by the 14 August 2026 QA/code audit prompted by the login and Home review. The live app is structurally usable, but several routes read as one flat stack: Home's work queues use quiet section labels, `Rs 0` lacks enough context, critical alerts are heavy without structure, and desktop stretches mobile rows to 1280px despite §14. The correction is not "add colour everywhere." Material 3's current theming guidance maps colour through roles and hierarchy, Apple HIG warns against reusing a colour for several meanings, and WCAG 2.2 adds mobile-relevant focus/target criteria; those all match rules this document already had. So this decision tightens usage: brand colour is for the primary action/active destination, status tokens are for status with icons and words, surfaces remain mostly neutral, and every route is reviewed against the route inventory in §7.11 before any code refresh is called done |
| **M-32** ⚑ *(added 18 Aug 2026)* | **The admin panel reuses `Screen`, `Card`, `Sheet` and the existing primitives — no parallel design system.** Every phase-1 rule applies unchanged: 360×640 no horizontal scroll (M-1), 44×44 targets, no raw hex. Rejecting a request and revoking an admin are both re-grantable, therefore reversible, therefore `Sheet` — never `Dialog` (M-5, W-67) | Decision 14/15 (`PLATFORM-ADMIN-AND-MULTI-BUSINESS-DESIGN-2026-08-17.md`): mobile-first like everything else, and a hand-run-SQL interim was explicitly declined. A self-approved request renders **visibly distinct** from an arms-length one (W-67) — the kind of thing that cannot be added credibly after the fact, so it is specified here rather than left to whoever builds the screen |
| **M-33** ⚑ *(added 18 Aug 2026)* | **The business switcher is a `Sheet`, not a `Dialog`** — switching is neither destructive nor one-way, the same test M-5 already applies everywhere else. *(v1.35)* While entries wait it does discard something, and asks first (M-61). `MoreScreen`'s sign-out confirm is the pattern to copy. **On switch: a full `queryClient.clear()` and hard remount, never `invalidateQueries`** | No react-query key in this client contains a business id — every key is business-implicit (`["vehicles"]`, `["partner", userId]`). Without a full clear, business A's money can render under business B's name after a switch — **the highest-severity failure mode this decisions log contains**: a confident, plausible, wrong number, on the exact promise CLAUDE.md opens with. `BUSINESS_NOT_SELECTED` (`user-flows.md` §2.4) shows the switcher itself, never a bare error screen |
| **M-34** ⚑ *(added 21 Aug 2026 — superseded by M-35, 22 Aug 2026, for the specific hexes and the real-device caveat below; its `--shadow-card` mechanism and its resolution of §16's brand-identity item stand, under a different palette)* | **House Style — a new brand accent, a display face on hero figures and screen titles, and a cheap shadow on every card, not only the day card.** §5.1's `--l-brand`/`--l-brandink`/`--l-wash` (and the dark trio) move from the chart-palette blue to `#9c3f2e` light / `#ab3f2b` fill + `#e08260` ink dark — `--color-direction-payable` and chart slot 2 are untouched. §5.2 adds `--font-display` (self-hosted Fraunces 600, subset to the fixed English vocabulary it actually renders — screen titles and hero money figures, never a name). §5.3's "hairlines, not shadows" default is reversed for the ordinary `Card`, via one new token, `--shadow-card` | Resolves §16's open brand-identity item — the owner-manager's own read that the shipped system was generic, not a rules violation. Every new hex ran through `dataviz`'s `validate_palette.js`, not eyeballed: light brand clears CVD ΔE 18.7 / normal-vision ΔE 18.7 against `--l-payable`, cleanly. Dark cannot clear the strict ≥15 normal-vision floor against `--d-payable` at the lightness dark mode needs — every rust bright enough to read against `#141413` converges on orange — so dark ships the best-scoring pair found (ΔE 11.2/9.2, still clearing the CVD target of 8), accepted on the same basis this document already uses for the sub-3:1 light-mode `warning`/`serious` fills: brand and payable never appear without their own word (M-15), so two colours never have to carry the distinction alone. The elevation reversal is a deliberate, recorded trade-off against §5.3's original cheap-GPU reasoning, not a quiet one — benchmarked (100-card list, 360×640, Chrome's 10× CPU throttle) against an unshadowed control: mean frame time 8.32 ms shadowed vs 8.35 ms unshadowed, p95 9.2 ms both, 1 dropped frame (>16.7 ms) out of 300 in both runs, 0 severe drops (>33 ms) in either — a static single-layer `box-shadow` costs nothing measurable to composite because it rasterizes once per card layer rather than repainting every scroll frame. This is throttled-Chrome emulation, not the physical mid-range-Android hardware the original reasoning named; it substantially de-risks the reversal but a real-device pass before the next release is still the more trustworthy confirmation |
| **M-35** ⚑ *(added 22 Aug 2026, `TACTILE-OPS-REDESIGN-2026-08-21.md`)* | **Tactile Ops supersedes House Style (M-34) — not a retheme, a structural pass across the component set.** Seeing M-34 live, the owner-manager's actual ask was depth, iconography and real form controls, not a second colour swap; §5D–§5J carry the full derivation, this row is the summary and the measured numbers a reviewer needs without re-reading nine sections. **Palette (§5D):** cool neutral family (`--l-page #EDEFF3`/`--l-surface #FFFFFF`/`--l-ink1 #151A22`, dark `#0B0E14`/`#12151C`/`#F6F7FA`) replaces House Style's warm one; brand moves to `#0F2E63` light / `#1E3A6E` fill + `#9CBAF7` ink dark — widest CVD margin of four finalists (27.0), and the dark ink is chosen separately from the dark fill (§5B.2's corrected two-token approach), not searched as one hex the way M-34's own §4.2 mistakenly did. New `--color-surface-sunken` for Phase 4's filled controls. **Typography (§5F):** self-hosted Sora replaces the display serif **app-wide**, not scoped to hero figures — `--font-sans` did not exist before this and now sets the whole app's body font via Tailwind's own `--default-font-family`. **Elevation (§5E):** `--radius-md` 12→18px, `--radius-lg` 16→20px, `--shadow-card` moves to a heavier value (mechanism unchanged from M-34), plus two net-new tokens (`--shadow-sheet`, `--shadow-btn-primary`). **Controls (§5G):** every form primitive and 37 hand-rolled call sites move from outlined to filled/recessed. **New primitives:** `EntityAvatar` (§5H) and `ActionSheet`'s icon chip + optional caption (§5I), which also drops the money-direction accent border in favour of the chip's own colour. **Contrast checklist, measured not eyeballed:** `EntityAvatar` white-on-brand 13.20:1 light/11.14:1 dark, dark-on-sunken initials 13.31:1 light/13.01:1 dark; `ActionSheet` caption `--color-ink-muted` (never the mockup's failing `#8a93a3`); `--d-brandink` as text 9.38:1 vs `--color-surface` / 9.92:1 vs `--color-page`, and therefore `--color-focus-ring` at the same figures; the sunken fill's separation from surface 1.31:1 light/1.31:1 dark, clearing §5B.3's ≥1.3:1 floor both the mockup's own literal value failed. **One regression found and flagged, not hidden:** the money-direction accent bar's dark-mode contrast is 1.64:1, worse than M-34's own 3.05:1 — accepted under the same M-15 basis, recorded in §5.1 with a ⚑ pending Phase 8's real-browser confirmation below. **Real-browser QA (§5K), chrome-devtools MCP against a running dev server with mocked API responses, both themes:** `Card`-based screens (Vehicles, People, a driver detail), the Add sheet (`ActionSheet` chips + captions), a form screen (`Change arrangement` — filled `NativeSelect`/`DateField`, the CTA glow), and both report shapes (`VehicleMonthReportScreen`'s nested `bare` table inside `VehicleRow`'s own `Card`, and `ReviewVehicleDetailScreen`'s default Card-wrapped table, the fourth `StatTile`+`ReportTable` screen §5C.4 found outside `features/reports/`) — all read correctly, and the money-direction bar above is confirmed still perceptible at 3px despite the lower contrast figure. | House Style was a fair first read of a generic system but a cost-scoped fix — one accent, one font role, one shadow. Living with it surfaced that the actual complaint was structural: bare icons with no identity chip, outlined fields indistinguishable from static text on a form-heavy screen, one flat shadow layer everywhere. M-15's "always paired with a word" precedent, first used for M-34's dark rust-vs-orange collision, recurs twice more here (the dark brand-ink search, the accent-bar regression) — the same shape of problem each time: a hue-family collision at the lightness dark mode needs, solved by picking the ink and the fill against their own separate requirements rather than one hex for both. |
| **M-36** ⚑ *(added 21 Aug 2026 — M-35 is reserved, not skipped: `TACTILE-OPS-REDESIGN-2026-08-21.md` §6 Phase 8 commits to landing House Style's successor as M-35 once that plan is built, and this decision was made before that phase ran)* | **The app bar merges business name and screen title into one two-line block on any screen `Screen` renders with no `onBack` — every other screen keeps M-33's two-bar layout unchanged.** Line 1 stays exactly what M-33 specified: the business name, unstyled for a single membership, or with the same `ChevronsUpDown` affordance opening the same switcher `Sheet` for more than one — only its position moves, from its own full-height strip to the top line of the merged block. Line 2 is `Screen`'s own `title`, at its existing weight. **Qualifying screens, checked against every route in the router, not assumed:** `HomeScreen`, `VehicleListScreen`, `PeopleListScreen`, `MoreScreen` (Operate's four tab roots), `ReviewVehiclesScreen` (Review's `vehicles` tab), `MineScreen` (Mine's sole screen, no tab bar to speak of), and — because their `onBack` is already role-conditional today, exactly the same signal — `ReviewThisMonthScreen`, `ReviewMoneyScreen`, `ReportsCatalogueScreen` get the merged bar for an `owner` and keep the two-bar layout for `owner_manager`/`manager`, with no new conditional to write: the rule reads the same `onBack` presence these three already compute. **Named exclusion:** `CloseLeaseScreen` drops `onBack` past wizard step 0, but that signals "mid-flow," not "this is a hub" — it keeps the two-bar layout throughout regardless of which step is showing. The admin shell has no qualifying screens at all — every one of its six, including its own hub `AdminHomeScreen`, carries `onBack` on purpose (§3.1: "an explicit back affordance to the business shell" where no tab bar exists), so M-36 does not reach it, and no exception needs writing for it. **A related latent inconsistency, surfaced by this change rather than caused by it:** `ReviewVehiclesScreen` has no `onBack` prop at all, unconditional or otherwise, unlike its three `useOperateReviewBack()` siblings above — harmless today only because `MoreScreen` never links to `/review/vehicles` directly. Fix it to use the same hook while touching this area, so a future link from Operate doesn't put a business-name line on a screen an `owner_manager` reached by drilling down. **Confirmed 22 Aug 2026:** `MineScreen` does have a `businessName` to show — `MineLayout` calls the same `useSelectedBusiness()` hook `OperateLayout` and `ReviewLayout` do and passes `businessName={selected.name}` to `AppShell` on the identical path, so a linked driver's single membership renders the name unstyled exactly as M-33 already specifies for one membership; nothing about `MineScreen` is a special case. | Merging saves real vertical space — M-33's two bars cost a strip plus a 56px header, roughly 100px of a 640px screen, entirely on chrome, on exactly the eight screens where `Screen`'s title is otherwise least informative (it already restates the active tab's own label). The rule is "no `onBack`," not a hand-maintained screen list, because that is already the exact signal this codebase uses to distinguish a hub from a drill-down (`Screen.tsx`'s own doc comment: "absent on a tab's own top-level screen") — a second, parallel list would drift from the first the way `assert_period_open()`'s array already proved a hand-maintained list does. M-33's actual requirements — shell ownership of the name, the same switcher mechanism, "nothing to tap" for one membership — are about *ownership and behaviour*, not about occupying a dedicated full-height bar, so collapsing the layout doesn't reopen that decision; it refines where its output renders. Preserving the strip on every screen that *does* have a back button keeps M-33's stated guarantee — the name reachable "whichever screen is open" — intact for the screens where collapsing it would have quietly narrowed that to "only from a tab root," which is not what M-33 decided. |
| **M-36a** ⚑ *(added 21 Aug 2026, alongside M-36)* | **`HomeScreen` gains a bell in its now-free `Screen.action` slot, badging §3.2's items 1, 2 and 4–7 — never item 3.** The count is a sum across reads `HomeScreen.tsx` already performs today: failed messages (0 until P14 ships a read endpoint — see IG's own note on that), expired/expiring paperwork, earlier unconfirmed days, rent due and overdue, expired deposit holds, and trips in progress. Item 3, today's elevated day card, is excluded on purpose — it is already the single most prominent thing on the screen; counting it in a badge would double-announce the one interaction §3.2 already built the whole layout around. Tapping the bell opens a sheet grouping the same items §3.2's own "section groups with counts" already describes, each row using whatever navigation that item's own Home rendering already performs today (a paperwork row already calls `onSelectVehicle`; where a section currently has no tap-through of its own, its bell row is count-only for this pass rather than inventing a new destination). No new read, no new endpoint — this is a second rendering of data already on the screen, valuable mainly as a during-the-day glance that doesn't require scrolling past the hero card, not a general notification centre. It is deliberately **not** wired to message-delivery status: P14 (WhatsApp messaging) is Phase 2 and was deliberately deferred whole by the owner on 17 Aug 2026 (`TRACKER.md`, Blocked) — once it ships a read endpoint, item 1 stops being permanently zero and needs no change here to start counting, which is the point of keying the badge to §3.2's list rather than to WhatsApp specifically. **Scope, stated so it isn't accidentally widened:** the bell exists only on `HomeScreen`. `VehicleListScreen` and `PeopleListScreen` already spend their one `Screen.action` slot on their own "Add" buttons (§6.1's "never more than one contextual action" is `Screen`'s rule, unchanged), and the underlying reads are Operate/Home-specific — extending the bell to `MoreScreen`, `ReviewVehiclesScreen` or `MineScreen` is a separate decision this entry does not make. | The action slot was free on exactly one qualifying screen (`Screen.action` is used today by `VehicleListScreen`'s "Add a vehicle" and `PeopleListScreen`'s "Add", both unconditional), so the placement question answers itself rather than needing a new shell-level convention invented for it. Keying the count to §3.2's already-fixed, already-argued item order (rather than re-deriving "what counts as needing attention") means this decision adds no new judgement call about priority — it reuses one already made and recorded. |
| **M-37** ⚑ *(added 23 Aug 2026)* | **Three of §3.2's bell rows gain a destination, and each gets a different answer rather than one pattern imposed on all three.** M-36a left them count-only, deliberately, *"rather than inventing a new destination"* — this supplies the destinations now that the question has been asked properly of each. **Rent due → the receivables report**, which already exists (`ReceivablesReportScreen`); a wire-up, no new screen. **Earlier days → close the sheet and scroll to the Home section already rendering exactly that content** — the unconfirmed-day groups are on the page, so a new route would duplicate them. **Deposits to release → one new minimal list screen**, each row opening that party's own detail where the deposit already lives; this is the only one of the three with nowhere at all to go today. §3.2 also gains **item 8, loan instalments due**, so the bell counts it (UC-107). Every new tap target meets M-1: 44 × 44 CSS px, ≥ 8px apart — the sheet's rows are `py-3` today and do not, so they change. | M-36a's count-only decision was right for its own pass and is not being reversed as an error; what it lacked was the per-row check, and doing that check found the three rows are in genuinely different states rather than one. Two alternatives were declined. **Scroll-to-section for all three** would have put a deposits section on Home that nothing asked for, and would bypass the receivables screen that already exists and is the better destination. **A new screen for each** would duplicate the unconfirmed-day content already on Home — precisely what M-36a's own "rather than inventing a new destination" was cautioning against. Read/unread on the bell stays **declined** (M-36a): rows are derived live, so dismissing one would hide unpaid money behind a badge that then reads wrong, which is the W-56 failure applied to the one widget people trust to say what they missed. |
| **M-38** ⚑ *(added 23 Aug 2026)* | **Vehicle loans get a fixed interface vocabulary, decided once here rather than invented per screen.** `finance` is a database category value and is mapped to **"Interest and charges"** at the edge like every other category label — GAP-158/159 were exactly this shape, a raw enum reaching the interface unmapped, so the mapping is a requirement rather than a nicety. | U-6 bans accounting vocabulary outright and `scripts/check-forbidden.mjs` enforces a hard list at write time (*accrual, accrued, receivable, payables account, current account, allocation, debtor, creditor, reconciliation*). **None of the loan words hit that regex** — which is exactly why they are fixed here: the guard would not have caught "amortisation" or "outstanding principal", and a bus owner does not use either. |
| **M-40** ⚑ *(added 23 Dec 2026)* | **A driver, customer or vehicle is corrected through an "Edit details" sheet, and its trail is read through a "Change history" sheet — both entries in the record's own actions menu, no new screen (FL F-1.12, GAP-239).** *Edit details* opens a `Sheet` filled in with what is on file, built from `Field`/`Input`/`MoneyField`/`DateField`/`NativeSelect` only; Save sends **only the fields that changed** and says "Nothing has changed yet" rather than sending an empty request. Every field error is on its own field in words (M-28's discipline), including a length limit. A value that can be absent — licence expiry, driver day fee, driver trip fee — has an explicit **Remove** beside it, because `MoneyField` and `DateField` cannot emit "nothing" and Rs 0 is a fact, not an absence (§8). The driver sheet states what changing a fee does, truthfully: the driver trip fee fills in his fee on trips booked from now on, the driver day fee is kept for reference, and nothing already recorded changes. *Change history* is `Timeline` over `GET /api/audit-log/{table}/{id}`: one row per changed field, newest first, "Name changed from “Kamal Slva” to “Kamal Silva”", with who and when in the business timezone; field names are the form's own labels, money is formatted, no column name or raw value is ever shown. Loading, `QueryStateFailure` and `EmptyState` ("No changes recorded yet.") are its three non-ready states. **Gating:** Edit details is `manageEntities` and is absent on an archived or disposed record (the API refuses it, so it is not offered); Change history is `dailyOperations`, offered archived or not. Both are hidden, never disabled, for a role without the capability (`<Can>`'s rule applied to an action-sheet entry). A save invalidates every read that shows the name or number — lists, detail pages, pickers, Home's cards, reports | The one person this most serves is the partner who reads and does not enter (UC-03): an edit asks for no reason, so without the history sheet a re-identified record would be indistinguishable from a correct one. Three alternatives declined. **A dedicated edit screen** — the form is short and is a correction, not a creation; a sheet keeps the record visible behind it (M-5's reversible-therefore-`Sheet`). **Requiring a reason on every edit** — the trail already records from-what-to-what and who; a reason field on a typo fix is friction that gets filled with "typo" and nothing else, and U-2 forbids requiring anything not level-1. **A raw JSON or column-level diff in the history** — exact, and unreadable to the person it is for; a change this client has no words for reads "Other details updated" rather than leaking a column name |
| **M-41** ⚑ *(added 23 Dec 2026, GAP-238)* | **The vehicle loan lives on the vehicle's own overview — one Loan section and four sheets, never a route of its own.** Each loan is one card: lender, **Remaining to pay** as the figure, **Behind by** beneath it, and a payments list collapsed to three rows. *Record a vehicle loan* is a row in the vehicle's actions menu (owners only); *Record a payment* and *Settle and close* sit on the open loan's card; each live payment row carries its own *Void* — on a closed loan, only the closing payment does (INV-36, v1.12.1). §7.12 is the full specification. | **Where it lives follows UC-106's own words** — *"open the vehicle, add a loan"* — and FL F-12.1's "one loan, one vehicle". Three alternatives were declined. **A `/vehicles/:id/loan` route** — a loan is two figures and a short list; M-5 puts anything under a screenful in a sheet, and a route would add a navigation step to the one question the owner asks out loud. **Loans under Cash or Reports** — a loan is a fact about one vehicle, and distributable cash (UC-109) already shows the sum; a second list there would be a second place to enter the same debt. **Pre-filling the payment amount with the monthly instalment** — it is shown as the AmountPad's *expected* hint instead, because a pre-filled figure is saved by a thumb that meant to change it, and a part payment is the case F-12.4 exists to handle. **Checking "more than is left to pay" in the client** was declined too: the server refuses it (`LOAN_PAYMENT_EXCEEDS_REMAINING`) and the sheet turns that refusal into words naming the figure and pointing at *Settle and close* — one implementation of the rule, as with the period trigger. **Declined from the v1.12.1 review:** *a down payment dated in a closed month needs its own refusal wording* — checked against the server and rejected: it is a late fact (W-35), posted to the open month with its own month recorded, and is accepted (`201`), not refused; the only `PERIOD_CLOSED` a loan write can meet is "no open month at all", which has its sentence. *Settle and close should state the exact figure that will be waived before saving* — adopted as a sentence, not a figure: the waived amount is what is left of the amount borrowed after the quoted figure, and §3.3 never shows principal outstanding, so the client would have to compute money it is not given. A server preview would answer it properly and is not built; until then the sheet states the rule and the closing row shows the figure the server recorded. |
| **M-42** ⚑ *(added 24 Dec 2026)* | **Settings is one screen of four figures, saved together, reached from More and absent for anyone but an owner.** `/settings`, a row under More gated `<Can cap="manageBusinessSettings">` (M-22 — absent, never disabled), and re-checked inside the screen so a typed URL shows no form to a manager. A linked driver never reaches it: the Mine shell redirects every path to `/me`. Each figure is a label in plain words plus one sentence saying what it does and whether it reaches back: **"Waive extra mileage up to"** (a `MoneyField`), **"Days to hold a deposit after a rental ends"**, **"Days of warning before paperwork expires"**, **"Days a trip hold lasts"** (whole-number fields, `inputMode="numeric"`). One primary action, **"Save settings"**, sending only the figures that changed; unchanged, it says so rather than sending an empty request. Out-of-range values are caught on submit with the allowed range in the message, before any request. Loading, failed read (`QueryStateFailure`), saving, and a "Saved" note are four distinct states. After a save the screen refetches its own read and every Home read (`["home", …]`) — the paperwork list moves at once; nothing else can, because every other figure only reaches records made later (FL INV-52) | The column names are the vocabulary §9.6 bans — "threshold" and "hold expiry" say nothing to the person who runs the bus. Four figures do not earn four sheets: they are set once (FL §7, "U-2 level 3, set once") and read together. Not a sheet per figure, not auto-save on blur (a half-typed day count would be written), not a passive owner's door — `owner` holds the capability but the Review shell has no More; `owner_manager` is who changes them in practice, as with Members |
| **M-43** ⚑ *(added 24 Dec 2026, GAP-241)* | **Condition-photo capture (W-30) is wired into the two flows that already own it rather than given its own screen, and the photos get a read-only display at the close so they are usable as evidence before P14's WhatsApp send exists.** `PhotoCapture`'s existing named-slot mode (§6.3, M-18/M-30) serves both sets: F-2.1 step 6 captures `condition_handover`, F-2.6 step 5 captures `condition_return`, through the same `AttachmentUploader` singleton the receipt flow uses — the record saves first and the photos follow it (§6.3). Every photo stays optional; nothing above level 1 is required to save or close (U-2). A new read-only `ConditionPhotos` gallery (§6.4) shows each set at the Condition step and again at the Deposit step of the close, since that is where the keep-or-return decision is made. | Two alternatives declined. **A dedicated "condition photos" screen** was rejected: W-30's own value is the handover/return *pair* read together at the close, and F-2.6 already sequences them as steps 5→6 of one wizard — a separate screen would break that adjacency and duplicate navigation the wizard already owns. **The paired side-by-side comparison** (front-handover against front-return, etc.) was *not* built here and stays in the second phase, exactly where UC §9.1 and FL §7.9's phasing leave it; this ships only the grouped gallery, which is the minimum that makes the photos usable as evidence at all in a phase-1 with no messaging. The gallery is deliberately not a void/remove surface (receipts have one, these do not): a retake happens at capture time in `PhotoCapture`, and a captured condition photo is evidence, not a draft the manager prunes after the fact. |
| **M-44** ⚑ *(added 23 Dec 2026, GAP-231)* | **The customer screen shows every deposit the customer has handed over — open ones first, then newest, finished ones too — each as the driver screen's own deposit card.** Held figure only while open ("Held deposit", "Still held, never income"); a finished one titled "Past deposit" (the driver's single one stays "Last deposit"), "Nothing held" in words with how it ended — named only when a live movement ended it, otherwise just "Nothing held". Every movement listed, a voided one struck through with its reason; a Void per live movement this screen can enter again (below), opening the same `VoidDepositMovementSheet` (which now takes the party, so it refreshes the right reads and says "the customer's history"). Gated `dailyOperations` — the read and the void share it, as the screen's dues do. *(Review, 23 Dec 2026.)* Each card names its vehicle and lease ("WP CAB-1234 · lease 12 Jul 2026 to 11 Aug 2026", or "lease from …, still running"), and a deposit on hold its "Due back" date; every Void button's accessible name carries the movement, amount, date and that lease, so no two match. **No Void unless this screen can enter the corrected movement again:** a Void for `taken`, `topped_up`, `refunded` and `retained` only. An open deposit has **Top up deposit** (`DepositMovementSheet`, offering only Top up); one with money in it on hold, or `held` on a closed lease, has **Settle deposit** (`ReleaseDepositSheet` — through the release step on hold, through closure's settle step when `held`). A `held` deposit on a running or closing lease has no Settle: closure owns it. An archived customer's deposits show no Void and no action — the server refuses the void that would refill them. The driver screen likewise draws no deposit Void, and no "Record deposit movement", for an archived driver (FL INV-35). The Settle / Top up row sits 16px below the last movement's Void — the card's 12px gap plus 4px — never the bare card gap. | M-37's own sentence assumed the deposit already lived on the party's page; for a customer it did not, and GAP-231 made that the only correction path missing. **Declined: the lease hub as the home for it** — a customer can hold deposits across several leases, Deposits to release opens the party not the lease, and F-2.8's statement is "from the customer or the lease"; the closure wizard already reads its lease's deposit. **Declined: a copy of the driver's card** — one component, so the two screens cannot describe the same movement differently. **Declined on review: withholding Void from closure's refund and retain instead of adding Settle** — smaller, but it leaves a mistaken closure refund with no correction at all, which is the gap GAP-231 exists to close; Settle reuses closure's own step and sheet. |
| **M-45** ⚑ *(added 25 Dec 2026, GAP-243)* | **The wide-screen shell: an 88px rail at `lg`, and nothing a person reads or fills in runs edge to edge.** **Rail** — replaces the bottom bar at `lg` (1024px) and up; icon over label, labels always visible; `＋` first, on a `brand-wash` ground so it reads as a button, then the destinations in the bar's own order; More stays last; the current item keeps its left-edge marker, its colour and `aria-current`. Targets are 8px apart. Both placements render from one list, and only one is in the page at a time: the rail before the screen in document order, the bar after it. Crossing `lg` moves that one nav: an open sheet, typed input, scroll position and focus all survive it. A nav button reached by keyboard shows the app's focus ring at every width. Mine and Admin have no rail because they have no bar (§3.1). **Content** — `Screen`'s content and action row stay at the measures GAP-124a gave them, 672px, or 1152px for a route that lays out its own panes (`contentWidth="wide"` — Home alone when this was written; the reports and the Review vehicle screen since, M-48 and M-49, noted 25 Dec 2026). The app bar stays full width. **Sheets** — centred from `md`: 420px for an action list, 672px for everything else, still anchored to the bottom edge. `md` is a width, not a device, so a phone held sideways that is 768px or wider gets the capped sheet too; it keeps the bottom bar, being under `lg`. **Toasts** — capped at 672px from `md`; from `lg`, inside the content column. | **`lg`, not `md`:** §4.1 already said so, and at 768px a rail takes width from the two-pane list that breakpoint is reserved for. **88px:** at 80px "This month" breaks onto two lines. **`＋` moves, the rest does not:** it is in the middle of the bar for the thumb, and a rail has no thumb. **One nav chosen in script rather than two hidden by CSS, or one reordered by it:** `order-first` moved the rail on screen but left it last for a keyboard, so Tab went through the whole screen before reaching what is drawn first. **Moved, not drawn afresh** *(review, same day)*: the first build mounted a new nav on crossing, which an open sheet had not hidden from a screen reader and could not return focus to. **Declined: holding the old placement until the sheet closes** — it needs every modal to report itself, leaves a rail on a phone-width window meanwhile, and the swap on closing would still drop the focus just returned. **Declined: a 200px+ rail with labels beside the icons** — it costs a two-pane layout at 1024px a fifth of its width to say the same five words. **Declined: icons only with tooltips** — §3.1 keeps labels visible, and a tooltip is a hover. **Declined: narrowing the app bar to the content measure** — Home's measure differs from the others', so the title would jump sideways on every tab change; at a fixed left edge it does not. **Declined: capping `Screen` from `md`** — it saves 64px at 768px and M-31's two-pane work will replace that layout. **Declined: turning sheets into centred dialogs on desktop** — M-5 keeps centre modals for its two hard blocks, and a form that looks like one would weaken that signal. **Superseded in part by M-46 (25 Dec 2026):** this row speaks of `md` as reserved for the two-pane list, and of that work replacing the layout at 768px. The two panes start at `lg`, so neither is true any more; the rail at `lg` stands on its own reasons. |
| **M-46** ⚑ *(added 25 Dec 2026, GAP-244)* | **From `lg`, a list screen shows the list on the left and the chosen record on the right (`ListDetail`, §6.1). Below `lg` only the active one is on screen: the detail if the URL names a record, otherwise the list.** **Panes** — the list is 336px at `lg` and 384px at `xl`; the detail takes the rest, its content still at the 672px measure. Each is an ordinary `Screen` with its own app bar, its own scroll region, and its own action row below that region (M-39). Each is a named landmark, the list first in reading order. With nothing chosen the detail pane says what to choose. **Back** — not drawn in a detail that has its list beside it. A route whose Back goes anywhere but the list (the driver statement, which also prints) stays outside the layout and keeps the full width. **The chosen row** — an edge marker, the `brand-wash` ground and `aria-current`; the list shows every row rather than three and "Show all", and scrolls to the chosen one when it was opened from a link. Choosing a row leaves focus on it. **Another record is another screen** — the detail starts afresh, so nothing typed or picked for one person is carried to the next. It starts afresh without asking, so a field that is typed into belongs in a sheet, never on the detail itself. **Crossing `lg`** — the detail keeps its focus, scroll position, open sheet and typed input. A list that has been on screen beside a detail is hidden, not discarded, when the window narrows, so a form opened from it survives. If the control holding focus goes away, or a sheet opened from the list is closed once the list is hidden, focus moves to the active pane. **Who sees it** — only Operate, which already has the People tab. A window that has never been wide does not request the list behind a detail. | **`lg`, not `md`:** the pane comes with the rail, so a window has one layout change rather than two. `md` is a width, not a device (M-45): a phone held sideways can pass 768px with under 400px of height, and there a business strip, an app bar, an action row and the bottom bar would leave two scrolling panes almost nothing. At 768px upright the detail would be 432px, little wider than a phone. **Declined: two panes from `md`**, for those reasons. The cost is that 768–1023px stays one uncapped column; M-45 declined to cap it partly because two panes would replace that layout, and they do not, so that is open again if anyone uses the app at that size. **Declined: keeping Back as a close button** — the list is already in view, and People in the rail clears the choice. **Declined: moving focus to the detail on choosing** — going down a list by keyboard would mean coming back each time. **Declined: one shared action row under both panes** — it could not say whose action it is. **Declined: a list that can be resized or collapsed** — a setting nobody asked for. |
| **M-47** ⚑ *(added 25 Dec 2026, GAP-245)* | **Home at `lg`: §3.2's items 1–4 in the primary pane, 5–8 in the secondary, and the primary pane never moves sideways.** The page's own order does not change: §3.2 runs down the primary pane and then down the secondary, so keyboard and screen-reader order are the phone's. The summary card stays where the phone has it, between the alerts and today's card. **The columns are the same whatever is in them**, so a read that lands late, a day confirmed or a refetch cannot move a primary-pane button left or right. **Waiting work sits beside the primary pane, except when every primary read has answered and there is nothing to do there;** then it goes under the summary card, in the primary column. A failed read is something to do (its notice and retry), and a read still on its way is not an empty one. With no waiting work the right side is blank and rows keep the primary pane's width; "Nothing needs you today" alone is centred across both. The secondary pane scrolls with the page. | GAP-124a had split Home by position only. With nothing to confirm, the left column was blank and rent due sat alone on the right; one alert ran 1,120px wide; and alerts spanning both panes pushed rent due down the page. **Stable position:** Home is where days are confirmed and money is recorded, and its six reads land in any order; a button that moves as one lands is a tap on the wrong one. This covers sideways movement only: cards still move up and down as rows arrive and leave, exactly as below `lg`, and that could put a different money button under the pointer (**GAP-253**). *Amended 25 Dec 2026:* recording a day no longer moves anything (M-50). **Still open:** an alert that arrives after the day cards pushes them down, 66px for one alert at `lg` and 86px at 360px, which leaves "Paid in full" where "Something else" and "Didn't run" were. Today's cards do the same to "Earlier days" when they arrive second, by about 275px for one bus. **The two panes' tops start 16px apart when there is no alert, on purpose:** closing the empty alerts gap changes the page's height, and with it where the browser leaves the scroll after a card goes, which is one of the things that moves buttons. Only waiting work can change column, and its rows only navigate. **Alerts inside the primary pane:** §14 puts them there, and they are still the first thing at the top left. **Not sticky, though it was:** three sections are taller than a laptop screen, and a stuck pane keeps its own end out of view until the primary pane has been scrolled to the bottom. **Declined: a centred 640px stack on a sparse day.** It looks better balanced, and was built first; but Home became two panes as the reads landed, moving "Paid in full" 240px sideways. **Declined: a minimum number of entries before splitting.** Confirming one day could drop Home below it, which moved waiting work under the days and changed the page's height, and with it where the browser left the scroll; and a fourth bus, collapsing today's cards to one row, undid the split. **Declined:** an "all clear" message in an empty pane (§3.2: empty is not a nudge) |
| **M-48** ⚑ *(added 25 Dec 2026, GAP-246)* | **Reports on a wide screen: both views at once, and a table you can sort without changing what it says.** Reports take the 1152px measure (M-45). **Widths** — both are the container's own (§4.1), not the window's. From **768px** of content a report shows its chart and its table together and the Chart/Table toggle goes; the catalogue becomes three columns with nothing folded behind "Show all". From **480px** of its own width a report table gains its sort controls. Below each, the phone form keeps its layout. **Arrangement** — side by side, 2:3, for cash position and lost days; the month and the year stack until 960px of content, because a bar with a figure at both ends needs the room; trips and fuel always stack. Date and vehicle fields stay at the 672px form measure (M-45). **Month and year** — the cards become one table: each owner's share and every late cost or earning sits directly beneath its vehicle, always open, its amount in the column it belongs to, and moves with the vehicle. **Late lines are headed "The figures above already allow for these"**, once for the group, here and on the phone card — the one change this makes to the phone. "All vehicles" closes it with the totals the tiles already show. **Sorting** — by the stored value: amounts as whole minor units, dates by day, ages by how late, names with 9 before 10; "Lost / eligible" by the days lost alone, so 10 of 12 ranks above 9 of 9. First press is largest first for a figure and A–Z or earliest first otherwise; the second reverses it; the third returns to the report's own order. **A figure that is not available is last in both directions**, and a total that includes one is not available. Ties keep the report's order. **Starting order** — the order the report arrives in, marked on its column where a column describes it: who owes us and trips, largest first; fuel, earliest first; no column marked on the rest. **A sort is a view:** it outlasts a window narrowing and widening, and loading another month, but not leaving the report; it changes no total and no export, and is set aside while the page prints. **Controls** — a button filling the header cell, 44px tall, 8px apart, with `aria-sort` and an arrow. | **768px, not `lg`:** the content is 904px wide in a 1024px window and 736px on a 768px tablet, so this is the same line, and it holds if the rail's width ever changes. **Chosen in script, not hidden by CSS:** the two forms differ in what exists, and hiding one would leave two copies of every date field in the page. **Last both ways:** first in one direction would put "we do not know" at the top of a list of worst trips, which is reading it as zero (W-56). **Late facts always open:** behind a control, a reader sorting by profit would not know one was there. **In its own column:** a late cost lined up under Profit reads as profit. **"Allow for", not "already counted":** under "Spent" with nothing said, a late cost reads as still to be added; but a waived Rs 400 charge is listed and added nothing, so "counted" would be false of that line read alone. **What the list holds (GAP-250, closed 25 Dec 2026):** every late line the figures above took, adding up to exactly their late part: rent, daily lease amounts, mileage charges, customer contributions and trips under Earned; costs, driver and management fees and write-offs under Spent. A waived charge is two lines, the charge in full and under it "Waiver · Mileage excess" as a minus, in the same column; the word and the sign carry it, not a colour. A write-off is its own line under Spent, never beside a waiver as if they were one thing (W-28). An insurer settlement is not listed: it is counted in the month the money was received and has no late flag, so one recorded after that month closed changes the closed month's figure instead of showing here (GAP-259). **A real zero** says "Nothing earned or spent" under its Rs 0, unless late lines are there to explain it: it speaks of the figures, not of activity, because a charge waived in full also comes to nothing. **A vehicle with no entries yet** (GAP-251, closed 26 Dec 2026) says so in place of each amount, has nothing to open, no bar in the chart and, on a phone, its own line under the chart. The totals leave it out rather than turn not available, since it is known to add nothing; with no entries for any vehicle, the totals say "no entries yet" too. With no vehicle listed at all they say "no vehicles", which is also true for a manager with none shared that month. **A vehicle not in the fleet yet** is not listed, and a month with none says "No vehicles to show for these dates". **On the phone card** each late line starts with "Earned" or "Spent"; the coloured edge was the only thing saying it. **Lost days by count:** it is the first figure in the cell, and each lost day costs a day's money whatever the share. **A third press:** most reports arrive in an order no column describes, and it would otherwise be lost until the screen was reopened. **Declined: a total under who owes us, ageing and lost days** — the phone shows none, and §14 allows no figure on a wide screen alone (the dashboard is the one exception: M-52). **Declined: remembering a sort, or putting it in the address** — a report opened from a link would then be in an order its reader did not choose. **Declined: sorting on the phone** — there is no room for 44px controls beside the figures. **Declined: starting ageing with the oldest first** — the phone would then show a different order from the laptop for the same report. |
| **M-49** ⚑ *(added 25 Dec 2026, GAP-247)* | **The Review shell's wide form is the phone's own elements opened up, never a second screen.** Three forms, chosen by the width of the content box, not the window. **Below 54rem** (every phone held upright): cards in one column; *This month* gains an **All vehicles** card (earned, spent, profit) and a **Compare with {month}** button that opens last month's figures, the changes and the bars in place. **From 54rem** (a window of 896px, so all of `lg`, and the largest phones held sideways): the comparison is always open and the button is gone; headline share beside the fleet's totals; vehicles two across. **From 68rem** (a window of 1208px, or 1223px where a scrollbar takes up room, so all of `xl` either way): the totals stay two by two; vehicles three across, the bus and both cars in one row. **Small multiples** — four measures (earned, spent, profit, my share), two bars each: this month filled, last month outlined, one hue; each labelled with its month and amount. All vehicles share one scale and the page says so; each line reserves the same room for its amount, or a longer figure would shorten its own bar. A loss runs left of the zero line and says "loss". Totals carry no bars: they would be on a different scale. **No amount is ever cut short** (§8.2): short of room it wraps between its words, a headline steps down a size only where its card is too narrow for it, and on the vehicle's own screen the three tiles stack: at 320px always, and at any width under 68rem (1024px included) when one of the amounts is longer than "Rs 180,000", ten characters. **Bars that could not be compared are not drawn:** where the longest amount leaves a bar under 32px of track, the amounts and the changes stand alone and the key promises no scale. Both looks share one 4px minimum, so equal amounts always draw equal bars. **Changes** — amount in words ("Rs 8,000 less") and whole percent, rounded half-up; a move that rounds to nothing reads "under 1%"; against a month of zero, the amount alone. No good/bad colour: spending more is not always worse. If either side is not available the change reads "can't compare". **A vehicle that joined this month** has "not in the fleet yet" for the month before, in place of each figure, and "can't compare" for each change (GAP-251, closed 26 Dec 2026: the API leaves a vehicle out of a month before its first entry). The fleet's totals and the headline still compare: each is what the business came to that month, and the vehicle's own panel shows why a total rose. **A vehicle with no entries yet** is a card with that reason and no comparison. For a manager the reason is "not in that month's report", since the vehicle may only not have been shared then, and totals over two different sets of vehicles are refused a comparison (no link leads a manager here, a typed address does). **The vehicle's own screen**, opened on a month before its first entry, keeps its name and says "Not in the fleet yet". **An open month says so** in the key and in the headline itself: "My share this month so far", its change "vs all of November 2026", in plain ink with no good or serious colour, because early in a month nearly every share is far below the last. A finished month keeps "vs last month" and its colour. The headline and the panel read the same figure, so a share not held is "no share held" in both, and an unchanged one is "No change" with no arrow. **Late entries** are named with the month they belong to, under "The figures above already allow for these", so nobody subtracts them twice. The lines add up to exactly what the totals took from earlier months (GAP-250, closed 25 Dec 2026; M-48 says what the list holds): a charge waived automatically is listed in full with its waiver under it as a minus, and contributions and write-offs are listed too. "Allow for" stays: it is true of a pair that comes to nothing. **Measure** — all four Review screens use `contentWidth="wide"`, which M-45 recorded as Home's alone. **My money** — bars for the four all-time figures only; *Earned* is one month's and gets none | **One set of elements, not two layouts:** §14's "a number that appears only on desktop" cannot happen when there is only one copy of the number. **54rem, not `lg`:** §4.1 says container; it also leaves room for a visible scrollbar at 1024px. **68rem, not the full 70:** a scrollbar that takes up room comes out of the 1152px measure, and at 70 such a window never got the third column at any width. Declined: **a chart library chart** (`reports/charts` has no shared scale, second series or loss, and §11.3 keeps the library in the Reports chunk); **vehicles three across at `lg`** (the bars drop to about a hundred pixels); **bars on the totals**; **the totals four across** (built first: about 118px is left for an amount, and a fleet loss was cut off mid-figure); **a separate feed of late entries** (§7.8: on the vehicle concerned); **an all-time earned bar on My money** (no endpoint returns it, and working it back from the balance would be a second copy of the server's rule); **more than two months** (one request per month, for a figure *The year* already reports; superseded for the owner's dashboard by M-52) |
| **M-50** ⚑ *(added 25 Dec 2026, GAP-253)* | **A day recorded on Home keeps its card, in its place and at its height, until the person leaves Home.** This covers today's card, an earlier day and "Confirm all". The card turns into a statement with nothing on it to tap. **One day:** vehicle, date, driver, state, and the amounts earned and received, both always; a day excused for a trip says so and states no amount. It reads the same on a later visit. **"Confirm all":** vehicle and driver, how many days, the amount received, and the dates with their state ("Paid in full · 22 Dec–23 Dec"). Dates form a range only when no day is skipped, and past three ranges it gives the first and the last ("1 Dec to 23 Dec, not every day"), so the text always fits the height it has. **When it cannot say what became of the days** (none was still waiting, or the answer was lost), it says "No longer waiting. There is nothing left to record here." **What it says comes from the server's answer**, never from what was asked for. Until the answer comes the card says "Not yet saved" (M-12), has no button, and still counts as work. **Leaving Home before the answer** changes none of that: Home opened again shows the card still "Not yet saved", with no button, and it settles in its place when the answer lands. This includes a write queued while offline. **If the write fails** the card is actionable again and gives the reason under its buttons, and a single day stays on its own card, never folded into a "Confirm all" (one answered from its group is named on the group's, below); with no answer from the server it says so in M-58's words. **Counts are of what is still to do:** a recorded day leaves "Earlier days" and the bell at once, so the heading can read "Earlier days · 0" above recorded cards, and "Nothing needs you today" waits until the next visit. The summary card's *Expected* now reads "2 vehicles today", not "to confirm": its amount is the whole day's and does not fall as days are recorded. **Room for work:** "Earlier days" shows three cards and as many more as are recorded, so new ones appear below and recorded ones never fill it. **A day not yet saved is sent once:** it is on no other card, and a "Confirm all" for the same lease has "24 Dec has to be saved first" in place of its button. *(The reason was that the server would record that day with the rest. Since GAP-262 it would not; the wait stays, so that a lease has one write at a time.)* **A Home not yet drawn again after midnight** still shows the old list, with "Confirm all" on it. Until 29 Dec 2026 that could record a day the list did not show, such as one sent as "Didn't run" at 23:58, as paid in full. *Closed by GAP-262:* "Confirm all" names the days on its card at the tap, and the server records no other. **Still open:** one of today's cards that failed before midnight loses its reason when the date changes, and joins "Confirm all" once Home is drawn again. It is then on the card, in the count and in the total, but nothing says it was sent as something else. ⚑ **One of several days by itself** *(added v1.39, GAP-398)*. Under "Confirm all" is **Record a day by itself**. It opens a sheet with the driver and bus, every day of the group by date with its amount, and room below for one day card. Choosing a day shows its card there, the same one as anywhere else, with the same three answers. **The day card stays where it is; what is above it gives way.** The card stands at the foot of the sheet with its room kept from the start, so the sheet opens with no money button on it and a second tap on a day only chooses it again: choosing a day moves none, but for one case below. The list scrolls in what is left above it. The row that says the list is old (M-28) scrolls there too, above the first day, and the reason a day was not saved is under that day, with its date, whichever day is chosen, until it is sent again. So neither moves the card's buttons. Each is scrolled to when it comes, the reason if its day is the one chosen. Either one coming or going moves the days, so for half a second after that a tap on a day is not taken, and then no day is chosen: the card goes at that tap, its place says *"Choose a day from the list."*, and an answer tapped next lands on nothing instead of on the day chosen before. The case: with no connection, M-28's row can come at the very tap that chooses a day. A second tap from about 0.7 seconds on can then choose the day beside it; the card names the day it is for. Neither stays in sight when the list is scrolled further: on a phone, held in place, the two covered every day, and the next one could not be chosen. All three buttons are in view at 320 × 568 with nine days waiting. Not always: a driver's name of about 55 letters on a screen that small, or a large text size on any, makes the card taller than the room, and then the whole sheet scrolls and the two lower buttons may have to be scrolled to. *(The list first had a fixed greatest height, which left no room for M-28's row. With four or more days at 360 × 640 the row pushed "Paid in full" down over the place of "Didn't run". Corrected 2 Jan 2027, before release.)* An answered day keeps its row, which says what the server recorded, *"Not yet saved"*, *"Not saved"*, *"May have been saved"* when no answer came (M-58), or *"No longer waiting"*. The sheet stays open until the person closes it, past midnight and whatever the list does meanwhile: opening it fixes the order of the cards, so an older day arriving cannot put its card behind "Show all". **On Home** the answered day is out of the count, the total and the request at the tap, and "Confirm all" waits for it as for any day not yet saved. Once it has been on screen the group stays one card, in its place and at its height, until the person leaves Home, also when a refresh and not an answer takes its days: with one day left (*"1 day waiting, 3 Aug"*, **Confirm 3 Aug at expected amount**) or none, when it becomes the recorded statement. Recorded, it speaks for the days answered by themselves too: *"3 days recorded"*, *"Didn't run: 1 · Paid in full: 2"*. A day that was not saved is named where "Confirm all" was, *"29 Dec was not saved. Open it to see why."*, in the height the button had, so that the next driver's buttons stay; the reason is in the sheet. ⚑ A refused "Confirm all" still gives its reason under its buttons, as above, and moves the cards below it down by that much. Keeping them still would take room for three lines on every card, every day. Leaving Home before the answer, no connection, and a new date work as above. **What ends it:** going to another screen once the answer is in, switching business (the page reloads), reloading, and a new business date. **Midnight in Colombo:** the first time Home is drawn again after it, today's cards become the new day's, each in the old one's place and no shorter while it is read. On a refresh with every answer in, recorded cards under "Earlier days" go too, and what is below them moves up. They stay if that first drawing is a tap, or if an answer is still awaited, and then nothing already on the page moves. One of today's cards still awaiting its answer also stays where it is and settles there, dated the day it was for; that bus's card for the new day goes below "Earlier days". All of this lasts until the person leaves Home or the next midnight. A refresh by itself ends nothing. **The server wins:** if its list has a recorded day waiting again, that day is work again at once, and a "Confirm all" card keeps only the days still recorded. **Order:** from the first tap until the person leaves Home, or the date changes, the cards keep the order they had; a day that was not on screen at the last tap goes last, even if every recorded card has since gone, and takes its oldest-first place on the next visit. | A recorded day leaves the server's list. Taking its card away moved the next driver's button to the spot just clicked, where a second click records another driver's money: after a refresh another "Paid in full" or "Confirm all" covered at least half of that spot in 177 of 396 swept cases at 1280px, 180 at 1024px and 190 at 360px. It is now none at each. **Same height, not only same place:** the statement is shorter than the card it replaces, and closing up by itself did this in 36 to 39 of those cases, before any refresh. The height is measured at the tap, since a long name or a 320px screen changes it. **Not actionable while unanswered, even after leaving:** otherwise the returning Home offers the same day again, then drops its card when the answer lands, which is the same movement. **"Nothing left to record", not "already recorded":** a trip or a change of driver also takes a day off the waiting list, and then nothing was recorded or paid. Nor does it send anyone to the driver's page, which goes back only 30 days. **Held past midnight while unanswered:** a day sent as "Didn't run" at 23:58 was back at 00:01 inside "Confirm all", and a tap there could reach the server first and record it as paid in full. GAP-262 does not remove the need: that "Confirm all" shows the day, so it would name it. **The new day's card below "Earlier days":** above it, it would push another driver's button down. **Declined: hiding only the unanswered day from "Confirm all"** — its card then left as the answer landed, and the next driver's button took its place. **Nothing to tap, not even a link:** it sits where a money button was a moment ago, so a second tap there must do nothing. **Declined: ignoring clicks for a moment after the list moves** — it can swallow a real one. **Declined: closing the gap after a few seconds, or on scrolling** — it is the same movement, only later. **Declined: a smaller card with a blank space under it** — no gain, and the space reads as something missing. **Declined: a day card on Home for each waiting day** — nine of them are a wall to scroll past, and the ordinary week has one answer. **Declined: a day card for the last day left** — its "Paid in full" would come where the group's buttons were. **Declined: the sheet closing by itself once a day is answered** — Home's buttons would be under the finger. **Declined: opening it with the oldest day chosen** — its "Paid in full" could come under the second tap of the one that opened it. **Declined: "Undo" on the card** — a recorded day is corrected, not undone (W-50), and a button there is what this removes. **Still moves:** an alert, or today's cards, arriving late (M-47); a failed refresh, whose notice is drawn above the list; and a failed write, whose reason makes its own card taller and moves the cards below it, though its own buttons stay put. In the sheet of days it does neither: the reason is in the list (GAP-398) |
| **M-51** ⚑ *(added 26 Dec 2026, GAP-260)* | **A report can be taken away: Download CSV and Print, and both say exactly what the table says.** **Where** — beside the report's dates, from the 768px of content at which it takes its full form (M-48). Not on a phone. Two secondary buttons, 44px tall, 8px apart; neither is the screen's primary action. Absent while the report is loading, when the read or a later re-read failed or was refused, even though the old figures stay on screen (M-28), and when nothing is listed. The driver's statement withholds its Print in the same way. The browser's own print cannot be withheld, so a page printed from old figures carries the row's words at its top. Two reports have a figure outside their lists, and it is enough to hand over: the year's overheads, and the deposits held in where is our cash. With that at zero too, they are empty like any other. The transactions page keeps its own Export CSV and has nothing to print. **Order** — the report's own, whatever sort is showing (M-48). **Amounts in the file** — plain rupees with two decimals, a hyphen for a minus, no separators; "(Rs)" is in the heading, so a spreadsheet adds the column up. **Missing figures** — the screen's own reason in the cell ("no entries yet", "no distance recorded"), never 0 and never blank (W-56); a sum passes over words. **Totals** — a closing total is left out of the file, because the column adds up to it and a total row would double it. It is on the page. **Rows with lines** (month and year) — each owner's share and each late line is a row of its own, the vehicle's name repeated and "Line" saying what it is. Its amount goes under "Included in earned", "Included in spent" or "Included in profit", not under the vehicle's own figure; a late line's month is in "Belongs to". **An open month** — its figures can still change, so it carries the word the month picker uses: "(open)" after the dates on the page, `-open` at the end of the file's name, and "(open)" in the "Month" column at the end of every row of the month's file. A closed month has the same column without the word. Only a month the list of months says is closed goes without it: one the list does not have counts as open. When the list first says a month is closed, the buttons wait until its figures have been read again, so none read before the close is handed over as final. **One table to a file** — where is our cash is three lists on screen and one table in the file, an amount column for each list and one for deposits, so nothing invites adding them together; the year's overheads are a row with no vehicle and a column of their own, and with no vehicle listed the row above them says "no vehicles". "4 / 24" days is two columns, because a spreadsheet reads it as a date. A report about one vehicle names it on every row. **Dates** — `YYYY-MM-DD`. **Safe to open** — UTF-8 with its mark, CRLF, quotes where a field needs them; words that begin with `=`, `+`, `-`, `@`, their full-width forms (`＝`, `＋`, `－`, `＠`), a tab or a line break get a leading `'`, spaces in front or not. A negative amount is a number and gets none. *(Amended 29 Dec 2026, GAP-270: the transactions page's own export follows this paragraph too, from the same code.)* **File name** — `fleetsettle-`, the report's title, the vehicle if it is about one, and its dates, in plain ASCII. While it prints, the tab's title is that same name, because "Save as PDF" offers the title; the old title comes back when the dialog closes. **The page** — A4 with 15mm margins, standing up; trips lies on its side for its six columns. At the top: the business, the title, the vehicle if there is one, the dates the figures are for, then when they were read and when they were printed, to the minute on the business's own clock ("Figures read on", "Printed on"; one line when the two are the same minute). Then every row, with the headings repeated on each page and a vehicle kept on one page with its lines. A long name with no space in it wraps, so no amount is pushed off the page. No navigation, button, field or chart. | **Built in the browser from what is on screen:** a person can only take what the server already let them see (W-49), and the two cannot disagree. **One column list per report** feeds the screen, the page and the file, so a new column reaches all three. **768px:** the width at which the whole table is on screen to compare with. **Words for a missing figure, not an empty cell:** a blank is read as nothing owed. **No chart on paper:** its colours do not survive a grey printer. Lost days' by-month, by-weekday and by-reason figures are only in its charts, so they are in neither the file nor the page; the table is. **A report with no dates of its own** says "As of" the day its figures were read, not the day it was printed: a tab can stay open overnight. **"(open)" as a column of words**, not a line above the headings: a line there is read as the headings, and a file's name is lost when it is renamed or added to another. Words in their own column are in no sum. **The page is drawn only while printing**, so no figure is in the screen twice. Printing from a phone's own menu gives the same page. **What it cannot do.** A plain CSV cannot tell Excel that a cell is text: an account named only in digits becomes a number, and a registration like `12-3456` can become a date. A missing figure is words, so `SUM` passes over it, but `=A2+B2` on that cell shows an error. A vehicle with more lines than one page holds runs on to the next, which repeats the headings but not the vehicle's name. |
| **M-52** ⚑ *(added 26 Dec 2026, GAP-261)* | **The owner's dashboard sits under *This month* in Review, from `lg` (a window of 1024px).** Below that it is not drawn and nothing is asked for on its behalf. It answers, in this order: did we make money, which vehicle made it, how many days were lost, who owes us and for how long, how much can be taken out, where the cash is. **Over time:** *Profit by month*, one small chart for all vehicles and one per vehicle on one shared scale, with a table of earned, spent and profit (*How was this month*, one read per month); *Profit by vehicle* for the same months, with overheads beside it and not taken off (*How was the year*); *Lost days* out of `ran + lost`, by month, driver and reason (*Lost days*). **Today:** *Who owes us*; *Who is overdue, and by how long*; *What can we safely take out*; *Where is our cash*, with no total. Each panel opens the report it came from, on the same dates, and each month's name opens that month. **Every figure is one a report prints, except four kinds, which no report prints:** the total owed, the total overdue, the total at each age (five lines), and lost days over all drivers ("16 of 128 days"). Each is the plain sum of that report's own rows, and the phone can check it only by adding them up. **These four await the owner's confirmation:** keep them, or print the same totals on the reports. **The span** is 6 or 12 months ending with the open month, or every month there is when there are fewer; it is kept in the address (`?months=12`) and replaces the entry, so Back leaves the screen. **A month without a figure** is a dash and a gap, with its reason in the table: "not in the fleet yet" for a month that ends before the vehicle's first entry, "no entries yet" for a vehicle with nothing recorded at all, "no vehicles" for the totals of a month that lists none, or "Couldn’t be loaded" with Try again. A real zero has its line and a printed 0. A loss hangs below the line and says "loss". **The open month** is hatched and says "still open", and a total that includes it says so. **Late entries:** a month carries the note M-49 uses. **The months and the year can add up to different amounts:** the year counts an entry on its own date, the month counts it in the month that was open when it was recorded. **Money from an insurer is the exception**, and the notes leave it out in so many words: it goes by the day it came in both reports, so it is in the month that covers that day, open or closed. **A limit:** if it came on a day no month covers yet (3 January, with December still open), it is in no month's report, and the year shows it only in a span that reaches that day. *Profit by vehicle* always says how the two count, with "can", because not every cause can be seen from the screen: an entry dated after the last day of a month still open carries no late mark, nor does one dated before the business's first month. It adds a sentence for each cause it can see: the open month has ended by the business's own date, so later entries are counted in it and not in the year; and late entries from before the span that do not come to nothing (a charge waived in full does). It never says the two do differ. **A panel that fails** says so and offers Try again; the others stay. No write action. Owner and owner-manager only. **Amendment to §14:** By the owner's decision of 26 Dec 2026 the dashboard may be desktop-only, on condition that every figure on it is a figure from a report the phone can open. | **On *This month*, not a screen of its own:** the owner lands there, one address works on a phone and on a desktop, and no link on a phone can lead to a screen that is empty there. **Supersedes one refusal in M-49** (more than two months, one request per month): the owner has asked for the trend, and the year's report has no split by month. The cost is 6 or 12 month reads, two of them already made by *This month*, and coming back to the screen within five minutes does not ask for a closed month again. A closed month can still change (GAP-259). **Any write that succeeds in this window makes every report already read out of date**, when it finishes and whichever screen made it: one on screen is read again at once, the rest when next opened. A write made anywhere else, on another device or in another tab, shows the first time the person comes back to the screen or the window more than five minutes after the month was last read; a page left in view does not read itself again. Declined: **a manager's dashboard** (Review is not the manager's, and *How was the year* is the owners' alone); **any write action** (the compact density of §4 rests on there being none); **a new endpoint** in this change; **lost days per vehicle** (the report counts them by driver, and idle or off-road days are not lost days, so a figure would be invented); **profit after overheads** (no report states it, W-32); **a total for cash** (the report has none, and its lines need not add up to the cash on hand); **the value of lost days as one total** (the report keeps it per driver); **comparison with the span before** (another year's read, for a figure nobody asked for). M-48's refusal of a total on *Who owes us* and *Who is overdue* still holds on those two screens |
| **M-53** ⚑ *(added 29 Dec 2026, GAP-264)* | **An archived vehicle is not offered for new work, and where a late entry is allowed it says "Archived" in words.** **Gone:** from *New trip* in Quick Add; from the calendar, whose free days offer neither a rental nor a trip; from the vehicle's own actions (*Start a daily lease*, *Book trip*, *Change daily lease driver*); from the fuel sheet, which must never fill one in by itself; from Home's paperwork warnings. **Still there:** the vehicle in the Vehicles list (v1.18.4), its history, *Record expense*, *Report incident* and *End daily lease*. **In Record expense** the row carries "Archived" under the registration, and under the date the form says "Archived — only a cost dated on or before the day it was archived can be recorded", whether the vehicle was chosen there or came with the sheet. Opened from an incident it says nothing, because an incident's bills are taken whatever their date (FL ST-1). *End daily lease* is also offered for one agreed with a last day still to come (FL F-4.8). **A refusal is the server's own sentence**, shown where every other error on that form is shown. The archive sheet says what will still be possible before it is confirmed. | The fuel sheet chose the first vehicle in the list, so an archived one could take a fill nobody meant for it. Declined: **leaving it out of Record expense** (the last bill arrives after the vehicle has gone); **a disabled row in New trip** (nothing a person can do with it there, and the picker is short); **limiting the date field** (the rule is the server's, and a date that cannot be picked explains nothing) |
| **M-54** ⚑ *(added 29 Dec 2026, GAP-265)* | **On a change of screen, focus goes to the new screen's heading.** A screen reader then says the screen's name, once, and the next Tab is the new screen's own. **A new screen is** another route, or the same route for another record. **It is not:** a change in the query alone (another month, a span, a filter); a sheet, dialog or menu opening; or a record chosen while its list is beside it (M-46), where the list has not gone anywhere and focus stays on the row. Below `lg` that record replaces the list, so it is a new screen, and Back from it goes to the list's heading. With two panes on arrival, the heading is the chosen record's. **Left alone:** opening the app, and any redirect on the way in; a sheet the new screen opens itself, until it closes; and a person who has already gone to another control while the screen loads. **How it looks** — the page does not scroll, and the ring shows only for someone on the keyboard, so a tap or a click shows nothing. **Declined: a live region that announces the screen** — with focus on the heading it would be said twice. **Declined: focus on the whole screen or its first control** — the first reads out everything, the second skips the name. **Declined: giving focus back on Back to the row that was opened** — better where it works, but the list may be reloading or changed, and one rule that always holds was preferred. **Declined: recognising a button that saves by its look, or ignoring a held Enter** — *Hold instead* saves and looks secondary, and two separate presses do the same harm as one held; so a dialog asks its opener to say it is safe, and forgetting to say so costs a few presses of Tab and not a booking (§10). **Declined: giving focus back to a control that was disabled for a moment** — nothing on screen today is both given focus back and disabled by its own save. **Declined: waiting for a record's name** — the heading takes focus at once, so where the name is still loading a screen reader may say "Vehicle" and not the registration | A person on a keyboard or a screen reader was sent to the top of the page by every move, and Tab went through the business name and the way out before reaching anything new |
| **M-55** ⚑ *(added 29 Dec 2026, GAP-266)* | **When a new version has been deployed, an open tab says "A new version is ready." with one button, "Reload the app".** **Where** — a row of its own at the foot of the content: above the tab bar on a phone, at the foot of the content column beside the rail. It covers nothing, takes no focus, and is read out politely. **It never reloads by itself.** **When it holds back:** on a screen that takes an entry (starting a rental or a daily lease, booking a trip, closing a lease, the opening balance, Settings) it is not drawn until the person leaves, from the first step of a form to the last. The one exception is a save there that the server has just refused as invalid: then the line reads "A new version is ready. This may not save until you leave this screen and reload.", without a button and at the top of the screen; behind an open sheet or dialog the line is there without its button; while a save is unanswered or waiting to be sent, or a photo is on its way, the button is absent and the words do not change; offline the line reads "A new version is ready. Reload when you're back online." **A photo that failed to send** ⚑ *(awaiting the owner)*: the button stays and the line goes on "A receipt photo has not been sent, and reloading loses it. If the cost is on a vehicle, trip or incident, you can send it again from there."; for a condition photo, "A photo has not been sent, and reloading loses it." The fields that choose what a report shows are not an entry. **A tap within half a second of the button appearing is ignored**; the keyboard is not held back | After a deploy an old tab went on as before and nobody was told. An old "Confirm all" is refused, an old payment sheet has no guard against being recorded twice, and a report not opened yet cannot be opened at all, because its file is no longer on the server. **At the foot, not the top**: a row arriving above the content pushes "Paid in full" out from under a finger, which is what M-50 is about. The foot is not free either: on a screen with a button at the bottom ("Driver money", "Export CSV") the row lifts that button by its own 57px and "Reload the app" lands partly where it was. Hence the half second: long enough that a tap already on its way to the old button is not taken as a tap on the new one. The figure is a judgement, not a measurement. **At the top after a refused save**, because there it moves the fields and leaves a save button at the bottom of the screen where it is. Opening balances is the exception: "Save as draft" is in the content there, so it moves down with the fields, and "Add a starting figure" lands almost where it was. That is accepted: a tap that misses opens a sheet and saves nothing. The line belongs to the form the refused save was sent from: leaving it ends it, and an answer that comes after the person has left marks nothing. **Not drawn on an entry screen**, rather than drawn without its button: arriving there it would lift the save button to where a field had been. Which screens those are is read from the page (a field is on it, or was at this address), so a new form is covered without being listed. `EntityPicker` and `MoneyField` are buttons and say they are fields with `data-entry-field`; fields that only choose what is shown are marked `data-view-fields`. **A failed photo is named and not held back**: its only copy is in the tab, so the person must know, but one that can never be sent would otherwise keep the tab old for good. **Declined: reloading by itself when nothing is open** — a page that changes under someone reading a figure to a driver is an interruption. **Declined: a dismiss button** — an old tab does not become safe because it was waved away. **Declined: an endpoint that reports the version** — the service worker already knows. **Declined: calling a refused save a sign of an old tab** — most refusals are ordinary; one makes the app look for a new version at once, and only if there is one does it say "may". **Not covered:** a failed save does not hold the button back, since one refused *because* the tab is old is cured only by a reload; a photo of an expense with no vehicle, trip or incident, and a condition photo, have no screen to send them again from; the sign-in and set-up screens have no row; a browser that allows no service worker is never told |
| **M-56** ⚑ *(added 29 Dec 2026, GAP-274)* | **A money sheet never opens holding an entry that is still being saved, and says what became of it.** It opens empty, except where it is opened from a record: Collect payment fills in the due that was tapped, and Edit expense the expense being corrected. Opened while its last save is unanswered, Collect payment opens empty too, and any sheet shows one line above its fields: *"Your last entry is still being sent."*, then *"Your last entry was saved."* The line goes when the next entry is saved or the sheet is opened again. **A preview does not outlive the answer it waited for:** Collect payment goes back to its amount, cleared if the last entry was saved, because that answer can settle the due the preview names. This covers Record expense, Fuel, Collect payment, Pay driver, Quick payment and Save banking | An empty sheet that will not save reads as a lost entry, and typing it again records the money twice. **M-61 carries this on:** the line is on every sheet that saves an entry, Save works while the last one is unanswered except in Collect payment, and a failure says which entry it was. ⚑ *(added 31 Dec 2026, GAP-279)* **A sheet keeps one repeat key while it is open.** If the entry is changed after a lost answer and saved again, the sheet stays open and shows the server's words: *"This was already saved, with different details. Close this, check what was recorded, and correct that record if it is wrong."* |
| **M-57** ⚑ *(added 30 Dec 2026, GAP-263, GAP-290)* | **A due shows what is still owed, and a payment is confirmed only against the dues as they are now.** Still owed is the amount less settled, waived and written off, on every screen. Where that is less than the original, the row shows it first and *"still owed of Rs 70,000"* under it; a finished due keeps its amount and its word. **The preview lists every due the payment reaches**, whichever lease or trip it is from, each with its kind and date, marked *settled* or *part paid*. **While the dues are being read again Confirm is off** and one line says *"Checking what is owed…"*; a due's amount is filled in only when that read is done, and only for the due this opening was for. A read counts only if it started after the sheet was opened and after the last save of any kind ended, whether that save was answered or lost. **If the dues change under a preview** it goes back to the amount and says *"What is owed has changed. Check the amount."*, or, when it was the last entry that changed them, opens empty with M-56's *"Your last entry was saved."* If the dues cannot be read, Confirm stays off and the read can be tried again. Offline, the last dues read still serve, unless a save has ended since. ⚑ **Coming back to the app or the tab reads them again** *(v1.37, GAP-319)*, under the same rules: Confirm waits, what was typed stays, and if they cannot be read the preview stays with Confirm off and the read can be tried again. With no connection the last ones serve until it is back. ⚑ **Only a changed preview goes back to the amount:** a due added that the payment does not reach changes nothing. An amount filled in from a due, or gone back to from a preview, says *"What is owed has changed. Check the amount."* there too, and is not altered. Where the pad comes up by itself like this, a tap in its first half second does nothing: it was on its way to Confirm. While the payment is on its way nothing moves, whatever is read. ⚑ **The same payment tried again after a lost answer keeps the preview it was sent with** *(v1.37, GAP-317)*, straight away or after going back to the amount and saving it unchanged. Right above its buttons stand M-58's sentence, which is read out, and, if the dues are no longer those, *"What is owed has changed since this was sent. This payment may be why."* Confirm does not wait for the dues. With the amount or the date changed the preview is on the dues as they are now, and the service refuses it if the first was saved (M-56). ⚑ **Then the sheet says where the money went, from the service's answer:** *"Saved. This is where the money went:"*, each due with what was put on it, *settled* or *part paid* as it stands by then, or *rest waived* or *rest written off* if that is what became of the part nobody paid *(v1.38)*, anything held as credit, and **Done**. It does so whenever an answer had been lost, and, lost or not, whenever it is not what the preview said: *"Saved, but what was owed had changed. This is where the money went:"*. On a try after a lost answer that is said only if the money itself went otherwise, because a due waived or paid off since is no change in where it went *(v1.38)*. Otherwise the sheet closes as before. ⚑ **The preview takes no tap in its first half second** *(v1.38, GAP-392)*, neither on Confirm nor on Change allocation: its buttons come up where the pad's Save was, and a second tap there sent a payment nobody had read. A key or a screen reader is not held to it. ⚑ **The list of dues scrolls by itself, and Confirm stays where it is** *(v1.38)*: at 360 × 640 about three dues are in sight and the rest are scrolled to. However many there are, and whichever of these sentences stand above it, Confirm is at the same place and in view. Two things can still push it out of view at that size, and the whole sheet then scrolls: a customer name of about 90 letters, and, with four dues or more, the signed-out block above the card. On a shorter or narrower screen the sheet may have to scroll too. Since some dues can be out of sight, the heading says how many there are: *"Received Rs 56 from Nimal Perera, for 8 dues"*. The same list is in the sheet that says where the money went, and its Done is in view too. ⚑ **If the sheet was closed before the answer came, the screen says it** *(v1.38)*, whichever screen that is by then, wherever the sheet itself would have: *"Rs 7 from Nimal Perera was saved, but what was owed had changed."* and *"It went to: Rent · 12 Aug, Rs 7, settled."* It is a `Toast` that stays until it is put away. **On a screen that takes an entry it waits**, from one form to the next, and is said once the person has left: arriving there it would lift the button that sends to where a field had been, which is M-55's rule. With many dues its text scrolls, and its dismiss button stays in view. It is not kept if the app is closed, reloaded or opened on another business first, or if the person signs out | The list still held a due just paid, so the same Rs 7 was filled in, and the preview moved from July to August with Confirm live: one more tap recorded it twice. **Declined: showing only the original amount** — a part-paid due then looks untouched. **Declined: letting the preview follow the new list** — that is the defect. **Declined: filling in from the old list and correcting it after** — a figure that changes by itself after it is read is not believed. **Declined: closing on a retry that is saved** — it is one tap fewer, but the person was told it might have been saved and never where it went. **Declined: saying that the dues changed because of this payment** — somebody else may have changed them, and the app cannot tell. **Declined: holding the retry until the dues are read** — only the service can say whether the first was saved, and asking it is what the retry does. **Declined: a version of the dues sent with the payment** — decided in FL v1.1.47, and it stands. **Declined: Confirm grey for its first half second** — it would flicker at every payment, and M-55 has the same rule without that. **Declined: Confirm only after the last due has been scrolled to** — a tap more on every long payment; the count and the total are in view. **Declined: saying it in the sheet when it is next opened** — that may be never. **Declined: saying it at the top of an entry screen**, as M-28's row does — the fields would move under a finger for something that can wait. **Not done: the same two taps elsewhere.** They still save on a form in steps, where Next becomes the button that saves (starting a rental, booking a trip, closing one), on a sheet whose save button is uncovered as the pad over it closes, and on going live with the opening balances |
| **M-58** ⚑ *(added 30 Dec 2026, GAP-271)* | **Today is read when a screen or a sheet is drawn, and a date the person can see is theirs.** **A tap acts on the screen as it was drawn.** A screen left open past midnight in Colombo takes the new date after the next tap has done everything it does, or on coming back to the tab, and never while a sheet or dialog is open: then it waits until the last one closes. So the first tap after midnight is never lost, and Export CSV downloads the dates that were on screen. Nothing moves on a screen nobody is touching. A driver's page, whose list of days ends today, keeps showing the old list while the new one is read. A report whose dates were not chosen follows it: its range ends today, and a month's or a year's report starts on the new one. Dates that were chosen stay. **A sheet reads the clock itself when it opens**, so one opened by the first tap after midnight is on the new day though the screen behind it is not yet. **Open across midnight, it keeps the date it shows, what was chosen and everything typed in it**, and saves that date, even if the driver's page behind it fails to read the new day; opened again, it starts on the new day. **No money sheet saves a date it does not show:** Fuel was the one that did, and now shows it (§7.3). **A screen that is itself a form** (starting a rental, booking a trip, closing a lease, the opening balance) keeps the dates it opened with, all of which it shows. **Home and the rental's page (the lease hub) are apart:** they read today only when they are drawn. On Home a tap or a return to the tab must not by itself bring the new day's cards: a card waiting for its answer would lose its place (M-50). The rental's page is still to follow. **A save that gets no answer is not called a failure.** In place of the browser's own error the sheet says *"The server didn't answer, so this may have been saved. Check what is recorded before saving it again."* It stays open with what was typed. What is on screen is read again without the person doing anything, but **only once the server answers**, and not while a sheet is open: the read may change what the person is choosing from. Until then the app asks one small question, after a second and then less and less often, to every 30 seconds, and again when the device says it is back online or the person returns to the tab. While the question goes unanswered the screen keeps what it had and says that it is old (M-28), and so it does if the connection goes again during the reading. **Being signed out is not an answer here:** the screen keeps the entry and the sentence, says they are signed out (M-28), and the app goes on asking until the sign-in works. **Coming back to the tab, or back online, asks that one question and nothing else** *(31 Dec 2026, GAP-343)*: what is on screen is read again only once it is answered, and the entry and the sentence stay through that reading too. **The API's own error is an answer:** the asking ends, and what could not be read again is shown as old (M-28). A loan's sheets keep their own sentence, which says the same of the loan. **Closing a month** says the same, on the screen and not in the dialog, which closes: left open it would go on to name the next month. If another month is then open, the one sent was closed (months close in order, W-35), and the screen says so. **A 5xx that is not in the API's own words** came from something in front of it, which cannot say whether the save went through, so it counts as no answer. A refusal, or an error in the API's own words, reads as before | The date was worked out once, when the app loaded. After midnight a report ended a day early and a fuel fill was saved on the day before, unseen; at a month end that is the wrong month. A lost answer read "Failed to fetch" over the old figures, and entering it again records the money twice. **Declined: moving an open sheet's date on at midnight** — the person has read it, and a fill logged at 23:58 was bought that day. **Declined: a note in the sheet that the day has changed** — the date is there to read. **Declined: a timer that redraws at midnight** — it would move things under a finger. **Declined: redrawing as the tap lands, or when the window takes focus** — the tap itself causes both, and the button was replaced before it could act: a deposit movement was not recorded and an advance did not open. **Declined: Home on the same rule** — tried, and a day sent before midnight lost its card, and cards moved under the click. **Declined: keeping a report's old figures up while the new range is read** — under the new dates they would be a wrong number that looks right. **Declined: reading again at once** — with the connection still down it replaced a filled-in form with an error about seven seconds later. **Declined: reading again behind an open sheet** — its choices may come from what is read. **Declined: different words for payments, costs and banking**, where trying again from the same sheet is safe (FL F-2.2) — two sentences to tell apart, and looking first is right for both |
| **M-60** ⚑ *(added 30 Dec 2026, GAP-278)* | **A rental refused because the vehicle is already rented names that rental and offers to open it.** The message gives the customer and the dates, and says nothing was recorded. Under it is an outline **Open that rental** button; Start stays the main action, for other dates. When it is the same customer from the same day, the message says instead that the rental **is already started**, and asks for the monthly amount and the deposit to be checked, because the saved one may differ from what is typed. Only then do photos taken on the form go to the rental that is opened. A trip or a daily lease in the way is named the same way, with no button. After any of these the app reads everything again, so the vehicle's page and Home show what is there. **The refusal goes as soon as the customer, a date or a photo on the form changes**, because it is about what was sent. **If the rental in the way has not started**, the message says to open it to cancel it, and **Cancel this rental** is on that rental's own screen, not in its menu. It opens a sheet that says the amount will no longer be owed and that the deposit held will be in Deposits to release, above one red button | Somebody who has pressed Start twice needs to see that the first press worked, not that something clashed. **Declined: opening it by itself** — the refusal may be about somebody else's rental. **Declined: disabling Start after a lost answer** — the first press may not have been saved. **Declined: cancelling the other rental from the refusal** — it may be somebody else's, and right |
| **M-61** ⚑ *(added 30 Dec 2026, GAP-280)* | **What is saved is what was on screen when Save was tapped, and each opening of a sheet is a new entry.** With no connection a save waits and is sent when it returns. By then the sheet may be closed, empty, or holding the next entry, so the whole request, its record and its repeat key included, is fixed at the tap (`web/src/lib/useEntryMutation.ts`). This holds for every sheet and screen that saves something typed, and for the buttons that act on one record. **Opened again while a save waits, a sheet starts empty with Save working**, and the second entry waits behind the first. **Entries are sent one at a time, in the order they were saved, whatever sheet each came from.** One that is refused does not stop the next. Confirming a day keeps its own way (M-50). ⚑ **A form that sends a figure it took from a read is saved with no connection too, until that read has been tried and could not be made** *(31 Dec 2026, GAP-321)*, as it is on coming back to the tab. From then it waits for the read (M-28 lists these forms): saved then, it would put an old rent or an old received amount back over a newer one, hours later and with nobody looking. The entries of a day's work are not among them, and save with no connection whether or not the person has been away: fuel, costs, payments, advances, paying the driver, deposits and their movements, banking, loan payments, starting a daily lease, and the days on Home. **The sheet says so**, in M-56's one line above its fields, now on every such sheet and on the screens that are themselves a form. With no connection: *"Your last entry is waiting for a connection. Keep the app open until it is sent."*, or *"Your last 2 entries are waiting…"*. It counts the entry just saved too, so the person knows the sheet can be closed. With a connection the words are M-56's. An entry that failed with nobody looking is told once, at the next opening: *"An earlier entry was not saved: …"* with the reason, or *"About an earlier entry: …"* with M-58's sentence. **An answer acts only on the opening that sent it:** it never closes, clears or fills in a later one, nor takes the person to another screen after they have left. **Save tapped again while the sheet is closing sends nothing:** once no opening is on screen the form is still filled in for a moment, and a second tap there recorded the same advance twice (found in review of this change). ⚑ **A doubt is withdrawn when the same entry is then saved.** After an answer was lost, a retry that succeeds settles it where the request carries a repeat key or replaces the whole list (the opening balance), and the next opening says nothing. Only a save made after the lost one settles it: a draft of the opening balance saved earlier on the same visit does not, so a later save that was refused or lost is still told. **Which requests carry a key** *(amended 31 Dec 2026, GAP-279)*: the six sheets of M-56, and now an advance and settling one, a deposit's movement and its release, an offset, a contribution, a payout, a waiver or other adjustment, a write-off of a due or a balance, money recovered from one, a late charge, a payment's correction, a vehicle loan and its payments. A sheet whose request has none still says it, because only looking will tell: voiding anything, settling a loan, a driver's first deposit, an incident's figures, and the closing of a rental, whose deposit step the server would take a key from but the screen does not send one yet. While an earlier save waits, the opening balance shows the waiting line alone, not "Nothing entered yet." **Nothing is added to Home**, which does not move. **Two places still hold their button:** Collect payment, because its preview would name dues the waiting payment is about to settle (M-57), and the opening balance, because each save replaces the whole list and a list from before the waiting one would undo it. ⚑ **Leaving while entries wait asks first** *(v1.35, GAP-347)*. The sign-out sheet says *"2 entries are waiting for a connection:"*, lists them by kind (*"Fuel fill (2)"*, `web/src/lib/entryNames.ts`), and *"Signing out discards them. They will not be recorded."* **Stay signed in** is the main button and comes first; **Sign out and discard 2 entries** is below it, 16px away. Changing business asks the same in a second sheet over the list, *"Change business?"*, with **Stay in this business** and **Change and discard 2 entries**. A business just created or joined is kept if the person stays; it is only not opened. An entry sent and not answered yet is told apart: *"1 entry has been sent and not answered yet"*, and that leaving now leaves it unknown whether it was saved. **One entry is counted once, however many times it was tried.** Where the request carries a repeat key or replaces the whole list, every Save in one opening of a sheet is a try of the same entry, and so is every tap on the same day on Home. With a repeat key one try that is saved settles them all, whether tapped before or after it; a list that replaces another, and a day, settle only what was tapped before, and a day Home already shows as recorded is not counted. If a try was sent and never answered and none that settles it was saved, the entry is in doubt, whatever became of the other tries. The line above the fields follows the same rule (`web/src/lib/entryTries.ts`): while such an entry waits it says only *"About an earlier entry: The server didn't answer, so this may have been saved. It is waiting for a connection to be tried again. Keep the app open until then."* (*"About your last entry"* on the opening that saved it; *"It is being tried again."* with a connection), and if the next try is refused, only M-58's sentence, never also *"was not saved"*. With another try waiting the sheet says *"1 entry was sent, but the server didn't answer:"*, which, and *"It is waiting to be tried again. Signing out discards that try, and leaves it unknown whether it was saved."* The button counts only entries never sent, so with none it says **Sign out**, or **Change**. Tapping the business already open closes the list, and nothing is asked or discarded. The count follows what is sent while the sheet is open, but the buttons do not change places. A day confirmed on Home and still waiting counts too. With nothing waiting, both are as they were, with no extra tap. **Where nobody can be asked, the next sign-in says it.** The sign-in lapsed, or the page was reloaded or closed: a sheet over the first screen says *"2 entries were not saved"*, which, and *"Not recorded. Enter again if still needed"*. One sent and never answered is listed apart, as one that may have been saved, to check first, and never also as not recorded; so is one still in doubt when the person signs out by choice. **That holds for a request that carries a repeat key.** One that carries none (GAP-375) has each try counted as its own entry, because the server would take both: sent once without an answer and then saved again while waiting, it is listed once as may have been saved and once as not recorded. ⚑ A day confirmed on Home whose answer never came is listed there too, unless Home has read since that the day is recorded. Several days confirmed together have no such check, so one may be listed that Home already shows as recorded; the words say to look first. A day the server refused is not listed: Home still shows it to be confirmed. An entry refused with nobody looking is said there too. ⚑ **So is one refused because the sign-in had lapsed, even if the refusal was on screen** *(v1.36)*: the figures, and often the sheet, are put away a moment later (M-28), and signing in empties whatever was left. Not if the page has read since the refusal that the sign-in is good: then the person had it in front of them. What counts is when it was refused, not when Save was tapped, which on a slow connection can be long before. **Nor if Save was tapped again on the same opening:** the last try is the one that counts, for every kind of entry, whether or not its request carries a repeat key. Saved, nothing is said, because entering it again would record it twice; not answered, it is one entry that may have been saved. An entry made at another opening is another entry, so one refused first is still named when a second is saved. It is said until it is closed, only to the person who saved it, and names the business if they have more than one. The device keeps the kinds and the business's name for this, never an amount; a note it cannot read is dropped. ⚑ **The session ending behind either sheet** *(v1.36)*: the question stays, over *"You've been signed out."* and with no figure on it, while an entry is still waiting or unanswered, and either button works; staying leaves those words. Once nothing waits, it goes with the figures. The sheet of lost entries goes with them at once, is not taken as read, and is back with the sign-in. **Sign in** on those words does not ask first: what still waits is dropped, and said after signing in. If the sign-in comes back by itself, nothing was dropped and the queue is sent as usual. **A waiting entry goes to the business it was saved under**, even if another tab has changed business since, and so does a photo attached to it, retries included. So that this holds for somebody with one business, their entries now name it to the server, which was left to find it before. **It is not sent for somebody else:** signing out empties the queue. Beyond that, the member the page last read is compared with the one who saved it: another member's is refused unsent, and if none has been read the entry waits until one has. The page cannot tell if the sign-in itself has become another person's while the member it last read has not; no ordinary route leads there. **Limits:** the entry itself is kept only while the page is open, until M-12's queue is built. If the phone ends the app without telling it, nothing can be noted. A new customer, driver or vehicle, and a setting, count while they wait but go by *"Other change"*, and still go to whichever business is open when they are sent. An entry refused after its sheet was closed has to be typed again | A cost of 5 for fuel saved offline was sent as whatever the form held later: nothing at all, or the 9 for repairs typed next. An advance settled offline was recorded against the next advance opened. **Declined: mounting `OfflineBanner`** — it moves Home by 32px, and it counts M-12's queue, which is not built. **Declined: a line on Home, or a `SyncChip`** — the chip belongs on a record, and an entry that was never sent has no record on screen. **Declined: sending waiting entries all at once** — a deposit and the movement on it, or two steps of closing a rental, would arrive in any order. **Declined: naming the amount in the line** — the sheet is about the next entry, and two amounts on it invite the wrong one to be corrected. **Declined: bringing back the details of a refused entry** — it would put an old entry in the way of the one being typed. **Declined: holding Save until the first is sent, everywhere** — the person with no signal has the next receipt in hand. **Declined: repeat keys for the requests that have none** — the server must take them first; where it does, they were added on 31 Dec 2026 (GAP-279). **Declined: a new key when the entry is changed after a lost answer** — the first may have been recorded, and a new key would record the second beside it. **Declined: sending the waiting entries before signing out** — with no connection it cannot be done, and with one they are sent within a moment while the sheet is read. **Declined: keeping them on the device to send after the next sign-in** — that is M-12's queue, which needs its own rules for who may send what. **Declined: a third button to wait** — staying is waiting. **Declined: showing somebody else's lost entries** — they could not enter them again, and need not know. **Declined: keeping what waits when a lapsed session is signed in again, and sending it if the same person comes back** *(v1.36)* — signing in loads a new page, so it would have to be on the device, which is M-12's queue. **Declined: asking before Sign in** — there is no staying signed in to offer |
| **M-62** ⚑ *(added 30 Dec 2026, GAP-310)* | **Closing a rental says when rent for later months is no longer owed, and such a month reads "Not charged".** After **Stop the clock**, one line for each thing that happened, under the final period's figure: *"Rs 70,000 of rent for the month after the closing date is no longer owed."* *"Rs 70,000 already paid is not needed for this rent now. It is kept as the customer's credit, and goes towards whatever they are charged next."* *"Rs 15,000 already paid now covers what else they owed."* comes before it when some of it did. A deposit held again, and each loss left as it was, have their own line. Nothing is said when there was none. On the rental's screen a later month with nothing left on it but what was waived reads **Not charged** at Rs 0, and is left out of Billing periods; one with a loss on it still shows the loss, and is listed. ⚑ **A rental with no mileage limit is not offered "Read the closing odometer now"**: that reading would be refused, and the close with it. **Why a step was refused is read out and brought to the middle of the screen, on every step** *(GAP-354)*. ⚑ **All of this is for the person still on the closing screen when the answer comes.** Each step is saved as M-61 says, so after they have left, a close sent later adds no lines when the screen is opened again: it starts at the closure summary, which has what is still owed, and a refusal is told in M-61's line above the form | A due at nothing has the status `paid`, so it read "Paid" for a month nobody had or paid for. One waived in part read "Rs 10,000 · Waived". A refusal was drawn under the button on a 360×640 phone, so a refused close looked like nothing had happened. **Declined: a warning before Stop the clock** — it would work out the server's figure a second time. **Declined: hiding the due** — it was asked for, and somebody may look for it |

---

## 3. Information architecture and navigation

### 3.1 The tab bars

Five tabs maximum, labels always visible, 56px tall plus `env(safe-area-inset-bottom)`.

**Operate** (owner-manager, manager)

```
┌──────────────────────────────────────┐
│                                      │
│              (content)               │
│                                      │
├──────────────────────────────────────┤
│  ⌂       🚐       ＋      👥      ⋯   │
│ Home  Vehicles  Add   People   More  │
└──────────────────────────────────────┘
```

| Tab | Holds | Flows |
|---|---|---|
| **Home** | The outstanding stack, in the fixed order of §3.2 | F-4.1, F-4.2, F-4.4, F-2.2, F-2.7, F-10.1, message failures |
| **Vehicles** | List → vehicle → calendar, costs, leases, trips, paperwork, month | F-1.1, F-1.2, F-1.5, F-3.x, F-7.1 |
| **＋ Add** | Quick-add sheet (M-4) — not a destination, no route change | F-3.1, F-3.3, F-2.2, F-5.1, F-6.1 |
| **People** | Drivers and customers. A driver's page is the two-balance screen | F-1.6…F-1.8, F-6.x, F-2.8 |
| **More** | Cash, vehicle sharing, reports, period close, members, mileage packages, settings, message log, business | F-1.4, F-1.8, F-1.9, F-7.x, F-9.x, F-10.2, F-10.4 |

**The `＋` at other sizes.** On `base`–`sm` it is a full-width bottom sheet. On `md` it is the same action list in a centred sheet at 420px rather than edge-to-edge. On `lg`+ the tab bar has become a left rail (§14) and `＋` sits at its top as a labelled button, opening the identical list (M-45). One component, three placements — the actions and their order never change, because muscle memory for "fuel is the first one" is the point.

*Why cash and reports sit under More for a manager:* he opens the app to record, not to read. §4.4's monthly rhythm is ten minutes once a month; it does not deserve a permanent 20% of the thumb zone that the daily rhythm needs.

**The owner-manager is not a fourth shell.** He gets **Operate** exactly as above — the tab bar does not grow to six (M-3) and there is no mode switch. The Review screens (§7.8) live under **More → My share**, as the same components rendered read-only. He opens the app daily to record and monthly to review; the navigation reflects that ratio rather than splitting it down the middle.

**A manager has neither Review nor the owner-only reports, by any address** *(the owner's decision, 26 Dec 2026, GAP-255)*. `/review` and everything under it needs `managePartnerCapital` (UC-03), and `/reports/goodwill`, `/reports/utilisation`, `/reports/vehicle-year` and `/reports/export` need `viewOwnerOnlyReports` (UC-73, UC-77, UC-79, UC-99); without it, a typed or shared address goes to Home, in place of the address rather than after it, and asks the server for nothing on the way. *Not covered, and not decided either way:* a manager who types `/vehicle-sharing`, `/period/close` or `/opening-balances` still gets that page with its owner-only read refused, and `/settings` still gives the message in M-42.

**Review** (passive owner) — four tabs, no `＋`, no write affordance anywhere.

`This month · Vehicles · My money · Reports`

**Mine** (linked driver) — no tab bar. One scrolling screen with a "Statement" link. A shell with nothing to navigate to should not render navigation.

**The admin panel is not a fourth shell** (added 18 Aug 2026, mirrors the owner-manager note above). It has no tab bar of its own and grows no sixth tab (M-3) anywhere else's — reached from **More** when `isPlatformAdmin` is true, or, for an admin holding no business membership at all, standing alone as the only thing `/api/session` gives them anything to open. Same reasoning as the owner-manager: a role held by very few identities, at this business's scale, does not earn permanent navigation real estate.

**Business name lives in the app bar, not in `Screen`'s title.** `Screen`'s `title` prop names the *screen* ("Vehicles", "Close July"); the business name is shell-level chrome, owned by `AppShell` (§6) alongside the tab bar and the offline banner, and it is the same one line whichever screen is open. An identity with only one membership sees the name, unstyled as an affordance — nothing to tap, nothing to switch. An identity with more than one sees the name **with a switcher affordance**, opening the business-selection `Sheet` (M-33 below). **On a screen with no back button, that line and `Screen`'s own title now render as one merged two-line bar rather than two stacked ones — M-36 has the full rule and the exact screen list; nothing about the switcher's mechanism changes, only where its trigger sits.**

### 3.2 The home screen is an ordered stack, not a dashboard

The order is already fixed by the flows document (FL §7) and is not a design choice:

1. **Failed messages** — someone was told nothing when they should have been told something
2. **Expired or expiring paperwork** — an uninsured day is the largest unbudgeted loss available
3. **Today's day card** — the reason the app was opened (U-1)
4. **Earlier unconfirmed days**, oldest first
5. **Rent due and overdue**
6. **Deposits whose hold window has expired**
7. **Trips in progress**
8. **Loan instalments due and overdue** *(added v1.9 — UC-107, F-12.4)*, derived on read against the loan's own schedule, never from a stored counter or a scheduled job

> Ordering principle: *things that are silently getting worse* come before *things that are merely waiting.*

**Mobile rules on top of that order:**

- Items 1 and 2 render as **alert strips** (full-bleed, warning/critical tokens, icon + text + action). They are not cards; they must not be mistaken for work.
- Item 3 renders as the **only elevated card on the screen**, sized so its three buttons land between 55% and 90% of viewport height on a 640px screen. This is the thumb's natural arc, and it is the one interaction the whole product is optimised around.
- Items 4–7 are **section groups with counts** (`Earlier days · 5`), collapsed to three rows each with "Show all".
- **A day recorded here keeps its card, in its place and at its height, until the person leaves Home** (M-50). The section's count is of the days still to do.
- **Nothing about successful messaging appears.** Success is invisible by design (UC-87).
- **Empty is a real state and it is a good one.** Show "Nothing needs you today" with the date only after the Home reads have answered with real nothing, not during the initial loading window and not as a nudge to go find work.
- **A bell in the app bar badges the count across items 1, 2 and 4–7 — never item 3** (M-36a has the mechanics: which slot, why it excludes the elevated card, why it isn't wired to message status yet). It answers with real nothing exactly like the page body does — no badge, not a badge reading zero, while any of those reads is still loading, matching the same distinction M-28 already requires everywhere else.

**When more than one vehicle has a card today.** The worked examples describe one bus, but the model allows any number of daily leases, and five stacked cards at ~200px each is a 1,000px home screen before anything else appears — which turns U-4's "the home screen holds the truth" into a wall nobody reads to the bottom of.

| Today-cards | Treatment |
|---|---|
| 1 | The elevated card, as specified |
| 2–3 | Stacked. The most-recently-used vehicle is elevated; the rest are ordinary cards |
| 4+ | Collapses to one summary row — `3 buses to confirm · 15,000` — expanding to the stack, exactly like items 4–7 |

**At `lg` the order runs down two panes** (M-47): items 1–4 in the primary, 5–8 in the secondary. With nothing in items 1–4, the rest takes the primary column.

Earlier unconfirmed days stay in their own section below (item 4) and never interleave with today's cards. "What do I owe today" and "what did I miss" are different questions and mixing them makes both harder to answer.

### 3.3 Route map

Routes are shared across shells; the shell decides which are reachable and the server decides which are permitted.

```
/                         home (shell-dependent)
/vehicles                 list
/vehicles/:id             overview · calendar · costs · history
/vehicles/:id/calendar    F-1.5
/vehicles/:id/lease/new   F-2.1 (M-27) — the one create flow that is a route, not a sheet
/leases/:id               F-2.2 → F-2.8
/trips/:id                F-5.1 → F-5.5
/incidents/:id            F-3.4 container
/people                   drivers + customers
/people/drivers/:id       two balances, days, trips, advances, deposit
/people/customers/:id     dues, payments, deposits, statement
/cash                     F-7.4, F-7.5
/partners/:id             F-7.6
/reports                  catalogue
/reports/:key             one report
/period/close             F-9.1
/settings/*               level-3 configuration only — /settings is the business's working figures (M-42)
/me                       driver shell
```

**Back must always mean back.** A sheet dismisses; a route pops. Sheets never react to the hardware back button/gesture on desktop but do answer it on mobile, via a `CloseWatcher` (GAP-134) — this is the single most-missed Android behaviour in web apps.

---


### 3.3 Vehicle loan vocabulary *(added v1.9, M-38)*

Fixed here so it is not invented per screen. None of the "never says" column is caught by `check-forbidden.mjs` — that guard covers accounting jargon, and these are lender's jargon, which a bus owner uses no more readily.

| Concept | The interface says | Never says |
|---|---|---|
| Remaining balance | **Remaining to pay** | outstanding principal, balance outstanding |
| The finance portion of a payment | **Interest and charges** | finance cost, interest expense |
| The principal portion | *not shown at all* | principal, capital portion |
| `amortisation_method` | *never shown* | amortisation, flat rate, reducing balance |
| Being behind on instalments | **Behind by Rs X** | arrears, overdue balance |
| Closing a loan early | **Settle and close** | early settlement, foreclosure |
| Principal the lender forgave | **Waived by the lender** | debt forgiveness, write-back |
| `expense.category = 'finance'` | **Interest and charges** | finance, the raw value |

**"Remaining to pay" is the figure on the lender's letter**, which is why it is the one shown: it is the number the owner can check against a document. Principal outstanding is derived internally and never surfaces — showing both would invite the question of why they differ, whose honest answer is a lesson in amortisation nobody asked for.

## 4. Layout system

### 4.1 Breakpoints

| Token | Min width | Design target | Layout |
|---|---|---|---|
| `base` | 320px | 360 × 640 | Single column. **All phase-1 flows must work here** |
| `sm` | 480px | large phones | Same, wider gutters |
| `md` | 768px | tablet, split phone | Single column; sheets are centred and capped (M-45). Lists and their detail stay separate screens until `lg` (M-46) |
| `lg` | 1024px | laptop | Persistent left rail (88px, M-45) replaces the tab bar; list and detail side by side, the list 336px (M-46) |
| `xl` | 1280px | desktop | §14's analytical layout |

Layout responds to **container** width, not viewport, wherever a component appears in more than one place (cards, tables, stat tiles). Container queries are the current baseline for exactly this ([responsive tables 2026](https://www.setproduct.com/blog/data-table-ui-design)).

### 4.2 The screen frame

```
┌─────────────────────────────┐  ← env(safe-area-inset-top)
│ App bar (56px)              │     title + one contextual action
├─────────────────────────────┤
│                             │
│ Scroll region (flex-1)      │  ← the only scrolling element;
│   gutter 16px               │     fills whatever height the
│                             │     action row below doesn't take
├─────────────────────────────┤
│ Primary action row (M-24)   │  56px, full width minus gutters —
│ (shrink-0)                  │  a flex sibling, not a child inside
│                             │  the scroll region above
├─────────────────────────────┤
│ Tab bar (56px)              │
└─────────────────────────────┘  ← env(safe-area-inset-bottom)
```

**Rules that follow from that frame:**

- Height uses `100svh` for the shell, never `100vh`. `dvh` is reserved for elements that should genuinely resize as browser chrome moves, because it triggers reflow ([viewport units](https://blog.openreplay.com/fix-100vh-mobile-viewport/)).
- The keyboard is an overlay and **`dvh` does not account for it by specification**. The bottom action row uses `bottom: env(keyboard-inset-height, 0px)` where supported, with a `visualViewport` resize listener as the fallback ([virtual keyboard handling](https://www.bram.us/2021/09/13/prevent-items-from-being-hidden-underneath-the-virtual-keyboard-by-means-of-the-virtualkeyboard-api/)).
- **M-39 (28 Aug 2026): the primary action is a flex sibling below the scroll region, never `position: sticky` inside it.** A sticky element shares the scroll region's own coordinate system, so it paints over whatever normal-flow content occupies its band at the *current* scroll position — including scroll-top, on any screen whose content starts there. That is what GAP-171 found for a form's last field and what a later pass (GAP-199) found again for a short list sitting at rest under the action: the same root cause, two different content shapes. As a flex sibling, the scroll region's own height is already exactly "whatever the action row doesn't take" — scrolled content can never reach the action's band, so there is nothing left to overlap and nothing to reserve. `scroll-padding-bottom` and a matching `padding-bottom` on the scroll region's content are both unnecessary, not tuned further; WCAG 2.4.11 Focus Not Obscured is satisfied by construction rather than by a padding calculation that has to be right for every content shape.
- Safe-area insets are applied on all four sides. Landscape on a notched phone puts the inset on the left or right.

### 4.3 Touch targets and spacing

| Rule | Value | Source |
|---|---|---|
| Minimum interactive target | **44 × 44 CSS px** | Exceeds WCAG 2.5.8's 24px AA floor and meets 2.5.5 AAA ([SC 2.5.8](https://www.wcag.com/developers/2-5-8-target-size-minimum-level-aa/)) |
| Primary actions | **56px tall**, full width | Thumb arc, gloves, motion |
| List rows | 56px minimum; 64px when they carry a secondary line | |
| Gap between adjacent targets | **≥ 8px**, and ≥ 16px when one is destructive | Mis-tap cost is money here |
| Icon-only buttons | 44 × 44 hit area even at a 20px glyph | Pad, don't grow the icon |
| Destructive next to confirm | **Never adjacent.** Separate row, or a sheet | |

### 4.4 Density

Two densities, chosen by context rather than by a user setting:

- **Comfortable** (default, all of Operate and Mine): 16px gutters, 56px rows, generous vertical rhythm.
- **Compact** (report tables, the desktop dashboard, statements): 12px gutters, 40px rows, tabular figures. Never used for anything with a tap target that writes.

---

## 5. Design tokens

All tokens are CSS custom properties consumed through Tailwind v4's `@theme`. Nothing in the app uses a raw hex.

### 5.1 Colour

**Tactile Ops (Phase 1 built 22 Aug 2026, `TACTILE-OPS-REDESIGN-2026-08-21.md` §5D) is replacing this palette in flight.** The table below is what `tokens.css` ships *today* — cool neutrals and a navy brand, not House Style's warm/terracotta pair, which this same phase retired. The redesign is 9 phases; only Phase 1 (palette) has landed, so the values are final but the *look* (radius, elevation, type) is not — a formal `M-35` decision-log entry lands once Phase 8 closes the whole thing out, superseding M-34 the way M-34 superseded the chart-palette blue before it. Cite the plan doc, not M-34, for anything below.

**Surfaces and ink** — cool neutrals (Tactile Ops); House Style's warm family (`#F1F1EC`/`#FBFBF8`/`#14140F`…) is retired.

**Every colour token is named `--color-*`, and that prefix is not a style choice.** Tailwind v4's `@theme` is namespaced: only a variable in the `--color-*` namespace generates colour utilities, so `--color-ink-primary` yields `text-ink-primary` / `bg-ink-primary` / `border-ink-primary`, while a token named `--color-ink-primary` generates nothing and fails silently. The tokens below are therefore written exactly as they appear in §12.3 — one name, one place, no translation step.

| Token | Utility | Light | Dark | Contrast (light / dark) |
|---|---|---|---|---|
| `--color-page` | `bg-page` | `#EDEFF3` | `#0B0E14` | — |
| `--color-surface` (cards, sheets, charts) | `bg-surface` | `#FFFFFF` | `#12151C` | — |
| `--color-ink-primary` | `text-ink-primary` | `#151A22` | `#F6F7FA` | 17.5 / 17.1 |
| `--color-ink-secondary` | `text-ink-secondary` | `#5B6472` | `#C2C3C7` | 5.98 / 10.4 |
| `--color-ink-muted` (supporting text) | `text-ink-muted` | `#646D7C` | `#94969B` | 5.22 / 6.16 |
| `--color-ink-faint` (axis, hairlines — **non-text only**) | `text-ink-faint` | `#8A93A3` | `#84868B` | **3.10 / 5.01** |
| `--color-line-hairline` | `border-line-hairline` | `rgba(21,26,34,0.10)` | `rgba(255,255,255,0.10)` | — |
| `--color-line-strong` (baselines, header dividers) | `border-line-strong` | `#DEDFE0` | `#292C32` | — |
| `--color-surface-sunken` (recessed fill, filled form controls — §6 Phase 4) | `bg-surface-sunken` | `#DDE1E8` | `#2A2C33` | 1.31 / 1.31 vs surface |

**Brand and interactive** (Tactile Ops Phase 1, 22 Aug 2026 — supersedes M-34's terracotta pair)

| Token | Light | Dark | Note |
|---|---|---|---|
| `--color-brand` (filled buttons) | `#0F2E63` | `#1E3A6E` | White on light brand = 13.20:1; white on dark brand = 11.14:1 |
| `--color-brand-ink` (links, brand-coloured text) | `#0F2E63` | `#9CBAF7` | Light mode: one hex serves fill and ink both, same as House Style's own pattern. Dark ink is a separate, much lighter hex from the fill (§5B.2 — the two tokens have opposite requirements) — 9.38:1 against the dark surface |
| `--color-brand-wash` (selected rows, chips) | `#E2E6EC` | `#141C2C` | Brand-ink text on wash: 10.53:1 light / 8.71:1 dark |
| `--color-focus-ring` | `#0F2E63` | `#9CBAF7` | 3px, 2px offset, never removed |

Light mode: `#0F2E63` was the widest-margin survivor of a four-candidate battery run against the new neutrals (CVD/normal-vision ΔE 27.0 vs `--color-chart-1`/`--color-direction-payable`, the next-best candidate at 22–23). Dark mode uses `dataviz`'s `validate_palette.js` on the *ink* role alone, corrected from an earlier single-hex search that conflated fill and ink requirements (`TACTILE-OPS-REDESIGN-2026-08-21.md` §5B.2): `#9CBAF7` clears the strict ≥15 normal-vision floor outright (ΔE 18.1) rather than needing the M-15 "always paired with a word" exception House Style's dark rust pair required.

**Status** — fixed, never themed, never reused as a series colour.

| Token | Fill (light / dark) | Text (light / dark) | Used for |
|---|---|---|---|
| `--color-good` | `#0CA30C` / `#3FBF57` | `#006300` (7.3) / `#3FBF57` (7.7) | Settled, paid in full, synced |
| `--color-warning` | `#FAB219` / `#FAB219` | `#7A4A00` (7.2) / `#FAB219` (10.1) | Expiring paperwork, unsent queue, provisional figures |
| `--color-serious` | `#EC835A` / `#EC835A` | `#8A3B12` / `#EC835A` | Overdue, arrears, lost days on the calendar |
| `--color-critical` | `#D03B3B` / `#F0736F` | `#B3231F` (6.4) / `#F0736F` (6.5) | Failed message, expired insurance, field errors, blocked action |

Status colours **always ship with an icon and a word** — the light-mode warning and serious fills are deliberately sub-3:1 and the pairing is what makes them legal, on top of M-15.

**Money direction** is *identity*, not polarity (UC §6.4, W-2), so it is not a status colour and it is not a raw hex:

| Token | Light | Dark | Contrast (light / dark, vs `--color-surface`) | Meaning |
|---|---|---|---|---|
| `--color-brand` | `#0F2E63` | `#1E3A6E` | 13.20 / **1.64** ⚑ | **He owes you** — 3px leading rule + the words "owes you" |
| `--color-direction-payable` | `#EB6834` | `#D95926` | 3.20 / 4.70 | **You owe him** — 3px leading rule + the words "you owe" |
| `--color-ink-faint` hatched | `#8A93A3` | `#84868B` | 3.10 / 5.01 | **Held, not yours** (deposits, advances) + the word "held" |

The amount itself is always `--color-ink-primary`, whichever direction it points (M-15). `--color-direction-payable` is deliberately the same hex as chart slot 2 in both modes (§11.2), so the marker beside a driver's balance and the series in a chart about that driver are the same orange rather than two oranges.

⚑ **`--color-brand`'s dark-mode accent bar is below the 3:1 non-text floor, and worse than House Style's own 3.05:1 it replaces.** Found while re-verifying Tactile Ops' Phase 1 palette (22 Aug 2026) — `#1E3A6E` was chosen for its *fill* role (white-on-fill 11.14:1, §5B.2), and every navy light enough to also clear 3:1 against the new dark surface (`#12151C`) converges toward `--color-chart-1`'s own hue (ΔE drops to ~11, below the 15 floor `#4269AC` and lighter candidates were tested at) — the same structural collision §4.2 wrongly generalised from and §5B.2 correctly scoped to the *ink* role only. For the *fill* role used as a thin non-text accent bar, the collision is real: no hex serves "dark enough for white text" and "light enough to read as a line against a dark card" at once. Accepted under the same M-15 "always paired with a word" basis House Style's own dark pair already used at 3.05:1 — every remaining consumer (`Card.tsx`, `ReviewMoneyScreen.tsx`, `ReviewVehicleDetailScreen.tsx`, `VehicleMonthReportScreen.tsx`, `VehicleYearReportScreen.tsx`) pairs the bar with "owes you"/"owed to you" text, so the direction is never conveyed by colour alone even at 1.64:1. (`ActionSheet.tsx` dropped this border entirely in Tactile Ops Phase 6 — its icon chip carries the direction signal now, so it is no longer a consumer of this token at all, not merely an unaffected one.) **Flagged for Phase 8's browser QA pass**, not silently shipped: confirm in a real dark-mode browser that the bar is still perceptible at 3px next to its paired text before treating this as settled, since 1.64:1 is materially worse than the 3.05:1 precedent that established the exception.

### 5.2 Typography

```
--font-sans: "Sora", ui-sans-serif, system-ui, sans-serif;
--font-sinhala: "Noto Sans Sinhala", var(--font-sans);
```

**Tactile Ops Phase 3 (22 Aug 2026, `TACTILE-OPS-REDESIGN-2026-08-21.md` §5F) replaces House Style's display serif with self-hosted Sora — as `--font-sans`, app-wide, not scoped to a handful of hero elements the way the serif was.** `--font-sans` did not exist in `tokens.css` before this phase; the app ran on Tailwind v4's own default sans stack. Setting it here overrides that default *and* becomes the whole app's body font in one declaration, because Tailwind v4's `preflight.css` reads its own `--default-font-family` from `--font-sans`. One self-hosted variable-weight `woff2` covers the full 400–700 range, `latin` subset only (25,284 bytes measured, §5A.4) — Sri Lankan romanized names and vehicle plates are ASCII, and `latin-ext` adds ~48% weight for glyphs this app is unlikely to render. There is no display face any more: every element that used to carry the serif (`Screen`'s title, `StatTile`'s hero value, `AmountPad`/`DayCard`/`ConfirmDayCard`'s hero figures) now carries `font-semibold` instead — Sora is a true variable font, so an explicit weight utility reproduces the same 600-weight hierarchy the serif's single-static-weight file used to provide as a side effect, rather than losing it to "weight alone" at the browser default.

Noto Sans Sinhala is *specified* as self-hosted, subset, and `font-display: swap` — this was never actually implemented (`tokens.css` carries neither the token nor an `@font-face`; the Sinhala UI silently falls back to `--font-sans` today, unaffected by the Phase 3 swap since `:lang(si)`/`:lang(ta)` are untouched). Left as a known gap rather than fixed in passing, since real subsetting needs the Sinhala glyph set sourced, which is separate work. South-Asian scripts need extra line height for their glyph extents ([Material language support](https://m2.material.io/design/typography/language-support.html)) — hence the `si` row below.

| Token | Size / line-height | Weight | Use |
|---|---|---|---|
| `hero` | 36 / 40 (desktop 48 / 52) | 600, `font-semibold` (Tactile Ops Phase 3) | The one number a screen leads with |
| `title-lg` | 22 / 28 | 600, `font-semibold` (Tactile Ops Phase 3) | Screen titles |
| `title` | 18 / 24 | 600 | Card headings, amounts in list rows |
| `body` | **16 / 24** | 400 | Everything. Minimum for inputs (M-19) |
| `body-sm` | 14 / 20 | 400 | Secondary lines in rows |
| `label` | 13 / 16 | 500 | Field labels, table headers |
| `caption` | 12 / 16 | 400 | Timestamps, provenance, "estimated" markers |
| `:lang(si)` | line-height × 1.15 | | Applied to every token above |
| `:lang(ta)` | line-height × 1.15 | | Same rule, same reason — Tamil's glyph extents need the same headroom Sinhala does |

**Truncation.** Names truncate to one line with an ellipsis; **amounts never truncate** (§8.2). Where a name and an amount share a row, the amount is laid out first and the name takes what is left — a registration is recognisable from its first characters, a rupee figure is not. `White Toyota HiAce 2019` and `Rs 1,240,000` do not both fit in 328px, and it is always the name that gives way.

**Figures.** `font-variant-numeric: tabular-nums` on every column that aligns vertically — list amounts, tables, axis ticks, statements. Proportional figures for the hero number only.

### 5.3 Space, radius, elevation, motion

```
space:   4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64
radius:  sm 8 (controls) · md 18 (cards) · lg 20 (sheets) · full (chips, avatars)
```

**Tactile Ops Phase 2 (22 Aug 2026, `TACTILE-OPS-REDESIGN-2026-08-21.md` §5E) moves `--radius-md` 12→18px and `--radius-lg` 16→20px, and replaces `--shadow-card` with a heavier single layer.** `--radius-md`'s bump reaches `StatTile` too, not just `Card`/`Dialog` — the real app renders both through the one token, and the mockup's own 12px-vs-18px split between `.stattile` and `.card` was judged not worth a fourth radius token for a 6px difference. Cards are still `--color-surface` on `--color-page` with a 1px `--color-line-hairline`, now plus the heavier `--shadow-card`, tuned separately per mode (light: `rgb(21 26 34 / 28%)`, ink-tinted, matching §2.1's mockup literally; dark: pure black at 55% — a black shadow reads as a smudge on `#12151C` at the light value's opacity, the same reasoning M-34 established). Two further tokens are net-new: `--shadow-sheet` (upward-cast, `Sheet.tsx` had no shadow at all before this) and `--shadow-btn-primary` (a brand-coloured glow on `Button.tsx`'s `primary` variant only, tuned down rather than dropped in dark mode — a coloured glow at the light value's opacity reads as a halo on a near-black ground).

Re-benchmarked against this heavier, multi-surface load (cards, buttons and the sheet simultaneously, not House Style's one subtle layer) with the same method M-34 established — a scripted scroll, 100-card list, 360×640, Chrome's 10× CPU throttle: mean frame time 7.02 ms shadowed vs 6.95 ms unshadowed, p95 7.60 ms vs 7.70 ms, 1 frame over the 16.7 ms budget out of 299 shadowed vs 0 unshadowed, 0 severe drops (>33 ms) in either — no measurable cost, for the same reason M-34 found none: a static `box-shadow` rasterizes once per layer rather than repainting every scroll frame. That's throttled desktop-Chrome emulation, not physical mid-range-Android hardware — real enough to ship on, not a substitute for an on-device pass. The stronger tier is unchanged in kind, changed in mechanism: shadow beyond `--shadow-card` is still reserved for things that genuinely float — sheets (now `--shadow-sheet`), popovers, the primary action row's own separation from the scroll region above it (M-39: a flex sibling now, not an overlay, but still visually distinct from what's above it), and the day card's own `elevated` prop, which **replaces** `--shadow-card` with `shadow-md` rather than stacking on top of it (both set the same CSS property; `elevated` is a two-tier switch, not an additive one — corrected from this document's own prior description).

**Motion**

| Token | Duration | Curve | Use |
|---|---|---|---|
| `micro` | 120ms | ease-out | Press, check, chip |
| `enter` | 200ms | ease-out | Sheet up, toast in |
| `exit` | 160ms | ease-in | Dismiss |

Everything respects `prefers-reduced-motion: reduce` by collapsing to opacity-only. No parallax, no scroll-linked animation, no skeleton shimmer (a static skeleton reads the same and costs nothing).

**Touch feedback is not optional, because the thumb covers the target.** On a phone the user cannot see what they just tapped — their own finger is on it — so the only confirmation available is what happens at the edges of the press, and it has to be immediate rather than waiting on the network.

| Element | `:active` |
|---|---|
| Primary button | `scale(0.98)` + fill darkened 10%, `micro` |
| Secondary / outline button | Fill becomes `--color-brand-wash`, `micro` |
| List row, calendar cell | Background `--color-brand-wash` for the duration of the press |
| Keypad digit (`AmountPad`) | Fill darkened 10% — no scale, because a shrinking key under a stationary thumb reads as a miss |

Use `:active`, not a JS press handler: it survives scroll cancellation and costs nothing. Haptics are Android-only (`navigator.vibrate(10)`) and fire **only** on a write that moves money, never on navigation — iOS Safari has no equivalent, so nothing may depend on it.

**And one performance caveat on `Provisional`.** Its striped edge is a `repeating-linear-gradient` at 45° confined to a 4px pseudo-element on the leading edge — never a full-element overlay. A list where several rows are provisional would otherwise repaint a large gradient on every scroll frame, which is exactly the jank a mid-range GPU shows first.

---

## 6. Component inventory

The set below is complete for phase 1. Anything not here is a composition of these; if a screen needs a new one, that is a signal to check the flow against U-2 first.

### 6.1 Structural

| Component | Spec |
|---|---|
| `AppShell` | Safe areas, tab bar, offline banner, toast host. Owns the single scroll region. **Added 18 Aug 2026:** the business name in the app bar, with a switcher affordance only when more than one membership exists (M-33). **Added 21 Aug 2026:** on a screen `Screen` renders with no `onBack`, that name merges with `Screen`'s own title into one bar instead of two (M-36). **Added 25 Dec 2026:** from `lg` the tab bar is a left rail, drawn from the same list, and the toast host sits inside the content column (M-45) |
| `Screen` | App bar + scroll region + optional primary-action row. **M-39 (28 Aug 2026):** the action row is a flex sibling below the scroll region, never `position: sticky` inside it — see §4.2. **Added 21 Aug 2026:** `HomeScreen` uses its one `action` slot for the needs-attention bell (M-36a) — every other screen's use of that slot is unaffected. **Added 25 Dec 2026:** in a `ListDetail` pane it is the same frame at the pane's width, without Back in the detail (M-46) |
| `ListDetail` | **Added 25 Dec 2026** (M-46). A list `Screen` and a detail `Screen` side by side from `lg`; only the active one below it. Given the selected record's key, it starts each record's detail afresh, shows the empty message when there is none, and keeps focus and typed input when the window crosses `lg`. People and Vehicles use it |
| `Sheet` | Bottom sheet. Drag-to-dismiss **plus** a visible close button (M-23). Focus trapped, `aria-modal`, returns focus on closing (§10), answers the hardware back button/gesture on mobile via a `CloseWatcher`. Full width below `md`; centred and at most 672px wide from there up (M-45). `foot` is for buttons that record money under a list that changes by itself: everything else in the sheet scrolls above it and gives way first, M-28's row included, so they stay still *(GAP-398)* |
| `ActionSheet` | List of actions in a sheet, at most 420px wide from `md` (M-45). The quick-add target. **Added 22 Aug 2026, Tactile Ops Phase 6** (§5I, in-flight status as `EntityAvatar` above): each action's icon sits in a circular wash-tint chip keyed on `tone`/`destructive`, replacing the old left accent border — the chip (and the label word) already carry the direction, so the border was a second copy of one fact. Optional `caption?` under the label, used only by `QuickAddSheet.tsx`'s 5 fixed actions |
| `Dialog` | Centre modal. **Only** for INV-1, INV-17 and M-10 confirms. Three per app. Gives focus back only to a button marked `aria-haspopup="dialog"`, never to one that saves (§10) |
| `Card` | Hairline surface. One elevated variant, used only by the day card |
| `Section` | Heading + count + collapsible body + "Show all" |
| `Badge` | Small semantic label — `brand`/`good`/`warning`/`serious`/`critical`/`neutral`, always paired with the same word the screen already shows (M-15) |
| `EntityAvatar` | **Added 22 Aug 2026, Tactile Ops Phase 5** (`TACTILE-OPS-REDESIGN-2026-08-21.md` §5H — not yet a numbered `M-35` decision, same in-flight status as §5.1's palette). Circular identity chip, 36px (list) / 48px (detail header). Vehicles + drivers: brand-tone fill, white icon/initials. Customers (person or organisation): neutral fill, dark icon/initials — a customer isn't "ours" the way a vehicle or driver is. Always `aria-hidden`; the caller's own text carries the accessible name. Not yet applied anywhere (Phase 7) |

### 6.2 The load-bearing five

These carry the product. Get them right and most screens assemble themselves.

**`DayCard`** — the 30-second obligation (F-4.2). One card, three buttons, no navigation.

```
┌────────────────────────────────────┐
│ Bus  ·  Tue 30 Jul                 │
│ Expected from Sunil                │
│                                    │
│   5,000                            │  hero, tabular
│                                    │
│  ┌──────────────────────────────┐  │
│  │       Paid in full           │  │  56px, brand fill
│  └──────────────────────────────┘  │
│  ┌─────────────┐ ┌──────────────┐  │
│  │Something else│ │  Didn't run  │  │  44px, outline
│  └─────────────┘ └──────────────┘  │
└────────────────────────────────────┘
```

- One tap writes the day record, the obligation, the payment and the allocation **in one transaction** (F-4.2). The UI reflects it optimistically and shows a sync chip until confirmed (M-12).
- A tap that could not be saved leaves the card as it was, with the reason below the buttons, so none of them moves.
- If the card does not exist, tapping creates it. The scheduled job is an optimisation, never a prerequisite — a manager must never find the app's most-used screen dark for a reason he cannot see.
- "Something else" opens a sheet with **both** figures — earned and received (UC §6.8) — because a cheap day and an unpaid day must stay distinguishable forever.
- "Didn't run" opens a reason list. `On charter` is **not** in it, ever (FL §4.1).

**`AmountPad`** — the money keypad (M-7).

```
┌────────────────────────────────────┐
│  Amount received                   │
│                                    │
│              5,000                 │  hero, tabular, editable
│  expected 5,000                    │  caption
│                                    │
│    1      2      3                 │  56px targets
│    4      5      6                 │
│    7      8      9                 │
│    .      0      ⌫                 │
│                                    │
│  ☐ Make this the new daily amount  │  U-2 level 2
│    from  [ 30 Jul ▾ ]              │  editable date, not "today" (F-4.3)
│  ┌──────────────────────────────┐  │
│  │           Save               │  │
│  └──────────────────────────────┘  │
└────────────────────────────────────┘
```

Digits build minor units from the right, so there is no decimal-point state machine to get wrong. The value never passes through `Number` (§8.1).

*How the OS keyboard is kept away.* The display is a **non-focusable `<div role="textbox" aria-readonly="true">`**, never an `<input>` — an `<input readonly>` still summons the keyboard on some Android builds and always draws the iOS accessory bar. `user-select: none` suppresses the long-press magnifier and paste bubble. `env(keyboard-inset-height)` does not apply here and must not be used: the pad *is* the keyboard, and treating it as one produces a double offset.

*The "make this the new daily amount" checkbox* (UC-32) persists the figure from the **selected date forward** and never touches earlier days. The Save button is the confirmation — there is no second confirm, because the change is reversible by the same control and F-4.3 already requires the effective date to be editable rather than pinned to today.

**`MoneyField`** — the inline variant for forms, opening `AmountPad` on tap. Where a native keyboard is genuinely better (a long expense form already using the keyboard), it degrades to `type="text" inputmode="decimal"` — never `type="number"`, which rejects locale separators and behaves inconsistently for decimals ([why not type=number](https://css-tricks.com/finger-friendly-numerical-inputs-with-inputmode/)). Format on blur, never per keystroke.

**`AllocationPreview`** — the oldest-first preview (M-8, UC §6.5).

```
┌────────────────────────────────────┐
│ Received 30,000 from Sunil         │
├────────────────────────────────────┤
│ Tue 14 Jul     5,000   ✓ settled   │
│ Wed 15 Jul     5,000   ✓ settled   │
│ Thu 16 Jul     5,000   ✓ settled   │
│ Fri 17 Jul     5,000   ✓ settled   │
│ Sat 18 Jul     5,000   ✓ settled   │
│ Mon 20 Jul     5,000   ✓ settled   │
├────────────────────────────────────┤
│ Allocated 30,000 · nothing left    │
│ ┌────────────┐ ┌─────────────────┐ │
│ │Change      │ │    Confirm      │ │
│ │allocation  │ │                 │ │
│ └────────────┘ └─────────────────┘ │
└────────────────────────────────────┘
```

Identical in F-4.5 (driver settles several days), F-4.6 (bulk confirm a week), F-6.2 (lump sum across trips) and rent paid across two dues. Surplus is shown as "held as credit", never as an unexplained overpayment. A line that leaves something owed on its due reads **part paid**, with its own icon, never "settled" (M-57). More than about three lines scroll inside the card, so the buttons stay in view, and the heading then says how many dues there are. Where the name and the amount do not fit side by side, the amount takes the next line, never past the edge.

**`TwoBalances`** — the driver's position (M-14, F-6.4).

```
┌────────────────────────────────────┐
│ Sunil Perera                       │
│                                    │
│ ▌ He owes you            8,000     │  brand rule
│   6 short days, oldest 14 Jul      │
│                                    │
│ ▌ You owe him           12,000     │  orange rule
│   Trip #21 fee, unpaid             │
│ ─────────────────────────────────  │
│   Net: you owe him       4,000     │  ink-muted, information only
│                                    │
│  ┌──────────────────────────────┐  │
│  │          Offset…             │  │
│  └──────────────────────────────┘  │
└────────────────────────────────────┘
```

The net line is never styled as a total, never bold, and never the thing a tap acts on. Offset opens a sheet asking how much, and writes one recorded action with a date and a note.

### 6.3 Input

| Component | Rules |
|---|---|
| `Field` | Top-aligned visible label, always. Placeholder is never the label — it disappears on the first keystroke ([form UX](https://www.designstudiouiux.com/blog/form-ux-design-best-practices/)). Optional fields are marked "optional"; required fields are not asterisked, because at level 1 everything is required and nothing is |
| `Disclosure` | The U-2 level-2 container (M-6). Labelled "More" on first use, then the section name once opened; **remembers per form** (U-2) |
| `EntityPicker` | Vehicle / driver / customer. Pre-filled by U-3, opens a searchable sheet, recent-first, with "Add new" at the bottom. Also a choice between daily leases *(GAP-323)*: driver, the dates under it, first to start first, no "Add new". It can stand behind another button (`trigger`), and say more of the value to a screen reader than it shows (`valueDetail`) |
| `DateField` | M-17. One native picker with a weekday display, because "Tue 30 Jul" is checkable and "30/07" is not. Where the date is for the person to set, it reads *"Choose a day"* until they do. A date being typed is taken once it can be read, and left alone until then *(GAP-323)* |
| `RecordOneDaySheet` | The days of one "Confirm all", and the day card of the one chosen *(GAP-398)*. Its rules are in M-50 |
| `ReasonPicker` | Single-select list in a sheet. Used by lost-day reasons, adjustment reasons, write-off reasons |
| `PhotoCapture` | M-18, M-30, plus the pipeline below — a condition set is six photos and the naive version stalls on 4G |
**`PhotoCapture`** — named slots for condition sets (front, back, left, right, interior, existing marks); a free grid for receipts and odometer photos.

| Stage | Spec |
|---|---|
| Capture | `<input type="file" accept="image/*">` (M-18, M-30) — deliberately no `capture` attribute, so the OS picker offers both the camera and the existing photo library |
| Downscale | Longest edge 1600px |
| Encode | **JPEG at quality 0.75.** Universally encodable from a canvas on every target browser; a 12MP camera photo of a car panel gains nothing from a newer format at this size |
| Cap | **200KB hard.** If the first encode exceeds it, re-encode at 0.6, then 0.45, then accept whatever the third pass gives and flag it |
| Where | In a Web Worker where available, with a 3s timeout. A 12MP decode on a 2GB device can block the main thread for seconds; on timeout, upload the original and let the Worker resize it |
| Upload | **M-29.** Through the Worker's `R2` binding, one request per photo, per-photo progress (`"uploading"`/`"uploaded"`/`"error"`, not a byte-level percentage) and retry — **not** the mutation queue, which is for JSON writes, and **not** a presigned PUT: see M-29 below |
| Budget | A six-photo condition set is ≈1.2MB. It uploads in the background and the lease is savable before it finishes; a half-uploaded set shows which photos are still going |

The failure that matters is not a slow upload — it is a manager who taps Save, sees a spinner, and closes the app. So the record saves first and the photos follow it.

| `BorneByPaidBy` | The one control that must never collapse two fields (W-48). Renders as two rows, both pre-filled, both at level 2 — "Paid by *you*" and "Borne by *the driver*" — with the derivation shown as caption text so the default is auditable at a glance |
| `NoteField` | Level 2, one line, expands. Present on every money record, because UC §6.5's disputes are settled by notes |
| `FieldError` | See below — every form in the product depends on it |

**`FieldError`** — the visual half of §9.2's timing rules.

| | |
|---|---|
| Field border | `--color-critical` at 2px, replacing the 1px hairline. The 1px→2px change is a layout shift unless the field reserves 2px from the start — reserve it |
| Message | `body-sm` in `--color-critical-ink`, with a 16px icon, directly below the field |
| Space | The message slot is **reserved at 20px whether or not there is an error**, so validating on blur never reflows the form under the user's thumb |
| Announcement | `aria-describedby` on the field; the summary count announces via a live region (SC 4.1.3) |
| Colour | Never alone — the icon and the message carry it (M-15) |

*The mobile-specific part.* Focusing the first error must scroll it clear of the message that is about to appear beneath it, so the scroll target is `field height + 20px message`. **M-39 (28 Aug 2026): no longer `+ scroll-padding-bottom`** — the action row is a flex sibling below the scroll region (§4.2), not a sticky overlay inside it, so a focused field can never land behind it regardless of scroll position; there is nothing left in this calculation to reserve for. One line per error on mobile; wrapping is allowed from `md` up.

### 6.4 Display

| Component | Rules |
|---|---|
| `Money` | Tabular, `Rs` prefix, thousands grouped, cents only when non-zero (M-16). Never truncated, never abbreviated to "5k" on a money screen |
| `StatTile` | Label, value (hero or title), optional delta with arrow **and** sign **and** word, optional sparkline. §11. *Sparkline:* single 1.5px `--color-ink-muted` stroke, last 30 points, no axes, no dots, no fill, no interaction — it is a shape, not a chart. Below 6 points it renders nothing rather than a misleading near-straight line (M-13). Tapping the tile opens the full report; the sparkline itself is `aria-hidden` |
| `NotAvailable` | M-13. Renders the em-dash with a caption saying *why* — "no closing odometer" — and an info affordance. Never zero. **Means the number does not exist** — never means "the read failed"; those are different facts and stay visually distinct (§11.4) |
| `QueryState` | M-28. Wraps one read (or, via `combineQueryStates`, several) in four states — `idle`, `pending`, `error`, `ready` — never three. **`idle` (a disabled query, `enabled: false`) is not `pending`**: a query that was never asked must not render a spinner, or it spins forever. `error` renders `EmptyState`'s sibling — icon, a status-mapped sentence built from the failed request's own `ApiError.status` (never a raw error string, never a status number, and inside the §9.6 vocabulary lock), and **Try again** wired to `refetch`. Combining several reads resolves `error` over `pending` over `idle`, because a screen with one failed read has already failed regardless of what else is still in flight. **`error` means there is nothing to show**: a read that has data stays `ready` when a later one fails, except after a 403 or 404, or where the caller passes `latestOnly` (M-28) |
| `NotRefreshed` | M-28. The row that says what is on screen is old, why, and when it was read. `AppShell` draws one for the whole screen, and `Sheet` draws its own; a screen never draws one. **Saving:** `heldBy` on `Sheet`, or on `Screen` for a screen that is a form, names the reads its figures come from; the buttons that save wait while one of those is old, and for nothing else. The default is none. `showsFrom` on a `Sheet` that only lists shows the row and holds nothing. The buttons that wait are those of size `cta` and a dialog's confirm; one that only closes or goes on passes `saves={false}`. `sheetsOnOldFigures.test.ts` fails for a sheet or a screen that saves and is not in its list, with the reads that hold it. A status, not an alert. It says so in words, not by colour |
| `MayBeOld`, `ChangedSince` | M-28. The words beside one figure: *"May be out of date: read on …"* in a form that saves all the same, and *"Changed since you opened this: was …"* where a filled-in figure took a new one. Nothing is drawn when there is nothing to say |
| `Toast` / `ToastViewport` | M-11. A 5-second, dismissible status surface hosted by `AppShell` above the tab bar, which it does not move, with optional action. One that tells what nobody may be there to see has no time limit (M-57). It can come by itself, so its dismiss button takes no tap in its first half second, and on a screen that takes an entry it is not drawn until the person has left, by the same rule as the update row (M-55); its 5 seconds start when it is drawn. Toasts together take up to two fifths of the window: past that the text scrolls and the dismiss button, 44 × 44, stays in view. Put away, focus goes to the screen's heading. Signed out, it is put away with the screen's figures (M-28). `ToastProvider` is app-wide. Undo is only wired where the write qualifies under M-11; money writes, sent messages and settled obligations use recorded correction flows instead |
| `Provisional` | The striped-edge treatment for estimated figures: an apportioned mileage split (UC-14), a pending insurance recovery (W-11), an unsynced write (M-12). One visual language for "this number is not final" |
| `AlertStrip` | Home items 1–2, and inline warnings (M-9). Icon + text + one action |
| `SyncChip` | "Not yet saved" on the record itself, not in a global banner |
| `OfflineBanner` | **32px**, `caption`, below the app bar and above the scroll region — never overlaying content, because the scroll region's height must account for it or the day card's buttons move. Reads "Working offline" alone, or "Working offline · 3 waiting" when the queue is non-empty. Not dismissible; it leaves when connectivity returns. It is the only global offline signal — per-record state is the `SyncChip` (M-12) |
| `UpdatePrompt` *(M-55)* | "A new version is ready." and **Reload the app**, hosted by `AppShell` under the content and never over it. At least 56px tall; at the top, without its button, after a refused save on an entry screen. `outline` button, so it is not a second primary action. Not dismissible. `Toast` was not used: it leaves, and can be dismissed |
| `Timeline` | Append-only history on any money record (W-50, UC-97): who, when, from what to what. A **voided** record (DM `voided_at`) renders struck through with its replacement linked directly beneath — never hidden and never silently swapped, because F-8.5's whole point is that the original stays visible with its correction attached. **Also the change history of a driver, customer or vehicle (M-40)** — one row per changed field, the caller composing each description in the form's own words |
| `ConditionPhotos` *(M-43)* | Read-only gallery of one condition set (handover or return) for a lease, shown at the close as evidence for the deposit decision (W-30, F-2.6). Thumbnails fetched **through the Worker**, never a public or presigned URL (IG §10.10), opening a full-size lightbox that reuses the already-fetched bytes. A failed read degrades to its own notice, never to "no photos" — "couldn't load" and "none were taken" are different facts (W-56), and the second is the one that tells the manager there is nothing to compare against. Built on `AttachmentThumbnail`/`AttachmentLightbox`, the fetch-and-decode pieces shared with the receipt viewer (one copy, not two). **Not** a void surface — a condition photo is evidence, not a draft to prune (M-43) |
| `EmptyState` | A sentence in `--color-ink-secondary` and, only where an action is genuinely the answer, one button. No illustrations |

### 6.5 What is deliberately absent

- **No carousel.** Nothing here is browsable.
- **No pull-to-refresh as the only refresh.** It is a shortcut; a visible refresh exists in the app bar.
- **No badge counts on the tab bar except Home.** Everything urgent is on Home by U-4; a badge elsewhere contradicts it.
- **No toast for success on money writes.** The record itself changes state visibly. A toast that disappears is not a receipt.

---

## 7. Flow-by-flow mobile specification

Each entry gives the target interaction cost, the level-1 fields, and the traps. Flows not listed follow the same construction.

### 7.1 F-4.2 · Confirm the day — the flow the product is optimised for

| | |
|---|---|
| **Target** | 1 tap, no navigation, no keyboard, works offline |
| **Level 1** | Nothing. The card *is* the form |
| **Level 2** | Earned vs received, note, odometer (optional, never prompted — W-20) |

*First run, empty cache.* The home screen shows a neutral loading state until the Home reads answer. It shows the real empty state — "Nothing needs you today" with the business date — only after those reads have answered with no waiting work. A skeleton appears **only** if the app already knows a daily-lease vehicle exists and its card has not arrived within 300ms. A skeleton before that is a promise of content that may not exist, and on a business with no daily lease it would never resolve.

Traps: the card must be tappable before data loads (render from cache, confirm optimistically); the three buttons must never reflow after load; "Didn't run" must not be reachable by mis-tapping "Paid in full" — hence the two-row layout with the primary alone on its row.

### 7.2 F-4.6 · Confirm a week in one pass

```
┌────────────────────────────────────┐
│ ← 5 days to confirm                │
├────────────────────────────────────┤
│ ☑ Mon 21 Jul   Bus   5,000    ⋯   │
│ ☑ Tue 22 Jul   Bus   5,000    ⋯   │
│ ☐ Wed 23 Jul   Bus   —   Didn't run│  excluded, needs a reason
│ ☑ Thu 24 Jul   Bus   5,000    ⋯   │
│ ☑ Fri 25 Jul   Bus   4,000  edited │  kept as edited
├────────────────────────────────────┤
│ 4 days · 19,000                    │
│ ┌──────────────────────────────┐   │
│ │      Confirm 4 days          │   │
│ └──────────────────────────────┘   │
└────────────────────────────────────┘
```

*Layout.* The day list scrolls on its own; the summary line and the confirm button are **sticky at the bottom**, so the total and the action stay visible whether the stack is five days or fifteen — a two-week catch-up is 784px of rows and is entirely normal under U-8. Tapping `⋯` on a row opens a sheet rather than expanding inline, because an inline expansion pushes every row below it and loses the reader's place mid-review.

Two minutes is the promise (UC §4.3). Rules: a `did_not_run` day can never be bulk-confirmed; an edited day is never overwritten by the bulk action; the total is shown before the write; one transaction, partial failure confirms nothing.

⚑ **As built, it is a card on Home and a sheet, not this screen** *(v1.39, GAP-398)*. The count, the total and the button are on the driver's card under "Earlier days", so that the ordinary week stays one tap (M-50). The list, with each day's answer, is the sheet behind **Record a day by itself**. The reason against expanding a row inline holds there too: a day's choices show below the list, not inside it. **Not built:** the list shown as a step before "Confirm all" writes (FL F-4.6).

### 7.3 F-3.3 · Log a fuel fill — the ten-second flow

Reached from `＋` → Fuel. Level 1 is **vehicle** (pre-filled with the one that has something pending, U-3, at every opening; one chosen stays until the sheet closes), **amount** and **date** (today unless changed, so it adds a line to read and nothing to do; M-58). Litres, odometer, borne-by, photo and trip link are all level 2, and borne-by is already correct from the arrangement (UC §6.7) — the manager confirms rather than enters.

The trap is the temptation to require litres because UC-72 wants them. It must stay optional: on a daily lease the driver buys his own fuel and has no reason to report litres, and a report built on a field nobody fills is an empty report (W-20).

### 7.4 F-2.1 · Start a monthly rental — the longest form in the product

This is where U-2 earns its place. The form has upwards of twenty fields; **six** are level 1:

customer · start date · monthly amount · due day · deposit · vehicle (pre-filled)

Everything else — mileage package, excess rate, handover odometer, reminder schedule, condition photos, term — sits at level 2 behind named sections, each savable and each editable later (U-5). Multi-step, one column, with a progress indicator, because a long high-commitment form does better in stages than on one page.

Three specifics:

- **Mileage** is picked from saved packages as chips (`Standard 100` · `Long 150` · `Custom`), and the rental takes its own copy (UC-18). Editing the package next year must not reprice this rental.
- **Paperwork warning fires here** (F-10.1): an expired insurance shows an `AlertStrip` above the primary action, records that you proceeded, and does not block (U-7).
- **The vehicle is already rented** (FL F-2.1): the refusal names that rental and offers **Open that rental** (M-60).

### 7.5 F-5.1 → F-5.4 · The trip, and the screen that serves two arrangements

UC-20 is the highest-leverage decision in the source document — **a short car hire is a trip**. One screen, one mental model, one thing to learn.

The live trip screen is a container (UC §6.6):

```
┌────────────────────────────────────┐
│ ← Trip #21 · Bus · 28–30 Jul       │
│   Kandy · Ruwan Traders            │
├────────────────────────────────────┤
│ Agreed          60,000             │
│ Received        30,000  advance    │
│ Costs so far    25,000             │
│ Driver          Sunil · fee 9,000  │
│ Advance to him   5,000  unreconciled│  ← INV-17 will block close
├────────────────────────────────────┤
│  ＋ Add cost        ＋ Add payment  │
├────────────────────────────────────┤
│ Fuel      28 Jul   22,000  ⛽ 60ℓ  │
│ Tolls     29 Jul    3,000          │
├────────────────────────────────────┤
│ ┌──────────────────────────────┐   │
│ │        Close trip            │   │
│ └──────────────────────────────┘   │
└────────────────────────────────────┘
```

Closing is the one place friction is correct: an unreconciled advance blocks with a `Dialog`, because unreconciled advances are how trip profit quietly becomes fiction. The dialog names the amount and offers the reconciliation inline — a block that does not offer the fix is just a wall.

Booking warns what the dates cost — the daily lease pauses and its expected income disappears — before the conflict can be created (INV-1).

### 7.6 F-1.5 · The vehicle calendar

The one screen that justifies a custom date component. A month grid, one state per day (UC §6.3), colour + **glyph** so it survives colour blindness and greyscale printing:

| State | Cell |
|---|---|
| Not scheduled | empty, `--color-page` |
| On a lease | brand wash, `L` |
| Daily lease, ran | brand wash, `✓` |
| Daily lease, lost | serious wash, `!` |
| On a trip | orange wash, `T` |
| Hold (tentative) | orange **outline**, `T?` — visually distinct, and it does *not* suppress daily cards |
| Off the road | hatched, `✕` |

On a 360px screen the grid is 7 × ~44px cells, which is exactly at the target minimum — so the tap target is the cell and the legend is below, never a tooltip.

### 7.7 F-9.1 · Close the month

A checklist screen, not a button (M-10). It lists unconfirmed days, open trips, unreconciled advances, dues awaiting a decision and incidents with no bill — each a link that goes and fixes it, each with a count. It **warns and does not block** (U-7), then the primary action reads **"Close July permanently"** and requires a second confirm stating that closing cannot be undone and that the next period opens in the same action.

Manager role: the action is **absent**, not disabled (M-22, W-49).

### 7.8 Review shell · the passive owner's 60 seconds

```
┌────────────────────────────────────┐
│ July 2026                     ▾    │
├────────────────────────────────────┤
│ My share this month so far         │
│         86,500                     │  hero
│         ▲ 12% vs all of June 2026  │  arrow + word; a colour once closed
├────────────────────────────────────┤
│ CAR · KL-4521                      │
│ Earned 70,000 · Spent 8,200        │
│ My share 30,900         ›          │
│ ⚠ Insurance expires in 21 days     │
├────────────────────────────────────┤
│ CAR · KP-8890                      │
│ Earned 70,000 · Spent 0            │
│ My share 35,000         ›          │
├────────────────────────────────────┤
│ What I'm owed          124,000  ›  │
├────────────────────────────────────┤
│ Overheads (no vehicle)   9,400  ›  │  never spread across vehicles
└────────────────────────────────────┘
```

No entry affordance anywhere. "Anything unusual" is surfaced as a strip on the vehicle it concerns, not as a separate feed. Overheads appear as their own block beneath vehicle totals (W-32) — the layout is carrying an accounting rule, so it must not be tidied into the vehicle cards.

**The wide form (M-49).** From a 54rem content box (all of `lg`) the same screen shows *All vehicles* beside the headline, then each vehicle's four figures for this month and last as paired bars on one scale, two across, and three across from 68rem (all of `xl`). On a phone the *All vehicles* card sits under the headline and **Compare with {month}** opens the rest. An entry that belongs to an earlier month is named on its vehicle, with its "Belongs to" label, at every width (F-8.1). Still no entry affordance.

**The dashboard (M-52).** From `lg`, the last 6 or 12 months and today's money follow beneath, each panel linked to its report. A phone does not draw it.

### 7.9 Mine shell · the driver's own view

One screen, read-only, and the security boundary is server-side (§2.3). `TwoBalances` at the top, then his days with their states (including excused days, which is the thing he would otherwise argue about), his trips and fees, advances, deposit, and a "Statement" link that produces the same content as the printed slip (UC-57).

**No write affordance exists in this shell at all** — not disabled, not hidden behind a role check in a shared component. Different component tree.

### 7.10 The rest, in brief

| Flow | Level-1 fields | Note |
|---|---|---|
| F-2.2 collect rent | amount (pre-filled), date, received by | Odometer at level 2 with a "photo" affordance (UC-14). The route it arrived by is stored and shown |
| F-3.1 expense | amount, category, vehicle | `BorneByPaidBy` at level 2, both pre-filled |
| F-3.4 incident | date, description | A container that gathers costs and recoveries over weeks; shows spent / recovered / expected / **net cost to you** at the top, always |
| F-6.1 pay driver | amount | One tap on a trip's fee. A no-trip payment is the same sheet with the trip left blank and a category chosen |
| F-7.4 bank the cash | amount, date, destination | Never called "deposit" (§1.5). The shortfall path (W-37) offers the two choices explicitly and defaults to neither |
| F-8.2 reverse a receipt | new amount, reason | Partial by default. The shortfall destination is a required choice, never a silent default to the driver's arrears |
| F-8.5 fix a mistake | reason | Void and replace, never overwrite. The original stays visible with its correction attached |
| F-1.7, F-4.3, F-4.7, F-4.8 change or end a daily lease *(added v1.34, GAP-323)* | amount, or driver, or neither; date (pre-filled); which daily lease, only when none is running and more than one is agreed | First in the sheet, under "Daily lease": the driver, then *"Running since 1 Jun 2026, last day 5 Jan 2027"* or *"Starts 6 Jan 2027, no last day agreed"*. ⚑ With one running and others agreed, **Change** beside it opens the picker. With none running and more than one agreed, the picker itself, *"This vehicle has 2 daily leases agreed and none running. Choose which one."*, and Save is off until one is chosen. The button's accessible name carries the dates, because two can have the same driver. **The date:** one the person set is kept for another daily lease only where it can be saved. On one not begun, under it: *"Days before this date stay with Nimal Silva."*, *"Days before this date keep the daily lease amount already agreed."* or, on End, *"It has not begun. The earliest it can end is its first day, 6 Jan 2027, and that day stays part of it."*, where the date reads *"Choose a day"* and Save is off until it is set. A date that cannot be saved turns Save off and says why in the same place, such as *"This daily lease's last day is 20 Jan 2027. Choose that day or an earlier one."* Where no date can be saved the field gives way to the reason. **The list is the one the sheet opened with**, so the choice does not move; what is said of the one chosen follows the newest list (M-28). One that has ended reads *"Ran from 1 Jun 2026, last day 30 Dec 2026"*. Only when there is none, or a save has made it out of date, does the sheet wait, with Save off: *"Loading…"*, or with no connection *"There is no connection. This vehicle's daily leases will load when it is back."* A list whose reading again is slow or has failed still serves, so M-61 holds |
| F-1.12 correct details | none required — the form opens filled in | Sheet from the record's actions menu (M-40); only changed fields are sent; fees and licence expiry each have **Remove**. Its trail is the record's own **Change history** sheet |
| F-1.13 business settings *(added v1.12.5)* | none required — any one figure | M-42. Owners only. Each figure states whether it reaches back: only the paperwork window changes what is already on screen |

### 7.11 Whole-app design refresh pass (M-31)

The 14 August 2026 QA pass found the app structurally usable but visually flatter than the product deserves: the login entry has almost no identity, Home has the right facts without enough priority, and desktop stretches mobile rows instead of becoming the §14 layout. This pass is therefore a route-wide design refresh, not a Home-only restyle.

**Principles.** These sit below the existing U/W/M rules, never above them:

1. **One focal job per screen.** The first viewport answers "what needs me now?" for Operate, "what changed?" for Review, and "what is my position?" for Mine.
2. **Semantic colour, not decorative colour.** Brand, status and direction tokens keep their meanings from §5.1. Any coloured surface ships with an icon and a word; money stays ink-coloured (M-15).
3. **Iconography clarifies category.** Use `lucide-react` icons beside alerts, queue headers, entity rows, tabs and quick actions where category recognition matters. Icons never replace labels on touch surfaces except below-`md` landscape, where accessible names remain.
4. **Surfaces create hierarchy.** Neutral surface area stays dominant. Use accent borders, badges, washes and type weight to separate critical alerts, today's work, queues and secondary history.
5. **Adaptive layout is part of the design.** At `lg`, the same routes gain the §14 left rail and a constrained or two-pane content layout; no 1200px-wide mobile row is acceptable.
6. **Every route has data / real nothing / failed read states.** The M-28 contract remains visible after the refresh; prettier empties must not hide a failed read or turn unknown into zero.
7. **Copy remains operational.** No marketing copy inside the app shell, no accounting vocabulary, no congratulations. The login entry may state the product promise; work screens stay factual.

**Route inventory for the refresh.** A design-refresh PR is not done until each row below is inspected at 390 x 844, 360 x 640 and `lg`, with light and dark where the surface materially changes.

| Route family | Routes | Required design modifications |
|---|---|---|
| **Auth entry** | unauthenticated `/`, `/auth/callback` loading | Branded FleetSettle entry: mark/wordmark, one value line, lock/shield icon, full-width primary CTA, short security line, and a loading state that keeps the same identity. Hosted Asgardeo branding is BR §5.5, not code-only. |
| **First-run setup** | post-auth no-membership state: create business, redeem invite | Treat this as setup, not marketing: two clear choices, business/invite icons, short helper copy, one-column forms, honest loading/error states, and the same FleetSettle identity as auth. It must still work for revoked members without revealing whether access was revoked. |
| **Operate home** | `/` | "Fleet operations cockpit": compact greeting/date, critical alert with icon/title/detail/action, top summary row (`Rent due`, `Trips in progress`, `Confirmed today`), labelled `Rs 0` facts, stronger work-queue headings, semantic row accents, and bottom breathing room above the tab bar. |
| **Vehicles** | `/vehicles`, `/vehicles/:id`, `/vehicles/:id/calendar`, `/vehicles/:id/lease/new`, `/vehicles/:id/daily-lease/new`, `/leases/:id`, `/leases/:id/close` | Vehicle rows use registration-first hierarchy, vehicle/status icons, arrangement/status badges, clear next actions, and calendar cells keep glyph + colour. Create/close routes keep one primary action row and level-2 disclosure hierarchy. |
| **Trips and incidents** | `/vehicles/:id/trip/new`, `/trips/:id`, `/incidents/:id` | Trip cards use vehicle/route/date chips and clear state badges. Detail screens lead with the financial summary and unresolved blockers, then actions, then history. Incident containers show spent/recovered/expected/net cost as a compact stat group before rows. |
| **People** | `/people`, `/people/drivers/:id`, `/people/customers/:id` | People rows use customer/driver icons and explicit role/category badges. Driver pages keep `TwoBalances` visually dominant without netting. Customer pages treat dues as work queues with due-age chips and clear collection actions. |
| **Cash, partners and administration** | `/cash`, `/partners/:userId`, `/vehicle-sharing`, `/members`, `/mileage-packages`, `/opening-balances`, `/period/close`, `/more` | More/Cash rows get icon + chevron consistency. Partner/cash screens use stat tiles and direction markers from §5.1. Ownership totals must say the state in words, not colour alone. Close-month checklist rows use warning structure, not a flat list. |
| **Review shell** | `/review`, `/review/vehicles`, `/review/vehicles/:id`, `/review/money` | Review uses higher-density owner reporting: top answer first, vehicle performance cards with unusual items surfaced inline, direction markers consistent with `TwoBalances`, no write affordances. |
| **Reports** | `/reports`, `/reports/*` | Catalogue grouped by owner question, not endpoint name. Report screens use stat tiles + chart/table pairs, direct labels for low-contrast chart colours, and consistent `NotAvailable`/empty/failure variants. |
| **Mine** | `/me` | One read-only statement-like screen. `TwoBalances` first, then days/trips/advances/deposit. No write-looking affordance, no tab bar, and the statement link reads as evidence, not marketing. |

**Overlay and form inventory.** Route inspection also covers flows mounted as sheets/forms rather than URL paths: Quick Add and quick payments, create vehicle, add driver/customer, collect payment, pay driver, advances/deposits/offsets, settle advance, banking, partner contribution/payout, opening-balance entry, renew vehicle document, renew/read/adjust/collect lease actions, daily "something else", incident report/off-road/insurance/recovery/settlement actions, member invite/role/revoke, sign-out confirmation, and expense/fuel/receipt/void cost sheets. These share one design rule: each sheet has a plain title, a category icon only where it improves recognition, one primary action, no nested cards, 44px targets, field-level errors, and a visible success/error path that preserves M-12/M-28 honesty.

**Implementation order.** The refresh should move from shared language to route families:

1. **Design primitives first:** `Section` header treatment, `EmptyState` variants, `NotAvailable` variants, row icon/accent conventions, `StatTile` usage, and desktop rail/content constraints.
2. **Auth + first-run setup + shell + Home:** the live QA pain points and the surfaces every user sees.
3. **Operate route families:** Vehicles, Trips/Incidents, People, Cash/More.
4. **Review, Reports and Mine:** reporting density and direction consistency.
5. **Verification:** browser route pass at 360 x 640 and 390 x 844, `lg` desktop, no horizontal body scroll, 44px targets, axe-core, console warnings, and text clipping at 200% text size.

### 7.12 F-12.1 → F-12.4 · Vehicle loans *(added v1.12, M-41)*

The whole group answers two questions the owner asks out loud — *what is left to pay* and *am I behind* (FL F-12). Both are answered on the vehicle's own overview, between Paperwork and Costs, because both are facts about that one vehicle.

```
┌────────────────────────────────────┐
│ Loan · 1                           │  "Loans · 2" with two, open first
│ ┌────────────────────────────────┐ │
│ │ People's Leasing       ● Open  │ │  a long lender wraps; the badge never shrinks
│ │ Remaining to pay               │ │
│ │ Rs 1,240,000                   │ │  the figure on the lender's letter
│ │ ⚠ Behind by Rs 45,000          │ │  warning token + icon + words
│ │ Rs 45,000 a month ·            │ │
│ │   36 months from 1 Mar 2026    │ │  · in Nimal's name, when it is
│ │ [ Record a payment ]           │ │
│ │                                │ │  ≥ 16px: Settle and close ends the loan
│ │ [ Settle and close ]           │ │
│ │ Payments · 6                   │ │
│ │  12 Aug   Rs 45,000     Void   │ │
│ │  10 Jul   Rs 45,000     Void   │ │
│ │  Show all (6)                  │ │
│ └────────────────────────────────┘ │
└────────────────────────────────────┘
```

**Who sees what — exactly the API's own gates, never a looser copy:**

| Affordance | Capability | Absent for |
|---|---|---|
| The Loan section itself | `viewReports` (W-70 — the manager pays it, so he sees what is left) | a linked driver, who never reaches this shell (M-2) |
| *Record a vehicle loan* (actions menu) | `manageVehicleLoans` — a capital commitment, owners only | the manager — **absent, not disabled** (M-22) |
| *Record a payment*, *Settle and close*, *Void* | `dailyOperations` | — |

**The figures (FL F-12.4, §3.3):**

- **Remaining to pay** is always a real figure — the read returns it or fails whole. A failed read shows the section's `QueryStateFailure`, never `Rs 0` (W-56).
- **Behind by** shows `NotAvailable` — *"no monthly instalment entered"* — when the loan has none, because the read returns no figure then. Zero renders as `Rs 0` beside the word **up to date** and the good token; above zero it is the warning token, an icon and the words **Behind by Rs X**. Colour never carries it alone (§10).
- **An open loan with nothing left to pay** — its instalments paid it off; nothing closes a loan by itself (FL F-12.3) — drops *Remaining to pay* and *Behind by* for **Paid in full · nothing left to pay** (good token, icon, words), and its only action is **Close the loan**. *Record a payment* is absent: the server would refuse any amount.
- A closed loan drops *Remaining to pay*, *Behind by* and its actions beside a *Closed* badge, and shows instead **Settled and closed on 14 Aug 2026 · nothing left to pay**, then **Paid to close Rs X** and — only when above zero — **Waived by the lender Rs Y**, both from the closing payment the server recorded. A loan closed at Rs 0 with nothing waived — paid in full by its instalments — reads **Paid in full and closed on 14 Aug 2026 · nothing left to pay** instead, with no *Paid to close* line, and its closing row reads **Closed, paid in full**. (The server returns `0` remaining for a closed loan; the card states the closure in words rather than showing that figure.)
- Principal outstanding and the interest split are **never shown** (§3.3).
- While the read is in flight the section says **Loading this vehicle's loan…**, and a card whose payments are in flight says **Loading payments…** — never an empty card that looks like a loan with no payments.

**The payments list** keeps every row it has ever had (INV-21): a voided row stays with its reason; only its amount and date are struck through, so the reason stays readable. The closing row reads **Settled and closed**, and — only when it is above zero — **Waived by the lender Rs X**. A live row's *Void* opens a sheet with a required reason (at most 500 characters, as the server allows). **On an open loan every live row offers Void; on a closed loan only the closing payment does** (INV-36 — the server refuses any other with `VOID_BLOCKED` until the closing payment is voided). The void sheet lists what will happen, so the consequence is read before the destructive button:

- the closing payment — **voiding it reopens the loan** (FL F-12.3);
- an ordinary payment — *Remaining to pay* goes back up by its amount;
- a loan in the business's name — its interest and charges leave the vehicle's costs too;
- a loan in an owner's name — the record of that money as taken out by him is reversed too (UC-107);
- always — the payment stays visible, marked voided, with the reason.

The sheet keeps the wording of the payment it opened with while it animates closed, so the text never changes under the person's eye.

On the partner's own screen, a loan payment in an owner's name is labelled **Vehicle loan payment in their name** — never *Settlement* — and offers no *Void payout*: the server refuses that void (`VOID_BLOCKED`), and the caption says where to correct it (the vehicle's loan).

**The four sheets:**

| Sheet | Level 1 — enough to save | Level 2, behind `Disclosure` | Note |
|---|---|---|---|
| F-12.1 Record a vehicle loan | lender, amount borrowed, total repayable, term in months, started on (pre-filled with the business's today) | monthly instalment, payment day, down payment and the one owner who paid it, purchase price, whose name the loan is in (default *the business*) | U-2: saves on the first four alone — an automated test asserting the exact request body. *Started on* is level 1 because *Behind by* counts from it, and it is pre-filled so it never blocks a save. A down payment left at **Rs 0** is no down payment: it asks for no owner and nothing is sent. Term is 1 to 600 months (the server's own ceiling). A start date after the business's today is caught in words before saving |
| F-12.2 Record a payment | amount paid, date paid | — | "Nothing else is asked." The monthly instalment appears as the pad's *expected* hint, never a pre-fill (M-41). A loan in an owner's name says so: the payment counts as money that owner has taken out, not a business cost (UC-107). A date after today is caught in words before saving |
| F-12.3 Settle and close | the figure the lender quoted, date | — | The primary action reads **Settle and close**. Before saving the sheet states the rule: a figure below what is still owed on the amount borrowed means the lender let the difference go, recorded as **waived by the lender** on the closing payment. **Rs 0** saves only after its own confirmation — *the lender is letting the whole loan go* — because a thumb that never reached the pad would otherwise close the loan. The confirmation clears whenever the figure changes, so it never carries over from Rs 0 to another figure and back. **On a loan with nothing left to pay** the sheet is titled and its action reads **Close the loan**: it says the loan is fully paid, that no money moves and nothing is waived, and asks only for the date closed — no figure, no confirmation |
| Void a loan payment | reason | — | Destructive button, alone in its sheet, below the list of what it will undo |

**Refusals are worded, not raw.** The server is the only place each rule is checked; the sheet turns its answer into the sentence a person needs, never the wire text (which carries field names such as `paidOn`):

| Server answer | Sentence |
|---|---|
| `LOAN_PAYMENT_EXCEEDS_REMAINING` | names the server's own remaining figure (`details.remainingToPayMinor`, not the card's copy) and, on *Record a payment*, offers **Settle and close instead** in the same sheet (UC-107) |
| `LOAN_CLOSED` | *This loan is already settled and closed, so nothing more can be recorded against it.* |
| `LOAN_PAYMENT_ALREADY_VOIDED` | *This payment has already been voided.* |
| `VOID_BLOCKED` | *This loan is settled and closed. Void its closing payment first, then this one.* |
| `PERIOD_CLOSED` on a void | *This payment's month is already closed, so it can't be voided.* |
| `PERIOD_CLOSED` on any other write | *There is no open month to record this in yet.* — a back-dated loan write is a late fact posted to the open month (W-35), so this means no month is open at all |
| `VALIDATION_ERROR`, future date | *The date can't be after today.* |
| `LOAN_REMAINING_CHANGED` (settle or close) | *What is left to pay on this loan has changed since this was opened — it is now Rs X, so nothing was closed. Check the figure and try again.* — the server's figure, never the sheet's |
| no answer at all (a dropped connection, or a response lost after the server saved) | *The server didn't answer, so this may or may not have been saved. Check the loan before trying again.* — never "nothing was saved": the client cannot tell the two apart, and nothing makes a loan payment safe to send twice. The loan read refetches on this too |

**A sheet whose loan the latest read shows closed** — settled from another device, or by this sheet's own write whose answer was lost — never keeps its form: *Paid in full* and *Close the loan* belong to an open loan only (the server reads Rs 0 left for a closed one too). The sheet says **{lender} · settled and closed on {date}** and what that means here — *there is nothing left to settle or close*, *nothing more can be recorded against it*, or, on an ordinary payment's void, *void its closing payment first, then this one* (INV-36) — and offers only **Done**.

`LOAN_PAYMENT_EXCEEDS_REMAINING`, `LOAN_CLOSED`, `LOAN_PAYMENT_ALREADY_VOIDED`, `VOID_BLOCKED`, `LOAN_REMAINING_CHANGED` and no answer at all mean the card's copy of the loan may be out of date, so the sheet also refetches the loan read and its payments — and each sheet shows the loan as the latest read has it, never a copy taken when it opened, so the refetched figure reaches the sheet's own header and the *Settle and close* hand-off too. Every sheet clears a previous refusal when it reopens.

**After every write** the vehicle's loan read, its payments list, the vehicle's costs (the interest posts there as **Interest and charges**) every report — distributable cash first among them — and the partner screens (a down payment is an owner's capital, a payment in his name is money he took out) are refetched. A loan write that left UC-109's figure stale would reproduce exactly the gap this section exists to close.

---

## 8. Money and numbers

### 8.1 The type rule, restated for the client

TS §6 fixes it server-side; the client inherits it. **Money is a `string` on the wire, a `bigint` in logic, and never a `number` anywhere.** One codec module, used at both edges of the client too.

```ts
// money.ts — the only place minor units are parsed or formatted
export type Minor = bigint;

export const parse = (wire: string): Minor => BigInt(wire);

export const format = (v: Minor, opts?: { cents?: boolean }) => {
  const neg = v < 0n, abs = neg ? -v : v;
  const major = abs / 100n, cents = abs % 100n;
  const show = opts?.cents ?? cents !== 0n;           // M-16
  const body = new Intl.NumberFormat('en-LK').format(major)
    + (show ? '.' + String(cents).padStart(2, '0') : '');
  return (neg ? '−' : '') + body;                      // U+2212, not a hyphen
};
```

A value that has passed through `Number` is a bug even when the arithmetic happens to be right. LKR cents stay well inside `MAX_SAFE_INTEGER`, so it will never fail in testing — only in a rounding argument two years from now.

**The locale list is a fallback chain, and the grouping is asserted rather than trusted.** `en-LK` is a valid CLDR locale but not every engine on a mid-range Android WebView carries every locale's data, and the failure is silent — it falls back and formats slightly differently. Two defences: `['en-LK', 'en']` lets the runtime negotiate rather than guess, and a unit test asserts that `format(123456789n)` is `1,234,567.89`. That test is not paranoia — the South Asian alternative is `12,34,567.89`, which is a legitimate grouping for some locales in the region and is wrong for LKR. A silent switch to it would look plausible on screen and be wrong on every statement.

### 8.2 Presentation

| Rule | |
|---|---|
| Prefix | `Rs` with a non-breaking space. The currency is fixed per business (W-54) and shown, not chosen |
| Grouping | `en-LK` thousands |
| Negatives | Minus sign U+2212 and a word. Never parentheses, never colour alone (M-15) |
| Alignment | Right-aligned and tabular in any vertical list of amounts |
| Truncation | **Never.** If it does not fit, the layout is wrong. Wrap the label, not the number |
| Abbreviation | Never on a money screen. `86.5k` is allowed only on a chart axis |
| Zero vs unknown | `Rs 0` and `—` mean different things and must look different (M-13) |

### 8.3 Distance, litres, dates

- Whole kilometres. A reading lower than the last one **warns and does not block** (UC §6.16) — clusters get replaced and figures get mistyped.
- Litres to one decimal, always with the unit.
- Dates as `Tue 30 Jul` in the UI, `30 Jul 2026` where the year is ambiguous, ISO only in exports. Never `30/07` — the ordering is not universally read the same way.
- **"Today" is the business timezone's today** (`Asia/Colombo`), computed once in a provider and never from the device clock. A device set to another timezone must not shift the day card.

---

## 9. Forms, feedback and copy

### 9.1 Structure

One column, always. Top-aligned labels — they produce the fastest completion and fewest errors. Group into short named sections; multi-step for anything over ~8 level-1 fields, with a progress indicator.

### 9.2 Validation timing

| Moment | Behaviour |
|---|---|
| While typing | Nothing. Never mark a field invalid mid-entry |
| On blur | Validate that field, inline, below it |
| On submit | Validate all, move focus to the first error, announce the count via a live region |
| Server rejection | Map to the field where possible; otherwise an `AlertStrip` above the action with the exact reason |

Errors say what to do, not what happened: "Enter the amount he handed over" beats "Required field".

### 9.3 Warn, don't block (U-7)

Three tiers, and only three:

| Tier | Render | Examples |
|---|---|---|
| **Note** | Caption under the field | An odometer lower than the last reading |
| **Warn** | `AlertStrip` above the primary action; proceeding is recorded | Expired insurance at F-2.1/F-5.1; closing a period with an open trip |
| **Block** | `Dialog` with the fix offered inline | INV-1 double-booked vehicle-day; INV-17 unreconciled advance at trip close |

There are exactly two blocks in the product. If a third appears, it needs a decision entry, not a component.

### 9.4 Offline and the write queue (M-12)

| State | UI |
|---|---|
| Online, saved | Record shows its new state. No toast |
| Offline, queued | Record shows its new state plus a `SyncChip`. The app bar carries a count |
| Reconnected, syncing | Chip spins; count falls |
| Rejected on replay | The record reverts, an `AlertStrip` appears on it with the reason, and it stays at the top of Home until dealt with |

**An entry from a sheet has no record on screen yet**, so the sheet says it is waiting when it is opened again (M-61). The queue is not kept across a reload, and the count in the app bar is not built. Signing out or changing business while it holds something asks first, and what is lost without asking is said at the next sign-in (M-61).

Never show a settled state for something the server has not accepted **without** the chip. The chip is the whole honesty mechanism.

### 9.5 Loading and failing

- **Cache-first.** Anything seen before renders instantly from cache and revalidates behind.
- Skeletons only where layout is knowable; otherwise a single centred spinner after 300ms. Never a spinner that appears and vanishes in 80ms.
- The day card renders from cache and is tappable before any request resolves.
- **A read that fails is never presented as loading, and never as empty.** M-28/`QueryState` (§6.4) is the mechanism. Concretely, this forbids the pattern that produced GAP-101: a query's `data` reads `undefined` in both the pending and the error case, so a guard written as `if (query.data === undefined) return <Loading/>` cannot tell them apart, and a fallback written as `query.data ?? []` or `?? 0` turns a failed read into a confident, wrong "nothing" — worse than the spinner, because it asserts something rather than merely stalling.
- The status a failed read shows is drawn from the request's own `ApiError.status`, not a generic sentence:

  | Status | Says | Offers |
  |---|---|---|
  | 401 | "You've been signed out." | Sign in |
  | 403 | "You don't have access to {what}." | — |
  | 404 | "{What} isn't here any more." | — |
  | other 4xx | "{What} couldn't be loaded." | Try again |
  | 5xx | "Something went wrong loading {what}." + the request ID, as a caption | Try again |
  | not an `ApiError` (offline, token getter failure) | "Couldn't reach the server. Check your connection." | Try again |

  `{what}` is mandatory — there is no bare failure message, the same discipline `NotAvailable`'s `reason` already holds — and where a reserved word applies (§9.6), it is used, never abbreviated.
- **The table is for a read with nothing to show.** One that worked before keeps its data under the `NotRefreshed` row (M-28), except after a 403 or 404.
- **A save that gets no answer is not a failed save** (M-58). The connection was lost before the reply, or part-way through one that said it had worked, or the reply was a 5xx without the API's own error body, as a gateway sends. Its error (`NoAnswerError`, `web/src/lib/api.ts`) carries the sentence, so a sheet that shows its save's message says the right thing without a word of its own. A save that never left, because sign-in failed first, is not one. A screen must show any save's error through `writeErrorMessage`, never only an `ApiError`: that is how closing a month came to say nothing. The re-read that follows (`web/src/lib/queryClient.ts`) waits until the server answers, and so does the re-read on returning to the tab or coming back online. Neither puts an error over what is on screen.
- **Retrying a decided answer is not resilience.** A 4xx is the server's considered response, not a hiccup; retrying it three times with backoff before showing the failure (TanStack Query's own default) only makes the eternal-spinner problem last seven seconds longer. 5xx and network failures keep the retry ladder, because those genuinely do resolve themselves.

### 9.6 The vocabulary lock

The flows document reserves seven words (FL §1.5). The UI uses them and only them, and never abbreviates:

| Say | Never say |
|---|---|
| Daily lease amount (he pays you) | Rate, daily rate |
| Driver day fee / driver trip fee (you pay him) | Rate, wage |
| Deposit (security money held) | Deposit for banking — that is **banking** |
| Advance (road expenses, to be reconciled) | Payment, loan |
| Earned / Received | Amount, total |
| Waiver (you chose) / Write-off (you were handed) | Discount, adjustment for either |
| Lost day | Missed day, off day |
| Borne by / Paid by | Cost owner, funder |

And U-6 in one line: no "accrual", no "current account", no "allocation", no "recognition", no "receivable" in any user-facing string. "What you're owed." "Who owes you." "What the bus earned."

---

## 10. Accessibility

**Target: WCAG 2.2 Level AA**, verified per release. The criteria that actually bite in this product:

| SC | What it costs us if missed |
|---|---|
| **2.5.8 Target Size (AA, 24px)** | We commit to 44px (§4.3), so this passes by construction — but icon-only buttons and calendar cells need explicit padding |
| **2.4.11 Focus Not Obscured (AA, new in 2.2)** | The bottom action row could hide the focused field if it shared the scroll region's own coordinate system. Satisfied by construction (M-39, §4.2) — the action row is a flex sibling below the scroll region, not a sticky child inside it, so scrolled content can never reach its band |
| **2.5.7 Dragging Movements (AA, new in 2.2)** | Every swipe action needs a tap equivalent (M-23) |
| **3.3.7 Redundant Entry (A, new in 2.2)** | Catch-up flows must not re-ask for the vehicle and driver on each of five days |
| **1.4.10 Reflow** | 320px, no horizontal scroll except inside a table's own container |
| **1.4.11 Non-text Contrast** | Field borders, the focus ring, chart marks and calendar cell states all need 3:1 |
| **1.4.3 Contrast** | Every token in §5.1 is measured; `--color-ink-faint` is non-text only |
| **4.1.3 Status Messages** | Sync state, allocation results and error counts announce via `aria-live="polite"` |

**Non-negotiables beyond the standard:**

- Colour never carries meaning alone anywhere in the product (M-15), including the calendar and every chart.
- Focus is visible on every interactive element, and the ring is never removed for aesthetics.
- Every sheet traps focus, is escapable, and gives focus back when it closes. If another control has focus by then, it is left alone. Otherwise focus goes to the control that opened the sheet; if that has gone, to the control that opened the menu or sheet it was in, and so on back to the page. If a sheet is still open underneath and none of those is in it, to that sheet. Failing all of these, to the heading of the section the opener was in ("Costs · 2"), or if that has gone too, of its pane or screen. **If the path has changed since the sheet opened**, the openers on the page are passed over and focus goes straight to the heading, so `＋` → New trip lands on the trip's screen and not back on `＋`; a change in the query alone, such as another month, is not another screen. **Giving focus back does not scroll the page**, so a row half off the bottom stays where it was; the one exception is a keyboard user whose control is wholly out of view, for whom it is scrolled just into view. **If that control is then removed or disabled**, as when a slow refresh takes away the row just voided, focus moves on to the heading by the same order, however long the refresh takes; it stops following once the person has gone to another control, pressed elsewhere, or moved to another screen, and has no time limit, since a late refresh drops focus just as an early one does. Someone who has scrolled since, by wheel or by key, still has focus moved but the page stays where they put it. **Not covered:** focus that has moved on does not come back if the control is enabled again; and a button that disables itself while it saves, with no sheet or dialog closing, still loses focus, so a retry means tabbing back to it. The centred dialog and the photo viewer keep every one of these rules, except as the next point says for the dialog. *(Added 25 Dec 2026, GAP-252; from "If that control is then", 29 Dec 2026, GAP-265.)*
- **Focus never goes back to a control that saves.** Two of the three dialogs open because the server refused a save, so what "opened" them is the button that was refused, and a second Enter, or one held down, would send it again before anyone had read what changed. A dialog therefore gives focus back only to a button that says it opens one and does nothing else (`aria-haspopup="dialog"`: *Close this month*). After any other, focus goes to the sheet still open underneath (*Close trip*), or to the heading (*Book trip*, *Hold instead*). A submit button inside a form is passed over even when a sheet closes. **Not covered:** a sheet opened by a plain button that also saves would give focus back to that button; no such sheet exists today, and one that is added must not be opened that way. *(Added 29 Dec 2026, GAP-265.)*
- A change of screen moves focus to the new screen's heading (M-54).
- Text scales to 200% without loss; the day card is tested at 200%.
- Screen-reader labels use the reserved vocabulary, not the visual shorthand — a leading colour rule is `aria-hidden`, and the row reads "He owes you, 8,000 rupees".

---

## 11. Data visualisation

Charts appear in exactly one place in the Operate shell — a trip's own P&L — and everywhere in Review and Reports.

### 11.1 Form before colour

| Report | Form | Why not something else |
|---|---|---|
| UC-70 this month | **KPI row** of stat tiles + one horizontal bar per vehicle. In Review: small multiples, this month's bar over last month's (M-49); from `lg`, a column per month for 6 or 12 months (M-52) | The reader wants magnitudes and one comparison, not a time series |
| UC-71 trips that made money | Horizontal bar, ranked, direct-labelled | Long names, few items |
| UC-72 fuel efficiency | Line over time, single series | A trend, and it must render `NotAvailable` for lease days rather than a zero |
| UC-73 the year | Column per month + overheads as a separate block beneath | Never stacked into vehicle profit (W-32) |
| UC-74 who owes us | **Table**, not a chart | It is a work list; the reader acts on rows |
| UC-75 where is our cash | Stat tiles + a stacked bar of held vs ours, **plus a breakdown by bank account and by driver advance** | The liability split is the point — and "held" is not one number per partner, it is three: what's in his pocket, what's banked where, what's out with drivers |
| UC-76 lost days | Column per month + **weekday distribution** and **the reason breakdown** as two second-tier charts | "Four days lost" and "four Fridays lost" are different conversations — and "a bus that breaks down often" and "a driver who takes Fridays off" are a third |
| UC-77 goodwill given | Single number + a table by reason | And **never** summed with write-offs (W-28) |
| UC-78 ageing | Horizontal stacked bar of buckets + table | |
| UC-79 utilisation | Stacked bar of earning / idle / off-road per vehicle | |

**⚑ Both the UC-75 and UC-76 rows above were incomplete against their own use case, and this table is where the gap actually was.** UC-75's own text asks for held cash **"in each account"** and **"out with drivers as advances"** — this table named only the stacked bar (held vs. the deposits liability) and dropped both. UC-76's own text asks for **"the reason breakdown, and the weekday distribution"** together — this table named only the second. `DM §15` had the identical omission in its own SQL, which is not a coincidence: this row is very likely where DM's query was scoped from in the first place, so the two documents were incomplete in the same direction rather than disagreeing. Found by the `B4-REPORTS-DESIGN.md` verification pass (§8.1/§8.2, 7 August 2026), and confirmed a second time building Web-P9/B4 Wave 1 directly against this table: the lost-days screen that shipped from it has a column per driver and a real weekday chart, and nowhere to put a reason a manager might want to see. `DM §15` v1.1.2 carries the query side of both corrections; the chart/table implementation is separate work, scheduled as B4 Wave 2 in `Plan.md`.

### 11.2 Palette

Charts use the validated categorical order, unchanged, on the `--color-surface` colours in §5.1:

| Slot | Light | Dark |
|---|---|---|
| 1 | `#2A78D6` | `#3987E5` |
| 2 | `#EB6834` | `#D95926` |
| 3 | `#1BAF7A` | `#199E70` |
| 4 | `#EDA100` | `#C98500` |
| 5 | `#E87BA4` | `#D55181` |
| 6 | `#008300` | `#008300` |
| 7 | `#4A3AA7` | `#9085E9` |
| 8 | `#E34948` | `#E66767` |

Validated against our surfaces: worst adjacent CVD ΔE 9.1 light, worst adjacent normal-vision ΔE 19.6 — both clear. Three light-mode slots sit below 3:1 on the surface (aqua 2.72, yellow 2.09, magenta 2.60), which obligates **visible direct labels or a table view** on any chart using them, not an optional nicety. For scatter/bubble/small-multiple forms the series cap is **three**; past that, fold into "Other" or facet.

Sequential encoding is one hue (blue), light→dark. Diverging is blue↔red with a grey midpoint. Status colours are never reused as series colours.

### 11.3 Mobile chart rules

- **One chart per viewport.** A chart the reader has to scroll while reading is two charts.
- **No hover, so tap = tooltip.** Tap targets are larger than the marks; tapping outside dismisses.
- **Horizontal bars for anything with a name.** Vehicle registrations and customer names do not fit under a vertical column on a 360px screen.
- **Charts scroll inside their own container** with `overflow-x: auto`; the page body never scrolls horizontally.
- **A legend is always present for ≥2 series**; ≤4 series are also direct-labelled.
- **Never a dual axis.** Two measures of different scale are two charts.
- **Every chart has a table view**, one tap away — or already beside or beneath it where there is room (M-48). On the smallest screens the table is often the better default, and it is the accessibility relief for the low-contrast slots.
- **No pie charts.** Part-to-whole is a stacked bar.
- The chart library loads in the Reports route chunk only. Sparklines in stat tiles are ~30 lines of hand-written SVG and pull in nothing.

### 11.4 Degradation is a visual rule, not just a data rule

W-56 says reports degrade to "not available", never to zero. On screen that means the `NotAvailable` component *in place of the mark*, with the reason in the caption — a bar of height zero and a bar for missing data must never look the same.

**"Not available" and "failed to load" are two different facts and render as two different components (M-28).** `NotAvailable` means the report ran and this figure genuinely has no value — no closing odometer, no predecessor period. A report whose read *failed* — the request never came back — is `QueryState`'s error state (§6.4/§9.5), not `NotAvailable`: the chart does not render at all, rather than rendering with every bar reading "not available," which would claim the report ran and came back empty. A report that was read, and then could not be read again, keeps its figures under the row that says when they were read (M-28).

---

## 12. React implementation

### 12.1 Stack

| Concern | Choice | Why |
|---|---|---|
| Build | Vite + React 19 + TypeScript | Already fixed by TS §1 |
| Styling | **Tailwind CSS v4**, tokens in `@theme` | Utility-first is the current default and the token layer stays CSS-native, so the same variables serve charts and components |
| Components | **shadcn/ui** (Radix/Base UI primitives), copied in and resized to §4.3 | Copy-in means we own the touch targets; the primitives bring WAI-ARIA behaviour we would otherwise get wrong ([library comparison](https://www.builder.io/blog/react-component-libraries-2026)) |
| Sheets | `vaul` (shadcn `Drawer`) | Bottom sheet with drag, plus we add the visible close per M-23 |
| Routing | **TanStack Router** | Typed params and loader integration with Query; the alternative, React Router 7, is fine and the migration cost is one week |
| Server state | **TanStack Query v5** with persistence + paused mutations | Paused-and-resumed mutations are exactly M-12's queue, and they survive a reload via hydration ([offline mutations](https://tanstack.com/query/latest/docs/framework/react/guides/mutations)) |
| Auth | **`@asgardeo/auth-react`** ^5.6.2 | OIDC + PKCE + refresh, per TS §1. Settled 31 July 2026 against Neon Auth — `implementation-guidelines.md` §1.2 |
| Forms | react-hook-form + zod, schemas shared with the Worker | One definition of a valid payload |
| i18n | i18next + react-i18next | English + one local language (W-22) |
| Charts | Recharts, lazy, Reports chunk only | Sparklines hand-written |
| PWA | `vite-plugin-pwa` (Workbox) | §12.5 |
| Testing | Vitest + Testing Library + Playwright (mobile viewport project) | §12.6 |

**The client never talks to the database.** TS §1 names a driver and an ORM; both are Worker-side only. Every read and write goes through the Worker API, which is where `business_id` scoping and the W-49 capability checks live (TS §2). A frontend dependency on a database driver would put the multi-tenancy boundary in the browser, which is the one place it cannot be enforced.

**Auth and the offline queue meet in one place, and it needs handling.** A mutation queued while offline (M-12) may replay hours later against an access token that expired in the meantime — a manager confirms four days on a Sunday with no signal and the app reconnects on Monday morning. So the queue's replay fetches a **fresh token per attempt** rather than capturing one when the mutation was created, and a 401 on replay pauses the queue and re-authenticates instead of discarding the write. Discarding is the failure that matters: those four days exist nowhere else, and losing them silently is worse than any error message.

The token getter is injected rather than imported, so the API layer never depends on the auth SDK directly. That is what makes §1.2's reversal cheap on this side too.

### 12.2 Structure

```
web/src/
  app/            shell, routing, providers, role → shell selection
  design/         tokens.css, theme.ts, primitives (Button, Field, Sheet…)
  components/     DayCard, AmountPad, AllocationPreview, TwoBalances, …
  features/
    daily/        F-4.x — screens, hooks, schemas
    leases/       F-2.x
    trips/        F-5.x
    costs/        F-3.x
    people/       F-6.x
    cash/         F-7.x
    period/       F-9.x
    reports/      F-9.2 (lazy chunk)
  lib/            money.ts, dates.ts, api.ts, offline.ts, capabilities.ts
  i18n/           en.json, si.json
```

`features/` mirrors the flow groups and the Worker's `domain/` modules (TS §3), so a flow is one folder on each side.

### 12.3 Tokens as code

This is the **complete** set, not an excerpt. §5 is its documentation; this is its definition, and the names are identical in both (§5.1).

Dark mode has to be reachable two ways — the OS setting and the in-app toggle (M-20) — and CSS has no include. So the hex values live once as **palette constants** and the two mode blocks only remap semantic tokens onto them. That is what stops the toggle and the media query drifting apart, which is the failure mode where switching to dark manually does nothing.

```css
/* design/tokens.css — Tactile Ops Phase 1 palette (22 Aug 2026, §5D) */
@import "tailwindcss";

/* 1 — palette constants. The only place a hex appears. */
:root {
  --l-page:#EDEFF3; --l-surface:#FFFFFF; --l-ink1:#151A22; --l-ink2:#5B6472;
  --l-ink3:#646D7C; --l-faint:#8A93A3;  --l-strong:#DEDFE0;
  --l-brand:#0F2E63; --l-brandink:#0F2E63; --l-wash:#E2E6EC; --l-payable:#EB6834;
  --l-hair:rgba(21,26,34,.10); --l-surface-sunken:#DDE1E8;

  --d-page:#0B0E14; --d-surface:#12151C; --d-ink1:#F6F7FA; --d-ink2:#C2C3C7;
  --d-ink3:#94969B; --d-faint:#84868B;  --d-strong:#292C32;
  --d-brand:#1E3A6E; --d-brandink:#9CBAF7; --d-wash:#141C2C; --d-payable:#D95926;
  --d-hair:rgba(255,255,255,.10); --d-surface-sunken:#2A2C33;
}

/* Tactile Ops Phase 3: self-hosted, variable weight 400-700, latin
   subset only (25,284 bytes) — app-wide via --font-sans below, not
   scoped to a handful of elements. */
@font-face {
  font-family: Sora;
  font-style: normal;
  font-weight: 400 700;
  font-display: swap;
  src: url("/fonts/sora-variable-latin.woff2") format("woff2");
  unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;
}

/* 2 — the theme. Light is the :root default, so no [data-theme="light"] block
   is needed: the dark selectors simply never match. */
@theme {
  --color-page:            var(--l-page);
  --color-surface:         var(--l-surface);
  --color-ink-primary:     var(--l-ink1);
  --color-ink-secondary:   var(--l-ink2);
  --color-ink-muted:       var(--l-ink3);
  --color-ink-faint:       var(--l-faint);
  --color-line-hairline:   var(--l-hair);
  --color-line-strong:     var(--l-strong);
  --color-surface-sunken:  var(--l-surface-sunken);
  --color-brand:           var(--l-brand);
  --color-brand-ink:       var(--l-brandink);
  --color-brand-wash:      var(--l-wash);
  --color-focus-ring:      var(--l-brandink);
  --color-direction-payable: var(--l-payable);

  /* status — fixed, never themed except where the dark step differs */
  --color-good:     #0CA30C;  --color-good-ink:     #006300;
  --color-warning:  #FAB219;  --color-warning-ink:  #7A4A00;
  --color-serious:  #EC835A;  --color-serious-ink:  #8A3B12;
  --color-critical: #D03B3B;  --color-critical-ink: #B3231F;

  --spacing-tap: 44px;
  --radius-sm: 8px;  --radius-md: 18px;  --radius-lg: 20px;

  /* Tactile Ops Phase 3: introduces --font-sans (did not exist before this
     phase), overriding Tailwind's own default and — via --default-font-family
     in Tailwind's preflight.css — the whole app's body font in one line. */
  --font-sans: "Sora", ui-sans-serif, system-ui, sans-serif;

  /* Tactile Ops Phase 2 */
  --shadow-card: 0 10px 26px -14px rgb(21 26 34 / 28%);
  --shadow-sheet: 0 -8px 24px -10px rgb(21 26 34 / 25%);
  --shadow-btn-primary: 0 8px 16px -6px rgb(15 46 99 / 45%);
  /* dark mode overrides: --shadow-card 0 10px 26px -14px rgb(0 0 0 / 55%);
     --shadow-sheet 0 -8px 24px -10px rgb(0 0 0 / 50%);
     --shadow-btn-primary 0 4px 10px -4px rgb(30 58 110 / 35%) —
     a light-based/full-opacity shadow reads as a smudge or a halo on a near-black ground */

  --text-hero: 2.25rem;      --text-hero--line-height: 2.5rem;
  --text-title-lg: 1.375rem; --text-title-lg--line-height: 1.75rem;
  --text-title: 1.125rem;    --text-title--line-height: 1.5rem;
  --text-body: 1rem;         --text-body--line-height: 1.5rem;
  --text-body-sm: .875rem;   --text-body-sm--line-height: 1.25rem;
  --text-label: .8125rem;    --text-label--line-height: 1rem;
  --text-caption: .75rem;    --text-caption--line-height: 1rem;

  --ease-micro: 120ms cubic-bezier(0,0,.2,1);
  --ease-enter: 200ms cubic-bezier(0,0,.2,1);
  --ease-exit:  160ms cubic-bezier(.4,0,1,1);
}

/* 3 — dark. Two selectors, identical bodies: the media query covers the OS
   setting, the attribute covers the in-app toggle, and the :not() guard lets a
   manual light choice beat OS dark. For the screen only: paper has no dark
   theme (GAP-260). */
@media screen and (prefers-color-scheme: dark) { :root:where(:not([data-theme="light"])) {
  --color-page:var(--d-page); --color-surface:var(--d-surface);
  --color-ink-primary:var(--d-ink1); --color-ink-secondary:var(--d-ink2);
  --color-ink-muted:var(--d-ink3); --color-ink-faint:var(--d-faint);
  --color-line-hairline:var(--d-hair); --color-line-strong:var(--d-strong);
  --color-surface-sunken:var(--d-surface-sunken);
  --color-brand:var(--d-brand); --color-brand-ink:var(--d-brandink);
  --color-brand-wash:var(--d-wash); --color-focus-ring:var(--d-brandink);
  --color-direction-payable:var(--d-payable);
  --color-good:#3FBF57; --color-good-ink:#3FBF57;
  --color-warning-ink:#FAB219; --color-serious-ink:#EC835A;
  --color-critical:#F0736F; --color-critical-ink:#F0736F;
} }
@media screen { :root[data-theme="dark"] {
  --color-page:var(--d-page); --color-surface:var(--d-surface);
  --color-ink-primary:var(--d-ink1); --color-ink-secondary:var(--d-ink2);
  --color-ink-muted:var(--d-ink3); --color-ink-faint:var(--d-faint);
  --color-line-hairline:var(--d-hair); --color-line-strong:var(--d-strong);
  --color-surface-sunken:var(--d-surface-sunken);
  --color-brand:var(--d-brand); --color-brand-ink:var(--d-brandink);
  --color-brand-wash:var(--d-wash); --color-focus-ring:var(--d-brandink);
  --color-direction-payable:var(--d-payable);
  --color-good:#3FBF57; --color-good-ink:#3FBF57;
  --color-warning-ink:#FAB219; --color-serious-ink:#EC835A;
  --color-critical:#F0736F; --color-critical-ink:#F0736F;
} }

:lang(si) { font-family:"Noto Sans Sinhala",system-ui,sans-serif; line-height:1.72; }
:lang(ta) { font-family:"Noto Sans Tamil",system-ui,sans-serif;   line-height:1.72; }
```

Two notes a reader will otherwise trip on. The two dark blocks are byte-identical by design — extract them into a PostCSS mixin or a build step if you prefer, but **never let one be edited without the other**; a lint rule comparing them is cheaper than the bug. And there is deliberately no `[data-theme="light"]` block: light values are the `:root` defaults, and the `:not([data-theme="light"])` guard is what lets a manual light choice beat OS dark.

### 12.4 Capability gating (M-22)

```ts
// lib/capabilities.ts — mirrors W-49 exactly, one entry per row of the matrix
export const can = (role: Role, cap: Capability): boolean => MATRIX[role][cap];
```

```tsx
<Can cap="writeOff">           {/* absent for a manager   */}
  <Button variant="danger">Write off…</Button>
</Can>

<Button disabled={hasOpenTrip} reason="Trip #21 is still open">
  Close July permanently
</Button>                       {/* present, disabled, reason shown */}
```

The client copy of the matrix is **convenience only**. Every capability is re-checked in the Worker, and the driver boundary is enforced by `driver_id` scoping in the data layer (TS §2), never by the client.

### 12.5 PWA scope

Installable, offline-capable, and deliberately modest about it:

- Precache the shell and the design layer. Runtime-cache API reads with `stale-while-revalidate`; money reads get a short TTL and always revalidate.
- **A new version takes over the service worker at once, and the page is told, not reloaded (M-55).** `registerType: "autoUpdate"` stays, and a change of the worker in control is the signal. The app looks for one hourly, on coming back to the tab, on coming back online, and when a save is refused as invalid. Why not `"prompt"`: TS §9.
- Writes go through Query's mutation queue, persisted, replayed on reconnect (M-12).
- **No background sync** — iOS does not have it, so the app never promises delivery while closed.
- Storage is treated as evictable. The app warns while the queue is non-empty, and the queue is never the only copy of a money record.
- iOS install has no prompt; a one-time "Add to Home Screen" hint on iOS Safari, dismissible forever.
- **The manifest itself lives in `brand-guidelines.md` §5.2**, with the icon set, because `theme_color`, `background_color` and the icons are identity decisions rather than layout ones. Two rules from here bind it: `background_color` is `--color-page` and never the brand colour — Android generates its splash from it, and a blue splash into a light-grey app is a visible flash on every cold start — and `orientation` is left unset per M-26.

### 12.6 The tests that encode the rules

| Test | Rule |
|---|---|
| **Every create form saves with level-1 fields only** — iterate the form registry, fill level 1, assert a successful write | U-2 / M-6. The flows document asks for this explicitly (FL §7) |
| Every interactive element ≥ 44 × 44 in a mobile-viewport Playwright pass | §4.3, SC 2.5.8 |
| No horizontal body scroll at 320px on every route | SC 1.4.10 |
| Focused field never intersects the primary action row | SC 2.4.11 |
| axe-core clean on every route, light and dark | §10 |
| `Number` never applied to a money value — lint rule on the money codec's types | §8.1 |
| Every report renders `NotAvailable`, not `0`, against the empty and partial fixtures | W-56 / M-13 |
| Reserved-vocabulary lint over `i18n/en.json` — the banned-word list from §9.6 | U-6 / M-25 |
| The §7.1–7.3 golden fixtures render their exact figures on screen | The regression suite already exists; the UI should assert against it too |
| A file calling `useQuery(` also references `useQueryState`/`QueryState`, or carries a reasoned `-- allow:` exemption — `scripts/check-forbidden.mjs`, in the `PostToolUse` hook | M-28. GAP-101 shipped inside a session that gate-passed twice, because a screen with no error branch passes every test that only mocks success — the lint rule is the mechanism that keeps the next screen from doing the same |

---

## 13. Performance budget

Measured on a mid-range Android over 4G — a Moto G-class device, not a flagship.

| Metric | Budget |
|---|---|
| LCP (home, warm cache) | < 1.5s |
| LCP (home, cold) | < 2.5s |
| INP | < 200ms |
| CLS | < 0.05 — the day card must not shift after load |
| Initial JS (gzip) | ≤ 180KB |
| Reports chunk | ≤ 120KB, lazy |
| Fonts | Self-hosted `en` sans, `swap`, latin subset only — **~9.4KB under House Style's Fraunces (hero/title only), ~25.3KB under Tactile Ops' Sora (app-wide)**; Sinhala subset ≤ 60KB, `swap`, loaded on demand |
| Images | Photos are compressed client-side before upload; thumbnails served from R2, never full-size in lists |
| Day-card tap → visible state change | < 100ms, offline included (optimistic) |

**This row's own history is the reversal record, not silently edited.** The original budget assumed `system-ui` for `en` — free, zero bytes. House Style (M-34) was the first exception: one self-hosted `woff2`, scoped to hero figures and screen titles only, subset to a fixed vocabulary, 9,400 bytes measured. Tactile Ops (M-35) goes further — Sora replaces `system-ui` **app-wide**, not scoped to a handful of elements, because the ask was a real typographic identity, not just a hero accent; `latin`-only, 25,284 bytes measured (§5A.4/§5F), verified by fetching the actual Google Fonts asset rather than assumed. Each step traded a real byte cost for a real design requirement, recorded here rather than treated as a number that just happens to have moved.

**"CI gate" was aspirational language, not a built one — corrected, not left standing.** No script or CI workflow measures any row above; `npm run check` runs `guard`/`lint`/`lint:css`/`format:check`/`typecheck`/`test`, none of which touch bundle size, LCP, INP or CLS (§5A.3, confirmed by reading `scripts/check-forbidden.mjs` and every `package.json` `check` script, not assumed). This budget is a **target for manual verification during QA passes** — the mid-range-Android real-device check this document already asks for elsewhere — until a Lighthouse-CI-class gate exists to enforce it automatically. Recording that a check is manual rather than automatic is not a downgrade of the standard; asserting an automatic gate that doesn't exist is the failure mode this correction closes.

---

## 14. Desktop and the analytical dashboard

Desktop is the same application at `lg` and `xl`. Three changes, no more:

1. **The tab bar becomes a persistent left rail** with the same destinations in the same order (M-45).
2. **List screens become two-pane** — list left, detail right — which is why routes are already `/people/drivers/:id` rather than nested state (M-46; People and Vehicles).
3. **Reports gain their full form**: the mobile card view becomes a real table with sortable columns, more series per chart, small multiples across vehicles, and side-by-side month comparison.

The 14 August 2026 QA pass makes the failure case concrete: a 1280px Home viewport still rendered the bottom tab bar and 1200px-wide mobile rows. That is not an acceptable desktop interpretation of this section. Until the analytical dashboard exists, `lg` still must at minimum render the left rail, constrain single-column content to a readable measure, and use a supporting-pane layout where a screen naturally has primary and secondary work.

| Screen shape | `lg` treatment |
|---|---|
| Home / cockpit | Left rail. Primary pane for alerts and today's work, earlier days included; secondary pane for rent due, deposits and trips, in §3.2's order. If content is sparse, constrain the stack rather than stretching rows: it keeps the primary pane's width and place (M-47). |
| List + detail | Two panes, list left and selected/detail route right. The URL remains the source of truth; resizing back to mobile shows the active pane only. A route that prints, or whose Back does not lead to the list, keeps the full width (M-46). For a vehicle that is its calendar and the three start flows (rental, daily lease, trip): each goes back to the vehicle. A chosen vehicle carries its edge marker on the right, because its left edge already says the arrangement; in the pane the arrangement sits under the registration, which would otherwise be cut short of its number at 336px. An archived or disposed vehicle stays in its place in the list and says so on its row, with the word and badge its own screen uses; at every width both badges then sit under the registration, wrapping if they must *(GAP-258)*. |
| Forms and sheets | Forms stay one column with a readable max width. Quick Add opens the same action list in a 420px centred sheet, per §3.1; every other sheet is centred at the form measure (M-45). |
| Reports | Tables and charts may sit side by side, but every figure remains present on mobile in the narrower form. Widths, sorting and starting orders: M-48. Download and print: M-51. |
| Review (the analytical dashboard) | M-49. From a 54rem content box, so all of `lg`: totals and comparison open, vehicles two across. From 68rem, so all of `xl`: vehicles three across. The vehicle list follows the same columns. *This month* then carries the owner's dashboard beneath (M-52). |

The owner's dashboard (M-52) is the only part of the product designed desktop-first. **Amended 26 Dec 2026: by the owner's decision of 26 Dec 2026 the dashboard may be desktop-only, on condition that every figure on it is a figure from a report the phone can open.** Until then this section said the dashboard was additive, with everything on it on the phone in a narrower form, because "a number that appears only on desktop is a number the owner-manager cannot check while standing next to the vehicle it concerns". That reason is kept by the condition: the arrangement is desktop-only; the figures come from the phone's reports. Four kinds are sums of a report's own rows that no report prints (the total owed, the total overdue, the total at each age, and lost days over all drivers), and they await the owner's confirmation (M-52). It covers the dashboard alone; everywhere else a figure on desktop is on the phone too.

Print stylesheets matter more than usual here: the driver's slip (UC-57), the customer statement (UC-19) and the export (UC-99) all end up on paper or in a PDF, and all three are evidence in an argument three months later. Since 26 Dec 2026 every report prints too (M-51). A printed report stands on its own: whose it is, what it is, which dates its figures are for and when they were read and when it was printed, every row, every figure as the screen has it, dark on white whatever the device's theme, and no meaning left to colour. The dark theme's rules are for `screen` only (§12.3), so everything printed, the driver's slip included, takes every light value with no list of them to keep.

---

## 15. Phasing

Aligned with UC §9.1. The design work that must exist before a flow can be built:

| Phase | UI deliverables |
|---|---|
| **First** | Tokens and the design layer · `AppShell` + the Operate tab bar · `DayCard`, `AmountPad`, `MoneyField`, `AllocationPreview`, `TwoBalances` · home stack · F-2, F-3, F-4, F-5, F-6, F-7 screens · vehicle calendar · period close · `PhotoCapture` · offline queue · Review shell · phase-1 reports · **M-31 visual refresh across auth, Home, all phase-1 routes and the §14 desktop baseline** |
| **Second** | Write-off and post-closure flows · ageing and utilisation reports · **Mine shell** · export · side-by-side condition comparison · Sinhala localisation pass |
| **Third** | Depreciation and disposal screens · offline capture of photos |
| **Last** | Message log and failure strips — WhatsApp dispatch is sequenced last (UC §9.1) |

**Build order within phase one is not arbitrary.** The tokens and the five load-bearing components come first, because every screen after them is assembly. The day card is the first *screen*, because it is the one that proves U-1 is achievable — and if it is not, that is worth knowing in week two rather than month four.

---

## 16. What is still open

**The second language is closed: Sinhala**, chosen by the owner on 31 July 2026. `Noto Sans Sinhala` is the subset that ships and `:lang(si)` is the rule that matters. The `:lang(ta)` row in §5.2 and §12.3 stays — it costs two lines, it documents that the line-height rule is about South-Asian glyph extents rather than about Sinhala specifically, and removing it would have to be undone the first time a Tamil-speaking customer appears.

**Brand identity is now closed too — M-34 (21 Aug 2026).** This section used to read: *"the brand blue is the validated chart palette, so the two are one system — a different colour must be re-validated against the surfaces, the palette is not a matter of taste, it is a script that passes or fails."* That is exactly what happened: the owner-manager found the shipped system generic, a new accent was chosen, and it was run through `dataviz`'s `validate_palette.js` against every surface and against `--color-direction-payable` before it shipped — §5.1 carries the numbers. The one open sub-question that decision surfaced: dark mode cannot clear the strict swatch-alone distinguishability bar against `--d-payable` within the rust hue family, at any lightness dark mode's surfaces require. §5.1 records the accepted trade-off; a future reviewer who wants a cleaner separation there should read that note before proposing a third hex.

One remaining item is blocking nothing and is mine to have proposed rather than yours to have chosen:

| | |
|---|---|
| **The `＋` quick-add set** (M-4) | I chose fuel, expense, payment received, payment made, new trip. Worth a week of real use before fixing it |

---

## 17. What changed in v1.1

An independent review walked v1.0 against the companion documents and the stated mobile constraints. Twenty-six findings; **twenty-three were adopted**, two were adopted with a different fix, and one was rejected on a point of fact. Recorded here on the same principle FL §14 uses — a review is only absorbed if what was *not* taken is written down with the reason.

### Adopted as recommended

| Finding | Fix |
|---|---|
| Ambiguous `§` references — three documents have a §6 about different things | §0 now fixes a citation prefix (`UC` / `FL` / `DM` / `TS`); every cross-document reference carries one |
| `--serious` defined but absent from the code block | Present, with its dark step and its ink pair |
| The dark-mode toggle block was **empty** | §12.3 restructured: hex values live once as palette constants, two mode blocks remap onto them |
| No error-state visual spec | `FieldError` in §6.3, including the reserved 20px message slot and the scroll target that keeps a focused error clear of the sticky action |
| `#EB6834` used as a raw hex, breaking the document's own token rule | `--color-direction-payable`, matched to chart slot 2 in both modes |
| Owner-manager shell unspecified | §3.1 — Operate, with Review under **More → My share**. No sixth tab, no mode switch |
| `AmountPad` keyboard suppression unspecified | §6.2 — non-focusable `div role="textbox"`, and `keyboard-inset-height` explicitly does not apply |
| Photo pipeline had a target but no bounds | §6.3 — JPEG 0.75, 200KB hard cap with re-encode ladder, Web Worker with a 3s timeout, record saves before photos finish |
| Android edge-gesture conflict | M-23 — no horizontal swipe originates within 24dp of either edge |
| Bulk-confirm scroll strategy | §7.2 — list scrolls, summary and action sticky, `⋯` opens a sheet rather than expanding inline |
| Multi-vehicle home stack | §3.2 — 1 elevated, 2–3 stacked, 4+ collapses to a summary row |
| No touch-feedback spec | §5.3 — `:active` per element class, and haptics Android-only on money writes |
| `en-LK` locale reliability | §8.1 — `['en-LK','en']` fallback chain, formatter hoisted, and a test asserting `1,234,567.89` rather than the South Asian grouping |
| Offline banner undefined | `OfflineBanner` in §6.4 — 32px, below the app bar, inside the height calculation |
| Tamil line-height | §5.2 and §12.3 now carry `:lang(ta)`; §16's claim that Tamil changes "nothing structural" was wrong and is corrected |
| Sparkline, first-load, truncation, `Provisional` cost, quick-add at other sizes, manifest location, void rendering in `Timeline`, client-never-touches-the-DB | All added at the sections named |

### Adopted, but fixed differently

**Token naming.** The review found §5.1 and §12.3 using two different names for the same values — correct, and it matters. Its recommended fix was to rename the code block to match the spec table (`--bg-page`, `--ink-primary`). **That would have broken the build.** Tailwind v4's `@theme` is namespaced: only `--color-*` generates colour utilities, so `--ink-primary` would have produced no `text-ink-primary` class and failed silently — the worst possible failure for a token system. Unified the other way instead, onto `--color-ink-primary`, which keeps both the semantics and the namespace. §5.1 now states why the prefix is not negotiable.

**Landscape orientation.** The review proposed locking phase-1 flows to portrait via the manifest. Rejected as written on two grounds: **WCAG 2.1 SC 1.3.4** forbids restricting content to a single orientation unless it is essential, and `orientation` in the manifest is ignored outside standalone mode and on iOS — so the lock would fail the audit *and* not work. M-26 makes landscape supported instead, with the chrome giving back 24px.

### Rejected

**Restating UC §6.6–§6.8 inside this document.** The review's preferred fix for the reference ambiguity was to summarise those cross-cutting rules here. Declined: it creates a second copy of a rule that must stay in sync with the first, and every document in this repository is built on single-sourcing with traceability instead. Prefixed references solve the same problem without the duplicate. Recorded because it is a reasonable position and the next reviewer may raise it again.

### One correction the review got right about a measured value

§5.1 published `--color-ink-faint` at **3.5 : 1 in both modes**. Re-measured: `#898781` on the dark surface `#141413` is **5.13 : 1**. The dark figure had been assumed rather than measured, in a table whose entire value is that the numbers are measured. Corrected, and the lesson is the obvious one — a table of measurements is only trustworthy if every cell was actually measured, including the ones that look like they should match.

---

## 18. Change control

Same rule as the companion documents. **This document travels with them.** A change to a flow that alters what a screen must do is a change here; a change here that alters what a flow means is not allowed — the flow changes first.

The traceability that keeps that honest:

| Section here | Governed by |
|---|---|
| §3 navigation | FL §7 screen-to-flow map, U-1, U-4 |
| §6 components | U-2, U-3, UC §6.5, UC §6.8, W-2, W-48 |
| §7 flow specs | F-0 … F-12 |
| §8 money | W-54, INV-20, `tech-stack.md` §6 |
| §9.6 vocabulary | FL §1.5, U-6 |
| §11 reports | UC-70…UC-79, W-56 |
| §12.4 capabilities | W-49, FL §2.3 |

---

## Sources

Research consulted July 2026. Platform behaviour moves; re-check the PWA and viewport entries before relying on them.

- WCAG 2.2 SC 2.5.8 Target Size — [wcag.com](https://www.wcag.com/developers/2-5-8-target-size-minimum-level-aa/), [Appt](https://appt.org/en/guidelines/wcag/success-criterion-2-5-8)
- Thumb zones and one-handed use — [Parachute Design](https://parachutedesign.ca/blog/thumb-zone-ux/), [Upslide](https://upslidedesignstudio.com/blogs/one-handed-mobile-ux-design-best-practices-for-better-mobile-apps)
- Fintech mobile UX patterns — [ProCreator](https://procreator.design/blog/best-fintech-ux-practices-for-mobile-apps/), [Eleken](https://www.eleken.co/blog-posts/fintech-ux-best-practices)
- Money and numeric input — [CSS-Tricks on `inputmode`](https://css-tricks.com/finger-friendly-numerical-inputs-with-inputmode/), [UX Patterns currency input](https://uxpatterns.dev/patterns/forms/currency-input)
- Form design — [Design Studio](https://www.designstudiouiux.com/blog/form-ux-design-best-practices/), [Static Forms](https://www.staticforms.dev/blog/form-ux-best-practices)
- Responsive tables and card views — [Setproduct](https://www.setproduct.com/blog/data-table-ui-design), [Smashing Magazine](https://www.smashingmagazine.com/2022/12/accessible-front-end-patterns-responsive-tables-part1/)
- Viewport, `dvh` and the virtual keyboard — [OpenReplay](https://blog.openreplay.com/fix-100vh-mobile-viewport/), [Bram.us](https://www.bram.us/2021/09/13/prevent-items-from-being-hidden-underneath-the-virtual-keyboard-by-means-of-the-virtualkeyboard-api/)
- iOS PWA limits and camera — [MagicBell](https://www.magicbell.com/blog/pwa-ios-limitations-safari-support-complete-guide), [STRICH on iOS PWA camera](https://kb.strich.io/article/29-camera-access-issues-in-ios-pwa)
- Offline mutations — [TanStack Query mutations](https://tanstack.com/query/latest/docs/framework/react/guides/mutations)
- React component libraries — [Builder.io](https://www.builder.io/blog/react-component-libraries-2026), [Untitled UI](https://www.untitledui.com/blog/react-component-libraries)
- Date pickers — [OpenReplay](https://blog.openreplay.com/custom-date-picker/), [Adrian Roselli](https://adrianroselli.com/2019/07/maybe-you-dont-need-a-date-picker.html)
- Gesture accessibility — [LogRocket](https://blog.logrocket.com/ux-design/accessible-swipe-contextual-action-triggers/), [NN/g](https://www.nngroup.com/articles/contextual-swipe/)
- Colour-blind safe palettes — [Tableau](https://www.tableau.com/blog/examining-data-viz-rules-dont-use-red-green-together), [Venngage](https://venngage.com/blog/color-blind-friendly-palette/)
- Multilingual typography — [Material language support](https://m2.material.io/design/typography/language-support.html), [Noto Sans Sinhala](https://fonts.google.com/noto/specimen/Noto+Sans+Sinhala)
- Sri Lanka device and network context — [ikman buying guide](https://blog.ikman.lk/en/mobile-phone-buying-guide-sri-lanka/), [Lanka Websites 2026](https://lankawebsites.com/blog/mobile-gadgets/best-phone-in-sri-lanka-under-50000-2026)
- 2026 platform design refresh references for M-31 — [Apple HIG design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles), [Apple HIG colour](https://developer.apple.com/design/human-interface-guidelines/color), [Apple HIG layout](https://developer.apple.com/design/human-interface-guidelines/layout), [Material 3 theming and roles](https://developer.android.com/codelabs/m3-design-theming), [Material 3 adaptive layout](https://developer.android.com/develop/adaptive-apps/guides/get-started-with-adaptive-apps), [WCAG 2.2 new criteria](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)

Palette figures in §5.1 and §11.2 are measured, not estimated: contrast ratios computed against the surfaces in §5.1, and the categorical order run through the data-viz validator against those same surfaces.
