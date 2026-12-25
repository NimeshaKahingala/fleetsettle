import { expect, test } from "vitest";
import { homeHasPanes } from "./homeLayout.js";

test.each([
  { primary: 1, secondary: 0, panes: false, why: "one alert and nothing waiting" },
  { primary: 9, secondary: 0, panes: false, why: "an empty secondary pane, however busy" },
  { primary: 0, secondary: 9, panes: false, why: "an empty primary pane, however busy" },
  { primary: 1, secondary: 1, panes: false, why: "two near-empty columns" },
  { primary: 1, secondary: 2, panes: false, why: "three entries are a short stack" },
  { primary: 1, secondary: 3, panes: true, why: "four entries, both sides filled" },
  { primary: 3, secondary: 1, panes: true, why: "four entries, both sides filled" },
])("M-47: $primary primary and $secondary secondary → panes $panes ($why)", (row) => {
  expect(homeHasPanes(row.primary, row.secondary)).toBe(row.panes);
});
