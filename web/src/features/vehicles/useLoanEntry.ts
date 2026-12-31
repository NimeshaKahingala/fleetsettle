import { useQueryClient } from "@tanstack/react-query";
import { useApi } from "../../lib/ApiContext.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { isStaleLoanRefusal } from "./loanErrors.js";
import { invalidateAfterLoanWrite } from "./loanQueries.js";

interface LoanSheet {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
}

/**
 * `useEntryMutation` (M-61) for a write against a loan that is already on
 * screen: what it moved is read again once it is saved, and also when the
 * refusal means the card behind the sheet is out of date.
 */
export function useLoanEntry<TData>(
  { open, onOpenChange, vehicleId }: LoanSheet,
  /** Names the kind of entry, as `useEntryMutation` takes it. */
  entry: string,
  /** `sameEntry` from a sheet whose request carries a repeat key, and no other. */
  repeat: { sameEntry?: true } = {},
) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useEntryMutation(open, {
    entry,
    ...repeat,
    mutationFn: ({ path, body }: HeldRequest) => api.post<TData>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      invalidateAfterLoanWrite(queryClient, vehicleId);
      if (onScreen) onOpenChange(false);
    },
    onError: (error) => {
      if (isStaleLoanRefusal(error)) invalidateAfterLoanWrite(queryClient, vehicleId);
    },
  });
}
