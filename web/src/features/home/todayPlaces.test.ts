import type { ActiveDailyLeaseRow } from "@fleetsettle/shared/schemas";
import { expect, test } from "vitest";
import type { HeldCard } from "./earlierDays.js";
import { todayPlaces, type TodayPlace } from "./todayPlaces.js";

/** M-50: no card held past midnight may be left out, wherever it ends up. */

const lease = (id: string): ActiveDailyLeaseRow => ({
  id,
  vehicleId: `v-${id}`,
  vehicleRegistration: `CAB-${id}`,
  vehicleType: "Bus",
  driverId: `d-${id}`,
  driverName: `Driver ${id}`,
  dailyLeaseAmountMinor: "500000",
});
const held = (leaseId: string, businessDate: string): HeldCard => ({
  key: `${leaseId}-${businessDate}`,
  days: [
    {
      id: `${leaseId}-${businessDate}`,
      dailyLeaseId: leaseId,
      vehicleId: `v-${leaseId}`,
      vehicleRegistration: `CAB-${leaseId}`,
      driverId: `d-${leaseId}`,
      driverName: `Driver ${leaseId}`,
      businessDate,
      expectedMinor: "500000",
    },
  ],
  status: "sending",
  bulk: null,
  from: "day",
  record: null,
  problem: null,
  inDoubt: false,
  after: [],
  height: 264,
  ofToday: true,
});
const names = (places: TodayPlace[]) =>
  places.map((place) => (place.lease === null ? place.held.key : place.lease.id));

test("a held card keeps its bus's place, and that bus's new day goes last", () => {
  const { places, after } = todayPlaces([lease("A"), lease("B")], [held("A", "2026-12-25")], false);
  expect(names(places)).toEqual(["A-2026-12-25", "B"]);
  expect(names(after)).toEqual(["A"]);
  expect(after[0]).toMatchObject({ height: 264 });
});

test("two held days of one bus, and one of a bus no longer running, are all shown", () => {
  const { places, after } = todayPlaces(
    [lease("A")],
    [held("A", "2026-12-24"), held("A", "2026-12-25"), held("C", "2026-12-25")],
    false,
  );
  expect(names(places)).toEqual(["A-2026-12-24"]);
  expect(names(after)).toEqual(["A-2026-12-25", "C-2026-12-25", "A"]);
});

test("today's cards drawn as one row: the held card is shown on its own", () => {
  const { places, after } = todayPlaces([lease("A")], [held("A", "2026-12-25")], true);
  expect(names(places)).toEqual([]);
  expect(names(after)).toEqual(["A-2026-12-25"]);
});
