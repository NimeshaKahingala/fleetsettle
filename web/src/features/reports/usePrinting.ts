import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

/**
 * True only while the browser is laying the page out for paper. `flushSync`
 * because the browser takes its copy as soon as `beforeprint` returns — an
 * ordinary state update would reach the screen after the page had printed.
 */
export function usePrinting(): boolean {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => flushSync(() => setPrinting(false));
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  return printing;
}
