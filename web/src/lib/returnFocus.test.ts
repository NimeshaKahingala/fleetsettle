import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { focusNewScreen, rememberOpener, returnFocus } from "./returnFocus.js";

function el(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`no ${selector}`);
  return found;
}

const TWO_PANES = `
  <div id="shell">
    <div id="list"><h1 id="list-title">Vehicles</h1></div>
    <div id="detail">
      <h1 id="detail-title">CAB-1001</h1>
      <button id="opener">Undo skip</button>
    </div>
  </div>`;

/** Opens a sheet from a control as a person would: focus it, open, move in. */
function openFrom(opener: string, id: string, inside = `<button id="${id}-close">Close</button>`) {
  el(opener).focus();
  document.body.insertAdjacentHTML(
    "beforeend",
    `<div role="dialog" data-state="open" tabindex="-1" id="${id}">${inside}</div>`,
  );
  const sheet = el(`#${id}`);
  rememberOpener(sheet);
  sheet.querySelector("button")?.focus();
  return sheet;
}

function close(sheet: HTMLElement) {
  sheet.remove();
  returnFocus(sheet);
}

beforeEach(() => {
  document.body.innerHTML = TWO_PANES;
  window.history.replaceState(null, "", "/vehicles/v1");
});

test("the opener gets focus back while it is still there", () => {
  close(openFrom("#opener", "form"));
  expect(el("#opener")).toHaveFocus();
});

test("an opener that left with its menu passes focus to whatever opened the menu", () => {
  const menu = openFrom("#opener", "menu", `<button id="item">Edit</button>`);
  const form = openFrom("#item", "form");
  menu.remove();
  close(form);
  expect(el("#opener")).toHaveFocus();
});

test("a sheet mounted after its opener has already gone still finds the way back", () => {
  const menu = openFrom("#opener", "menu", `<button id="item">Edit</button>`);
  el("#item").focus();
  menu.remove();
  expect(document.body).toHaveFocus();
  close(openFrom("body", "form"));
  expect(el("#opener")).toHaveFocus();
});

test("a menu still animating shut is not given focus it is about to lose", () => {
  const menu = openFrom("#opener", "menu", `<button id="item">Edit</button>`);
  const form = openFrom("#item", "form");
  menu.dataset["state"] = "closed";
  close(form);
  expect(el("#opener")).toHaveFocus();
});

test.each([
  { name: "gone", lose: () => el("#opener").remove() },
  { name: "disabled", lose: () => el("#opener").setAttribute("disabled", "") },
])("an opener that is $name leaves focus on the heading of its own pane", ({ lose }) => {
  const form = openFrom("#opener", "form");
  lose();
  close(form);
  expect(el("#detail-title")).toHaveFocus();
});

test("when the pane went too, the nearest heading left on the screen", () => {
  const form = openFrom("#opener", "form");
  el("#detail").remove();
  close(form);
  expect(el("#list-title")).toHaveFocus();
});

test("when the whole screen went, the next screen's heading", () => {
  const form = openFrom("#opener", "form");
  document.body.innerHTML = "<h1>Next screen</h1>";
  close(form);
  expect(el("h1")).toHaveFocus();
});

test("a sheet still open underneath keeps focus: nothing behind it is reachable", () => {
  const receipts = openFrom("#opener", "receipts", `<button id="thumbnail">Receipt 1</button>`);
  close(openFrom("#thumbnail", "remove"));
  expect(el("#thumbnail")).toHaveFocus();

  const remove = openFrom("#thumbnail", "remove");
  el("#thumbnail").remove();
  close(remove);
  expect(receipts).toHaveFocus();
});

test("focus already on something else is left alone", () => {
  const menu = openFrom("#opener", "menu", `<button id="item">Edit</button>`);
  openFrom("#item", "form");
  close(menu);
  expect(el("#form-close")).toHaveFocus();
});

