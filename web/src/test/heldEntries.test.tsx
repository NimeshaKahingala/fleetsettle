import { asBusinessDate, type Minor } from "@fleetsettle/shared";
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { VoidExpenseSheet } from "../features/costs/VoidExpenseSheet.js";
import { ReleaseDepositSheet } from "../features/home/ReleaseDepositSheet.js";
import { CustomerContributionSheet } from "../features/incidents/CustomerContributionSheet.js";
import { InsuranceClaimSheet } from "../features/incidents/InsuranceClaimSheet.js";
import { OffRoadSheet } from "../features/incidents/OffRoadSheet.js";
import { RecoveryReceivedSheet } from "../features/incidents/RecoveryReceivedSheet.js";
import { ReportIncidentSheet } from "../features/incidents/ReportIncidentSheet.js";
import { SettleInsuranceClaimSheet } from "../features/incidents/SettleInsuranceClaimSheet.js";
import { VoidIncidentRecoverySheet } from "../features/incidents/VoidIncidentRecoverySheet.js";
import { AdjustmentsSheet } from "../features/leases/AdjustmentsSheet.js";
import { AdjustObligationSheet } from "../features/leases/AdjustObligationSheet.js";
import { PostClosureChargeSheet } from "../features/leases/PostClosureChargeSheet.js";
import { ReadOdometerSheet } from "../features/leases/ReadOdometerSheet.js";
import { RenewLeaseSheet } from "../features/leases/RenewLeaseSheet.js";
import { WriteOffObligationSheet } from "../features/leases/WriteOffObligationSheet.js";
import { AdvanceSettlementsSheet } from "../features/people/AdvanceSettlementsSheet.js";
import { AdvanceSheet } from "../features/people/AdvanceSheet.js";
import { DepositMovementSheet } from "../features/people/DepositMovementSheet.js";
import { DepositSheet } from "../features/people/DepositSheet.js";
import { EditCustomerSheet } from "../features/people/EditCustomerSheet.js";
import { EditDriverSheet } from "../features/people/EditDriverSheet.js";
import { OffsetSheet } from "../features/people/OffsetSheet.js";
import { SettleAdvanceSheet } from "../features/people/SettleAdvanceSheet.js";
import { VoidAdvanceSheet } from "../features/people/VoidAdvanceSheet.js";
import { VoidDepositMovementSheet } from "../features/people/VoidDepositMovementSheet.js";
import { VoidObligationSheet } from "../features/people/VoidObligationSheet.js";
import { VoidOffsetSheet } from "../features/people/VoidOffsetSheet.js";
import { VoidWriteOffSheet } from "../features/people/VoidWriteOffSheet.js";
import { WriteOffBalanceSheet } from "../features/people/WriteOffBalanceSheet.js";
import { WriteOffRecoveriesSheet } from "../features/people/WriteOffRecoveriesSheet.js";
import { WriteOffRecoverySheet } from "../features/people/WriteOffRecoverySheet.js";
import { CorrectPaymentSheet } from "../features/period/CorrectPaymentSheet.js";
import { CancelTripSheet } from "../features/trips/CancelTripSheet.js";
import { CloseTripSheet } from "../features/trips/CloseTripSheet.js";
import { ChangeDailyLeaseDriverSheet } from "../features/vehicles/ChangeDailyLeaseDriverSheet.js";
import { ChangeDailyLeaseRateSheet } from "../features/vehicles/ChangeDailyLeaseRateSheet.js";
import { ChangeVehicleArrangementSheet } from "../features/vehicles/ChangeVehicleArrangementSheet.js";
import { EditVehicleSheet } from "../features/vehicles/EditVehicleSheet.js";
import { EndDailyLeaseSheet } from "../features/vehicles/EndDailyLeaseSheet.js";
import { MarkVehicleUnavailableSheet } from "../features/vehicles/MarkVehicleUnavailableSheet.js";
import { RecordLoanPaymentSheet } from "../features/vehicles/RecordLoanPaymentSheet.js";
import { RecordVehicleLoanSheet } from "../features/vehicles/RecordVehicleLoanSheet.js";
import { RenewVehicleDocumentSheet } from "../features/vehicles/RenewVehicleDocumentSheet.js";
import { SetServiceIntervalSheet } from "../features/vehicles/SetServiceIntervalSheet.js";
import { SettleVehicleLoanSheet } from "../features/vehicles/SettleVehicleLoanSheet.js";
import { SkipDailyLeaseDaySheet } from "../features/vehicles/SkipDailyLeaseDaySheet.js";
import { VoidLeaseDayExceptionSheet } from "../features/vehicles/VoidLeaseDayExceptionSheet.js";
import { VoidLoanPaymentSheet } from "../features/vehicles/VoidLoanPaymentSheet.js";
import { VoidVehicleUnavailabilitySheet } from "../features/vehicles/VoidVehicleUnavailabilitySheet.js";
import { NoAnswerError } from "../lib/api.js";
import { keepClosingSheets, tapAgain } from "./closingSheet.js";
import { expectSavedRetrySettles } from "./lapsedSession.js";
import { enterMoney, openLoan, payment } from "./loanFixtures.js";
import { dailyLeaseRow } from "./dailyLeases.js";
import { renderWithProviders } from "./renderWithProviders.js";
import {
  expectChangedRetryRefused,
  expectKeyEach,
  expectNoDoubtLeft,
  unansweredPost,
  withRequestKey,
} from "./requestKey.js";

