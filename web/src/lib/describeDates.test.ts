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
  { dates: ["2026-12-01", "2026-12-03", "2026-12-05"], says: "1 Dec, 3 Dec, 5 Dec" },
  // Any longer could make a recorded card taller than the one it replaced (M-50).
  {
    dates: ["2026-12-01", "2026-12-03", "2026-12-05", "2026-12-07"],
    says: "1 Dec to 7 Dec, not every day",
  },
])("$says", ({ dates, says }) => {
  expect(describeDates(dates)).toBe(says);
});
