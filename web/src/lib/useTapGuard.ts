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
  const movedAt = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    const element = list.current;
    if (element === null) return;
    let height = element.offsetHeight;
    const observer = new ResizeObserver(() => {
      if (element.offsetHeight === height) return;
      height = element.offsetHeight;
      movedAt.current = new Event("moved").timeStamp;
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [list]);
  return useCallback(
    (event) => event.detail === 0 || event.timeStamp - movedAt.current >= TAP_GUARD_MS,
    [],
  );
}
