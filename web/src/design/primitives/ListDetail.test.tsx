import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, expect, test, vi } from "vitest";
import { WIDE_QUERY } from "../../lib/useIsWide.js";
import { mockMatchMedia } from "../../test/mockMatchMedia.js";
import { ListDetail, usePane } from "./ListDetail.js";
import { Screen } from "./Screen.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const LIST = { name: "Things" };
const DETAIL = { name: "Thing details" };
const EMPTY = "Choose a thing.";

function Draft() {
  const [value, setValue] = useState("");
  return <input aria-label="Draft" value={value} onChange={(e) => setValue(e.target.value)} />;
}

function Subject({ selectedKey }: { selectedKey: string | null }) {
  return (
    <ListDetail
      listLabel={LIST.name}
      list={
        <Screen title="Things">
          <button type="button">Row</button>
          <PaneName />
        </Screen>
      }
      selectedKey={selectedKey}
      detail={
        <Screen
          title="Thing"
          onBack={vi.fn()}
          primaryAction={{ label: "Pay the thing", onClick: vi.fn() }}
        >
          <Draft />
          <PaneName />
        </Screen>
      }
      detailLabel={DETAIL.name}
      emptyMessage={EMPTY}
    />
  );
}

function PaneName() {
  return <p>in {usePane() ?? "no pane"}</p>;
}

const row = () => screen.queryByRole("button", { name: "Row" });
const draft = () => screen.queryByLabelText("Draft");

test.each([
  { selectedKey: null, shown: row, absent: draft },
  { selectedKey: "a", shown: draft, absent: row },
])(
  "narrow, selected $selectedKey: only the active pane is mounted, with no landmark or pane of its own",
  ({ selectedKey, shown, absent }) => {
    render(<Subject selectedKey={selectedKey} />);
    expect(shown()).toBeInTheDocument();
    expect(absent()).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(screen.getByText("in no pane")).toBeInTheDocument();
  },
);

test("wide with nothing selected: the list beside a sentence saying what to choose", () => {
  mockMatchMedia(WIDE_QUERY);
  render(<Subject selectedKey={null} />);
  expect(screen.getByRole("region", LIST)).toContainElement(row());
  expect(screen.getByRole("region", DETAIL)).toHaveTextContent(EMPTY);
  expect(draft()).not.toBeInTheDocument();
});

test("wide with a record: list first in the document, each pane its own scroll region, action row below the detail's", () => {
  mockMatchMedia(WIDE_QUERY);
  const { container } = render(<Subject selectedKey="a" />);
  const [list, detail] = screen.getAllByRole("region");
  expect(list).toHaveAccessibleName(LIST.name);
  expect(list).toHaveTextContent("in list");
  expect(detail).toHaveAccessibleName(DETAIL.name);
  expect(detail).toHaveTextContent("in detail");

  const scrollers = [...container.querySelectorAll(".overflow-y-auto")];
  expect(scrollers).toHaveLength(2);
  const action = screen.getByRole("button", { name: "Pay the thing" });
  expect(detail).toContainElement(action);
  expect(scrollers.some((scroller) => scroller.contains(action))).toBe(false);
});

test("a detail's Back is drawn only when the list is not beside it", () => {
  const media = mockMatchMedia();
  render(<Subject selectedKey="a" />);
  const back = () => screen.queryByRole("button", { name: "Back" });
  expect(back()).toBeInTheDocument();
  media.change(WIDE_QUERY);
  expect(back()).not.toBeInTheDocument();
});

test("choosing another record starts its detail afresh", async () => {
  mockMatchMedia(WIDE_QUERY);
  const { rerender } = render(<Subject selectedKey="a" />);
  await userEvent.type(screen.getByLabelText("Draft"), "for a");
  rerender(<Subject selectedKey="b" />);
  expect(draft()).toHaveValue("");
});

test("crossing both ways keeps the detail's typed input and focus, and the list mounted but hidden", async () => {
  const media = mockMatchMedia();
  render(<Subject selectedKey="a" />);
  await userEvent.type(screen.getByLabelText("Draft"), "half");
  const field = draft();

  media.change(WIDE_QUERY);
  expect(draft()).toBe(field);
  expect(field).toHaveFocus();
  const listRow = row();
  expect(listRow).toBeVisible();

  media.change();
  expect(draft()).toBe(field);
  expect(field).toHaveValue("half");
  expect(field).toHaveFocus();
  expect(listRow?.closest(".hidden")).not.toBeNull();
});

test.each([
  { name: "narrowing off a list row", start: [WIDE_QUERY], control: "Row", end: [] },
  { name: "widening off Back", start: [], control: "Back", end: [WIDE_QUERY] },
])("$name moves focus to the detail, not the page", ({ start, control, end }) => {
  const media = mockMatchMedia(...start);
  render(<Subject selectedKey="a" />);
  screen.getByRole("button", { name: control }).focus();
  media.change(...end);
  const active = document.activeElement;
  expect(active).not.toBe(document.body);
  expect(active).toContainElement(draft());
});

test("wide, a detail closed under the focus hands it to the list", () => {
  mockMatchMedia(WIDE_QUERY);
  const { rerender } = render(<Subject selectedKey="a" />);
  screen.getByLabelText("Draft").focus();
  rerender(<Subject selectedKey={null} />);
  expect(screen.getByRole("region", LIST)).toHaveFocus();
});

test("closing something the list opened, after narrowing, moves focus to the detail", async () => {
  const media = mockMatchMedia(WIDE_QUERY);
  function Portalled() {
    const [open, setOpen] = useState(true);
    return open
      ? createPortal(
          <button type="button" onClick={() => setOpen(false)}>
            Close
          </button>,
          document.body,
        )
      : null;
  }
  render(
    <>
      <Subject selectedKey="a" />
      <Portalled />
    </>,
  );
  screen.getByRole("button", { name: "Row" }).focus();
  const close = screen.getByRole("button", { name: "Close" });
  close.focus();
  media.change();
  expect(close).toHaveFocus();
  await userEvent.click(close);
  await waitFor(() => expect(document.activeElement).toContainElement(draft()));
  expect(document.activeElement).not.toBe(document.body);
});
