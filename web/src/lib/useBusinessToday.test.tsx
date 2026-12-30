import { businessToday } from "@fleetsettle/shared";
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BusinessClock, useBusinessToday, useDateAtOpening } from "./useBusinessToday.js";

// Midnight in Colombo is 18:30 UTC.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T18:29:59Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

const at = (iso: string) => vi.setSystemTime(new Date(iso));
/** A tap, and everything it sets off. */
const tap = (on: HTMLElement = document.body) =>
  act(async () => {
    on.click();
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
const comeBack = () =>
  act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
  });
const Today = () => <p>{useBusinessToday()}</p>;

test.each([
  ["a tap", tap],
  ["coming back to the tab", comeBack],
])(
  "GAP-271: a screen left open has the new date after 18:30 UTC, on %s",
  async (_what, happens) => {
    render(<Today />);
    await happens();
    expect(screen.getByText("2026-12-31")).toBeInTheDocument();
    at("2026-12-31T18:30:00Z");
    await happens();
    expect(screen.getByText("2027-01-01")).toBeInTheDocument();
  },
);

test("GAP-271: from 18:30 to 24:00 UTC it is already the new date, and midnight UTC changes nothing", async () => {
  render(<Today />);
  for (const iso of [
    "2026-12-31T18:30:00Z",
    "2026-12-31T21:00:00Z",
    "2026-12-31T23:59:59Z",
    "2027-01-01T00:00:00Z",
    "2027-01-01T18:29:59Z",
  ]) {
    at(iso);
    await tap();
    expect(screen.getByText("2027-01-01")).toBeInTheDocument();
  }
});

test("M-58: a tap finds the screen as it was drawn, on the way in and on the way out", async () => {
  const seen: string[] = [];
  const shown = () => seen.push(screen.getByTestId("date").textContent ?? "");
  function Screen() {
    const today = useBusinessToday();
    return (
      <button data-testid="date" onClick={shown}>
        {today}
      </button>
    );
  }
  render(<Screen />);
  // The last to hear the tap: a date that turned over anywhere before this would show here.
  window.addEventListener("click", shown);
  at("2026-12-31T18:31:00Z");
  await tap(screen.getByTestId("date"));
  window.removeEventListener("click", shown);
  expect(seen).toEqual(["2026-12-31", "2026-12-31"]);
  expect(screen.getByTestId("date")).toHaveTextContent("2027-01-01");
});

test("M-58: the date is not even read until every handler of the tap has run", async () => {
  render(<Today />);
  // jsdom redraws only after the tap whatever the order, so the clock tells: it is past
  // midnight for all of the tap but its very end.
  const lastOfAll = () => at("2026-12-31T18:29:59Z");
  window.addEventListener("click", lastOfAll);
  at("2026-12-31T18:31:00Z");
  await tap();
  window.removeEventListener("click", lastOfAll);
  expect(screen.getByText("2026-12-31")).toBeInTheDocument();
});

test("M-58: the window taking focus, which a tap can cause, changes nothing", async () => {
  render(<Today />);
  at("2026-12-31T18:31:00Z");
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  expect(screen.getByText("2026-12-31")).toBeInTheDocument();
});

test("M-58: the date does not turn over behind an open sheet, and does when it closes", async () => {
  render(<Today />);
  const sheet = document.createElement("div");
  sheet.setAttribute("role", "dialog");
  document.body.append(sheet);
  at("2026-12-31T18:31:00Z");
  await tap();
  await comeBack();
  expect(screen.getByText("2026-12-31")).toBeInTheDocument();
  await act(async () => {
    sheet.remove();
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  expect(screen.getByText("2027-01-01")).toBeInTheDocument();
});

test("M-58: the first tap after midnight opens a sheet on the new day, over a screen still on the old one", async () => {
  function Sheet({ open, today }: { open: boolean; today: ReturnType<typeof businessToday> }) {
    const date = useDateAtOpening(open, today);
    return open ? (
      <div role="dialog">
        <p data-testid="sheet">{date}</p>
      </div>
    ) : null;
  }
  function Screen() {
    const today = useBusinessToday();
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen((was) => !was)}>Open</button>
        <p data-testid="screen">{today}</p>
        <Sheet open={open} today={today} />
      </>
    );
  }
  render(
    <BusinessClock.Provider value={businessToday}>
      <Screen />
    </BusinessClock.Provider>,
  );
  at("2026-12-31T18:31:00Z");
  await tap(screen.getByText("Open"));
  expect(screen.getByTestId("sheet")).toHaveTextContent("2027-01-01");
  expect(screen.getByTestId("screen")).toHaveTextContent("2026-12-31");
  // And keeps that day, whatever the clock says by the time it is saved.
  at("2027-01-01T18:31:00Z");
  await tap();
  expect(screen.getByTestId("sheet")).toHaveTextContent("2027-01-01");
  await tap(screen.getByText("Open"));
  expect(screen.getByTestId("screen")).toHaveTextContent("2027-01-02");
});
