import { useCallback, useEffect, useRef, type MouseEvent, type RefObject } from "react";

/**
 * A tap sooner than this after a button appears was aimed at what stood there
 * before: its row lifts a screen's bottom button, and lands where it was. Half
 * a second is a judgement, not a measurement.
 */
const TAP_GUARD_MS = 500;

/** M-55: for a button that arrives by itself. Whether a tap on it was meant for it. */
export function useTapGuard(): (event: MouseEvent) => boolean {
  const appearedAt = useRef(Number.POSITIVE_INFINITY);
  useEffect(() => {
    // Read off an event, so that it is the same clock as the tap it is compared with.
    appearedAt.current = new Event("appeared").timeStamp;
  }, []);
  // `detail` is 0 for a key or a screen reader, which chose this button by name.
  return useCallback(
    (event) => event.detail === 0 || event.timeStamp - appearedAt.current >= TAP_GUARD_MS,
    [],
  );
}

/**
 * The same for what stands in a list that grows or shrinks by itself: a tap
 * that soon after was aimed at what was there before.
 */
export function useMovedGuard(list: RefObject<HTMLElement | null>): (event: MouseEvent) => boolean {
  const last = useRef({ height: 0, movedAt: Number.NEGATIVE_INFINITY });
  const look = useCallback(() => {
    const height = list.current?.offsetHeight ?? 0;
    if (height !== last.current.height) {
      last.current = { height, movedAt: new Event("moved").timeStamp };
    }
  }, [list]);
  useEffect(() => {
    if (list.current === null) return;
    last.current.height = list.current.offsetHeight;
    const observer = new ResizeObserver(look);
    observer.observe(list.current);
    return () => {
      observer.disconnect();
    };
  }, [list, look]);
  return useCallback(
    (event) => {
      // A tap can come before the observer has been told.
      look();
      return event.detail === 0 || event.timeStamp - last.current.movedAt >= TAP_GUARD_MS;
    },
    [look],
  );
}
