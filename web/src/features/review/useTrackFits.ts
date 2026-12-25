import { useCallback, useState } from "react";

/** Under this many CSS px every bar is a stub at its minimum length, whatever its amount. */
const MIN_TRACK_PX = 32;

/**
 * Whether the bars have room to say anything. Measured rather than left to a
 * container query, because two things in different places must agree on it:
 * the bars themselves, and the key that promises they share a scale.
 */
export function useTrackFits() {
  const [fits, setFits] = useState(true);
  const trackRef = useCallback((track: HTMLSpanElement | null) => {
    if (track === null) return;
    const observer = new ResizeObserver(() => {
      setFits(track.getBoundingClientRect().width >= MIN_TRACK_PX);
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, []);
  return { fits, trackRef };
}
