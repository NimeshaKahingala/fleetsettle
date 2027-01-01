import { asBusinessDate, type BusinessDate } from "@fleetsettle/shared";
import { useId, useRef, useState } from "react";
import { Label } from "../design/primitives/Label.js";

const weekdayFormatter = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** Business dates are calendar dates with no time — formatted as UTC midnight so no device timezone can shift the day (CLAUDE.md → Time). */
function formatWeekday(date: BusinessDate): string {
  return weekdayFormatter.format(new Date(`${date}T00:00:00Z`));
}

/** Null until the date is complete: typed digit by digit, the year 2027 is first 0002, 0020 and 0202. */
function readDate(typed: string): BusinessDate | null {
  try {
    return asBusinessDate(typed);
  } catch {
    return null;
  }
}

export interface DateFieldProps {
  label: string;
  /** Null when it is for the person to set: then it says so, and any day chosen is a change, which it is not for one already shown. */
  value: BusinessDate | null;
  onChange: (value: BusinessDate) => void;
  /** Injected — never read from the device clock here (CLAUDE.md → Time); the caller computes it via the business timezone. */
  today: BusinessDate;
}

/**
 * §6.3 `DateField` (M-17): a native picker with a weekday display. Shows
 * the weekday — "Tue 30 Jul" is checkable, "30/07" is not.
 *
 * The native `<input type="date">` is the actual click/tap/Tab target,
 * overlaid full-size and `opacity-0` on top of a decorative, `aria-hidden`
 * weekday display — one accessible control, not a visible decoy button
 * plus a second, separately-focusable `sr-only` input behind it (GAP-83:
 * that second input had no visible focus indicator and was still a real Tab
 * stop). Overlaying the real input is also what fixes GAP-105's missing
 * fallback: a browser without `showPicker()` still opens its native date UI
 * on a direct click/focus of a real `<input type="date">`, so `showPicker()`
 * below is only ever a same-tap enhancement, never the only path in.
 */
export function DateField({ label, value, onChange, today }: DateFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  // A date still being typed ("" while a part is missing), handed back to the
  // field as it is. Given any other value it loses the digits so far: "01"
  // typed over a filled month came out as October.
  const [typing, setTyping] = useState<string | null>(null);
  const shown = value !== null ? formatWeekday(value) : "Choose a day";
  void today;

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={inputId}>{label}</Label>
      <div className="relative min-h-tap rounded-sm focus-within:ring-[3px] focus-within:ring-offset-2 focus-within:ring-focus-ring">
        <div
          aria-hidden="true"
          className="pointer-events-none flex min-h-tap items-center justify-between rounded-sm border border-transparent bg-surface-sunken px-3 text-body text-ink-primary"
        >
          {value !== null ? shown : <span className="text-ink-muted">{shown}</span>}
        </div>
        <input
          ref={inputRef}
          id={inputId}
          type="date"
          value={typing ?? value ?? ""}
          aria-label={`${label}: ${shown}, opens a date picker`}
          onChange={(e) => {
            const typed = e.target.value;
            const date = readDate(typed);
            setTyping(date === null ? typed : null);
            if (date !== null) onChange(date);
          }}
          // From the first key, not the first change: the "1" of 12 over a
          // January is no change to the browser, and a record read again just
          // then would take it away (M-28).
          onKeyDown={(e) => {
            if (/^\d$/.test(e.key)) setTyping(e.currentTarget.value);
          }}
          onBlur={() => setTyping(null)}
          onClick={() => {
            if (typeof inputRef.current?.showPicker === "function") {
              inputRef.current.showPicker();
            }
          }}
          className="absolute inset-0 min-h-tap w-full cursor-pointer rounded-sm opacity-0"
        />
      </div>
    </div>
  );
}
