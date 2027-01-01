import type { AuditLogEntry, BusinessMemberResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "../../components/EmptyState.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Timeline } from "../../components/Timeline.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";
import {
  entityAuditEntryToTimeline,
  type HistoryEntityTable,
} from "./entityAuditEntryToTimeline.js";

export interface EntityHistorySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: HistoryEntityTable;
  recordId: string;
  /** "this driver", "this customer", "this vehicle" — `QueryStateFailure`'s mandatory noun. */
  of: string;
}

/**
 * GAP-239/F-1.12: "the trail is readable from the record itself." Reached
 * from the actions menu of a driver, customer or vehicle, for the partner
 * who reads but does not enter — an edit takes no reason, so this is how a
 * changed name or number stays visible. Newest first, the order the route
 * returns. Gated by the caller on `dailyOperations`, the capability both
 * `GET /api/audit-log/…` and `GET /api/business-member` require.
 */
export function EntityHistorySheet({
  open,
  onOpenChange,
  table,
  recordId,
  of,
}: EntityHistorySheetProps) {
  const api = useApi();

  const auditQuery = useQuery({
    queryKey: ["audit-log", table, recordId],
    queryFn: () => api.get<{ entries: AuditLogEntry[] }>(`/api/audit-log/${table}/${recordId}`),
    enabled: open,
  });
  // allow: a failed or pending member list is not blocking — an unmatched
  // actor reads "A former member", an honest label, never a wrong name; the
  // audit read above carries the sheet's loading and error states. The same
  // reasoning `CorrectPaymentSheet` records for its own member read.
  const membersQuery = useQuery({
    queryKey: ["business-member"],
    queryFn: () => api.get<BusinessMemberResponse[]>("/api/business-member"),
    enabled: open,
  });
  const auditState = useQueryState(auditQuery);

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Change history"
      showsFrom={[["audit-log", table, recordId]]}
    >
      <div className="flex flex-col gap-4 pb-2">
        {auditState.kind === "error" ? (
          <QueryStateFailure
            error={auditState.error}
            retry={auditState.retry}
            of={`${of}'s history`}
          />
        ) : auditState.kind === "ready" ? (
          auditState.data.entries.length > 0 ? (
            <Timeline
              entries={auditState.data.entries.flatMap((entry) =>
                entityAuditEntryToTimeline(table, entry, membersQuery.data ?? []),
              )}
            />
          ) : (
            <EmptyState message="No changes recorded yet." />
          )
        ) : (
          <p className="text-body-sm text-ink-muted">Loading…</p>
        )}
      </div>
    </Sheet>
  );
}
