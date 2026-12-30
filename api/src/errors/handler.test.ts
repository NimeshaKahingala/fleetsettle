import { Hono } from "hono";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Env } from "../types.js";
import { errorHandler } from "./handler.js";

/**
 * GAP-239 second review: `22003`, `22P05` and `22021` are the caller's fault
 * only when the caller sent something that could cause them. On a write
 * they are input (a 400 in words); on a read nothing was sent, so the same
 * code is a server-computed value overflowing — a real bug, which must stay
 * a 500 and be logged at `error` with its stack, never dressed as a typo.
 */
function appThrowing(code: string, more: Record<string, string> = {}) {
  const pgError = Object.assign(new Error("pg"), { ...more, code });
  const fail = () => {
    throw new Error("Failed query", { cause: pgError });
  };
  return new Hono<Env>().onError(errorHandler).get("/x", fail).post("/x", fail).patch("/x", fail);
}

describe("input-shaped Postgres errors map to 400 only where input was sent", () => {
  const logged: string[] = [];
  afterEach(() => {
    logged.length = 0;
    vi.restoreAllMocks();
  });

  test.each(["22003", "22P05", "22021"])(
    "%s — POST/PATCH is a 400; GET is a 500 logged with its stack",
    async (code) => {
      vi.spyOn(console, "log").mockImplementation((line: string) => {
        logged.push(line);
      });
      const app = appThrowing(code);

      for (const method of ["POST", "PATCH"]) {
        const res = await app.request("/x", { method });
        expect(res.status, method).toBe(400);
        expect(await res.json()).toMatchObject({ code: "VALIDATION_ERROR" });
      }

      const read = await app.request("/x", { method: "GET" });
      expect(read.status).toBe(500);
      expect(await read.json()).toMatchObject({ code: "INTERNAL_ERROR" });
      const last = JSON.parse(logged.at(-1) ?? "{}") as { level?: string; stack?: string };
      expect(last.level).toBe("error");
      expect(last.stack).toBeTypeOf("string");
    },
  );
});

/** GAP-264: migration 0044's guard has no per-endpoint catch, so this mapping is the only thing between it and an unexplained 500. */
describe("the archived-vehicle guard maps to a 409 that says what to do", () => {
  afterEach(() => vi.restoreAllMocks());

  test.each([
    ["FS002", "VEHICLE_ARCHIVED", /no new rental, daily lease or trip.*unarchive it first/],
    ["FS003", "DATED_AFTER_VEHICLE_ARCHIVED", /after the day it was archived/],
  ])("%s is %s", async (sqlstate, code, words) => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const res = await appThrowing(sqlstate).request("/x", { method: "POST" });
    expect(res.status).toBe(409);
    const body: { code: string; error: string } = await res.json();
    expect(body.code).toBe(code);
    expect(body.error).toMatch(words);
  });
});

/** GAP-278: an extension or a closing date can meet migration 0047's guard, and confirming a hold the calendar's own rule. Neither has a catch of its own. */
describe("a day another booking has is a 409 in words, never a 500", () => {
  afterEach(() => vi.restoreAllMocks());

  test.each([
    [{ code: "FS004" }, "LEASE_OVERLAPS", /Another rental.*nothing was recorded/],
    [
      { code: "23505", constraint: "one_arrangement_per_vehicle_day" },
      "VEHICLE_DOUBLE_BOOKED",
      /already allocated/,
    ],
  ])("%o is %s", async (pgError: Record<string, string>, code, words) => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const res = await appThrowing(pgError["code"] ?? "", pgError).request("/x", { method: "POST" });
    expect(res.status).toBe(409);
    const body: { code: string; error: string } = await res.json();
    expect(body.code).toBe(code);
    expect(body.error).toMatch(words);
  });

  test("another unique rule's violation is still a 500", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const other = { code: "23505", constraint: "something_else" };
    const res = await appThrowing(other.code, other).request("/x", { method: "POST" });
    expect(res.status).toBe(500);
  });
});

/** GAP-278: two saves waiting for each other (DM §13.3). Postgres rolls one back whole. */
describe("a save given up for another one", () => {
  afterEach(() => vi.restoreAllMocks());

  test.each(["40P01", "40001"])("%s asks for another try; a read is still a 500", async (code) => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const res = await appThrowing(code).request("/x", { method: "POST" });
    expect(res.status).toBe(409);
    const body: { code: string; error: string } = await res.json();
    expect(body.code).toBe("TRY_AGAIN");
    expect(body.error).toMatch(/nothing was recorded — try again/);
    expect((await appThrowing(code).request("/x")).status).toBe(500);
  });
});