test("an opener in a pane the window has hidden is left to ListDetail", () => {
  const form = openFrom("#opener", "form");
  el("#opener").setAttribute("disabled", ""); // Stands in for hidden, which jsdom focuses.
  el("#detail").dataset["inactivePane"] = "";
  close(form);
  expect(document.body).toHaveFocus();
});

test("a tap on a blank part of the sheet beneath, as this one slides shut, does not lose the opener", () => {
  const form = openFrom("#opener", "form", `<button id="choose">Choose driver</button>`);
  const picker = openFrom("#choose", "picker");
  form.focus();
  close(picker);
  expect(el("#choose")).toHaveFocus();
});

test.each([
  { to: "/vehicles/v1?periodId=p2", goesTo: "#opener" },
  { to: "/vehicles/v2", goesTo: "#detail-title" },
])("with the opener still there, leaving for $to puts focus on $goesTo", ({ to, goesTo }) => {
  const form = openFrom("#opener", "form");
  window.history.replaceState(null, "", to);
  close(form);
  expect(el(goesTo)).toHaveFocus();
});

test("a new path does not send focus behind a sheet that is still open", () => {
  openFrom("#opener", "form", `<button id="choose">Choose driver</button>`);
  const picker = openFrom("#choose", "picker");
  window.history.replaceState(null, "", "/vehicles/v2");
  close(picker);
  expect(el("#choose")).toHaveFocus();
});

/** Mutation observers report after the current task's script has finished. */
const refreshed = () => new Promise((done) => setTimeout(done));

const IN_A_SECTION = `
  <div id="screen">
    <h1 id="title">CAB-1001</h1>
    <section><h2 id="other">Documents · 2</h2></section>
    <div id="costs">
      <section id="section"><h2 id="heading">Payments · 1</h2><button id="opener">Repairs</button></section>
    </div>
    <button id="elsewhere">Vehicle actions</button>
  </div>`;

describe("a refresh that lands after focus has gone back", () => {
  beforeEach(() => {
    document.body.innerHTML = IN_A_SECTION;
    close(openFrom("#opener", "form"));
    expect(el("#opener")).toHaveFocus();
  });

  test.each([
    { name: "removes the opener", refresh: () => el("#opener").remove(), goesTo: "#heading" },
    {
      name: "disables the opener",
      refresh: () => el("#opener").setAttribute("disabled", ""),
      goesTo: "#heading",
    },
    {
      name: "removes the opener's whole section",
      refresh: () => el("#section").remove(),
      goesTo: "#title",
    },
    {
      name: "changes something else",
      refresh: () => el("#other").remove(),
      goesTo: "#opener",
    },
  ])("$name: focus is on $goesTo", async ({ refresh, goesTo }) => {
    refresh();
    await refreshed();
    expect(el(goesTo)).toHaveFocus();
  });

  test("one refresh after another is followed each time", async () => {
    el("#opener").remove();
    await refreshed();
    el("#section").remove();
    await refreshed();
    expect(el("#title")).toHaveFocus();
  });

  test("someone who has moved on is left where they are", async () => {
    el("#elsewhere").focus();
    el("#opener").remove();
    await refreshed();
    expect(el("#elsewhere")).toHaveFocus();
  });

  test("someone who pressed a blank part of the page is not pulled back", async () => {
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    el("#opener").blur();
    el("#opener").remove();
    await refreshed();
    expect(document.body).toHaveFocus();
  });
});

test("a refresh that removes a thumbnail leaves focus in the sheet it was in", async () => {
  const receipts = openFrom("#opener", "receipts", `<button id="thumbnail">Receipt 1</button>`);
  close(openFrom("#thumbnail", "remove"));
  el("#thumbnail").remove();
  await refreshed();
  expect(receipts).toHaveFocus();
});

