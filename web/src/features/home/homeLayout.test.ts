import { expect, test } from "vitest";
import { homeLayoutClass, paneHasContent, waitingWorkBeside, type PaneRead } from "./homeLayout.js";

const answered = (count: number): PaneRead => ({ state: { kind: "ready" }, count });
const failed: PaneRead = { state: { kind: "error" }, count: 0 };
const pending: PaneRead = { state: { kind: "pending" }, count: 0 };

test.each([
  { what: "nothing", reads: [answered(0), answered(0)], content: false },
  { what: "one row", reads: [answered(0), answered(1)], content: true },
  { what: "a failed read", reads: [answered(0), failed], content: true },
  { what: "a read still on its way", reads: [answered(0), pending], content: false },
])("M-47: a pane with $what has content: $content", ({ reads, content }) => {
  expect(paneHasContent(reads)).toBe(content);
});

test.each([
  { what: "one alert", reads: [answered(1), answered(0), answered(0)], beside: true },
  { what: "a failed primary read", reads: [answered(0), failed, answered(0)], beside: true },
  { what: "a primary read not in yet", reads: [answered(0), answered(0), pending], beside: true },
  { what: "nothing to do", reads: [answered(0), answered(0), answered(0)], beside: false },
])("M-47: with $what, waiting work sits beside: $beside", ({ reads, beside }) => {
  expect(waitingWorkBeside(reads)).toBe(beside);
});

test("M-47: the columns are the same either way, so the primary pane cannot move sideways", () => {
  const columns = (beside: boolean) =>
    homeLayoutClass(beside)
      .split(" ")
      .filter((name) => /grid-cols|gap|max-w|mx-/.test(name));
  expect(columns(true)).toEqual(columns(false));
});
