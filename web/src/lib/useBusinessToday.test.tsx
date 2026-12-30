import { act, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useBusinessToday, useDateAtOpening } from "./useBusinessToday.js";

// Midnight in Colombo is 18:30 UTC.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T18:29:59Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

const at = (iso: string) => vi.setSystemTime(new Date(iso));
const Today = () => <p>{useBusinessToday()}</p>;

test.each([
  ["a tap", () => document.body.click()],
  ["coming back to the tab", () => document.dispatchEvent(new Event("visibilitychange"))],
  ["the window taking focus", () => window.dispatchEvent(new Event("focus"))],
])("GAP-271: a screen left open has the new date after 18:30 UTC, on %s", (_what, act_) => {
  render(<Today />);
  act(act_);
  expect(screen.getByText("2026-12-31")).toBeInTheDocument();
  at("2026-12-31T18:30:00Z");
  act(act_);
  expect(screen.getByText("2027-01-01")).toBeInTheDocument();
});

test("GAP-271: from 18:30 to 24:00 UTC it is already the new date, and midnight UTC changes nothing", () => {
  render(<Today />);
  for (const iso of [
    "2026-12-31T18:30:00Z",
    "2026-12-31T21:00:00Z",
    "2026-12-31T23:59:59Z",
    "2027-01-01T00:00:00Z",
    "2027-01-01T18:29:59Z",
  ]) {
    at(iso);
    act(() => document.body.click());
    expect(screen.getByText("2027-01-01")).toBeInTheDocument();
  }
});

test("M-58: an open sheet keeps the date it opened with and is not filled again; the next opening has the new one", () => {
  const filled = vi.fn();
  function Sheet({ open }: { open: boolean }) {
    const date = useDateAtOpening(open, useBusinessToday());
    const [shown, setShown] = useState("");
    useEffect(() => {
      if (!open) return;
      filled(date);
      setShown(date);
    }, [open, date]);
    return open ? <p>{shown}</p> : null;
  }
  const { rerender } = render(<Sheet open />);
  at("2026-12-31T18:31:00Z");
  act(() => document.body.click());
  expect(screen.getByText("2026-12-31")).toBeInTheDocument();
  expect(filled.mock.calls).toEqual([["2026-12-31"]]);
  rerender(<Sheet open={false} />);
  rerender(<Sheet open />);
  expect(screen.getByText("2027-01-01")).toBeInTheDocument();
  expect(filled.mock.calls).toEqual([["2026-12-31"], ["2027-01-01"]]);
});
