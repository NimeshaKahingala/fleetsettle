import { beforeEach, expect, test } from "vitest";
import { rememberOpener, returnFocus } from "./returnFocus.js";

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
