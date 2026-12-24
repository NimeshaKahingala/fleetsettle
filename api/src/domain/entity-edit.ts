import type { Writer } from "../db/client.js";
import { isUniqueViolation } from "../db/pg-error.js";
import {
  NotFoundError,
  PartyArchivedError,
  ValidationError,
  VehicleAlreadyExistsError,
  VehicleArchivedError,
} from "../errors/app-error.js";
import {
  findCustomerForBusiness,
  updateCustomerRow,
  type CustomerDetailsPatch,
  type CustomerRow,
} from "../queries/customer.js";
import {
  findDriverForBusiness,
  updateDriverRow,
  type DriverDetailsPatch,
  type DriverRow,
} from "../queries/driver.js";
import {
  findVehicleForBusiness,
  lockVehicleForUpdate,
  lockVehicleRegistrations,
  registrationTakenInBusiness,
  updateVehicleRow,
  type VehicleDetailsPatch,
  type VehicleRow,
} from "../queries/vehicle.js";

/**
 * GAP-239/F-1.12: correct a driver's, customer's or vehicle's own details.
 *
 * Each edit is one transaction that **locks the row, checks it, and writes
 * only what actually changed**:
 *
 * - The lock (`FOR UPDATE`) is the same one `archiveDriver`/`archiveCustomer`
 *   take, so an edit and a concurrent archive serialise instead of an edit
 *   landing on a row archived a millisecond earlier.
 * - **An archived record is refused (409), not edited** — F-1.11's archive
 *   "removes him from pickers and new-record lists"; the conservative
 *   reading is that his details are frozen with him. The remedy is always
 *   available and named in the message: unarchive, change, archive again
 *   (archiving checks open money, and no money can be added to an archived
 *   party — migration 0031 — so re-archiving cannot newly fail).
 * - Only changed keys are written. An unchanged value would still fire
 *   migration 0041's audit trigger and leave an "update" entry that changed
 *   nothing — noise in the one trail a passive partner reads (F-8.6).
 * - A-39: a changed mobile number is an unverified number, so
 *   `number_verified_at` is cleared in the same write.
 *
 * Nothing here touches a money table. The driver's two fee figures are
 * defaults read only when a *future* trip or card is being filled in (a
 * trip keeps its own `driver_fee_minor` copy), so editing one cannot move
 * any posted figure — FL F-1.12 states this, and the integration test
 * proves it against the live schema.
 */

const ARCHIVED_DRIVER =
  "This driver has been archived — unarchive them first, make the change, then archive them again";
const ARCHIVED_CUSTOMER =
  "This customer has been archived — unarchive them first, make the change, then archive them again";

/**
 * GAP-239 review item 6: an input naming no field is refused here, not only
 * by the request schema's refine — the schema runs only on a body that
 * arrived as JSON, and a domain rule should hold however the input got here.
 */
function assertSomethingToChange(input: object): void {
  if (!Object.values(input).some((v) => v !== undefined)) {
    throw new ValidationError("Nothing to change");
  }
}

/** Keys of `patch` whose value differs from `current`. `bigint`, string and `null` all compare correctly with `!==`. */
function changedOnly<T extends object>(current: Record<string, unknown>, patch: T): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined && current[key] !== value) out[key] = value;
  }
  return out as Partial<T>;
}

export type DriverDetailsInput = Omit<DriverDetailsPatch, "numberVerifiedAt">;

export async function editDriverDetails(
  writer: Writer,
  businessId: string,
  driverId: string,
  input: DriverDetailsInput,
): Promise<DriverRow> {
  assertSomethingToChange(input);
  return writer.transaction(async (tx) => {
    const row = await findDriverForBusiness(tx, businessId, driverId, true);
    if (!row) throw new NotFoundError();
    if (row.voidedAt !== null) throw new PartyArchivedError(ARCHIVED_DRIVER);

    const changed = changedOnly(row as unknown as Record<string, unknown>, input);
    if (Object.keys(changed).length === 0) return row;

    await updateDriverRow(tx, businessId, driverId, {
      ...changed,
      ...("mobile" in changed ? { numberVerifiedAt: null } : {}),
    });
    return { ...row, ...changed };
  });
}

export type CustomerDetailsInput = Omit<CustomerDetailsPatch, "numberVerifiedAt">;

