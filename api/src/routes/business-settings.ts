import { OpenAPIHono } from "@hono/zod-openapi";
import { zodValidationHook } from "../errors/openapi-hook.js";
import {
  getBusinessSettingsHandler,
  updateBusinessSettingsHandler,
} from "../handlers/business-settings.js";
import {
  getBusinessSettingsRoute,
  updateBusinessSettingsRoute,
} from "../route-defs/business-settings.js";
import type { Env } from "../types.js";

/** Wiring only (IG §3.2 step 7) — mounted behind `dbMiddleware` + `authMiddleware` in index.ts, never `verifyTokenMiddleware`: unlike `/api/business`, there is always a business in scope here. */
export const businessSettings = new OpenAPIHono<Env>({ defaultHook: zodValidationHook })
  .openapi(getBusinessSettingsRoute, getBusinessSettingsHandler)
  .openapi(updateBusinessSettingsRoute, updateBusinessSettingsHandler);
