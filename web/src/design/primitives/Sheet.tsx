import type { QueryKey } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useCallback, useRef } from "react";
import { Drawer } from "vaul";
import { cn } from "../../lib/cn.js";
import { iconButton } from "../../lib/iconButton.js";
import { rememberOpener, returnFocus } from "../../lib/returnFocus.js";
import { useIsCovered } from "../../lib/signedOutCover.js";
import { useCloseWatcherDismiss } from "../../lib/useCloseWatcherDismiss.js";
import { useMovedGuard } from "../../lib/useTapGuard.js";
import { HoldsSaves } from "./HoldsSaves.js";
import { NotRefreshed } from "./NotRefreshed.js";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  className?: string;
  /**
   * M-28: the reads that what it sends comes from, filled in or unseen. While
   * one is old its Save waits, and it says why under its title, because the
   * screen's own row is behind it. Not for a figure it only shows: that says
   * so itself (`MayBeOld`). What each sheet names is listed in
   * `sheetsOnOldFigures.test.ts`.
   */
  heldBy?: readonly QueryKey[];
  /** For a sheet that is a list to look at: the reads it shows. It says when they are old, and nothing waits. */
  showsFrom?: readonly QueryKey[];
  /**
   * What must stay where it is, at the foot of the sheet: buttons that record
   * money, under a list that changes by itself. The rest, with the row that
   * says it is old, scrolls in what the foot leaves. All of that gives way
   * first, so nothing in it can move the foot (M-50).
   */
  foot?: React.ReactNode;
  /**
   * With `foot`: a tap above it was let go, because the list had just moved.
   * What was chosen before must go too: the next tap, on the foot, is meant
   * for what the person believes they have just chosen.
   */
  onLetGo?: () => void;
}

/**
 * What scrolls above a sheet's `foot`. Nothing in it is `sticky`: on a small
 * screen the row would cover the list it is about. The row comes in at the
 * top, so that is scrolled to when it does. Right after anything there has
 * moved the rest, a tap is let go.
 */
function AboveFoot({
  reads,
  onLetGo,
  children,
}: Readonly<{
  reads: readonly QueryKey[] | undefined;
  onLetGo: (() => void) | undefined;
  children: React.ReactNode;
}>) {
  const part = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const isMeant = useMovedGuard(content);
  const showRow = useCallback(() => {
    if (part.current !== null) part.current.scrollTop = 0;
  }, []);
  return (
    <div
      ref={part}
      data-above-foot
      className="min-h-24 overflow-y-auto"
      onClickCapture={(event) => {
        if (isMeant(event)) return;
        event.stopPropagation();
        onLetGo?.();
      }}
    >
      <div ref={content}>
        {reads !== undefined ? (
          <NotRefreshed place="sheet" reads={reads} onComes={showRow} />
        ) : null}
        <div className="px-4">{children}</div>
      </div>
    </div>
  );
}

/**
 * §6.1 `Sheet`: bottom sheet, drag-to-dismiss **plus** a visible close
 * button (M-23) — a drag gesture alone is not discoverable, and a sheet
 * with no visible way out is a dead end for anyone who doesn't know to
 * swipe. Focus trap, `aria-modal` and focus restore come from vaul's
 * underlying Radix Dialog; the mobile history-back behaviour (§3.3) is
 * `useCloseWatcherDismiss`, layered on top rather than reimplemented here.
 *
 * From `md` it is centred and capped at the measure `Screen` gives a form
 * (M-45), so a sheet's fields are never wider than the same fields on a page.
 *
 * `autoFocus` is **not** vaul's default and must not be removed (GAP-50).
 * vaul ships `autoFocus: false`, which calls `preventDefault()` on Radix's
 * open-auto-focus so that a drawer opening on a phone does not summon the
 * keyboard. The cost is that focus never enters the drawer: it stays on the
 * trigger, which Radix has just marked `aria-hidden` along with the rest of
 * the background, and Chrome refuses — *"Blocked aria-hidden on an element
 * because its descendant retained focus"* — leaving the whole background
 * exposed to a screen reader while a modal sheet is open. The claim above
 * about focus restore was untrue for the same reason: with focus never moved
 * in, there was nothing to move back, so closing dropped it to `<body>` and
 * a keyboard user lost their place. Both are covered by
 * `e2e/sheet-a11y.spec.ts`, which needs a real browser — jsdom has no
 * accessibility tree, and headless Chromium only computes one when asked.
 *
 * On closing, focus goes back to the opener, or to the nearest thing to it
 * that is still there (GAP-252): `returnFocus` has the order.
 */
export function Sheet({
  open: isOpen,
  onOpenChange,
  title,
  description,
  children,
  className,
  heldBy,
  showsFrom,
  foot,
  onLetGo,
}: SheetProps) {
  // Signed out, what it shows goes with the screen's figures (M-28).
  const open = useIsCovered() ? false : isOpen;
  const reads = heldBy ?? showsFrom;
  useCloseWatcherDismiss(open, onOpenChange);

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} autoFocus>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 bg-black/40" />
        <Drawer.Content
          onOpenAutoFocus={(event) => {
            rememberOpener(event.currentTarget as HTMLElement);
          }}
          // Radix would focus its own `triggerRef`, which only a
          // `Dialog.Trigger` sets. Every sheet here is opened by a button
          // elsewhere driving `open`, so left to itself it focuses nothing.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus(event.currentTarget as HTMLElement);
          }}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 flex max-h-[90svh] flex-col md:mx-auto md:max-w-2xl rounded-t-lg bg-surface shadow-sheet outline-none",
            className,
          )}
        >
          <Drawer.Handle className="mx-auto mt-3 h-1.5 w-10 shrink-0 rounded-full bg-line-strong" />
          <div className="flex items-start justify-between gap-4 px-4 pt-3">
            <div className="min-w-0">
              <Drawer.Title className="text-title text-ink-primary">{title}</Drawer.Title>
              {/* Radix Dialog expects a description for aria-describedby; an
                  empty, visually-hidden fallback satisfies that without
                  requiring every call site to write one (most don't need
                  visible supporting text per §6.1's spec) or duplicating
                  the title as its own description. */}
              {description !== undefined ? (
                <Drawer.Description className="text-body-sm text-ink-muted">
                  {description}
                </Drawer.Description>
              ) : (
                <Drawer.Description className="sr-only" />
              )}
            </div>
            <Drawer.Close aria-label="Close" className={iconButton}>
              <X className="size-5" aria-hidden />
            </Drawer.Close>
          </div>
          <HoldsSaves heldBy={heldBy}>
            {foot === undefined ? (
              <>
                {reads !== undefined ? <NotRefreshed place="sheet" reads={reads} /> : null}
                <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-2">
                  {children}
                </div>
              </>
            ) : (
              // All of it scrolls only when even the least of the upper part does not fit.
              // That part is then at its least with the row and without, so nothing moves either.
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto [overflow-anchor:none] pb-[max(16px,env(safe-area-inset-bottom))] pt-2">
                <AboveFoot reads={reads} onLetGo={onLetGo}>
                  {children}
                </AboveFoot>
                <div className="shrink-0 px-4">{foot}</div>
              </div>
            )}
          </HoldsSaves>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