/**
 * DM §5's two CHECKs and the type-specific fields, enforced against the
 * merged row rather than the request alone — whether clearing the mobile is
 * allowed depends on whether an NIC is already stored. Run under the row
 * lock, so the stored half cannot change between this check and the write.
 */
function assertCustomerShape(row: CustomerRow, input: CustomerDetailsInput): void {
  if (row.customerType === "person") {
    if (input.registrationNo !== undefined || input.contactPerson !== undefined) {
      throw new ValidationError(
        "A registration number and contact person belong to an organisation, not a person",
      );
    }
    const nic = input.nic !== undefined ? input.nic : row.nic;
    const mobile = input.mobile !== undefined ? input.mobile : row.mobile;
    if (nic === null && mobile === null) {
      throw new ValidationError("A person needs an NIC or a mobile number — keep at least one");
    }
  } else if (input.nic !== undefined) {
    throw new ValidationError("An NIC belongs to a person, not an organisation");
  }
}

export async function editCustomerDetails(
  writer: Writer,
  businessId: string,
  customerId: string,
  input: CustomerDetailsInput,
): Promise<CustomerRow> {
  assertSomethingToChange(input);
  return writer.transaction(async (tx) => {
    const row = await findCustomerForBusiness(tx, businessId, customerId, true);
    if (!row) throw new NotFoundError();
    if (row.voidedAt !== null) throw new PartyArchivedError(ARCHIVED_CUSTOMER);
    assertCustomerShape(row, input);

    const changed = changedOnly(row as unknown as Record<string, unknown>, input);
    if (Object.keys(changed).length === 0) return row;

    await updateCustomerRow(tx, businessId, customerId, {
      ...changed,
      ...("mobile" in changed ? { numberVerifiedAt: null } : {}),
    });
    return { ...row, ...changed };
  });
}

/**
 * Registration uniqueness: DM §4's own `UNIQUE (business_id, registration)`
 * is still caught and mapped below, but it compares bytes — so the
 * normalised check (`registrationTakenInBusiness`, under a per-business
 * lock) runs first, the one deliberate pre-check here. It is not a second
 * copy of the constraint's rule: it is a wider rule the constraint cannot
 * yet express (GAP-239 review item 4; a unique index on the normalised
 * value is the follow-up that would let it become the truth again).
 */
const DISPOSED_VEHICLE = "This vehicle has been disposed of — its details can no longer be changed";
const DUPLICATE_REGISTRATION = "Another vehicle in this business already has that registration";

export async function editVehicleDetails(
  writer: Writer,
  businessId: string,
  vehicleId: string,
  input: VehicleDetailsPatch,
): Promise<VehicleRow> {
  assertSomethingToChange(input);
  try {
    return await writer.transaction(async (tx) => {
      const locked = await lockVehicleForUpdate(tx, businessId, vehicleId);
      if (!locked) throw new NotFoundError();
      if (locked.lifecycle === "archived") throw new VehicleArchivedError();
      // A disposed vehicle has no "unarchive" to point at — it has left the
      // business (ST-1: `disposed` is terminal; no flow sets it yet), and its
      // record stands as it was when it left.
      if (locked.lifecycle === "disposed") throw new VehicleArchivedError(DISPOSED_VEHICLE);

      const row = await findVehicleForBusiness(tx, businessId, vehicleId);
      if (!row) throw new NotFoundError();

      const changed = changedOnly(row as unknown as Record<string, unknown>, input);
      if (Object.keys(changed).length === 0) return row;

      // GAP-239 review item 4: the same normalised check create makes, under
      // the same per-business lock, excluding this vehicle itself — so a
      // vehicle's own plate may change case, another's may not be copied.
      if (changed.registration !== undefined) {
        await lockVehicleRegistrations(tx, businessId);
        if (await registrationTakenInBusiness(tx, businessId, changed.registration, vehicleId)) {
          throw new VehicleAlreadyExistsError(DUPLICATE_REGISTRATION);
        }
      }

      await updateVehicleRow(tx, businessId, vehicleId, changed);
      return { ...row, ...changed };
    });
  } catch (err) {
    if (isUniqueViolation(err, "vehicle_business_id_registration_key")) {
      throw new VehicleAlreadyExistsError(DUPLICATE_REGISTRATION);
    }
    throw err;
  }
}
