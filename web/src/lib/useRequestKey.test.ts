import { renderHook } from "@testing-library/react";
import { expect, test } from "vitest";
import { UUID_RE } from "../test/requestKey.js";
import { useRequestKey } from "./useRequestKey.js";

function renderKey() {
  return renderHook(({ open }) => useRequestKey(open), { initialProps: { open: true } });
}

test("GAP-274: every send from one opening carries the same key, across re-renders", () => {
  const { result, rerender } = renderKey();
  const first = result.current();
  expect(first).toMatch(UUID_RE);
  rerender({ open: true });
  expect(result.current()).toBe(first);
});

test("GAP-274: a tap while the sheet is closing still carries the key just used", () => {
  const { result, rerender } = renderKey();
  const first = result.current();
  rerender({ open: false });
  expect(result.current()).toBe(first);
});

test("GAP-274: opening the sheet again is a new entry with a new key", () => {
  const { result, rerender } = renderKey();
  const first = result.current();
  rerender({ open: false });
  rerender({ open: true });
  expect(result.current()).toMatch(UUID_RE);
  expect(result.current()).not.toBe(first);
});
