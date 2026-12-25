import type { Writer } from "../db/client.js";
import { NotFoundError } from "../errors/app-error.js";
import {
  updateBusinessSettings,
  type BusinessSettingsPatch,
  type BusinessSettingsRow,
} from "../queries/business.js";

/**
 * FL F-1.13 / UC W-75 (GAP-240). One `UPDATE`, but inside a real
 * transaction anyway: `withActor` (db/client.ts) only sets
 * `fleetsettle.actor_id` when a transaction opens, and
 * `business_settings_audit` (migration 0042, DM D-23) reads exactly that
 * for `changed_by`. Outside one, the change would be recorded as nobody's.
 *
 * Nothing here touches an existing record: every reader of these four
 * columns writes the setting's effect onto its own row at the moment that
 * row is made (`settleLeaseDeposit`'s `hold_release_date`, `bookTrip`'s
 * `hold_expires_on`, `assessMileage`'s `waived_minor`), so
 * changing the setting cannot reach back (FL INV-52). The one live reader,
 * `getPaperworkWarnings`, is a view of documents rather than a record.
 */
export async function changeBusinessSettings(
  writer: Writer,
  businessId: string,
  patch: BusinessSettingsPatch,
): Promise<BusinessSettingsRow> {
  const row = await writer.transaction((tx) => updateBusinessSettings(tx, businessId, patch));
  if (!row) throw new NotFoundError("No settings for this business");
  return row;
}
