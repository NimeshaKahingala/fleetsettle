import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

/**
 * True only while the browser is laying the page out for paper. `flushSync`
 * because the browser takes its copy as soon as `beforeprint` returns — an
 * ordinary state update would reach the screen after the page had printed.
 * The media query covers what never sends `beforeprint`: a browser's print
 * preview tools, and the end-to-end tests.
 */
export function usePrinting(): boolean {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => flushSync(() => setPrinting(false));
    const paper = window.matchMedia("print");
    const follow = () => flushSync(() => setPrinting(paper.matches));
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    paper.addEventListener("change", follow);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
      paper.removeEventListener("change", follow);
    };
  }, []);
  return printing;
}
