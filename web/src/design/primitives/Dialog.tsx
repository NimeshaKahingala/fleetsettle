import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "../../lib/cn.js";
import { iconButton } from "../../lib/iconButton.js";
import { rememberOpener, returnFocus } from "../../lib/returnFocus.js";
import { useSavesHeld } from "../../lib/savesHeld.js";
import { useIsCovered } from "../../lib/signedOutCover.js";
import { Button } from "./Button.js";
import { NotRefreshed } from "./NotRefreshed.js";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: React.ReactNode;
  /** Rendered bottom-anchored; the confirm action, then cancel below it — never side by side (§4.3: destructive never adjacent to confirm). */
  footer?: React.ReactNode;
}

/**
 * §6.1 `Dialog`: centre modal, reserved for **INV-1, INV-17 and M-10
 * confirms only** — three call sites in the whole app, never a general
 * "are you sure". Everything else is a `Sheet`.
 *
 * On closing, focus goes back to the button that opened it only if that button
 * has `aria-haspopup="dialog"`: put it on one that does nothing but open this.
 * Never put it on one that saves, whose refusal is what opened the dialog; focus
 * then goes to the sheet or heading around it (`returnFocus` has the reason).
 */
export function Dialog({
  open: isOpen,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: DialogProps) {
  // Signed out, it goes with the screen it is about (M-28).
  const open = useIsCovered() ? false : isOpen;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <DialogPrimitive.Content
          onOpenAutoFocus={(event) => {
            rememberOpener(event.currentTarget as HTMLElement);
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus(event.currentTarget as HTMLElement, { onlyToDialogOpener: true });
          }}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 w-[calc(100%-32px)] max-w-sm -translate-x-1/2 -translate-y-1/2",
            "rounded-md border border-line-hairline bg-surface p-4 outline-none",
          )}
        >
          <div className="flex items-start justify-between gap-4">
            <DialogPrimitive.Title className="text-title text-ink-primary">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close aria-label="Close" className={iconButton}>
              <X className="size-5" aria-hidden />
            </DialogPrimitive.Close>
          </div>
          {description !== undefined ? (
            <DialogPrimitive.Description className="mt-1 text-body-sm text-ink-muted">
              {description}
            </DialogPrimitive.Description>
          ) : (
            <DialogPrimitive.Description className="sr-only" />
          )}
          {children !== undefined ? <div className="mt-3">{children}</div> : null}
          {/* gap-4 (16px): the confirm action is sometimes `destructive`, which needs
              16px of separation from the button below it, not the ordinary 8px. */}
          {footer !== undefined ? <div className="mt-4 flex flex-col gap-4">{footer}</div> : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** The two-button footer shape every Dialog confirm uses: primary action on top, a plain cancel below — stacked, never side by side, so a mis-tap can't hit the destructive one (§4.3). */
export function DialogConfirmFooter({
  confirmLabel,
  onConfirm,
  onCancel,
  variant = "primary",
  confirmDisabled = false,
  saves = true,
}: {
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  variant?: "primary" | "destructive";
  /** e.g. a required reason field not yet filled in (`RequestQueueScreen`'s decline sheet) — the confirm stays visible but inert rather than submitting an empty value the server would 400 on anyway. */
  confirmDisabled?: boolean;
  /** False if confirming saves nothing (`Button`). */
  saves?: boolean;
}) {
  const { heldBy } = useSavesHeld();
  return (
    <>
      {/* The row of the form behind says it too, but cannot be read or tapped from here. */}
      {saves && heldBy.length > 0 ? (
        <div className="-mx-4">
          <NotRefreshed place="sheet" reads={heldBy} />
        </div>
      ) : null}
      <Button
        size="cta"
        variant={variant}
        onClick={onConfirm}
        disabled={confirmDisabled}
        saves={saves}
      >
        {confirmLabel}
      </Button>
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </>
  );
}