/**
 * GAP-280 (M-61): for every sheet, an entry saved with no connection is sent as
 * it stood when Save was tapped, whatever the sheet holds by then, and a second
 * one saved after it is sent too, in its turn.
 *
 * Not here: GAP-274's six sheets (`expectHeldEntryKeptApart`, in their own
 * tests), and what only a whole screen can show (`heldScreens`).
 */

const day = "2026-08-15";
const today = asBusinessDate(day);
const minor = (value: bigint) => value as Minor;
const noop = () => {};

type User = ReturnType<typeof userEvent.setup>;
type Sent = [path: string, body: unknown];

/** `n` is 1 for the first entry and 2 for the second; `target` is null while the sheet is closed, as a screen clears it. */
interface Entry {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  n: number;
  target: <T>(value: T) => T | null;
}
interface Case {
  name: string;
  /** Its request carries one (GAP-279), beside what `sent` lists. */
  repeatKey?: true;
  sheet: (entry: Entry) => ReactElement;
  fill?: (user: User, n: number) => Promise<void>;
  save: string;
  sent: (n: number) => Sent;
  get?: (path: string) => unknown;
  /** What the server answers, for a sheet that shows it. */
  answer?: unknown;
}

const press = async (user: User, name: string | RegExp) =>
  user.click(await screen.findByRole("button", { name }));
const type =
  (label: string | RegExp, text: (n: number) => string) => async (user: User, n: number) => {
    const field = await screen.findByLabelText(label);
    await user.clear(field);
    await user.type(field, text(n));
  };
const why = (n: number) => `why ${n.toString()}`;
const reason = type(/^Reason/, why);
const money = (label: string) => (user: User, n: number) => enterMoney(user, label, n.toString());
const steps =
  (...all: ((user: User, n: number) => Promise<void>)[]) =>
  async (user: User, n: number) => {
    for (const step of all) await step(user, n);
  };
const id = (prefix: string, n: number) => `${prefix}${n.toString()}`;

/** A row whose other fields the sheet under test never reads. */
const row = <T,>(fields: object) => fields as T;

type Props<C extends (props: never) => unknown> = Parameters<C>[0];

const due = (n: number) =>
  row<Props<typeof WriteOffObligationSheet>["due"]>({
    id: id("due", n),
    kind: "rent",
    dueOn: day,
    effectiveDueOn: day,
    amountMinor: "500",
    settledMinor: "0",
    waivedMinor: "0",
    writtenOffMinor: "0",
    status: "pending",
  });
const drivers = [1, 2].map((n) => ({
  id: id("driver", n),
  name: id("Driver ", n),
  mobile: null,
}));

