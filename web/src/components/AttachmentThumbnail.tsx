import * as DialogPrimitive from "@radix-ui/react-dialog";
import { AlertCircle, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../design/primitives/Button.js";
import { useApi } from "../lib/ApiContext.js";
import { cn } from "../lib/cn.js";
import { rememberOpener, returnFocus } from "../lib/returnFocus.js";
import { useCloseWatcherDismiss } from "../lib/useCloseWatcherDismiss.js";

/**
 * A7/GAP-16 — extracted from `ReceiptSheet` (GAP-241) so the lease
 * condition-photo surface (`ConditionPhotos`) and the expense receipt
 * surface share one fetch-through-the-Worker thumbnail and one lightbox
 * rather than two copies that drift. Every byte is streamed through the
 * Worker, never a public or presigned URL (decisions 1–2): `business_id`
 * is re-checked on every request, so no fetched copy outlives its own
 * authorisation check.
 */

function validateImageBlob(blob: Blob): Promise<void> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(blob).then((bitmap) => {
      bitmap.close();
    });
  }

  return new Promise((resolve, reject) => {
    const image = new Image();
    let previewUrl: string | null = URL.createObjectURL(blob);

    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      if (previewUrl !== null) URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    };

    image.onload = () => {
      cleanup();
      resolve();
    };
    image.onerror = () => {
      cleanup();
      reject(new Error("Image could not be decoded"));
    };
    image.src = previewUrl;
  });
}

function logThumbnailFailure({
  msg,
  attachmentId,
  expectedSizeBytes,
  actualSizeBytes,
  responseContentType,
  blobContentType,
}: {
  msg: string;
  attachmentId: string;
  expectedSizeBytes: number;
  actualSizeBytes: number;
  responseContentType: string | null;
  blobContentType: string;
}) {
  if (import.meta.env.MODE === "production") return;

  console.warn(
    JSON.stringify({
      level: "warn",
      msg,
      attachmentId,
      expectedSizeBytes,
      actualSizeBytes,
      responseContentType,
      blobContentType,
    }),
  );
}

/**
 * One attachment's thumbnail. Fetched through the Worker, size-checked
 * against the metadata the server already gave (a network-truncated
 * response resolves without `fetch` ever throwing — GAP-112 — so the only
 * way to catch it is to compare what arrived against the stated size), then
 * decode-validated before it is shown. `label` is the accessible name; the
 * same blob URL is handed up via `onLoaded` so the lightbox re-displays it
 * without a second fetch.
 */
export function AttachmentThumbnail({
  attachmentId,
  sizeBytes,
  label,
  onLoaded,
  onView,
}: {
  attachmentId: string;
  sizeBytes: number;
  label: string;
  onLoaded: (url: string) => void;
  onView: () => void;
}) {
  const api = useApi();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    setFailed(false);
    api
      .getBlob(`/api/attachment/${attachmentId}`)
      .then(async ({ blob, contentType }) => {
        if (cancelled) return;
        if (blob.size !== sizeBytes) {
          logThumbnailFailure({
            msg: "attachment thumbnail size mismatch",
            attachmentId,
            expectedSizeBytes: sizeBytes,
            actualSizeBytes: blob.size,
            responseContentType: contentType,
            blobContentType: blob.type,
          });
          setFailed(true);
          return;
        }

        try {
          await validateImageBlob(blob);
        } catch {
          if (cancelled) return;
          logThumbnailFailure({
            msg: "attachment thumbnail decode failed",
            attachmentId,
            expectedSizeBytes: sizeBytes,
            actualSizeBytes: blob.size,
            responseContentType: contentType,
            blobContentType: blob.type,
          });
          setFailed(true);
          return;
        }

        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
        onLoaded(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (objectUrl !== null) URL.revokeObjectURL(objectUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onLoaded is a fresh closure every render; keying the fetch on it would re-fetch every render
  }, [api, attachmentId, sizeBytes, attempt]);

  if (failed) {
    return (
      <div className="flex flex-col items-center gap-1">
        <div className="flex size-20 items-center justify-center rounded-sm border border-transparent bg-surface-sunken text-critical">
          <AlertCircle className="size-5" aria-hidden />
        </div>
        <button
          type="button"
          onClick={() => setAttempt((a) => a + 1)}
          className="flex min-h-11 min-w-11 items-center justify-center text-caption text-brand-ink"
        >
          Retry
        </button>
      </div>
    );
  }

  if (url === null) {
    return (
      <div className="flex size-20 items-center justify-center rounded-sm border border-transparent bg-surface-sunken">
        <RefreshCw className="size-5 animate-spin text-ink-secondary" aria-hidden />
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onView}
      aria-label={label}
      className="size-20 overflow-hidden rounded-sm border border-transparent bg-surface-sunken"
    >
      <img src={url} alt="" className="size-full object-cover" />
    </button>
  );
}

/**
 * A full-screen view of the one photo just tapped — reuses the blob the
 * thumbnail already fetched, never a second request. Built directly on
 * `@radix-ui/react-dialog` (the same primitive `Sheet`/`Dialog` wrap), not
 * a plain `createPortal`: this can be open at the same time as an outer
 * `Sheet`, and only Radix's own dialog stack keeps the topmost one
 * interactive while marking everything outside it inert. Registers a
 * close-watcher the same way `Sheet` does (§3.3), so the Android back
 * button closes it rather than leaving the app, and gives focus back to the
 * thumbnail the same way too (GAP-265). `onRemove` is optional:
 * receipts offer a void action, condition photos are evidence and do not.
 */
export function AttachmentLightbox({
  url,
  title,
  alt,
  removeLabel,
  onClose,
  onRemove,
}: {
  url: string;
  title: string;
  alt: string;
  removeLabel?: string;
  onClose: () => void;
  onRemove?: () => void;
}) {
  useCloseWatcherDismiss(true, (next) => {
    if (!next) onClose();
  });

  return (
    <DialogPrimitive.Root open onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/95" />
        <DialogPrimitive.Content
          onOpenAutoFocus={(event) => {
            rememberOpener(event.currentTarget as HTMLElement);
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus(event.currentTarget as HTMLElement);
          }}
          className="fixed inset-0 z-50 flex flex-col outline-none"
        >
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only" />
          <div className="flex justify-end p-4">
            <DialogPrimitive.Close
              aria-label={`Close ${title.toLowerCase()} view`}
              className={cn(
                "flex size-tap items-center justify-center rounded-full bg-white/10 text-white active:bg-white/20",
                // This view is always dark regardless of app theme, so the
                // focus ring is a literal white here (PR #103): the themed
                // --color-focus-ring is a dark navy in light mode, unreadable
                // against the permanent near-black overlay.
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-inset",
              )}
            >
              <X className="size-6" aria-hidden />
            </DialogPrimitive.Close>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-4">
            <img src={url} alt={alt} className="max-h-full max-w-full object-contain" />
          </div>
          {onRemove !== undefined && removeLabel !== undefined ? (
            <div className="p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
              <Button
                variant="outline"
                size="cta"
                onClick={onRemove}
                className="border-white/30 text-white active:bg-white/10"
              >
                {removeLabel}
              </Button>
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
