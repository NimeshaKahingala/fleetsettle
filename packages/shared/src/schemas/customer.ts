import { z } from "zod";
import { uuidSchema } from "./common.js";
import { driverViewDepositSchema } from "./driver-view.js";
import { leaseObligationRowSchema } from "./lease-billing.js";

/**
 * UC-10 / W-55: a person has an NIC; an organisation chartering the bus does
 * not — forcing one would put a fake number in the field that identifies
 * people. Mirrors DM §5's two CHECK constraints exactly: a person needs an
 * NIC or a mobile, an organisation needs a registration number.
 */
const baseCustomerFields = {
  name: z.string().trim().min(1).max(200),
  mobile: z.string().trim().min(1).max(30).optional(),
  address: z.string().trim().max(500).optional(),
};

export const createCustomerRequestSchema = z
  .discriminatedUnion("customerType", [
    z.object({
      customerType: z.literal("person"),
      ...baseCustomerFields,
      nic: z.string().trim().min(1).max(30).optional(),
    }),
    z.object({
      customerType: z.literal("organisation"),
      ...baseCustomerFields,
      registrationNo: z.string().trim().min(1).max(50),
      contactPerson: z.string().trim().min(1).max(200).optional(),
    }),
  ])
  .superRefine((value, ctx) => {
    if (value.customerType === "person" && !value.nic && !value.mobile) {
      ctx.addIssue({
        code: "custom",
        message: "A person needs an NIC or a mobile number",
        path: ["nic"],
      });
    }
  });
export type CreateCustomerRequest = z.infer<typeof createCustomerRequestSchema>;

/**
 * GAP-239/F-1.12. Edit a customer after creation — every key optional, only
 * what changed is sent; `null` clears a nullable column. `customerType` is
 * not editable (a person does not become an organisation; that is a second
 * customer). Which fields apply to which type, and DM §5's two CHECKs (a
 * person keeps an NIC or a mobile, an organisation keeps a registration
 * number), depend on the stored row, so the server checks them against the
 * merged result and answers 400 in words — never a raw constraint failure.
 */
export const updateCustomerRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    mobile: z.string().trim().min(1).max(30).nullable(),
    address: z.string().trim().min(1).max(500).nullable(),
    nic: z.string().trim().min(1).max(30).nullable(),
    registrationNo: z.string().trim().min(1).max(50),
    contactPerson: z.string().trim().min(1).max(200).nullable(),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to change" });
export type UpdateCustomerRequest = z.infer<typeof updateCustomerRequestSchema>;

export const customerResponseSchema = z.object({
  id: z.string().uuid(),
  customerType: z.enum(["person", "organisation"]),
  name: z.string(),
  nic: z.string().nullable(),
  registrationNo: z.string().nullable(),
  contactPerson: z.string().nullable(),
  mobile: z.string().nullable(),
  address: z.string().nullable(),
  // Optional, not just nullable: every screen built before F-1.11 mocks this
  // response with no knowledge of archiving at all, and none of them needs
  // to be taught the field just to keep compiling.
  archivedAt: z.string().nullable().optional(),
});
export type CustomerResponse = z.infer<typeof customerResponseSchema>;

/** F-1.11/UC-100/W-50: a reason is required — migration 0023's own CHECK on `customer` refuses `voided_at` with an empty or absent `voided_reason`, the same audit requirement every other void table in this schema carries. */
export const archiveCustomerRequestSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});
export type ArchiveCustomerRequest = z.infer<typeof archiveCustomerRequestSchema>;

/**
 * A4/GAP-22: the same row shape as a lease's obligation hub — `obligation`
 * carries `party_customer_id` directly, so this is a customer's outstanding
 * dues, oldest due first, reusing the identical fields rather than a
 * near-duplicate schema.
 */
export const listCustomerObligationsResponseSchema = z.array(leaseObligationRowSchema);
export type ListCustomerObligationsResponse = z.infer<typeof listCustomerObligationsResponseSchema>;

/**
 * GAP-231: `GET /api/customer/{id}/deposit` — every deposit this customer has
 * handed over (one per lease that took one; DM §10.4 makes no
 * one-held-per-customer promise, unlike the driver's migration 0038 index),
 * open ones first, then newest. The same shape the driver's own deposit
 * read uses (`driverViewDepositSchema`: status, held figure, every movement
 * including voided ones), plus the lease it was taken on and the hold's
 * release date — so the customer screen can show, and correct, what the
 * closure and release flows did to it.
 */
export const customerDepositSchema = driverViewDepositSchema.extend({
  leaseId: uuidSchema.nullable(),
  // Plain strings, as in `driverViewDepositSchema` (its `occurredOn`): a
  // response the client reads, not a request it must parse.
  holdReleaseDate: z.string().nullable(),
  /**
   * GAP-231 review (F3): which lease, so two deposits never read as the same
   * card — its vehicle and dates — and its status, which decides where the
   * deposit's money can still be moved from (closure owns an `active` or
   * `closing` lease; the customer screen settles one on a `closed` lease).
   */
  lease: z
    .object({
      status: z.enum(["draft", "active", "closing", "closed"]),
      startDate: z.string(),
      /** The planned end while the lease runs; closure (F-2.6 step 1) sets it to the real closing date. */
      endDate: z.string().nullable(),
      vehicleRegistration: z.string(),
    })
    .nullable(),
});
export type CustomerDeposit = z.infer<typeof customerDepositSchema>;
export const listCustomerDepositsResponseSchema = z.array(customerDepositSchema);
export type ListCustomerDepositsResponse = z.infer<typeof listCustomerDepositsResponseSchema>;
