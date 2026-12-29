import { OpenAPIHono } from "@hono/zod-openapi";
import { describe, expect, it, vi } from "vitest";
import { errorHandler } from "../errors/handler.js";
import { zodValidationHook } from "../errors/openapi-hook.js";
import type { Env } from "../types.js";
import { confirmDaysBulkRoute } from "./day-record.js";

const PATH = "/11111111-1111-4111-8111-111111111111/confirm-week";
const json = { "Content-Type": "application/json" };

/** The real route, validation and error mapping, with the handler standing in. */
function route() {
  const seen = vi.fn();
  const app = new OpenAPIHono<Env>({ defaultHook: zodValidationHook });
  app.onError(errorHandler);
  app.openapi(confirmDaysBulkRoute, (c) => {
    seen(c.req.valid("json"));
    return c.json({ confirmed: [], totalReceivedMinor: "0" }, 200);
  });
  return { app, seen };
}

describe("POST /day-record/{id}/confirm-week — the request (GAP-262)", () => {
  it("passes on the days named", async () => {
    const { app, seen } = route();
    const body = JSON.stringify({ dates: ["2026-12-23", "2026-12-24"] });
    const res = await app.request(PATH, { method: "POST", headers: json, body });
    expect(res.status).toBe(200);
    expect(seen).toHaveBeenCalledWith({ dates: ["2026-12-23", "2026-12-24"] });
  });

  // The first two are a client from before the days were named.
  it.each([
    { what: "an empty object", init: { headers: json, body: "{}" } },
    { what: "no body at all", init: {} },
    { what: "an empty list", init: { headers: json, body: JSON.stringify({ dates: [] }) } },
    {
      what: "a date that does not exist",
      init: { headers: json, body: JSON.stringify({ dates: ["2026-02-30"] }) },
    },
  ])("400 before the handler — $what", async ({ init }) => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { app, seen } = route();
    const res = await app.request(PATH, { method: "POST", ...init });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION_ERROR" });
    expect(seen).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
