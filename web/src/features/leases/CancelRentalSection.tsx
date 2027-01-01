import { format, parse } from "@fleetsettle/shared";
import type { LeaseDepositResponse, LeaseResponse } from "@fleetsettle/shared/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Button } from "../../design/primitives/Button.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { MayBeOld } from "../../components/MayBeOld.js";

export interface CancelRentalSectionProps {
  lease: LeaseResponse;
  customerName: string;
  /** The first day in the words the screen around this uses. */
  startsOn: string;
}

/**
 * GAP-278/M-60: the way out of a rental that has not started, which the closing
 * steps cannot take. On the screen itself and not in its menu, because a
 * refused start sends somebody here to do exactly this.
 */
export function CancelRentalSection({ lease, customerName, startsOn }: CancelRentalSectionProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const depositQuery = useQuery({
    queryKey: ["lease", lease.id, "deposit"],
    queryFn: () => api.get<LeaseDepositResponse | null>(`/api/lease/${lease.id}/deposit`),
    enabled: open,
  });
  const depositState = useQueryState(depositQuery);
  const heldMinor = depositQuery.data != null ? parse(depositQuery.data.heldMinor) : null;

  const mutation = useEntryMutation(open, {
    entry: "cancel-rental",
    mutationFn: ({ path, body }: HeldRequest) => api.post<LeaseResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      if (onScreen) setOpen(false);
      // The vehicle, Home, the customer and the deposits all name this rental.
      void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "session" });
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save() {
    mutation.mutate({ path: `/api/lease/${lease.id}/cancel`, body: {} });
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-body-sm text-ink-secondary">
        This rental has not started. It starts on {startsOn}.
      </p>
      <Button variant="outline" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Cancel this rental
      </Button>
      <Sheet open={open} onOpenChange={setOpen} title="Cancel this rental">
        <div className="flex flex-col gap-4">
          <LastEntryNote mutation={mutation} />
          <p className="text-body text-ink-primary">
            {customerName}, from {startsOn}. The monthly amount will no longer be owed, and the
            vehicle will be free on those days.
          </p>
          {depositState.kind === "error" ? (
            <QueryStateFailure
              error={depositState.error}
              retry={depositState.retry}
              of="the deposit"
            />
          ) : null}
          {heldMinor !== null && heldMinor > 0n ? (
            <p className="text-body text-ink-primary">
              You still hold the deposit of Rs {format(heldMinor)}. It will be in Deposits to
              release on Home, to give back to the customer.
              <MayBeOld reads={[["lease", lease.id, "deposit"]]} />
            </p>
          ) : null}
          {mutation.isError ? (
            <p role="alert" className="text-body-sm text-critical-ink">
              {mutation.error.message}
            </p>
          ) : null}
          <Button
            size="cta"
            variant="destructive"
            // Until the deposit is read, nobody has been told that one is held.
            disabled={depositQuery.data === undefined || mutation.isPending}
            onClick={save}
          >
            Cancel this rental
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
