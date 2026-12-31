import { zodResolver } from "@hookform/resolvers/zod";
import type { CustomerResponse, UpdateCustomerRequest } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { fieldErrorId } from "../../lib/fieldErrorId.js";
import { invalidateIdentityReads } from "../../lib/invalidateIdentityReads.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { useFollowRecord } from "../../lib/useFollowRecord.js";
import { ChangedSince } from "../../components/ChangedSince.js";
import { MayBeOld } from "../../components/MayBeOld.js";

export interface EditCustomerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: CustomerResponse;
}

/**
 * Text fields are plain strings in form state — blank means "none" (`null`
 * on the wire) for every optional one. The person/organisation rules
 * mirror the server's own (DM §5's two CHECKs, enforced against the merged
 * row in `editCustomerDetails`): a person keeps an NIC or a mobile, an
 * organisation keeps its registration number. Checked here too only so the
 * refusal lands on the field rather than as a banner after a round trip.
 */
function editCustomerFormSchema(customerType: CustomerResponse["customerType"]) {
  return z
    .object({
      name: z.string().trim().min(1, "Name is required").max(200),
      mobile: z.string().trim().max(30),
      address: z.string().trim().max(500, "Address is too long — 500 characters at most"),
      nic: z.string().trim().max(30),
      registrationNo: z.string().trim().max(50),
      contactPerson: z
        .string()
        .trim()
        .max(200, "Contact person is too long — 200 characters at most"),
    })
    .superRefine((v, ctx) => {
      if (customerType === "person" && v.nic === "" && v.mobile === "") {
        ctx.addIssue({
          code: "custom",
          message: "A person needs an NIC or a mobile number — keep at least one",
          path: ["nic"],
        });
      }
      if (customerType === "organisation" && v.registrationNo === "") {
        ctx.addIssue({
          code: "custom",
          message: "Registration number is required",
          path: ["registrationNo"],
        });
      }
    });
}
type EditCustomerFormValues = z.infer<ReturnType<typeof editCustomerFormSchema>>;

function defaultsFor(customer: CustomerResponse): EditCustomerFormValues {
  return {
    name: customer.name,
    mobile: customer.mobile ?? "",
    address: customer.address ?? "",
    nic: customer.nic ?? "",
    registrationNo: customer.registrationNo ?? "",
    contactPerson: customer.contactPerson ?? "",
  };
}

const blankToNull = (value: string): string | null => (value === "" ? null : value);

/** Only what differs from the record, and only the fields this customer's type has (GAP-239). */
function changedCustomerFields(
  customer: CustomerResponse,
  values: EditCustomerFormValues,
): UpdateCustomerRequest {
  const body: UpdateCustomerRequest = {};
  if (values.name !== customer.name) body.name = values.name;
  if (blankToNull(values.mobile) !== customer.mobile) body.mobile = blankToNull(values.mobile);
  if (blankToNull(values.address) !== customer.address) body.address = blankToNull(values.address);
  if (customer.customerType === "person") {
    if (blankToNull(values.nic) !== customer.nic) body.nic = blankToNull(values.nic);
  } else {
    if (values.registrationNo !== customer.registrationNo) {
      body.registrationNo = values.registrationNo;
    }
    if (blankToNull(values.contactPerson) !== customer.contactPerson) {
      body.contactPerson = blankToNull(values.contactPerson);
    }
  }
  return body;
}

/**
 * GAP-239/F-1.12: correct a customer's name, contact details and identity
 * number, from the customer's own actions menu. The type itself (person or
 * organisation) is shown, not edited — a person does not become a company;
 * that is a second customer.
 */
