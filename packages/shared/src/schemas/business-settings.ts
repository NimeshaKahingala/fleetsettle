import { z } from "zod";
import { moneyWireSchema } from "./common.js";

/**
 * FL F-1.13 / UC W-75 (GAP-240): the business's four working figures —
 * the only `business_settings` columns an owner can change after F-0.1.
 * The messaging columns (send window, kill switch, second language) are
 * F-10.2's and stay out of this shape on purpose.
 *
 * The ranges live here, not in a `CHECK` (DM §3 records that the day
 * columns carry none, and D-23 why migration 0042 declined to add one) —
 * this schema guards the only writer, so it is the bound.
 */
export const BUSINESS_SETTING_DAYS_MIN = 1;
export const BUSINESS_SETTING_DAYS_MAX = 365;
/** Rs 100,000 in LKR cents. A waiver limit above this is almost certainly a typo for a smaller figure — and it is also the ceiling on what a manager may waive himself (FL §2.3). */
export const AUTO_WAIVE_MAX_MINOR = 10_000_000n;

const DAYS_MESSAGE = "Enter a whole number of days from 1 to 365";

/** Days are counts, not money — a plain JSON number is the right wire shape. Exported so the Settings screen (UI M-42) refuses the same values with the same words before it sends anything. */
// eslint-disable-next-line no-restricted-syntax -- a count of days, not money (W-29/W-31/ST-5)
export const businessSettingDaysSchema = z
  .number({ message: DAYS_MESSAGE })
  .int(DAYS_MESSAGE)
  .min(BUSINESS_SETTING_DAYS_MIN, DAYS_MESSAGE)
  .max(BUSINESS_SETTING_DAYS_MAX, DAYS_MESSAGE);

export const autoWaiveThresholdSchema = moneyWireSchema.refine(
  (v) => v >= 0n && v <= AUTO_WAIVE_MAX_MINOR,
  { message: "Enter an amount from Rs 0 to Rs 100,000" },
);

/**
 * PATCH semantics: every field optional, only the ones sent are written.
 * `.strict()` so a body naming anything else — `businessId`, `timezone`,
 * `currencyCode` — is refused rather than silently dropped: the business
 * comes from the verified token alone, and W-54 keeps the other two fixed.
 * "Nothing to change" (a body naming none of the four) is the handler's
 * refusal, not a refine here, so it reaches the client as its own message
 * rather than as a generic validation failure.
 */
export const updateBusinessSettingsRequestSchema = z
  .object({
    autoWaiveThresholdMinor: autoWaiveThresholdSchema.optional(),
    depositHoldDays: businessSettingDaysSchema.optional(),
    paperworkWarnDays: businessSettingDaysSchema.optional(),
    holdExpiryDays: businessSettingDaysSchema.optional(),
  })
  .strict();
export type UpdateBusinessSettingsRequest = z.infer<typeof updateBusinessSettingsRequestSchema>;
/** The wire shape a client sends — money still a string here; `UpdateBusinessSettingsRequest` above is the parsed, bigint shape the Worker sees. */
export type UpdateBusinessSettingsBody = z.input<typeof updateBusinessSettingsRequestSchema>;

export const businessSettingsResponseSchema = z.object({
  autoWaiveThresholdMinor: z.string(),
  // eslint-disable-next-line no-restricted-syntax -- a count of days, not money (W-29)
  depositHoldDays: z.number().int(),
  // eslint-disable-next-line no-restricted-syntax -- a count of days, not money (W-31)
  paperworkWarnDays: z.number().int(),
  // eslint-disable-next-line no-restricted-syntax -- a count of days, not money (ST-5)
  holdExpiryDays: z.number().int(),
});
export type BusinessSettingsResponse = z.infer<typeof businessSettingsResponseSchema>;
