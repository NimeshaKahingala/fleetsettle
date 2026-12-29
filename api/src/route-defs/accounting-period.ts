import { createRoute } from "@hono/zod-openapi";
import {
  closeAccountingPeriodRequestSchema,
  closeAccountingPeriodResponseSchema,
  closeChecklistResponseSchema,
  listAccountingPeriodsResponseSchema,
} from "@fleetsettle/shared/schemas";

/** A3: this business's whole period history, newest first — so a screen can show which months are closed. */
export const listAccountingPeriodsRoute = createRoute({
  method: "get",
  path: "/",
  responses: {
    200: {
      content: { "application/json": { schema: listAccountingPeriodsResponseSchema } },
      description: "Every accounting period this business has had, newest first",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot view accounting periods" },
  },
});

/** F-9.1 step 1/UC-98: the pre-close checklist, reviewable before committing to close. */
export const getCloseChecklistRoute = createRoute({
  method: "get",
  path: "/checklist",
  responses: {
    200: {
      content: { "application/json": { schema: closeChecklistResponseSchema } },
      description: "The currently open period, and what it lists before closing",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot close a period" },
    404: { description: "No open accounting period for this business" },
  },
});

/**
 * F-9.1/UC-98: close the currently open period and open its successor in the
 * same transaction (DM §3.1). One-way — there is no reopen (W-35). GAP-275:
 * the body names the period being closed (`periodId`); the close refuses if
 * that is no longer the open period, so a double-tap or a retry after a lost
 * reply never closes the successor month instead.
 */
export const closeAccountingPeriodRoute = createRoute({
  method: "post",
  path: "/close",
  request: {
    body: { content: { "application/json": { schema: closeAccountingPeriodRequestSchema } } },
  },
  responses: {
    200: {
      content: { "application/json": { schema: closeAccountingPeriodResponseSchema } },
      description: "The closed period, its successor, and the checklist as it stood at close",
    },
    400: { description: "The request did not name the period to close (VALIDATION_ERROR)" },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot close a period" },
    // No open period at all, or a concurrent second close won the race and
    // closePeriodRow's conditional UPDATE matched nothing (GAP-8).
    404: { description: "No open accounting period for this business" },
    // GAP-275: the named period is not the open one — already closed on a
    // retry or a double-tap after the first close opened the successor.
    409: { description: "The named period is no longer open (PERIOD_NOT_OPEN, GAP-275)" },
  },
});
