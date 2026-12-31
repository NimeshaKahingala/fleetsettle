import { createRoute } from "@hono/zod-openapi";
import {
  depositMovementRequestSchema,
  depositResponseSchema,
  releaseDepositRequestSchema,
  releaseDepositResponseSchema,
  takeDriverDepositRequestSchema,
  voidedDepositMovementResponseSchema,
  voidRequestSchema,
} from "@fleetsettle/shared/schemas";
import { z } from "zod";

const depositIdParams = z.object({ id: z.string().uuid() });
const depositMovementParams = z.object({ id: z.string().uuid(), movementId: z.string().uuid() });

/** F-6.7/UC-58/W-8. INV-4: never income, in any month. */
export const takeDriverDepositRoute = createRoute({
  method: "post",
  path: "/",
  request: {
    body: { content: { "application/json": { schema: takeDriverDepositRequestSchema } } },
  },
  responses: {
    201: {
      content: { "application/json": { schema: depositResponseSchema } },
      description: "The deposit",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot take a deposit" },
    404: { description: "No such driver in this business" },
    409: { description: "That accounting period is closed" },
  },
});

/** F-2.7/F-6.7: refund in full, apply against arrears (deliberate, never automatic), or top up. A driver's deposit or a customer's (GAP-231) — the response names which. */
export const recordDepositMovementRoute = createRoute({
  method: "post",
  path: "/{id}/movement",
  request: {
    params: depositIdParams,
    body: { content: { "application/json": { schema: depositMovementRequestSchema } } },
  },
  responses: {
    200: {
      content: { "application/json": { schema: depositResponseSchema } },
      description: "The deposit, after this movement",
    },
    400: {
      description:
        "This movement would draw the deposit below zero, it is no longer held, replacesId names a movement against a different deposit, or (GAP-6) the named obligation is voided, isn't owed to the business, belongs to a different party than the deposit, or the amount exceeds what's outstanding on it",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot record a deposit movement" },
    404: { description: "No such deposit, obligation, or replacesId movement in this business" },
    409: {
      description:
        "That accounting period is closed, replacesId names a movement that isn't voided yet, it has already been replaced (GAP-60), or requestKey already recorded something different or since voided (GAP-279)",
    },
  },
});

/**
 * GAP-230/F-2.7: the `hold_window` counterpart to `POST /api/lease/{id}/settle-deposit`
 * — refund in full, retain a portion (a reason, never a linked charge), or
 * apply against what is owed. Reachable from `DepositReleasesScreen` (the
 * owner's own answer, 13 Sept 2026, on where this action lives).
 */
export const releaseDepositRoute = createRoute({
  method: "post",
  path: "/{id}/release",
  request: {
    params: depositIdParams,
    body: { content: { "application/json": { schema: releaseDepositRequestSchema } } },
  },
  responses: {
    200: {
      content: { "application/json": { schema: releaseDepositResponseSchema } },
      description: "The deposit, after this settlement",
    },
    400: {
      description:
        "This deposit is not in hold_window (never held, or already settled), nothing is left in it, amountMinor is missing for 'retain', or 'apply' found nothing outstanding to draw against",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot release a deposit" },
    404: { description: "No such deposit in this business" },
    409: {
      description:
        "That accounting period is closed, or requestKey already recorded something different or since voided (GAP-279)",
    },
  },
});

/** GAP-12/W-61/INV-36 §3.3/§3.4: void, never delete — `deposit.status` comes back recomputed from what's left live. A driver's deposit or a customer's (GAP-231). */
export const voidDepositMovementRoute = createRoute({
  method: "post",
  path: "/{id}/movement/{movementId}/void",
  request: {
    params: depositMovementParams,
    body: { content: { "application/json": { schema: voidRequestSchema } } },
  },
  responses: {
    200: {
      content: { "application/json": { schema: voidedDepositMovementResponseSchema } },
      description: "The voided movement, and the deposit as it stands now",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "This role cannot void a deposit movement" },
    404: { description: "No such deposit movement in this business" },
    409: {
      description:
        "Already voided, PERIOD_CLOSED (GAP-35), or VOID_BLOCKED — voiding this taken/topped_up movement would leave the deposit below zero because money has already been drawn out of it (GAP-234), the live draws named; or, for a driver's deposit only, it would reopen as held while he holds another (a customer may hold several, GAP-231)",
    },
  },
});
