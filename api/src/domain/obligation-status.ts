/**
 * The rules live in `packages/shared/src/still-owed.ts`, because the client
 * previews a payment with the same split this Worker saves (GAP-263).
 */
export { computeObligationStatus, splitAcrossDues, stillOwed } from "@fleetsettle/shared";
