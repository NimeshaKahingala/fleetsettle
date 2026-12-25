import type { AttachmentKind, ListAttachmentsResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { AttachmentLightbox, AttachmentThumbnail } from "../../components/AttachmentThumbnail.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";

/**
 * GAP-241/W-30: the already-captured condition photos of one kind for a
 * lease, shown as evidence at the close (F-2.6 step 5), right before the
 * deposit decision. A read-only gallery — thumbnails that open full-size
 * (reusing the fetched blob), never a void action: these are evidence, not
 * a draft set the manager edits here (a retake happens at capture time, in
 * `PhotoCapture`). This is deliberately **not** the paired side-by-side
 * comparison, which `use-cases.md` §9.1 keeps in the second phase — it is
 * the minimum that makes the photos usable as evidence at all before P14's
 * WhatsApp send exists.
 *
 * A failed read degrades to its own message (W-56), never to "no photos":
 * "couldn't load" and "none were taken" are different facts, and the second
 * is the one that tells the manager there is nothing to compare against
 * (F-2.6's own Accept clause for a missing handover set).
 */
export interface ConditionPhotosProps {
  leaseId: string;
  kind: Extract<AttachmentKind, "condition_handover" | "condition_return">;
  /** Shown when the read succeeds and finds none — e.g. "No handover photos were taken on this lease." */
  emptyText: string;
}

export function ConditionPhotos({ leaseId, kind, emptyText }: ConditionPhotosProps) {
  const api = useApi();
  const attachmentsQuery = useQuery({
    queryKey: ["attachments", "lease", leaseId],
    queryFn: () =>
      api.get<ListAttachmentsResponse>(
        `/api/attachment?${new URLSearchParams({ subjectType: "lease", subjectId: leaseId }).toString()}`,
      ),
  });
  const attachmentsState = useQueryState(attachmentsQuery);

  const [urls, setUrls] = useState<Record<string, string>>({});
  const [viewingId, setViewingId] = useState<string | null>(null);

  // The blob URLs backing `urls`/`viewingId` are revoked when their
  // thumbnails unmount — drop the ids pointing at them when this gallery's
  // own subject changes, so the lightbox can never be handed a revoked URL.
  useEffect(() => {
    setUrls({});
    setViewingId(null);
  }, [leaseId, kind]);

  if (attachmentsState.kind === "error") {
    return (
      <QueryStateFailure
        error={attachmentsState.error}
        retry={attachmentsState.retry}
        of="these photos"
      />
    );
  }

  const photos = (attachmentsQuery.data ?? []).filter((a) => a.kind === kind);
  const viewingUrl = viewingId !== null ? urls[viewingId] : undefined;

  if (attachmentsQuery.isPending) {
    return <p className="text-body-sm text-ink-muted">Loading…</p>;
  }

  if (photos.length === 0) {
    return <p className="text-body text-ink-secondary">{emptyText}</p>;
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-3">
        {photos.map((photo, index) => (
          <AttachmentThumbnail
            key={photo.id}
            attachmentId={photo.id}
            sizeBytes={photo.sizeBytes}
            label={`Photo ${(index + 1).toString()} of ${photos.length.toString()}`}
            onLoaded={(url) => setUrls((u) => ({ ...u, [photo.id]: url }))}
            onView={() => setViewingId(photo.id)}
          />
        ))}
      </div>
      {viewingId !== null && viewingUrl !== undefined ? (
        <AttachmentLightbox
          url={viewingUrl}
          title="Condition photo"
          alt="Condition photo, full size"
          onClose={() => setViewingId(null)}
        />
      ) : null}
    </>
  );
}
