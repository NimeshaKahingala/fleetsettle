import type { AttachmentSubjectType } from "@fleetsettle/shared/schemas";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { isUpdateReady, reloadApp, subscribeToUpdate } from "../../lib/appUpdate.js";
import {
  failedPhotoSubject,
  hasUploadingPhoto,
  subscribeToUploads,
} from "../../lib/attachmentUploader.js";
import { cn } from "../../lib/cn.js";
import { entryOnScreen, subscribeToPage } from "../../lib/entryOnScreen.js";
import { Button } from "./Button.js";

const subscribeToNothing = () => () => undefined;
const nothing = () => null;

const isOnline = () => navigator.onLine;
function subscribeToOnline(listener: () => void): () => void {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/**
 * A tap sooner than this after the button appears was aimed at what stood there
 * before: the row lifts a screen's bottom button, and lands where it was. Half
 * a second is what Chrome and Firefox hold back their own permission buttons.
 */
const TAP_GUARD_MS = 500;

function ReloadButton() {
  const queryClient = useQueryClient();
  const appearedAt = useRef(Number.POSITIVE_INFINITY);
  useEffect(() => {
    // Read off an event, so that it is the same clock as the tap it is compared with.
    appearedAt.current = new Event("appeared").timeStamp;
  }, []);
  return (
    <Button
      variant="outline"
      className="shrink-0"
      onClick={(event) => {
        // `detail` is 0 for a key or a screen reader, which chose this button by name.
        if (event.detail > 0 && event.timeStamp - appearedAt.current < TAP_GUARD_MS) return;
        // Asked again at the tap: something may have started since this was drawn.
        const busy = queryClient.isMutating() > 0 || hasUploadingPhoto();
        if (!busy && entryOnScreen() === null && isOnline()) reloadApp();
      }}
    >
      Reload the app
    </Button>
  );
}

/**
 * Not drawn while a write is unanswered, paused ones included, or a photo is
 * on its way: both live only in this tab. The words beside it stay as they are,
 * so an ordinary save is not announced and moves nothing.
 */
function ReloadWhenIdle() {
  const saving = useIsMutating() > 0;
  const uploading = useSyncExternalStore(subscribeToUploads, hasUploadingPhoto);
  return saving || uploading ? null : <ReloadButton />;
}

/** A photo that failed can be sent again only from this tab, so the person is told and chooses. */
function photoWords(subject: AttachmentSubjectType): string {
  return subject === "expense"
    ? "A receipt photo has not been sent, and reloading loses it. Send it again from the receipts on its vehicle or trip."
    : "A photo has not been sent, and reloading loses it.";
}

export interface UpdatePromptProps {
  /** True when no tab bar follows it, so it is what must clear the phone's home indicator. */
  lowest: boolean;
}

/**
 * M-55 `UpdatePrompt`: says a newer version is out, and reloads only when
 * asked. A row of its own, never over anything: at the foot of the content,
 * where a row at the top would push "Paid in full" out from under a finger
 * (M-50).
 *
 * - On a screen that takes an entry it is not drawn. Its arrival would lift the
 *   save button to where a field had been. Once a save there has been refused
 *   it says why that may be, without a button, and at the top: there it moves
 *   the fields and leaves the save button where it is.
 * - Behind an open sheet or dialog the row is there without its button.
 * - Offline it has no button: a reload would come back with nothing to show.
 */
export function UpdatePrompt({ lowest }: UpdatePromptProps) {
  const ready = useSyncExternalStore(subscribeToUpdate, isUpdateReady);
  const entry = useSyncExternalStore(
    ready ? subscribeToPage : subscribeToNothing,
    ready ? entryOnScreen : nothing,
  );
  const online = useSyncExternalStore(subscribeToOnline, isOnline);
  const failedPhoto = useSyncExternalStore(subscribeToUploads, failedPhotoSubject);
  const shown = ready && entry !== "page";
  const refused = shown && entry === "refused";
  const warnsOfPhoto = shown && !refused && online && failedPhoto !== null;

  let words: string | null = null;
  if (refused) {
    words = "A new version is ready. This may not save until you leave this screen and reload.";
  } else if (warnsOfPhoto) words = `A new version is ready. ${photoWords(failedPhoto)}`;
  else if (shown) {
    words = online
      ? "A new version is ready."
      : "A new version is ready. Reload when you're back online.";
  }

  return (
    <div
      className={cn(
        "shrink-0",
        shown &&
          "flex min-h-14 items-center gap-x-3 gap-y-2 border-line-hairline bg-surface px-4 py-1.5 lg:justify-center",
        shown && (refused ? "order-first border-b" : "border-t"),
        warnsOfPhoto && "max-lg:flex-col max-lg:items-stretch",
        shown && !refused && lowest && "pb-[max(6px,env(safe-area-inset-bottom))]",
      )}
    >
      {/* Always in the page: a live region added together with its words is often not read out. */}
      <p aria-live="polite" className="min-w-0 flex-1 text-body-sm text-ink-primary lg:flex-none">
        {words}
      </p>
      {shown && online && entry === null ? <ReloadWhenIdle /> : null}
    </div>
  );
}