describe("arriving at a new screen", () => {
  beforeEach(() => {
    document.body.dispatchEvent(new Event("keydown", { bubbles: true }));
  });

  test("focus leaves a control that stayed, for the heading", () => {
    document.body.innerHTML = `<nav><button id="tab">More</button></nav><h1>More</h1>`;
    el("#tab").focus();
    focusNewScreen();
    expect(el("h1")).toHaveFocus();
  });

  test("beside its list, the chosen record's heading", () => {
    el("#detail").dataset["chosenPane"] = "";
    focusNewScreen();
    expect(el("#detail-title")).toHaveFocus();
  });

  test("a heading that is still loading gets focus when it comes, unless the person moved on", async () => {
    document.body.innerHTML = `<button id="tab">Reports</button><main></main>`;
    focusNewScreen();
    el("main").innerHTML = "<h1>Reports</h1>";
    await refreshed();
    expect(el("h1")).toHaveFocus();

    document.body.innerHTML = `<button id="tab">Reports</button><main></main>`;
    focusNewScreen();
    el("#tab").focus();
    el("main").innerHTML = "<h1>Reports</h1>";
    await refreshed();
    expect(el("#tab")).toHaveFocus();
  });

  test("a sheet the new screen opened keeps focus", () => {
    openFrom("#opener", "form");
    focusNewScreen();
    expect(el("#form-close")).toHaveFocus();
  });

  test("a sheet from the last screen, on its way out, does not keep it", async () => {
    const sheet = openFrom("#opener", "menu");
    window.history.replaceState(null, "", "/vehicles/v2");
    focusNewScreen();
    expect(el("#menu-close")).toHaveFocus();
    sheet.remove();
    await refreshed();
    expect(el("h1")).toHaveFocus();
  });
});

describe("a control that saves does not get focus back", () => {
  /** What `Dialog` does. */
  function closeDialog(dialog: HTMLElement) {
    dialog.remove();
    returnFocus(dialog, { onlyToDialogOpener: true });
  }

  beforeEach(() => {
    document.body.innerHTML = IN_A_SECTION;
  });

  test("from a dialog, only a button that says it opens one does", () => {
    closeDialog(openFrom("#opener", "refusal"));
    expect(el("#heading")).toHaveFocus();

    el("#opener").setAttribute("aria-haspopup", "dialog");
    closeDialog(openFrom("#opener", "confirm"));
    expect(el("#opener")).toHaveFocus();
  });

  test("from a dialog over a sheet, the sheet does", () => {
    const sheet = openFrom("#opener", "form", `<button id="save">Close trip</button>`);
    closeDialog(openFrom("#save", "refusal"));
    expect(sheet).toHaveFocus();
  });

  test("a submit button does not, even from a sheet", () => {
    el("#section").innerHTML =
      `<h2 id="heading">Costs</h2><form><button id="opener">Save</button></form>`;
    close(openFrom("#opener", "sheet"));
    expect(el("#heading")).toHaveFocus();
  });
});

describe("following a refresh for someone on the keyboard", () => {
  // jsdom has no layout, so everything is out of view; what is asked is whether it scrolls.
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test.each([
    { name: "nothing", act: () => undefined, times: 1 },
    {
      name: "the wheel",
      act: () => document.body.dispatchEvent(new Event("wheel", { bubbles: true })),
      times: 0,
    },
    {
      name: "a scrolling key",
      act: () =>
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true })),
      times: 0,
    },
    {
      name: "another key",
      act: () =>
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true })),
      times: 1,
    },
  ])("after $name, focus moves on and scrolls $times times", async ({ act, times }) => {
    document.body.innerHTML = IN_A_SECTION;
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    vi.spyOn(HTMLElement.prototype, "matches").mockImplementation(function (
      this: Element,
      selector,
    ) {
      return selector === ":focus-visible" || Element.prototype.matches.call(this, selector);
    });
    close(openFrom("#opener", "form"));
    scrolled.mockClear();
    act();
    el("#opener").remove();
    await refreshed();
    expect(el("#heading")).toHaveFocus();
    expect(scrolled).toHaveBeenCalledTimes(times);
    // Still so for a second refresh after the same scroll.
    scrolled.mockClear();
    el("#section").remove();
    await refreshed();
    expect(el("#title")).toHaveFocus();
    expect(scrolled).toHaveBeenCalledTimes(times);
  });
});
