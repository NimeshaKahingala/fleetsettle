import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { WIDE_QUERY } from "../../lib/useIsWide.js";
import { mockMatchMedia } from "../../test/mockMatchMedia.js";
import { AppShell, type AppShellProps } from "./AppShell.js";
import { ToastProvider, useToast } from "./Toast.js";

afterEach(() => {
  vi.restoreAllMocks();
});

test("operate shell renders the 5 fixed tabs, in order, labels visible", () => {
  render(
    <AppShell shell="operate" activeTab="home">
      <p>Home content</p>
    </AppShell>,
  );
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
    "Home",
    "Vehicles",
    "Add",
    "People",
    "More",
  ]);
});

test("review shell renders its 4 tabs and never a ＋", () => {
  render(
    <AppShell shell="review" activeTab="month">
      <p>This month</p>
    </AppShell>,
  );
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
    "This month",
    "Vehicles",
    "My money",
    "Reports",
  ]);
});

test("mine shell renders no tab bar at all (§3.1: nothing to navigate to)", () => {
  render(
    <AppShell shell="mine">
      <p>Statement</p>
    </AppShell>,
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(screen.getByText("Statement")).toBeInTheDocument();
});

test("tapping a tab fires onTabChange with its key; tapping ＋ fires onQuickAdd instead, never a tab change", async () => {
  const user = userEvent.setup();
  const onTabChange = vi.fn();
  const onQuickAdd = vi.fn();
  render(
    <AppShell shell="operate" activeTab="home" onTabChange={onTabChange} onQuickAdd={onQuickAdd}>
      <p>Home</p>
    </AppShell>,
  );

  await user.click(screen.getByRole("button", { name: "Vehicles" }));
  expect(onTabChange).toHaveBeenCalledWith("vehicles");

  await user.click(screen.getByRole("button", { name: "Add" }));
  expect(onQuickAdd).toHaveBeenCalledOnce();
  expect(onTabChange).not.toHaveBeenCalledWith("add");
});

test("the active tab is marked aria-current for assistive tech", () => {
  render(
    <AppShell shell="operate" activeTab="people">
      <p>People</p>
    </AppShell>,
  );
  expect(screen.getByRole("button", { name: "People" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("button", { name: "Home" })).not.toHaveAttribute("aria-current");
});

test("the active tab carries a visual marker beyond text colour (UI-LF-03)", () => {
  render(
    <AppShell shell="operate" activeTab="people">
      <p>People</p>
    </AppShell>,
  );
  expect(screen.getByRole("button", { name: "People" }).className).toContain("before:bg-brand");
  expect(screen.getByRole("button", { name: "Home" }).className).not.toContain("before:bg-brand");
});

test("GAP-47: below-md landscape keeps the tab bar 44px high and icon-only visually", () => {
  const { container } = render(
    <AppShell shell="operate" activeTab="home">
      <p>Home content</p>
    </AppShell>,
  );

  expect(container.querySelector("nav")).toHaveClass("max-md:landscape:h-11");
  expect(screen.getByRole("button", { name: "Home" })).toHaveClass("max-md:landscape:gap-0");
  expect(screen.getByText("Home")).toHaveClass("max-md:landscape:sr-only");
});

test("no businessName: no app-bar strip at all (the admin surface has no business selected)", () => {
  const { container } = render(
    <AppShell shell="admin">
      <p>Requests</p>
    </AppShell>,
  );
  expect(container.querySelector("button")).not.toBeInTheDocument();
  expect(container.querySelectorAll(".border-b")).toHaveLength(0);
});

test("GAP-151: admin can render a shell-level exit strip without a tab bar", async () => {
  const user = userEvent.setup();
  const onClick = vi.fn();
  render(
    <AppShell shell="admin" onExit={{ label: "Leave admin panel", onClick }}>
      <p>Requests</p>
    </AppShell>,
  );

  await user.click(screen.getByRole("button", { name: "Leave admin panel" }));

  expect(onClick).toHaveBeenCalledOnce();
  expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
});

test("GAP-149/M-33: business name is a tappable business hub affordance", async () => {
  const user = userEvent.setup();
  const onSwitchBusiness = vi.fn();
  render(
    <AppShell
      shell="operate"
      activeTab="home"
      businessName="TESTA"
      onSwitchBusiness={onSwitchBusiness}
    >
      <p>Home content</p>
    </AppShell>,
  );
  const trigger = screen.getByRole("button", { name: "TESTA" });
  await user.click(trigger);
  expect(onSwitchBusiness).toHaveBeenCalledOnce();
});

test("the business-name strip is shell-level chrome — same one line on every shell that has a business selected", () => {
  render(
    <AppShell shell="mine" businessName="TestBusinesByChamath">
      <p>Statement</p>
    </AppShell>,
  );
  expect(screen.getByText("TestBusinesByChamath")).toBeInTheDocument();
});

describe("M-45: the rail that replaces the bottom bar at lg", () => {
  function navLabels(props: Omit<AppShellProps, "children">): (string | null)[] {
    const { unmount } = render(
      <AppShell {...props}>
        <p>Content</p>
      </AppShell>,
    );
    const labels = within(screen.getByRole("navigation"))
      .getAllByRole("button")
      .map((button) => button.textContent);
    unmount();
    return labels;
  }

  test.each([
    { shell: "operate", activeTab: "home", rail: ["Add", "Home", "Vehicles", "People", "More"] },
    {
      shell: "review",
      activeTab: "month",
      rail: ["This month", "Vehicles", "My money", "Reports"],
    },
  ] as const)("$shell: the same entries as the bar, ＋ first", ({ shell, activeTab, rail }) => {
    const bar = navLabels({ shell, activeTab });
    mockMatchMedia(WIDE_QUERY);
    const wide = navLabels({ shell, activeTab });

    expect(wide).toEqual(rail);
    expect([...wide].sort()).toEqual([...bar].sort());
  });

  test.each(["mine", "admin"] as const)("%s has no rail, as it has no bar", (shell) => {
    mockMatchMedia(WIDE_QUERY);
    render(
      <AppShell shell={shell}>
        <p>Content</p>
      </AppShell>,
    );
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  function homeShell(children: React.ReactNode) {
    return (
      <AppShell shell="operate" activeTab="home">
        {children}
      </AppShell>
    );
  }

  test("the rail comes before the screen in the document, the bar after it", () => {
    const navPosition = () =>
      screen.getByText("Content").compareDocumentPosition(screen.getByRole("navigation"));

    const { unmount } = render(homeShell(<p>Content</p>));
    expect(navPosition()).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    unmount();

    mockMatchMedia(WIDE_QUERY);
    render(homeShell(<p>Content</p>));
    expect(navPosition()).toBe(Node.DOCUMENT_POSITION_PRECEDING);
  });

  test("marks the current item, navigates, and ＋ still opens quick add", async () => {
    mockMatchMedia(WIDE_QUERY);
    const user = userEvent.setup();
    const onTabChange = vi.fn();
    const onQuickAdd = vi.fn();
    render(
      <AppShell
        shell="operate"
        activeTab="people"
        onTabChange={onTabChange}
        onQuickAdd={onQuickAdd}
      >
        <p>People</p>
      </AppShell>,
    );
    const rail = within(screen.getByRole("navigation", { name: "Operate" }));

    expect(rail.getByRole("button", { current: "page" })).toHaveTextContent("People");
    await user.click(rail.getByRole("button", { name: "More" }));
    await user.click(rail.getByRole("button", { name: "Add" }));

    expect(onTabChange.mock.calls).toEqual([["more"]]);
    expect(onQuickAdd).toHaveBeenCalledOnce();
  });

  test("crossing the breakpoint moves the one nav and leaves the screen alone", async () => {
    const user = userEvent.setup();
    const viewport = mockMatchMedia();
    render(homeShell(<input aria-label="Note" />));
    const note = screen.getByLabelText("Note");
    const nav = screen.getByRole("navigation");
    await user.type(note, "half-typed");

    // No `rerender`: only the media query's own `change` event can cause this.
    viewport.change(WIDE_QUERY);
    expect(screen.getAllByRole("button")[0]).toHaveTextContent("Add");
    expect(nav.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    viewport.change();
    expect(screen.getAllByRole("button")[0]).toHaveTextContent("Home");
    expect(nav.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_PRECEDING);

    // The same nodes throughout, not look-alikes: a sheet holds on to both.
    expect(screen.getByRole("navigation")).toBe(nav);
    expect(screen.getByLabelText("Note")).toBe(note);
    expect(note).toHaveValue("half-typed");
    expect(note).toHaveFocus();
  });

  test("a focused nav button keeps focus across the breakpoint", () => {
    const viewport = mockMatchMedia(WIDE_QUERY);
    render(homeShell(<p>Content</p>));
    const add = screen.getByRole("button", { name: "Add" });
    add.focus();

    viewport.change();
    expect(add).toHaveFocus();
    viewport.change(WIDE_QUERY);
    expect(add).toHaveFocus();
  });

  test("stops listening to the viewport once unmounted", () => {
    const viewport = mockMatchMedia();
    const { unmount } = render(homeShell(<p>Content</p>));
    expect(viewport.listenerCount(WIDE_QUERY)).toBe(1);

    unmount();
    expect(viewport.listenerCount(WIDE_QUERY)).toBe(0);
  });

  test("GAP-392: on a phone a toast is above the tab bar, so one that comes by itself does not move it", async () => {
    const user = userEvent.setup();
    function SaveButton() {
      const { showToast } = useToast();
      return <button onClick={() => showToast({ title: "Saved" })}>Save</button>;
    }
    render(<ToastProvider>{homeShell(<SaveButton />)}</ToastProvider>);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("status").compareDocumentPosition(screen.getByRole("navigation"))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  test("a toast sits in the content column, not beside it as a third one", async () => {
    mockMatchMedia(WIDE_QUERY);
    const user = userEvent.setup();
    function SaveButton() {
      const { showToast } = useToast();
      return <button onClick={() => showToast({ title: "Saved" })}>Save</button>;
    }
    const { container } = render(<ToastProvider>{homeShell(<SaveButton />)}</ToastProvider>);
    await user.click(screen.getByRole("button", { name: "Save" }));

    const [rail, column, ...rest] = container.firstElementChild?.children ?? [];
    expect(rail).toContainElement(screen.getByRole("navigation"));
    expect(column).toContainElement(screen.getByRole("status"));
    expect(rest).toEqual([]);
  });
});
