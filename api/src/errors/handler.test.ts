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
function appThrowing(code: string) {
  const pgError = Object.assign(new Error("pg"), { code });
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
