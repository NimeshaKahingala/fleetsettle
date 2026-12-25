import { cn } from "../../lib/cn.js";

/** One Home read, as its pane sees it: where the read has got to, and how many rows it gave. */
export interface PaneRead {
  state: { kind: "idle" | "pending" | "error" | "ready" };
  count: number;
}

/** A failed read counts: its notice and retry are drawn in the pane (never nothing, W-56). */
export function paneHasContent(reads: PaneRead[]): boolean {
  return reads.some((read) => read.count > 0 || read.state.kind === "error");
}

/**
 * UI §14, M-47: waiting work sits beside the primary pane unless every
 * primary read has answered and there is nothing to do there. A read still on
 * its way is not an empty one: treating it so would put rent rows where the
 * day cards are about to land.
 */
export function waitingWorkBeside(primary: PaneRead[]): boolean {
  return paneHasContent(primary) || primary.some((read) => read.state.kind !== "ready");
}

/**
 * The columns are the same whichever answer the rule above gives, so the
 * primary pane, where days are confirmed and money is recorded, never moves
 * sideways under the pointer. Only waiting work changes column, and its rows
 * only navigate.
 *
 * Classes only, on the same elements in the same order, so neither a refetch
 * nor crossing `lg` remounts a card with something half-entered in it.
 *
 * The secondary pane is not sticky: with three sections it is taller than a
 * laptop screen, and a stuck pane keeps its own end out of view until the
 * primary pane has been scrolled to the bottom.
 */
export function homeLayoutClass(beside: boolean): string {
  return cn(
    "grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(20rem,0.85fr)] lg:items-start lg:gap-x-6",
    !beside && "lg:*:col-start-1",
  );
}
