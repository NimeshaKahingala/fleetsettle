import { asBusinessDate, type BusinessDate } from "@fleetsettle/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { DateField } from "./DateField.js";

const today = asBusinessDate("2026-07-30");

test("shows the weekday, not a bare date — checkable, not ambiguous (M-17)", () => {
  render(<DateField label="Date" value={today} onChange={vi.fn()} today={today} />);
  expect(screen.getByText("Thu 30 Jul")).toBeInTheDocument();
});

test("GAP-108: no Today or Yesterday shortcut buttons render beside the picker", () => {
  render(<DateField label="Date" value={today} onChange={vi.fn()} today={today} />);
  expect(screen.queryByRole("button", { name: "Today" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Yesterday" })).not.toBeInTheDocument();
});

test("GAP-83/GAP-105: renders exactly one focusable date control — no separate hidden Tab stop", () => {
  const { container } = render(
    <DateField label="Date" value={today} onChange={vi.fn()} today={today} />,
  );
  expect(container.querySelectorAll('input[type="date"]')).toHaveLength(1);
  expect(container.querySelectorAll("button")).toHaveLength(0);
});

test("GAP-83: the date control's accessible name says it opens a date picker, and includes the shown weekday", () => {
  render(<DateField label="Date" value={today} onChange={vi.fn()} today={today} />);
  expect(screen.getByLabelText("Date: Thu 30 Jul, opens a date picker")).toBeInTheDocument();
});

test("GAP-108: a From/To range renders two date controls total, not six", () => {
  const { container } = render(
    <div className="flex gap-3">
      <DateField label="From" value={today} onChange={vi.fn()} today={today} />
      <DateField label="To" value={today} onChange={vi.fn()} today={today} />
    </div>,
  );
  expect(container.querySelectorAll('input[type="date"]')).toHaveLength(2);
  expect(container.querySelectorAll("button")).toHaveLength(0);
});

test("GAP-105: a browser without showPicker() still lets the real input take a new date directly", () => {
  // jsdom does not implement showPicker at all — this environment already
  // is the "unavailable" branch MP-06 asked about, not a simulation of it.
  expect("showPicker" in window.HTMLInputElement.prototype).toBe(false);

  const onChange = vi.fn();
  render(<DateField label="Date" value={today} onChange={onChange} today={today} />);

  const dateInput = screen.getByLabelText("Date: Thu 30 Jul, opens a date picker");
  expect(() => fireEvent.click(dateInput)).not.toThrow();

  // Simulates the OS calendar's own picker committing a new value directly
  // to the real input — the fallback path GAP-105 needs when showPicker()
  // isn't available, exercised here with no call to it at all.
  fireEvent.change(dateInput, { target: { value: "2026-08-01" } });
  expect(onChange).toHaveBeenCalledWith("2026-08-01");
});

test.each([null, today])(
  "a date typed in digits over %s is taken when it is complete, and not lost before",
  (start) => {
    const onChange = vi.fn();
    function Form() {
      const [value, setValue] = useState<BusinessDate | null>(start);
      return (
        <DateField
          label="Last day"
          value={value}
          onChange={(date) => {
            onChange(date);
            setValue(date);
          }}
          today={today}
        />
      );
    }
    render(<Form />);
    const field = screen.getByLabelText(/^Last day/);
    // What Chrome gives for 01 06 2027, a digit of the year at a time.
    for (const partial of ["0002-01-06", "0020-01-06", "0202-01-06"]) {
      fireEvent.change(field, { target: { value: partial } });
      expect(field).toHaveValue(partial);
    }
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "2027-01-06" } });
    expect(onChange).toHaveBeenCalledExactlyOnceWith("2027-01-06");
    expect(field).toHaveValue("2027-01-06");
  },
);

test("a date left half typed goes back to the one shown", () => {
  const onChange = vi.fn();
  render(<DateField label="Date" value={today} onChange={onChange} today={today} />);
  const field = screen.getByLabelText(/^Date/);
  fireEvent.change(field, { target: { value: "0002-01-06" } });
  fireEvent.blur(field);
  expect(field).toHaveValue(today);
  // A part missing: the field gives "", and must not be filled in again under the next digit.
  fireEvent.change(field, { target: { value: "" } });
  expect(field).toHaveValue("");
  fireEvent.blur(field);
  expect(field).toHaveValue(today);
  expect(onChange).not.toHaveBeenCalled();
});

test("M-28: from the first key the field is the person's: the record read again meanwhile does not replace it", () => {
  const field = (value: string) => (
    <DateField label="Date" value={asBusinessDate(value)} onChange={vi.fn()} today={today} />
  );
  const { rerender } = render(field("2027-01-31"));
  const input = screen.getByLabelText(/^Date: /);
  // The "1" of 12, which the browser does not call a change.
  fireEvent.keyDown(input, { key: "1" });
  rerender(field("2027-06-30"));
  expect(input).toHaveValue("2027-01-31");
  fireEvent.blur(input);
  expect(input).toHaveValue("2027-06-30");
});

test("M-28: a date with a part missing is left so when the record is read again", () => {
  const field = (value: string) => (
    <DateField label="Date" value={asBusinessDate(value)} onChange={vi.fn()} today={today} />
  );
  const { rerender } = render(field("2027-01-31"));
  const input = screen.getByLabelText(/^Date: /);
  fireEvent.change(input, { target: { value: "" } });
  rerender(field("2027-06-30"));
  expect(input).toHaveValue("");
});
