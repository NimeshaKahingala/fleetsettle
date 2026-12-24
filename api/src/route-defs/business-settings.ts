import { createRoute } from "@hono/zod-openapi";
import {
  businessSettingsResponseSchema,
  updateBusinessSettingsRequestSchema,
} from "@fleetsettle/shared/schemas";

/**
 * FL F-1.13 / UC W-75 (GAP-240): the business's four working figures.
 * No business id anywhere in the request — the business is the one the
 * verified token resolved to (`authMiddleware`), and the PATCH body is
 * `.strict()`, so a body naming `businessId` is refused, not ignored.
 */
export const getBusinessSettingsRoute = createRoute({
  method: "get",
  path: "/",
  responses: {
    200: {
      content: { "application/json": { schema: businessSettingsResponseSchema } },
      description: "The waiver limit and the three day counts, as they stand",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "Only an owner or owner-manager can see the business settings" },
    404: { description: "This business has no settings row" },
  },
});

/**
 * PATCH of only the fields sent. `required: true` matters: without it,
 * `@hono/zod-openapi` skips the body validator entirely for a request with
 * no JSON `Content-Type` and hands the handler `{}` unchecked.
 */
export const updateBusinessSettingsRoute = createRoute({
  method: "patch",
  path: "/",
  request: {
    body: {
      required: true,
      content: { "application/json": { schema: updateBusinessSettingsRequestSchema } },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: businessSettingsResponseSchema } },
      description: "The settings after the change",
    },
    400: {
      description:
        "A figure out of range, a field that is not a business setting, or Nothing to change",
    },
    401: { description: "Missing or invalid access token" },
    403: { description: "Only an owner or owner-manager can change the business settings" },
    404: { description: "This business has no settings row" },
  },
});
