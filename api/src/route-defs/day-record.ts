import { createRoute } from "@hono/zod-openapi";
import {
  confirmDayRequestSchema,
  confirmDaysBulkRequestSchema,
  confirmDaysBulkResponseSchema,
  dayRecordResponseSchema,
  unconfirmedDayRecordsResponseSchema,
} from "@fleetsettle/shared/schemas";
import { z } from "zod";

const dayRecordParams = z.object({
  dailyLeaseId: z.string().uuid(),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

const confirmDaysBulkParams = z.object({ dailyLeaseId: z.string().uuid() });

/** Home item 4 (UI §3.2): days scheduled but never confirmed, strictly before today, oldest first. */
export const listUnconfirmedDayRecordsRoute = createRoute({
  method: "get",
  path: "/",
  responses: {
    200: {
      content: { "application/json": { schema: unconfirmedDayRecordsResponseSchema } },
      description: "Unconfirmed days before today, oldest first",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot read day records" },
  },
});

/**
 * F-4.2/F-4.3/F-4.6, one transaction: `day_record`, its `obligation`, and —
 * when anything was received — a `payment` and its `payment_allocation`
 * (domain/confirmDay.ts). Idempotent on `(daily_lease_id, business_date)`: a
 * day already confirmed returns 200 unchanged rather than 201, the "second
 * tap changes nothing" half of the Done bar.
 */
export const confirmDayRoute = createRoute({
  method: "post",
  path: "/confirm",
  request: {
    body: { content: { "application/json": { schema: confirmDayRequestSchema } } },
  },
  responses: {
    201: {
      content: { "application/json": { schema: dayRecordResponseSchema } },
      description: "The day, confirmed",
    },
    200: {
      content: { "application/json": { schema: dayRecordResponseSchema } },
      description: "Already confirmed — idempotent no-op, unchanged",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot confirm a day" },
    404: { description: "No such daily lease in this business" },
    // INV-10: the trigger is the truth — no application pre-check (CLAUDE.md → Writes).
    409: {
      description:
        "That accounting period is closed; this day was voided or skipped, or its driver changed (DAY_RECORD_VOIDED, GAP-118); the vehicle is on a trip or a rental that day, its card paused for the trip included (DAY_HELD_BY_BOOKING, GAP-277); the vehicle's day is already recorded for the driver before (DAY_ALREADY_RECORDED, F-4.7); the day has not come yet (DAY_NOT_YET_ELIGIBLE); or it falls after its vehicle was archived (DATED_AFTER_VEHICLE_ARCHIVED). Nothing was recorded",
    },
  },
});

/**
 * F-4.6/UC-38/GAP-2, one transaction: "the stack shows every open day,
 * oldest first … Confirm all". Each day the request names (GAP-262) that is
 * still waiting is confirmed at its own current expected amount — days
 * already individually adjusted are untouched (they are no longer `open`),
 * and a `did_not_run` day is never reachable from here (W-4).
 *
 * `required: true` matters: without it a request with no body skips
 * validation and reaches the handler naming nothing.
 */
export const confirmDaysBulkRoute = createRoute({
  method: "post",
  path: "/{dailyLeaseId}/confirm-week",
  request: {
    params: confirmDaysBulkParams,
    body: {
      required: true,
      content: { "application/json": { schema: confirmDaysBulkRequestSchema } },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: confirmDaysBulkResponseSchema } },
      description:
        "The named days that were still waiting, now confirmed. A day another request confirmed at the same moment can be among them, as that request recorded it",
    },
    400: {
      description: "No days named, or a named day that has no card — nothing was recorded",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot confirm a day" },
    404: { description: "No such daily lease in this business" },
    409: {
      description:
        "No accounting period is open to take a named day (PERIOD_CLOSED), a named day has not ended yet (DAY_NOT_YET_ELIGIBLE), one was voided while this ran (DAY_RECORD_VOIDED), or a trip has one of the days (DAY_HELD_BY_BOOKING) — nothing was recorded",
    },
  },
});

/** F-4.1: whether today (or any given business date) is already confirmed — a 404 means "not yet", not "gone". */
export const getDayRecordRoute = createRoute({
  method: "get",
  path: "/{dailyLeaseId}/{businessDate}",
  request: { params: dayRecordParams },
  responses: {
    200: {
      content: { "application/json": { schema: dayRecordResponseSchema } },
      description: "The day record",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot read day records" },
    404: { description: "No such daily lease in this business, or this date is not yet confirmed" },
  },
});
