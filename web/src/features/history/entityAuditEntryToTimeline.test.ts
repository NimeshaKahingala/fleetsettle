import type { AuditLogEntry, BusinessMemberResponse } from "@fleetsettle/shared/schemas";
import { expect, test } from "vitest";
import { entityAuditEntryToTimeline } from "./entityAuditEntryToTimeline.js";

const owner = "11111111-1111-4111-8111-111111111111";
const members: BusinessMemberResponse[] = [
  { id: "m1", userId: owner, displayName: "Nimal", role: "owner" },
];

function entry(partial: Partial<AuditLogEntry>): AuditLogEntry {
  return {
    id: "1",
    action: "update",
    changedBy: owner,
    // Postgres's own text form, bare `+00` offset — 09:30 UTC is 15:00 in Colombo.
    changedAt: "2026-12-23 09:30:00.123456+00",
    before: null,
    after: null,
    ...partial,
  };
}

function descriptions(...args: Parameters<typeof entityAuditEntryToTimeline>): string[] {
  return entityAuditEntryToTimeline(...args).map((e) => e.description);
}

test("a name change reads in the form's words, with who and when in the business timezone", () => {
  const [row] = entityAuditEntryToTimeline(
    "driver",
    entry({ before: { name: "Kamal Slva" }, after: { name: "Kamal Silva" } }),
    members,
  );
  expect(row).toMatchObject({
    who: "Nimal",
    description: "Name changed from “Kamal Slva” to “Kamal Silva”",
  });
  expect(row?.whenLabel).toContain("15:00");
  expect(row?.whenLabel).toContain("23 Dec 2026");
});

test("money goes through the money formatter — never a raw minor-unit figure or column name", () => {
  // `to_jsonb` writes a bigint column as a JSON number.
  expect(
    descriptions(
      "driver",
      entry({
        before: { driver_day_fee_minor: 150000, driver_trip_fee_minor: null },
        after: { driver_day_fee_minor: 200000, driver_trip_fee_minor: 250000 },
      }),
      members,
    ),
  ).toEqual([
    "Driver day fee changed from Rs 1,500 to Rs 2,000",
    "Driver trip fee set to Rs 2,500",
  ]);
});

test("a removed value says what it was; a date reads as a date", () => {
  expect(
    descriptions(
      "driver",
      entry({
        before: { mobile: "0771234567", licence_expiry: "2026-12-31" },
        after: { mobile: null, licence_expiry: "2028-01-31" },
      }),
      members,
    ),
  ).toEqual([
    "Mobile removed (was “0771234567”)",
    "Licence expiry changed from 31 Dec 2026 to 31 Jan 2028",
  ]);
});

test("customer and vehicle fields use their own form labels", () => {
  expect(
    descriptions(
      "customer",
      entry({ before: { nic: "901234567V" }, after: { nic: "901234568V" } }),
      members,
    ),
  ).toEqual(["NIC changed from “901234567V” to “901234568V”"]);
  expect(
    descriptions(
      "vehicle",
      entry({
        before: { registration: "NB-1234", vehicle_type: "Car" },
        after: { registration: "NB-1243", vehicle_type: "Van" },
      }),
      members,
    ),
  ).toEqual([
    "Registration changed from “NB-1234” to “NB-1243”",
    "Vehicle type changed from Car to Van",
  ]);
});

test("create, archive with its reason, unarchive, unlink and dispose read as plain sentences", () => {
  expect(descriptions("customer", entry({ action: "insert" }), members)).toEqual([
    "Customer added",
  ]);
  expect(
    descriptions(
      "driver",
      entry({ action: "void", after: { voided_at: "x", voided_reason: "Left us" } }),
      members,
    ),
  ).toEqual(["Archived — “Left us”"]);
  expect(
    descriptions(
      "driver",
      entry({ before: { voided_at: "x" }, after: { voided_at: null } }),
      members,
    ),
  ).toEqual(["Unarchived"]);
  expect(
    descriptions(
      "driver",
      entry({ before: { linked_user_id: owner }, after: { linked_user_id: null } }),
      members,
    ),
  ).toEqual(["Account unlinked"]);
  expect(
    descriptions(
      "vehicle",
      entry({ before: { lifecycle: "active" }, after: { lifecycle: "disposed" } }),
      members,
    ),
  ).toEqual(["Disposed of"]);
});

test("a change to nothing this client shows never leaks a column name", () => {
  const rows = descriptions(
    "customer",
    entry({
      before: { language: "en", opted_in_at: null },
      after: { language: "si", opted_in_at: "t" },
    }),
    members,
  );
  expect(rows).toEqual(["Other details updated"]);
});

test("who: a missing actor is the system, an unknown one a former member, a nameless one a member", () => {
  const who = (changedBy: string | null, list = members) =>
    entityAuditEntryToTimeline("driver", entry({ action: "insert", changedBy }), list)[0]?.who;
  expect(who(null)).toBe("The system");
  expect(who("22222222-2222-4222-8222-222222222222")).toBe("A former member");
  expect(who(owner, [{ ...members[0]!, displayName: null }])).toBe("A member");
});
