import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { focusNewScreen } from "../lib/returnFocus.js";
import { WIDE_QUERY } from "../lib/useIsWide.js";

/**
 * GAP-265/M-54: on a change of screen, keyboard focus goes to the new screen's
 * heading. Called once, from the root layout.
 *
 * A new screen is a different route, or the same route for another record. The
 * match's `id` says exactly that: it is the route and its path params, and
 * leaves out the search, so another month or a sort is the same screen.
 *
 * The exception is choosing a record in a `ListDetail` that shows both panes.
 * The list the person is working in has not gone anywhere, so neither does
 * focus. Below `lg` the record replaces the list, and is a new screen.
 *
 * Reads the committed match, not `location`, which moves before anything is drawn.
 */
export function useScreenFocus(): void {
  const screen = useRouterState({ select: ({ matches }) => matches.at(-1)?.id });
  // Root, layout route, screen. Without a layout route there is no third match.
  const panes = useRouterState({
    select: ({ matches }) => (matches.length > 2 ? matches[1]?.routeId : undefined),
  });
  const last = useRef({ screen, panes });

  useEffect(() => {
    const from = last.current;
    last.current = { screen, panes };
    if (from.screen === undefined || from.screen === screen) return;
    const bothPanesShown = window.matchMedia(WIDE_QUERY).matches;
    if (bothPanesShown && panes !== undefined && panes === from.panes) return;
    focusNewScreen();
  }, [screen, panes]);
}