const cases: Case[] = [
  {
    name: "void expense",
    sheet: ({ n, target: _target, ...s }) => (
      <VoidExpenseSheet {...s} expenseId={id("e", n)} invalidateKeys={[]} />
    ),
    fill: reason,
    save: "Void expense",
    sent: (n) => [`/api/expense/e${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "release deposit",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <ReleaseDepositSheet {...s} depositId={id("d", n)} heldMinor={minor(500n)} today={today} />
    ),
    save: "Refund the deposit",
    sent: (n) => [`/api/deposit/d${n.toString()}/release`, { action: "refund", occurredOn: day }],
  },
  {
    name: "settle a closed rental's deposit",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <ReleaseDepositSheet
        {...s}
        depositId="d"
        heldMinor={minor(500n)}
        today={today}
        settleThroughLeaseId={id("l", n)}
      />
    ),
    save: "Refund the deposit",
    sent: (n) => [
      `/api/lease/l${n.toString()}/settle-deposit`,
      { action: "refund", occurredOn: day },
    ],
  },
  {
    name: "customer contribution",
    sheet: ({ n, target: _target, ...s }) => (
      <CustomerContributionSheet
        {...s}
        incidentId={id("i", n)}
        today={today}
        onRecorded={() => s.onOpenChange(false)}
      />
    ),
    fill: steps(money("Agreed amount"), type("Note", why)),
    save: "Save",
    sent: (n) => [
      `/api/incident/i${n.toString()}/customer-contribution`,
      { agreedAmountMinor: n.toString(), agreedOn: day, note: why(n) },
    ],
  },
  {
    name: "insurance claim",
    sheet: ({ n, target: _target, ...s }) => (
      <InsuranceClaimSheet
        {...s}
        incidentId={id("i", n)}
        today={today}
        onSubmitted={() => s.onOpenChange(false)}
      />
    ),
    fill: steps(money("Amount claimed"), money("Excess you bear")),
    save: "Submit claim",
    sent: (n) => [
      `/api/incident/i${n.toString()}/insurance-claim`,
      { claimedAmountMinor: n.toString(), excessBorneMinor: n.toString(), claimedOn: day },
    ],
  },
  {
    name: "off-road days",
    sheet: ({ n, target: _target, ...s }) => (
      <OffRoadSheet
        {...s}
        incidentId={id("i", n)}
        today={today}
        onRecorded={() => s.onOpenChange(false)}
      />
    ),
    save: "Save",
    sent: (n) => [
      `/api/incident/i${n.toString()}/off-road`,
      { offRoadFrom: day, offRoadTo: day, rentTreatment: "continue" },
    ],
  },
  {
    name: "recovery received",
    sheet: ({ n, target: _target, ...s }) => (
      <RecoveryReceivedSheet
        {...s}
        incidentId="i"
        recoveryId={id("r", n)}
        agreedAmountMinor={minor(BigInt(n))}
        receivedAmountMinor={minor(0n)}
        today={today}
        onRecorded={() => s.onOpenChange(false)}
      />
    ),
    save: "Save",
    sent: (n) => [
      `/api/incident/i/recovery/r${n.toString()}/receive`,
      { receivedAmountMinor: n.toString(), receivedOn: day },
    ],
  },
  {
    name: "report incident",
    sheet: ({ n, target: _target, ...s }) => (
      <ReportIncidentSheet
        {...s}
        vehicleId={id("v", n)}
        today={today}
        onCreated={() => s.onOpenChange(false)}
      />
    ),
    fill: type("Description", why),
    save: "Report incident",
    sent: (n) => ["/api/incident", { vehicleId: id("v", n), occurredOn: day, description: why(n) }],
  },
  {
    name: "settle insurance claim",
    sheet: ({ n, target: _target, ...s }) => (
      <SettleInsuranceClaimSheet
        {...s}
        incidentId="i"
        claimId={id("c", n)}
        claimedAmountMinor={minor(BigInt(n))}
        excessBorneMinor={minor(0n)}
        receivedAmountMinor={null}
        today={today}
        onSettled={() => s.onOpenChange(false)}
      />
    ),
    save: "Save",
    sent: (n) => [
      `/api/incident/i/insurance-claim/c${n.toString()}/settle`,
      { receivedAmountMinor: n.toString(), receivedOn: day, status: "settled" },
    ],
  },
  {
    name: "void incident recovery",
    sheet: ({ n, target, ...s }) => (
      <VoidIncidentRecoverySheet
        {...s}
        incidentId="i"
        vehicleId="v"
        recovery={target(row({ id: id("r", n) }))}
      />
    ),
    fill: reason,
    save: "Void contribution",
    sent: (n) => [`/api/incident/i/recovery/r${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "adjust a due",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <AdjustObligationSheet {...s} leaseId="l" due={due(n)} />
    ),
    fill: steps(money("Amount"), reason),
    save: "Save adjustment",
    sent: (n) => [
      "/api/adjustment",
      {
        obligationId: id("due", n),
        adjustmentType: "waiver",
        amountMinor: n.toString(),
        sign: -1,
        reason: why(n),
      },
    ],
  },
  {
    name: "void adjustment",
    sheet: ({ n, target: _target, ...s }) => (
      <AdjustmentsSheet {...s} leaseId="l" obligationId={id("due", n)} />
    ),
    get: (path) => [
      {
        id: path.replace(/.*due/, "a"),
        adjustmentType: "waiver",
        amountMinor: "5",
        sign: -1,
        reason: null,
        occurredOn: day,
        voidedAt: null,
        voidedReason: null,
      },
    ],
    fill: steps((user) => press(user, "Void adjustment"), reason),
    save: "Void adjustment",
    sent: (n) => [`/api/adjustment/a${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "late charge",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <PostClosureChargeSheet
        {...s}
        source={{ type: "lease", id: id("l", n) }}
        customerId="c"
        vehicleId="v"
        today={today}
      />
    ),
    fill: steps(money("Amount"), type("Note", why)),
    save: "Record charge",
    sent: (n) => [
      "/api/post-closure-charge",
      {
        partyType: "customer",
        partyCustomerId: "c",
        vehicleId: "v",
        sourceType: "lease",
        sourceId: id("l", n),
        amountMinor: n.toString(),
        dueOn: day,
        note: why(n),
      },
    ],
  },
  {
    name: "read the odometer",
    sheet: ({ n, target: _target, ...s }) => (
      <ReadOdometerSheet {...s} leaseId={id("l", n)} today={today} />
    ),
    fill: steps(
      type("Reading (km)", (n) => n.toString()),
      (user) => press(user, "In person"),
    ),
    save: "Save reading",
    sent: (n) => [
      "/api/mileage-assessment",
      { leaseId: id("l", n), readingKm: n, readOn: day, source: "in_person" },
    ],
    answer: { excessKm: 0, excessAmountMinor: "0", kmDriven: 0, allowanceKm: 0, waivedMinor: "0" },
  },
  {
    name: "renew",
    sheet: ({ n, target: _target, ...s }) => (
      <RenewLeaseSheet {...s} leaseId={id("l", n)} currentRentMinor={minor(700n)} />
    ),
    save: "Save new terms",
    sent: (n) => [`/api/lease/l${n.toString()}/renew`, { rentAmountMinor: "700" }],
  },
  {
    name: "write off a due",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <WriteOffObligationSheet
        {...s}
        leaseId="l"
        customerId="c"
        vehicleId="v"
        due={due(n)}
        outstandingMinor={minor(BigInt(n))}
        today={today}
      />
    ),
    fill: reason,
    save: "Write off",
    sent: (n) => [
      "/api/write-off",
      {
        obligationId: id("due", n),
        partyType: "customer",
        partyCustomerId: "c",
        vehicleId: "v",
        amountMinor: n.toString(),
        reason: why(n),
        writtenOffOn: day,
      },
    ],
  },
  {
    name: "void advance settlement",
    sheet: ({ n, target: _target, ...s }) => (
      <AdvanceSettlementsSheet {...s} driverId="d" advanceId={id("a", n)} />
    ),
    get: () => [
      {
        id: "s",
        kind: "spent",
        amountMinor: "5",
        occurredOn: day,
        voidedAt: null,
        voidedReason: null,
      },
    ],
    fill: steps((user) => press(user, "Void settlement"), reason),
    save: "Void settlement",
    sent: (n) => [`/api/advance/a${n.toString()}/settlement/s/void`, { reason: why(n) }],
  },
  {
    name: "advance",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <AdvanceSheet {...s} driverId={id("d", n)} today={today} />
    ),
    fill: money("Amount"),
    save: "Record advance",
    sent: (n) => [
      "/api/advance",
      { driverId: id("d", n), amountMinor: n.toString(), issuedOn: day },
    ],
  },
  {
    name: "deposit movement",
    repeatKey: true,
    sheet: ({ n, target, ...s }) => (
      <DepositMovementSheet
        {...s}
        party={{ type: "driver", id: "d" }}
        depositId={target(id("dep", n))}
        obligations={[]}
        today={today}
      />
    ),
    fill: money("Amount"),
    save: "Record movement",
    sent: (n) => [
      `/api/deposit/dep${n.toString()}/movement`,
      { movementType: "topped_up", amountMinor: n.toString(), occurredOn: day },
    ],
  },
  {
    name: "driver deposit",
    sheet: ({ n, target: _target, ...s }) => (
      <DepositSheet {...s} driverId={id("d", n)} today={today} />
    ),
    fill: money("Amount"),
    save: "Record deposit",
    sent: (n) => [
      "/api/deposit",
      { driverId: id("d", n), amountMinor: n.toString(), occurredOn: day },
    ],
  },
  {
    name: "offset",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <OffsetSheet {...s} driverId={id("d", n)} today={today} />
    ),
    fill: steps(money("Amount"), type("Note", why)),
    save: "Record offset",
    sent: (n) => [
      "/api/offset",
      { driverId: id("d", n), amountMinor: n.toString(), occurredOn: day, note: why(n) },
    ],
  },
  {
    name: "settle advance",
    repeatKey: true,
    sheet: ({ n, target, ...s }) => (
      <SettleAdvanceSheet
        {...s}
        driverId="d"
        advance={target(row({ id: id("a", n) }))}
        today={today}
      />
    ),
    fill: money("Amount"),
    save: "Save settlement",
    sent: (n) => [
      `/api/advance/a${n.toString()}/settle`,
      { kind: "spent", amountMinor: n.toString(), occurredOn: day },
    ],
  },
  {
    name: "void advance",
    sheet: ({ n, target, ...s }) => (
      <VoidAdvanceSheet {...s} driverId="d" advance={target(row({ id: id("a", n) }))} />
    ),
    fill: reason,
    save: "Void advance",
    sent: (n) => [`/api/advance/a${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "void deposit movement",
    sheet: ({ n, target, ...s }) => (
      <VoidDepositMovementSheet
        {...s}
        party={{ type: "driver", id: "d" }}
        depositId="dep"
        movement={target(row({ id: id("m", n) }))}
      />
    ),
    fill: reason,
    save: "Void movement",
    sent: (n) => [`/api/deposit/dep/movement/m${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "void charge",
    sheet: ({ n, target, ...s }) => (
      <VoidObligationSheet {...s} customerId="c" obligationId={target(id("o", n))} />
    ),
    fill: reason,
    save: "Void charge",
    sent: (n) => [`/api/obligation/o${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "void offset",
    sheet: ({ n, target, ...s }) => (
      <VoidOffsetSheet {...s} driverId="d" offset={target(row({ id: id("o", n) }))} />
    ),
    fill: reason,
    save: "Void offset",
    sent: (n) => [`/api/offset/o${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "void write-off",
    sheet: ({ n, target: _target, ...s }) => (
      <VoidWriteOffSheet {...s} writeOffId={id("w", n)} party={{ type: "customer", id: "c" }} />
    ),
    fill: reason,
    save: "Void write-off",
    sent: (n) => [`/api/write-off/w${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "write off a balance",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <WriteOffBalanceSheet {...s} party={{ type: "driver", id: id("d", n) }} today={today} />
    ),
    fill: steps(money("Amount"), reason),
    save: "Write off",
    sent: (n) => [
      "/api/write-off",
      {
        partyType: "driver",
        partyDriverId: id("d", n),
        amountMinor: n.toString(),
        reason: why(n),
        writtenOffOn: day,
      },
    ],
  },
  {
    name: "void write-off recovery",
    sheet: ({ n, target: _target, ...s }) => (
      <WriteOffRecoveriesSheet
        {...s}
        writeOffId={id("w", n)}
        party={{ type: "customer", id: "c" }}
      />
    ),
    get: () => [{ id: "r", amountMinor: "5", occurredOn: day, voidedAt: null, voidedReason: null }],
    fill: steps((user) => press(user, "Void recovery"), reason),
    save: "Void recovery",
    sent: (n) => [`/api/write-off/w${n.toString()}/recovery/r/void`, { reason: why(n) }],
  },
  {
    name: "write-off recovery",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <WriteOffRecoverySheet
        {...s}
        writeOffId={id("w", n)}
        party={{ type: "customer", id: "c" }}
        today={today}
      />
    ),
    fill: money("Amount"),
    save: "Record recovery",
    sent: (n) => [
      `/api/write-off/w${n.toString()}/recovery`,
      { amountMinor: n.toString(), occurredOn: day },
    ],
  },
  {
    name: "edit driver",
    sheet: ({ n, target: _target, ...s }) => (
      <EditDriverSheet
        {...s}
        driver={row({
          id: id("d", n),
          name: "Old",
          mobile: null,
          driverDayFeeMinor: null,
          driverTripFeeMinor: null,
          licenceExpiry: null,
        })}
        today={today}
      />
    ),
    fill: type("Name", why),
    save: "Save driver details",
    sent: (n) => [`/api/driver/d${n.toString()}`, { name: why(n) }],
  },
  {
    name: "edit customer",
    sheet: ({ n, target: _target, ...s }) => (
      <EditCustomerSheet
        {...s}
        customer={row({
          id: id("c", n),
          name: "Old",
          customerType: "person",
          mobile: "0771234567",
          address: null,
          nic: null,
          registrationNo: null,
          contactPerson: null,
        })}
      />
    ),
    fill: type("Name", why),
    save: "Save customer details",
    sent: (n) => [`/api/customer/c${n.toString()}`, { name: why(n) }],
  },
  {
    name: "correct payment",
    repeatKey: true,
    sheet: ({ n, target, ...s }) => (
      <CorrectPaymentSheet
        {...s}
        payment={target(row({ id: id("p", n), amountMinor: "900" }))}
        today={today}
        onCorrected={noop}
      />
    ),
    get: (path) => (path.startsWith("/api/audit-log") ? { entries: [] } : []),
    fill: steps(money("Difference"), (user) => press(user, "We absorb it"), reason),
    save: "Correct payment",
    sent: (n) => [
      `/api/payment/p${n.toString()}/correct`,
      {
        differenceMinor: n.toString(),
        bearer: "absorbed_loss",
        reason: why(n),
        correctedOn: day,
      },
    ],
  },
  {
    name: "cancel trip",
    sheet: ({ n, target: _target, ...s }) => (
      <CancelTripSheet {...s} tripId={id("t", n)} onCancelled={() => s.onOpenChange(false)} />
    ),
    fill: reason,
    save: "Cancel trip",
    sent: (n) => [`/api/trip/t${n.toString()}/cancel`, { cancelReason: why(n) }],
  },
  {
    name: "close trip",
    sheet: ({ n, target: _target, ...s }) => (
      <CloseTripSheet
        {...s}
        tripId={id("t", n)}
        today={today}
        onClosed={() => s.onOpenChange(false)}
      />
    ),
    fill: steps(
      (user) => user.click(screen.getByRole("checkbox")),
      type("Closing odometer (km)", (n) => n.toString()),
      (user) => press(user, "In person"),
    ),
    save: "Close trip",
    sent: (n) => [
      `/api/trip/t${n.toString()}/close`,
      { closingDate: day, closingOdometerKm: n, closingOdometerSource: "in_person" },
    ],
  },
  {
    name: "change daily lease driver",
    sheet: ({ n, target: _target, ...s }) => (
      <ChangeDailyLeaseDriverSheet
        {...s}
        vehicleId="v"
        dailyLeases={[dailyLeaseRow(id("dl", n), "2026-06-01", null)]}
        today={today}
      />
    ),
    get: () => drivers,
    fill: async (user, n) => {
      await press(user, "Choose driver");
      await press(user, id("Driver ", n));
    },
    save: "Change driver",
    sent: (n) => [
      `/api/daily-lease/dl${n.toString()}/change-driver`,
      { driverId: id("driver", n), effectiveFrom: day },
    ],
  },
  {
    name: "change the daily lease amount",
    sheet: ({ n, target: _target, ...s }) => (
      <ChangeDailyLeaseRateSheet
        {...s}
        vehicleId="v"
        dailyLeases={[dailyLeaseRow(id("dl", n), "2026-06-01", null)]}
        today={today}
      />
    ),
    fill: money("New daily lease amount"),
    save: "Change the daily lease amount",
    sent: (n) => [
      `/api/daily-lease/dl${n.toString()}/rate`,
      { dailyLeaseAmountMinor: n.toString(), effectiveFrom: day },
    ],
  },
  {
    name: "change arrangement",
    sheet: ({ n, target: _target, ...s }) => (
      <ChangeVehicleArrangementSheet
        {...s}
        vehicleId={id("v", n)}
        currentArrangement="A"
        today={today}
      />
    ),
    save: "Change arrangement",
    sent: (n) => [
      `/api/vehicle/v${n.toString()}/arrangement`,
      { arrangement: "B", effectiveFrom: day },
    ],
  },
  {
    name: "edit vehicle",
    sheet: ({ n, target: _target, ...s }) => (
      <EditVehicleSheet
        {...s}
        vehicle={row({ id: id("v", n), registration: "OLD", vehicleType: "car" })}
      />
    ),
    fill: type("Registration", why),
    save: "Save vehicle details",
    sent: (n) => [`/api/vehicle/v${n.toString()}`, { registration: why(n) }],
  },
  {
    name: "end daily lease",
    sheet: ({ n, target: _target, ...s }) => (
      <EndDailyLeaseSheet
        {...s}
        vehicleId="v"
        dailyLeases={[dailyLeaseRow(id("dl", n), "2026-06-01", null)]}
        today={today}
      />
    ),
    save: "End daily lease",
    sent: (n) => [`/api/daily-lease/dl${n.toString()}/end`, { effectiveTo: day }],
  },
  {
    name: "mark unavailable",
    sheet: ({ n, target: _target, ...s }) => (
      <MarkVehicleUnavailableSheet {...s} vehicleId={id("v", n)} today={today} />
    ),
    fill: type("Note (optional)", why),
    save: "Mark unavailable",
    sent: (n) => [
      `/api/vehicle/v${n.toString()}/unavailability`,
      { reason: "service", unavailableFrom: day, note: why(n) },
    ],
  },
  {
    name: "loan payment",
    repeatKey: true,
    sheet: ({ n, target, ...s }) => (
      <RecordLoanPaymentSheet
        {...s}
        vehicleId="v"
        loan={target({ ...openLoan, id: id("loan", n) })}
        today={today}
        onSettleInstead={noop}
      />
    ),
    fill: money("Amount paid"),
    save: "Record the payment",
    sent: (n) => [
      `/api/vehicle-loan/loan${n.toString()}/payment`,
      { amountMinor: n.toString(), paidOn: day },
    ],
  },
  {
    name: "vehicle loan",
    repeatKey: true,
    sheet: ({ n, target: _target, ...s }) => (
      <RecordVehicleLoanSheet {...s} vehicleId={id("v", n)} today={today} />
    ),
    fill: steps(
      type("Lender", why),
      money("Amount borrowed"),
      money("Total repayable"),
      type(/^Term/, (n) => n.toString()),
    ),
    save: "Record the loan",
    sent: (n) => [
      "/api/vehicle-loan",
      {
        vehicleId: id("v", n),
        lender: why(n),
        principalMinor: n.toString(),
        totalRepayableMinor: n.toString(),
        termMonths: n,
        startedOn: day,
      },
    ],
  },
  {
    name: "renew paperwork",
    sheet: ({ n, target: _target, ...s }) => (
      <RenewVehicleDocumentSheet {...s} vehicleId={id("v", n)} today={today} />
    ),
    save: "Save paperwork",
    sent: (n) => [
      `/api/vehicle/v${n.toString()}/document`,
      { docType: "insurance", expiryDate: day },
    ],
  },
  {
    name: "service interval",
    sheet: ({ n, target: _target, ...s }) => (
      <SetServiceIntervalSheet {...s} vehicleId={id("v", n)} currentServiceIntervalKm={null} />
    ),
    fill: type(/^Kilometres between services/, (n) => n.toString()),
    save: "Save service interval",
    sent: (n) => [`/api/vehicle/v${n.toString()}/service-interval`, { serviceIntervalKm: n }],
  },
  {
    name: "settle a loan",
    sheet: ({ n, target, ...s }) => (
      <SettleVehicleLoanSheet
        {...s}
        vehicleId="v"
        loan={target({ ...openLoan, id: id("loan", n), remainingToPayMinor: id("90", n) })}
        today={today}
      />
    ),
    fill: money("Figure the lender quoted"),
    save: "Settle and close",
    sent: (n) => [
      `/api/vehicle-loan/loan${n.toString()}/settle`,
      {
        settlementAmountMinor: n.toString(),
        settledOn: day,
        expectedRemainingMinor: id("90", n),
      },
    ],
  },
  {
    name: "skip a daily lease day",
    sheet: ({ n, target: _target, ...s }) => (
      <SkipDailyLeaseDaySheet
        {...s}
        vehicleId="v"
        dailyLeases={[dailyLeaseRow(id("dl", n), "2026-06-01", null)]}
        today={today}
      />
    ),
    fill: reason,
    save: "Skip daily lease day",
    sent: (n) => [
      `/api/daily-lease/dl${n.toString()}/exception`,
      { exceptionDate: day, reason: why(n) },
    ],
  },
  {
    name: "undo a skipped day",
    sheet: ({ n, target, ...s }) => (
      <VoidLeaseDayExceptionSheet
        {...s}
        vehicleId="v"
        dailyLeaseId="dl"
        exception={target(row({ id: id("x", n) }))}
      />
    ),
    fill: reason,
    save: "Undo skip",
    sent: (n) => [`/api/daily-lease/dl/exception/x${n.toString()}/void`, { reason: why(n) }],
  },
  {
    name: "void loan payment",
    sheet: ({ n, target, ...s }) => (
      <VoidLoanPaymentSheet
        {...s}
        vehicleId="v"
        loan={target(openLoan)}
        payment={target({ ...payment, id: id("p", n) })}
        liabilityOwnerName={undefined}
      />
    ),
    fill: reason,
    save: "Void payment",
    sent: (n) => [
      `/api/vehicle-loan/${openLoan.id}/payment/p${n.toString()}/void`,
      { reason: why(n) },
    ],
  },
  {
    name: "void unavailable period",
    sheet: ({ n, target, ...s }) => (
      <VoidVehicleUnavailabilitySheet {...s} vehicleId="v" unavailabilityId={target(id("u", n))} />
    ),
    fill: reason,
    save: "Void period",
    sent: (n) => [`/api/vehicle/v/unavailability/u${n.toString()}/void`, { reason: why(n) }],
  },
];

/** A screen's own sheet: closed, it is on to the next record, as when another row is tapped. */
function Screen({ sheet }: Pick<Case, "sheet">) {
  const [{ open, n }, setState] = useState({ open: true, n: 1 });
  const onOpenChange = (next: boolean) => setState({ open: next, n: 2 });
  return (
    <>
      <button type="button" onClick={() => onOpenChange(!open)}>
        toggle
      </button>
      {sheet({ open, onOpenChange, n, target: (value) => (open ? value : null) })}
    </>
  );
}

/** `fireEvent`: an open sheet covers the rest of the page to a real pointer. */
async function reopen(): Promise<void> {
  fireEvent.click(screen.getByText("toggle"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByText("toggle"));
  await screen.findByRole("dialog");
}

/** What must reach the server for the `n`th entry. */
const expected = ({ sent, repeatKey }: Case, n: number): Sent => {
  const [path, body] = sent(n);
  return [path, repeatKey === true ? withRequestKey(body) : body];
};

let queryClient: QueryClient;
function renderCase(
  { sheet, get = () => [], answer = { id: "saved" } }: Case,
  send = vi.fn((_path: string, _body: unknown) => Promise.resolve(answer as never)),
) {
  ({ queryClient } = renderWithProviders(<Screen sheet={sheet} />, {
    get: vi.fn((path: string) => Promise.resolve(get(path) as never)),
    post: send,
    put: send,
    patch: send,
  }));
  return send;
}

afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

describe.each(cases)("GAP-280: $name", (it) => {
  test("saved offline, it is sent as it was, not as the sheet is now", async () => {
    const user = userEvent.setup();
    const send = renderCase(it);
    await it.fill?.(user, 1);
    onlineManager.setOnline(false);
    await press(user, it.save);
    await reopen();

    onlineManager.setOnline(true);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send).toHaveBeenCalledWith(...expected(it, 1));
    // Its answer leaves the sheet that is open now alone.
    expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
  });

  test("a second one saved while it waits is sent after it", async () => {
    const user = userEvent.setup();
    const send = renderCase(it);
    await it.fill?.(user, 1);
    // A list the second entry needs has been read before the connection goes.
    if (it.get !== undefined) {
      await reopen();
      await it.fill?.(user, 1);
    }
    onlineManager.setOnline(false);
    await press(user, it.save);
    await reopen();
    expect(
      screen.getByText(
        "Your last entry is waiting for a connection. Keep the app open until it is sent.",
      ),
    ).toBeInTheDocument();
    await it.fill?.(user, 2);
    const save = await screen.findByRole("button", { name: it.save });
    expect(save).toBeEnabled();
    await user.click(save);
    expect(
      screen.getByText(
        "Your last 2 entries are waiting for a connection. Keep the app open until they are sent.",
      ),
    ).toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();

    onlineManager.setOnline(true);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls.at(-1)).toEqual(expected(it, 2));
    if (it.repeatKey === true) expectKeyEach(send.mock.calls);
  });

  test("a second tap while the sheet slides away sends nothing more", async () => {
    const keepThem = keepClosingSheets();
    const user = userEvent.setup();
    const send = renderCase(it);
    await it.fill?.(user, 1);
    const save = await screen.findByRole("button", { name: it.save });
    keepThem();
    await user.click(save);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await tapAgain(save);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test("refused by a lapsed sign-in, then saved by a second tap, it is not told as unrecorded", async () => {
    const user = userEvent.setup();
    const send = renderCase(it);
    await it.fill?.(user, 1);
    await expectSavedRetrySettles(queryClient, send, () => press(user, it.save));
  });
});

/** One of its amounts, or its reason where it has no amount. */
async function changeEntry(user: User): Promise<void> {
  const amount = screen.queryAllByRole("button", { name: "Rs 0.01" }).at(-1);
  if (amount === undefined) {
    await user.type(screen.getByLabelText(/^Reason/), "changed");
    return;
  }
  await user.click(amount);
  await press(user, "9");
  await press(user, "Save");
}

describe.each(cases.filter(({ repeatKey }) => repeatKey === true))("GAP-279: $name", (it) => {
  test("tried again after no answer and saved, leaves no doubt behind", async () => {
    const user = userEvent.setup();
    const unanswered = unansweredPost();
    renderCase(it, unanswered.post);
    await it.fill?.(user, 1);
    await expectNoDoubtLeft(user, it.save, unanswered);
  });

  test("changed after no answer, it is refused as already saved, in words", async () => {
    const user = userEvent.setup();
    const unanswered = unansweredPost();
    renderCase(it, unanswered.post);
    await it.fill?.(user, 1);
    await expectChangedRetryRefused(user, it.save, unanswered, () => changeEntry(user));
  });
});

/**
 * No repeat key, so nothing tells the server that two tries are one: only
 * looking will tell. The last two share a hook with "loan payment", which has one.
 */
const inDoubt = ["driver deposit", "settle a loan", "void loan payment"];

test.each(cases.filter(({ name }) => inDoubt.includes(name)))(
  "GAP-280: $name, tried again after no answer and saved, is still in doubt",
  async (it) => {
    const user = userEvent.setup();
    const send = renderCase(it);
    send.mockRejectedValueOnce(new NoAnswerError(undefined));
    await it.fill?.(user, 1);
    await press(user, it.save);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: it.save })).toBeEnabled());
    await press(user, it.save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(send).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByText("toggle"));
    expect(await screen.findByText(/^About an earlier entry: /)).toBeInTheDocument();
  },
);
