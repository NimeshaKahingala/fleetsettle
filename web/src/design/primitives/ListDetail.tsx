import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn.js";
import { useIsWide } from "../../lib/useIsWide.js";

export type Pane = "list" | "detail";

const PaneContext = createContext<Pane | null>(null);

/**
 * Which pane this is rendered in, while both are on screen; `null` everywhere
 * else, including inside a `ListDetail` on a narrow window. `Screen` reads it
 * to drop a detail's Back button, a list to mark its selected row.
 */
export function usePane(): Pane | null {
  return useContext(PaneContext);
}

export interface ListDetailProps {
  /** The list, as its own `Screen`. Its landmark name while both panes show is `listLabel`. */
  list: React.ReactNode;
  listLabel: string;
  /**
   * Identifies the record the URL names, `null` when it names none. The detail
   * is remounted when this changes, so a sheet, a typed reason or a chosen
   * advance can never carry over from one record to the next. Include the kind
   * where a list mixes several: `driver:…`, `customer:…`.
   */
  selectedKey: string | null;
  /** The selected record, as its own `Screen` (normally the router's `<Outlet />`). Not rendered while `selectedKey` is `null`. */
  detail: React.ReactNode;
  detailLabel: string;
  /** One sentence for the empty detail pane, saying what to choose. */
  emptyMessage: string;
}

/**
 * §14/M-46: a list and the record chosen from it, side by side from `lg`.
 * Below `lg` only one is on screen — the detail if the URL names a record,
 * otherwise the list — and it lays out as if this component were not there.
 *
 * **Usage.** Render it from a router layout route that wraps the list route
 * and its detail routes, so the list stays mounted from one record to the
 * next. Each pane holds an ordinary `Screen`, which brings its own app bar,
 * scroll region and action row; nothing about them is passed here. The list
 * marks its own selected row, with `aria-current` and something besides
 * colour. A detail's `onBack` must lead to the list, because `Screen` hides
 * it when the list is beside it: a route whose Back goes anywhere else
 * (a statement, a calendar, a form) belongs outside the layout route.
 *
 * **Choosing another row discards the detail without asking.** Put anything a
 * person types in a detail inside a sheet, which covers the list while it is
 * open. A field on the detail itself would lose its input to one click.
 *
 * **Crossing `lg`** keeps the visible panes' elements in place, so focus,
 * scroll position and typed input stay. Once a list has been shown beside a
 * detail it is hidden rather than unmounted when the window narrows — a form
 * open in one of its sheets would otherwise be thrown away. A window that has
 * never been wide never mounts the list behind a detail, and so never makes
 * its requests.
 */
export function ListDetail({
  list,
  listLabel,
  selectedKey,
  detail,
  detailLabel,
  emptyMessage,
}: ListDetailProps) {
  const wide = useIsWide();
  const [hasBeenWide, setHasBeenWide] = useState(wide);
  if (wide && !hasBeenWide) setHasBeenWide(true);

  const listActive = selectedKey === null;
  const listVisible = wide || listActive;
  const panes = usePaneFocus(wide, selectedKey);

  return (
    <div className="flex h-full min-h-0" onFocus={panes.rememberFocus}>
      {listVisible || hasBeenWide ? (
        <div
          ref={panes.listRef}
          {...(wide ? { role: "region", "aria-label": listLabel } : {})}
          data-inactive-pane={listVisible ? undefined : ""}
          className={cn(
            "h-full min-w-0 outline-none",
            wide ? "w-84 shrink-0 border-r border-line-hairline xl:w-96" : "flex-1",
            !listVisible && "hidden",
          )}
        >
          <PaneContext.Provider value={wide ? "list" : null}>{list}</PaneContext.Provider>
        </div>
      ) : null}
      {wide || !listActive ? (
        <div
          ref={panes.detailRef}
          {...(wide ? { role: "region", "aria-label": detailLabel } : {})}
          // `returnFocus`: on arriving here, focus goes to this heading, not the list's.
          data-chosen-pane={listActive ? undefined : ""}
          className="h-full min-w-0 flex-1 outline-none"
        >
          {listActive ? (
            <div className="flex h-full items-center justify-center p-8">
              <p className="max-w-xs text-center text-body text-ink-secondary">{emptyMessage}</p>
            </div>
          ) : (
            <PaneContext.Provider key={selectedKey} value={wide ? "detail" : null}>
              {detail}
            </PaneContext.Provider>
          )}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Catches focus when the control holding it goes away: a list row as the
 * window narrows onto a detail, a detail's Back button as it widens, anything
 * in a detail that Back in the browser closes while the list is beside it. It
 * goes to the pane now showing the active content, not to `<body>`, which
 * would send the next Tab to the top of the page.
 *
 * A sheet opened from the list and closed after the window narrowed is the
 * same case one step later: the control it would give focus back to is hidden.
 * `Sheet` recognises that by `data-inactive-pane` and leaves the move to this.
 *
 * On a narrow window a route change is left alone — one screen replacing
 * another there is what every other route does, and `useScreenFocus` moves
 * focus for all of them.
 */
function usePaneFocus(wide: boolean, selectedKey: string | null) {
  const listRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  const wasWide = useRef(wide);
  const listHidden = !wide && selectedKey !== null;

  useLayoutEffect(() => {
    const crossed = wasWide.current !== wide;
    wasWide.current = wide;
    if (!crossed && !wide) return;

    const last = lastFocused.current;
    if (last === null) return;
    const gone = !last.isConnected || (listHidden && listRef.current?.contains(last) === true);
    // Something else holding focus (an open sheet, the navigation) keeps it.
    const { activeElement } = document;
    if (!gone || (activeElement !== document.body && activeElement !== last)) return;

    focusPane(selectedKey === null ? listRef.current : detailRef.current);
  }, [wide, selectedKey, listHidden]);

  useEffect(() => {
    if (!listHidden) return undefined;
    let timer: number | undefined;
    // A sheet is a child of `<body>`, so its removal is seen here. The wait
    // lets it finish handing focus back first.
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const dropped =
          document.activeElement === document.body &&
          document.querySelector('[role="dialog"]') === null;
        if (dropped && listRef.current?.contains(lastFocused.current) === true) {
          focusPane(detailRef.current);
        }
      });
    });
    observer.observe(document.body, { childList: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [listHidden]);

  return {
    listRef,
    detailRef,
    rememberFocus: (event: React.FocusEvent<HTMLElement>) => {
      // React also reports focus from portals; a sheet is not in either pane.
      if (event.currentTarget.contains(event.target)) lastFocused.current = event.target;
    },
  };
}

function focusPane(pane: HTMLDivElement | null): void {
  if (pane === null) return;
  pane.tabIndex = -1;
  pane.focus({ preventScroll: true });
}
