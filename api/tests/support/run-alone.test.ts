import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { RUN_ALONE } from "./run-alone.js";

/** What a file cannot do while another file is using the same database. */
const NEEDS_THE_DATABASE_TO_ITSELF = [
  /\b(generateDayCards|rollDueBillingPeriods|releaseAllExpiredHolds)\(/,
  /\bgenerateManagementFeeObligationsForAllOpenPeriods\(/,
  /src\/scheduled\.js"/,
  /`\s*(ALTER|CREATE|DROP|TRUNCATE|LOCK) /,
  /LAST_PLATFORM_ADMIN_REQUIRED/,
];

/** Matches above, and is safe all the same. */
const SAFE_ANYWAY = new Map([
  ["rent-never-billed-early.test.ts", "the job's list is cut down to the file's own rentals"],
]);

const TESTS = resolve(import.meta.dirname, "../integration");
const files = readdirSync(TESTS).filter((name) => name.endsWith(".test.ts"));
const listed = RUN_ALONE.map(({ file }) => file);

describe("the files that run alone (GAP-363)", () => {
  it("are each a real file, named once", () => {
    expect(new Set(listed).size).toBe(listed.length);
    // A renamed file would otherwise join the parallel ones in silence.
    expect(listed.filter((file) => !files.includes(file))).toEqual([]);
  });

  it("include every file that touches the whole database", () => {
    const touching = files.filter((file) => {
      const text = readFileSync(resolve(TESTS, file), "utf8");
      return NEEDS_THE_DATABASE_TO_ITSELF.some((pattern) => pattern.test(text));
    });
    expect(touching.filter((file) => !SAFE_ANYWAY.has(file)).sort()).toEqual([...listed].sort());
  });

  it("are not hidden behind a shared helper", () => {
    const helpers = readdirSync(import.meta.dirname).filter(
      (name) => !name.startsWith("run-alone"),
    );
    const touching = helpers.filter((file) => {
      const text = readFileSync(resolve(import.meta.dirname, file), "utf8");
      return NEEDS_THE_DATABASE_TO_ITSELF.some((pattern) => pattern.test(text));
    });
    expect(touching).toEqual([]);
  });
});