export function EditCustomerSheet({ open, onOpenChange, customer }: EditCustomerSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [nothingChanged, setNothingChanged] = useState(false);
  const schema = useMemo(
    () => editCustomerFormSchema(customer.customerType),
    [customer.customerType],
  );
  const { register, handleSubmit, reset, watch, getValues, formState } =
    useForm<EditCustomerFormValues>({
      resolver: zodResolver(schema),
      defaultValues: defaultsFor(customer),
    });

  const { errors } = formState;

  const mutation = useEntryMutation(open, {
    entry: "edit-customer",
    mutationFn: ({ path, body }: HeldRequest) => api.patch<CustomerResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      invalidateIdentityReads(queryClient);
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(body: UpdateCustomerRequest) {
    mutation.mutate({ path: `/api/customer/${customer.id}`, body });
  }

  useEffect(() => {
    if (!open) return;
    reset(defaultsFor(customer));
    setNothingChanged(false);
    mutation.reset();
    // Re-seed from the record each time the sheet opens; while open, edits stay local.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);
  const was = useFollowRecord({ reset, watch, getValues }, open, defaultsFor(customer));

  const isPerson = customer.customerType === "person";

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Edit customer details">
      <form
        className="flex flex-col gap-4 pb-2"
        onSubmit={(e) =>
          void handleSubmit((values) => {
            const body = changedCustomerFields(customer, values);
            if (Object.keys(body).length === 0) {
              setNothingChanged(true);
              return;
            }
            setNothingChanged(false);
            save(body);
          })(e)
        }
      >
        <LastEntryNote mutation={mutation} />
        <MayBeOld reads={[["customer", customer.id]]} />
        <p className="text-body-sm text-ink-secondary">{isPerson ? "Person" : "Organisation"}</p>
        <Field label="Name" htmlFor="edit-customer-name" error={errors.name?.message}>
          <Input
            id="edit-customer-name"
            autoComplete="name"
            aria-invalid={errors.name !== undefined}
            aria-describedby={fieldErrorId("edit-customer-name")}
            {...register("name")}
          />
        </Field>
        <ChangedSince was={was.name} />
        {isPerson ? (
          <Field label="NIC" htmlFor="edit-customer-nic" optional error={errors.nic?.message}>
            <Input
              id="edit-customer-nic"
              aria-invalid={errors.nic !== undefined}
              aria-describedby={fieldErrorId("edit-customer-nic")}
              {...register("nic")}
            />
            <ChangedSince was={was.nic} />
          </Field>
        ) : (
          <>
            <Field
              label="Registration number"
              htmlFor="edit-customer-registration"
              error={errors.registrationNo?.message}
            >
              <Input
                id="edit-customer-registration"
                aria-invalid={errors.registrationNo !== undefined}
                aria-describedby={fieldErrorId("edit-customer-registration")}
                {...register("registrationNo")}
              />
            </Field>
            <ChangedSince was={was.registrationNo} />
            <Field
              label="Contact person"
              htmlFor="edit-customer-contact"
              optional
              error={errors.contactPerson?.message}
            >
              <Input
                id="edit-customer-contact"
                autoComplete="name"
                aria-invalid={errors.contactPerson !== undefined}
                aria-describedby={fieldErrorId("edit-customer-contact")}
                {...register("contactPerson")}
              />
            </Field>
            <ChangedSince was={was.contactPerson} />
          </>
        )}
        <Field
          label="Mobile"
          htmlFor="edit-customer-mobile"
          optional
          error={errors.mobile?.message}
        >
          <Input
            id="edit-customer-mobile"
            autoComplete="tel"
            inputMode="tel"
            aria-invalid={errors.mobile !== undefined}
            aria-describedby={fieldErrorId("edit-customer-mobile")}
            {...register("mobile")}
          />
        </Field>
        <ChangedSince was={was.mobile} />
        <Field
          label="Address"
          htmlFor="edit-customer-address"
          optional
          error={errors.address?.message}
        >
          <Input
            id="edit-customer-address"
            autoComplete="street-address"
            aria-invalid={errors.address !== undefined}
            aria-describedby={fieldErrorId("edit-customer-address")}
            {...register("address")}
          />
        </Field>
        <ChangedSince was={was.address} />

        {nothingChanged ? (
          <p className="text-body-sm text-ink-secondary">Nothing has changed yet.</p>
        ) : null}
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={mutation.isPending}>
          Save customer details
        </Button>
      </form>
    </Sheet>
  );
}
