import { cn } from "../../lib/cn.js";

/** Fewer than this is about one laptop screen as a single stack; splitting it only makes two short columns. */
const MIN_ENTRIES_FOR_PANES = 4;

/**
 * UI §14, M-47: Home splits into two panes at `lg` only when each pane has
 * something in it and there are at least four entries between them. An entry
 * is one thing drawn on the screen: an alert, a card, a row, or the notice
 * for a read that failed (never nothing, W-56).
 */
export function homeHasPanes(primaryEntries: number, secondaryEntries: number): boolean {
  return (
    primaryEntries > 0 &&
    secondaryEntries > 0 &&
    primaryEntries + secondaryEntries >= MIN_ENTRIES_FOR_PANES
  );
}

/**
 * Classes only, on the same elements in the same order. Everything `lg:` here
 * is appearance, so crossing the breakpoint, or a refetch that changes the
 * answer above, never remounts a card with something half-entered in it.
 *
 * The stack is 640px, what every other screen gives its rows inside `Screen`'s
 * default measure. The secondary pane is not sticky: with three sections it is
 * taller than a laptop screen, and a stuck pane keeps its own end out of view
 * until the primary pane has been scrolled to the bottom.
 */
export function homeLayoutClass(panes: boolean): string {
  return cn(
    "grid grid-cols-1 gap-4",
    panes
      ? "lg:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)] lg:items-start lg:gap-x-6"
      : "lg:mx-auto lg:max-w-160",
  );
}
