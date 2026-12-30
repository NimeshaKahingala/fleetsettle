import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";

/**
 * Every open due of one customer, oldest first: the list the server pays off,
 * read through the same query (GAP-263). Read again each time `open` turns
 * true, because a write-off or a charge elsewhere on the screen changes it.
 *
 * `current` is false while the list may be older than the last payment: being
 * read, not read yet, or the read failed (GAP-290). `staleTime: Infinity` makes
 * `isStale` mean exactly "marked out of date". Offline with nothing marked,
 * the last list read still counts, so a payment can be held as before.
 */
export function useCustomerDues(customerId: string, open: boolean) {
  const api = useApi();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["customer", customerId, "obligation"],
    queryFn: () => api.get<LeaseObligationRow[]>(`/api/customer/${customerId}/obligation`),
    staleTime: Infinity,
    refetchOnMount: "always",
  });
  const { refetch } = query;
  const state = useQueryState(query);

  useEffect(() => {
    if (open) void refetch();
  }, [open, refetch]);

  const readAgain = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["customer", customerId, "obligation"] });
  }, [queryClient, customerId]);

  return {
    state,
    reading: query.isFetching,
    outOfDate: query.isStale,
    dues: query.data,
    current: query.data !== undefined && !query.isFetching && !query.isStale && !query.isError,
    readAgain,
  };
}
