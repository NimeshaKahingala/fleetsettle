import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { isUpdateReady, reloadApp, subscribeToUpdate } from "../../lib/appUpdate.js";
import { hasUploadingPhoto, subscribeToUploads } from "../../lib/attachmentUploader.js";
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
 * Not drawn while a write is unanswered, paused ones included, or a photo is
 * on its way: both live only in this tab. The words beside it stay as they are,
 * so an ordinary save is not announced and moves nothing.
 */
function ReloadButton() {
  const queryClient = useQueryClient();
  const saving = useIsMutating() > 0;
  const uploading = useSyncExternalStore(subscribeToUploads, hasUploadingPhoto);
  if (saving || uploading) return null;
  return (
    <Button
      variant="outline"
      className="shrink-0"
      onClick={() => {
        // Asked again at the tap: something may have started since this was drawn.
        const busy = queryClient.isMutating() > 0 || hasUploadingPhoto();
        if (!busy && entryOnScreen() === null && isOnline()) reloadApp();
      }}
    >
      Reload the app
    </Button>
  );
}

export interface UpdatePromptProps {
  /** True when no tab bar follows it, so it is what must clear the phone's home indicator. */
  lowest: boolean;
}

/**
 * M-55 `UpdatePrompt`: says a newer version is out, and reloads only when
 * asked. A row of its own under the content, never over it: what is above
 * keeps its place, where a row at the top would push "Paid in full" out from
 * under a finger (M-50).
 *
 * - On a screen that takes an entry it is not drawn at all. Its arrival would
 *   lift the save button to where a field had been.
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
  const shown = ready && entry !== "page";

  return (
    <div
      className={cn(
        "shrink-0",
        shown &&
          "flex min-h-14 items-center gap-3 border-t border-line-hairline bg-surface px-4 py-1.5 lg:justify-center",
        shown && lowest && "pb-[max(6px,env(safe-area-inset-bottom))]",
      )}
    >
      {/* Always in the page: a live region added together with its words is often not read out. */}
      <p aria-live="polite" className="min-w-0 flex-1 text-body-sm text-ink-primary lg:flex-none">
        {!shown
          ? null
          : online
            ? "A new version is ready."
            : "A new version is ready. Reload when you're back online."}
      </p>
      {shown && online && entry === null ? <ReloadButton /> : null}
    </div>
  );
}
