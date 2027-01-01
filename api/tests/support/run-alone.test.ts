import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { inGroups, RUN_ALONE } from "./run-alone.js";

/**
 * What a file cannot do while another file is using the same database. A
 * tripwire, not a proof: it knows the usual ways of writing these, and a test
 * that counts a whole table, say, has to be noticed by whoever writes it.
 */
const NEEDS_THE_DATABASE_TO_ITSELF = [
  // The nightly job by any route. The name alone, so that an alias or a
  // function passed on as a value is found at its import.
  /\b(generateDayCards|rollDueBillingPeriods|releaseAllExpiredHolds)\b/,
  /\bgenerateManagementFeeObligationsForAllOpenPeriods\b/,
  /src\/scheduled\.js["']/,
  /\.scheduled\(/,
  // A change to the schema, in any case and however the text reaches SQL.
  /\b(alter|create|drop|truncate|lock)\s+(or\s+replace\s+)?(unique\s+)?(table|trigger|function|index|constraint|type|view)\b/i,
  /\btruncate\s+[a-z_]+\s*(["'`;]|cascade)/i,
  // The last platform admin.
  /LAST_PLATFORM_ADMIN_REQUIRED|\/api\/admin\/admins/,
];
const needsItToItself = (text: string) => {
  // A line that is only a comment may say any of it.
  const code = text
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
  return NEEDS_THE_DATABASE_TO_ITSELF.some((pattern) => pattern.test(code));
};

/** Matches above, and is safe all the same. */
const SAFE_ANYWAY = new Map([
  ["rent-never-billed-early.test.ts", "the job's list is cut down to the file's own rentals"],
]);

/** Every file under a directory, at any depth, as Vitest's own pattern finds them. */
const under = (dir: string) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".ts"));
const touchingIn = (dir: string, names: string[]) =>
  names.filter((name) => needsItToItself(readFileSync(resolve(dir, name), "utf8")));

const TESTS = resolve(import.meta.dirname, "../integration");
const files = under(TESTS);
const listed = RUN_ALONE.map(({ file }) => file);

describe("the files that run alone (GAP-363)", () => {
  it("are each a real file, named once", () => {
    expect(new Set(listed).size).toBe(listed.length);
    // A renamed file would otherwise join the parallel ones in silence.
    expect(listed.filter((file) => !files.includes(file))).toEqual([]);
  });

  it("include every file seen to touch the whole database", () => {
    const touching = touchingIn(TESTS, files).filter((file) => !SAFE_ANYWAY.has(file));
    expect(touching.sort()).toEqual([...listed].sort());
  });

  it("are not hidden behind a shared helper", () => {
    const helpers = under(import.meta.dirname).filter((name) => !name.startsWith("run-alone"));
    expect(touchingIn(import.meta.dirname, helpers)).toEqual([]);
  });

  it.each([
    ["the job through the Worker", "await app.scheduled(event, env, ctx);"],
    ["the job under another name", 'import { generateDayCards as night } from "../x.js";'],
    ["the job passed as a value", "await twice(rollDueBillingPeriods);"],
    ["the schema in small letters", "await db.execute(sql`alter table lease add x int`);"],
    ["the schema as plain text", 'client.query("ALTER TABLE lease ADD x int")'],
    ["an emptied table", "sql`TRUNCATE lease`"],
    ["a revoked admin", "post(`/api/admin/admins/${id}/revoke`, token)"],
  ])("are recognised by %s", (_, code) => {
    expect(needsItToItself(code)).toBe(true);
    expect(needsItToItself(`  // ${code}`)).toBe(false);
  });

  it("come first and one by one, past the ninth too", () => {
    const alone = Array.from({ length: 15 }, (_, i) => `file-${String(i)}`);
    const groups = inGroups("all", alone);
    const numbers = groups.map((g) => g.sequence.groupOrder);
    expect(new Set(numbers).size).toBe(16);
    // As Vitest 3 does it: no comparison given, so as text.
    const order = [...numbers].sort();
    const ran = order.map((n) => groups.find((g) => g.sequence.groupOrder === n)?.include[0]);
    expect(ran).toEqual([...alone, "all"]);
    expect(groups.at(-1)?.exclude).toEqual(alone);
  });
});
