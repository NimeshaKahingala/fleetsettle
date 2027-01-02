import { createRoute } from "@hono/zod-openapi";
import {
  billingPeriodResponseSchema,
  closeLeaseRequestSchema,
  closeLeaseResponseSchema,
  leaseClosureSummaryResponseSchema,
  leaseDepositResponseSchema,
  leaseResponseSchema,
  listLeaseObligationsResponseSchema,
  renewLeaseRequestSchema,
  settleLeaseDepositRequestSchema,
  settleLeaseDepositResponseSchema,
  startLeaseRequestSchema,
  startLeaseResponseSchema,
} from "@fleetsettle/shared/schemas";
import { z } from "zod";

const leaseIdParams = z.object({ id: z.string().uuid() });

/**
 * F-2.1 / UC-10 — starting arrangement A. One transaction: the `lease`
 * itself, the handover odometer reading (INV-19, when a mileage limit is
 * set) and the first `billing_period` it generates, with the rent due that
 * raises (domain/lease.ts). Since GAP-278 it also reserves the rental's days
 * on the calendar (DM §4.1), and is refused if another booking has any of them.
 */
export const startLeaseRoute = createRoute({
  method: "post",
  path: "/",
  request: {
    body: { content: { "application/json": { schema: startLeaseRequestSchema } } },
  },
  responses: {
    201: {
      content: { "application/json": { schema: startLeaseResponseSchema } },
      description: "The lease, plus the deposit taken at handover if one was",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot start a lease" },
    404: { description: "No such vehicle or customer in this business" },
    // GAP-84/F1: the vehicle's own standing arrangement isn't A, or the accounting period is closed.
    409: {
      description:
        "This vehicle is not configured for arrangement A (GAP-84) or is archived (VEHICLE_ARCHIVED), another rental has some of those days (LEASE_OVERLAPS), a trip or a daily lease does (VEHICLE_DOUBLE_BOOKED), or PERIOD_CLOSED",
    },
  },
});

export const getLeaseRoute = createRoute({
  method: "get",
  path: "/{id}",
  request: { params: leaseIdParams },
  responses: {
    200: {
      content: { "application/json": { schema: leaseResponseSchema } },
      description: "The lease",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot read leases" },
    404: { description: "No such lease in this business" },
  },
});

/** F-2.5 / UC-17: same customer, new agreed amount from a date. Old periods keep their old figure. */
export const renewLeaseRoute = createRoute({
  method: "patch",
  path: "/{id}/renew",
  request: {
    params: leaseIdParams,
    body: { content: { "application/json": { schema: renewLeaseRequestSchema } } },
  },
  responses: {
    200: {
      content: { "application/json": { schema: leaseResponseSchema } },
      description: "The lease, with its renewed terms",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot renew a lease" },
    404: { description: "No such lease in this business" },
  },
});

/**
 * F-2.1's invisible step, made callable: the next `billing_period` for this
 * lease, plus the rent due it raises. The function P13's cron calls every
 * night, for a night it missed: a period is added only once the latest one has
 * ended (GAP-350), so this cannot bill a month ahead.
 */
export const generateBillingPeriodRoute = createRoute({
  method: "post",
  path: "/{id}/billing-period",
  request: { params: leaseIdParams },
  responses: {
    201: {
      content: { "application/json": { schema: billingPeriodResponseSchema } },
      description: "The next billing period for this lease, the latest one having ended",
    },
    200: {
      content: { "application/json": { schema: billingPeriodResponseSchema } },
      description:
        "Already generated — the latest billing period still covers today, or has not begun, and " +
        "is returned as it is (same seq, no new due)",
    },
    400: { description: "This lease is not active — no further billing periods generate" },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot generate a billing period" },
    404: { description: "No such lease in this business" },
    409: { description: "That accounting period is closed" },
  },
});

export const listBillingPeriodsRoute = createRoute({
  method: "get",
  path: "/{id}/billing-period",
  request: { params: leaseIdParams },
  responses: {
    200: {
      content: { "application/json": { schema: z.array(billingPeriodResponseSchema) } },
      description: "Every billing period generated for this lease so far, oldest first",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot read billing periods" },
    404: { description: "No such lease in this business" },
  },
});

/** Web-P6b's lease hub: every due this lease has ever raised — rent, mileage excess and any post-closure charge — oldest first, settled and waived ones included. */
export const listLeaseObligationsRoute = createRoute({
  method: "get",
  path: "/{id}/obligation",
  request: { params: leaseIdParams },
  responses: {
    200: {
      content: { "application/json": { schema: listLeaseObligationsResponseSchema } },
      description: "Every due this lease has ever raised, oldest first",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot read a lease's dues" },
    404: { description: "No such lease in this business" },
  },
});

/**
 * F-2.6/UC-16 steps 1–3 — "stop the clock," decide the final period's
 * charge, and (optionally) take the closing odometer reading. Only an
 * `active` lease can be closed; every period after this stops generating by
 * construction (`generateNextBillingPeriodTx`'s own guard).
 */
export const closeLeaseRoute = createRoute({
  method: "post",
  path: "/{id}/close",
  request: {
    params: leaseIdParams,
    body: { content: { "application/json": { schema: closeLeaseRequestSchema } } },
  },
  responses: {
    200: {
      content: { "application/json": { schema: closeLeaseResponseSchema } },
      description:
        "The final period's own figures, after the chosen treatment, and any rent already raised " +
        "for periods after the closing date, which is no longer owed. Money already paid beyond " +
        "that is the customer's credit",
    },
    400: {
      description:
        "This lease is not active, no billing period covers the closing date, the closing " +
        "reading is refused, or the final " +
        "period would be charged less than has been waived, written off or paid from the deposit on it",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot close a lease" },
    404: { description: "No such lease in this business" },
    409: {
      description:
        "That accounting period is closed, or part of the deposit was used for rent after the " +
        "closing date in a month that is; or a booked trip has a day this adds",
    },
  },
});

/** F-2.6 step 4/INV-18: everything outstanding, shown before anything is released. */
export const getLeaseClosureSummaryRoute = createRoute({
  method: "get",
  path: "/{id}/closure-summary",
  request: { params: leaseIdParams },
  responses: {
    200: {
      content: { "application/json": { schema: leaseClosureSummaryResponseSchema } },
      description: "Every unpaid amount owed by this lease's customer, plus any open incident",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot read a closure summary" },
    404: { description: "No such lease in this business" },
  },
});

/** Web-P6d: whether this lease has a deposit at all, and its current held balance — read before the closure wizard decides whether to show step 6. */
export const getLeaseDepositRoute = createRoute({
  method: "get",
  path: "/{id}/deposit",
  request: { params: leaseIdParams },
  responses: {
    200: {
      content: { "application/json": { schema: leaseDepositResponseSchema.nullable() } },
      description: "The deposit taken at handover, or null if none was",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot read a lease's deposit" },
    404: { description: "No such lease in this business" },
  },
});

/** F-2.6 step 6/W-29/W-44: refund in full, retain a portion, apply against what is owed (GAP-6), or hold for the configured window. */
export const settleLeaseDepositRoute = createRoute({
  method: "post",
  path: "/{id}/settle-deposit",
  request: {
    params: leaseIdParams,
    body: { content: { "application/json": { schema: settleLeaseDepositRequestSchema } } },
  },
  responses: {
    200: {
      content: { "application/json": { schema: settleLeaseDepositResponseSchema } },
      description: "The deposit's new status and its held balance",
    },
    400: {
      description:
        "The lease has not been stopped yet, this deposit is not held, or (action: apply) there is nothing held or nothing currently owed to apply it against",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot settle a deposit" },
    404: { description: "No such lease in this business, or no deposit was taken on it" },
    409: {
      description:
        "That accounting period is closed, or requestKey already recorded something different or since voided (GAP-279)",
    },
  },
});

/** F-2.6 step 7: the vehicle is marked available — its future occupancy beyond the closing date is freed. */
export const closeOutLeaseRoute = createRoute({
  method: "post",
  path: "/{id}/close-out",
  request: { params: leaseIdParams },
  responses: {
    200: {
      content: { "application/json": { schema: leaseResponseSchema } },
      description: "The lease, now closed",
    },
    400: { description: "The lease has not been stopped yet (step 1)" },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot close out a lease" },
    404: { description: "No such lease in this business" },
  },
});

/** F-2.6, GAP-278: the way out of a rental that has not started, which cannot be closed. */
export const cancelLeaseRoute = createRoute({
  method: "post",
  path: "/{id}/cancel",
  request: { params: leaseIdParams },
  responses: {
    200: {
      content: { "application/json": { schema: leaseResponseSchema } },
      description:
        "The rental, closed the day before it was to start. Its rent due is reduced to nothing " +
        "and its deposit is due for release",
    },
    400: {
      description:
        "It has started, is being closed, or money or a write-off is recorded against it",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot cancel a rental" },
    404: { description: "No such lease in this business" },
    409: { description: "The accounting period is closed" },
  },
});
