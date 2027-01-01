import type {
  AttachmentSubjectType,
  ListAttachmentsResponse,
  VoidedAttachmentResponse,
} from "@fleetsettle/shared/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../design/primitives/Button.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useLocalAttachmentUploads } from "../../lib/attachmentUploader.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { AttachmentLightbox, AttachmentThumbnail } from "../../components/AttachmentThumbnail.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

/**
 * A7/GAP-16, commit 7. GAP-16 does not honestly close for expenses until a
 * user can see what they uploaded, not only until the API can accept it —
 * this is that surface. Thumbnails are fetched through the Worker, never a
 * public or presigned URL (decisions 1–2), and only once this sheet is
 * actually open (never eagerly per row in a list).
 */
export interface ReceiptSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subjectType: AttachmentSubjectType;
  subjectId: string;
}

export function ReceiptSheet({ open, onOpenChange, subjectType, subjectId }: ReceiptSheetProps) {
  const api = useApi();
  const attachmentsQuery = useQuery({
    queryKey: ["attachments", subjectType, subjectId],
    queryFn: () =>
      api.get<ListAttachmentsResponse>(
        `/api/attachment?${new URLSearchParams({ subjectType, subjectId }).toString()}`,
      ),
    enabled: open,
  });
  // GAP-101: a failed read here is not "no receipts" — NotAvailable would
  // claim the read succeeded and found nothing, which is a different fact.
  const attachmentsState = useQueryState(attachmentsQuery);
  const { uploads: localUploads, retry } = useLocalAttachmentUploads(subjectType, subjectId);

  // The already-fetched blob URL for each loaded thumbnail, keyed by
  // attachment id — GAP-117-adjacent: the lightbox re-displays this same
  // blob bigger, never a second fetch (UI §13's "never full-size in lists"
  // is about not eagerly loading full-res images into a scrolling list; a
  // single photo a user explicitly tapped for isn't "in a list" anymore,
  // and costs nothing extra since the bytes are already in memory).
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  // The thumbnails backing `urls`/`viewingId` live inside `<Sheet>` and
  // unmount (revoking their object URLs) when it closes — this state must
  // not outlive them, or a reopened sheet could hand the lightbox a
  // revoked URL.
  useEffect(() => {
    if (!open) {
      setUrls({});
      setViewingId(null);
      setRemovingId(null);
    }
  }, [open]);

  const confirmedIds = new Set((attachmentsQuery.data ?? []).map((a) => a.id));
  // "uploaded" locally but not yet in the list is the query not having
  // refetched since the upload finished — the confirmed list is still the
  // one shown for it. Only an id the server doesn't know about yet
  // (uploading, or failed and never became a row) needs its own tile.
  const unconfirmedLocalUploads = localUploads.filter((u) => !confirmedIds.has(u.id));

  const hasAnything =
    (attachmentsQuery.data?.length ?? 0) > 0 || unconfirmedLocalUploads.length > 0;

  const attachments = attachmentsQuery.data ?? [];
  const viewingUrl = viewingId !== null ? urls[viewingId] : undefined;

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title="Receipts"
        showsFrom={[["attachments", subjectType, subjectId]]}
      >
        <div className="flex flex-col gap-4">
          {attachmentsState.kind === "error" ? (
            <QueryStateFailure
              error={attachmentsState.error}
              retry={attachmentsState.retry}
              of="these receipts"
            />
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {attachments.map((attachment, index) => (
                <AttachmentThumbnail
                  key={attachment.id}
                  attachmentId={attachment.id}
                  sizeBytes={attachment.sizeBytes}
                  label={`Receipt ${(index + 1).toString()} of ${attachments.length.toString()}`}
                  onLoaded={(url) => setUrls((u) => ({ ...u, [attachment.id]: url }))}
                  onView={() => setViewingId(attachment.id)}
                />
              ))}
              {unconfirmedLocalUploads.map((upload) => (
                <PendingReceiptTile
                  key={upload.id}
                  upload={upload}
                  onRetry={() => retry(upload.id)}
                />
              ))}
            </div>
          )}
          {attachmentsState.kind === "ready" && !hasAnything ? (
            <p className="text-body text-ink-muted">No receipts yet</p>
          ) : null}
        </div>
      </Sheet>
      {viewingId !== null && viewingUrl !== undefined ? (
        <AttachmentLightbox
          url={viewingUrl}
          title="Receipt"
          alt="Receipt, full size"
          removeLabel="Remove receipt"
          onClose={() => setViewingId(null)}
          onRemove={() => {
            const id = viewingId;
            setViewingId(null);
            setRemovingId(id);
          }}
        />
      ) : null}
      <RemoveReceiptSheet
        open={removingId !== null}
        onOpenChange={(next) => {
          if (!next) setRemovingId(null);
        }}
        attachmentId={removingId ?? ""}
        subjectType={subjectType}
        subjectId={subjectId}
      />
    </>
  );
}

/** W-50: void, never delete — mirrors `VoidExpenseSheet`'s exact reason/confirm shape. */
function RemoveReceiptSheet({
  open,
  onOpenChange,
  attachmentId,
  subjectType,
  subjectId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  attachmentId: string;
  subjectType: AttachmentSubjectType;
  subjectId: string;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "remove-receipt",
    mutationFn: ({ path, body }: HeldRequest) => api.post<VoidedAttachmentResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["attachments", subjectType, subjectId] });
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save() {
    mutation.mutate({
      path: `/api/attachment/${attachmentId}/void`,
      body: {
        reason: reason.trim(),
      },
    });
  }

  const canSave = reason.trim().length > 0;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Remove receipt">
      <div className="flex flex-col gap-4">
        <LastEntryNote mutation={mutation} />
        <p className="text-body-sm text-ink-secondary">
          This voids the receipt — it stops counting and stops showing here, but the fact that it
          was attached, and your reason, are kept.
        </p>
        <NoteField label="Reason" value={reason} onChange={setReason} />
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          size="cta"
          variant="destructive"
          disabled={!canSave || mutation.isPending}
          onClick={save}
        >
          Remove receipt
        </Button>
      </div>
    </Sheet>
  );
}

function PendingReceiptTile({
  upload,
  onRetry,
}: {
  upload: { id: string; status: "uploading" | "uploaded" | "error" };
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative flex size-20 items-center justify-center rounded-sm border border-transparent bg-surface-sunken">
        {upload.status === "uploading" ? (
          <RefreshCw className="size-5 animate-spin text-ink-secondary" aria-hidden />
        ) : (
          <AlertCircle className="size-5 text-critical" aria-hidden />
        )}
      </div>
      {upload.status === "error" ? (
        <button type="button" onClick={onRetry} className="text-caption text-brand-ink">
          Retry
        </button>
      ) : null}
    </div>
  );
}
