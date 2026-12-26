import { expect, test } from "vitest";
import { describeDates } from "./describeDates.js";

test.each([
  { dates: ["2026-12-22"], says: "22 Dec" },
  { dates: ["2026-12-22", "2026-12-23"], says: "22 Dec–23 Dec" },
  // A range across the 21st would claim a day nobody recorded.
  { dates: ["2026-12-20", "2026-12-22"], says: "20 Dec, 22 Dec" },
  {
    dates: ["2027-01-01", "2026-12-30", "2026-12-31", "2026-12-27"],
    says: "27 Dec, 30 Dec–1 Jan",
  },
])("$says", ({ dates, says }) => {
  expect(describeDates(dates)).toBe(says);
});
