import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { screen, waitFor } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { expect, vi } from "vitest";
import { byKey } from "./byKey.js";

const july: LeaseObligationRow = {
  id: "july",
  kind: "rent",
  dueOn: "2026-07-12",
  effectiveDueOn: "2026-07-12",
  amountMinor: "700",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending",
};
const august: LeaseObligationRow = {
  ...july,
  id: "august",
  dueOn: "2026-08-12",
  effectiveDueOn: "2026-08-12",
};

/**
 * A customer (`c1`) who owes Rs 7 on 12 Jul and on 12 Aug. The payment settles
 * July at once, but every read of money after it waits for `release`.
 */
export function duesServer(
  rest: (path: string) => Promise<unknown>,
  duesPaths: string[],
  others: (july: LeaseObligationRow) => Record<string, unknown> = () => ({}),
) {
  let paid = false;
  let release: () => void = () => {};
  const reloaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  const get = vi.fn(async (path: string) => {
    const waited = paid;
    const answer = () => {
      const settled: LeaseObligationRow = { ...july, settledMinor: "700", status: "paid" };
      if (path === "/api/customer/c1/obligation") return paid ? [august] : [july, august];
      if (duesPaths.includes(path)) return [paid ? settled : july, august];
      return others(paid ? settled : july)[path];
    };
    if (answer() === undefined) return rest(path);
    if (waited) await reloaded;
    return answer();
  });
  const post = vi.fn((_path: string, _body: unknown) => {
    paid = true;
    return Promise.resolve({ id: "p1" });
  });
  return { api: { get: get as never, post: post as never }, post, release };
}

/**
 * GAP-290, the steps a reviewer ran on each screen, from an amount already
 * entered: confirm July, open the sheet again before the dues reload, take
 * whatever it offers as far as it goes, let them reload, and tap again.
 */
export async function expectOneRequest(
  user: ReturnType<typeof userEvent.setup>,
  { post, release }: ReturnType<typeof duesServer>,
  openAgain: () => Promise<void>,
): Promise<void> {
  const confirm = () => screen.queryByRole("button", { name: "Confirm" });
  const tapConfirm = async () => {
    const button = confirm();
    if (button !== null) await byKey(user).click(button);
  };
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect((await screen.findAllByRole("listitem")).at(-1)).toHaveTextContent("12 Jul");
  await waitFor(() => expect(confirm()).toBeEnabled());
  await tapConfirm();
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  await openAgain();
  await screen.findByRole("textbox", { name: "Amount received" });
  const save = screen.getByRole("button", { name: "Save" });
  if (screen.getByRole("textbox", { name: "Amount received" }).textContent === "Rs 0") {
    for (const key of ["7", "0", "0"]) await user.click(screen.getByRole("button", { name: key }));
  }
  await user.click(save);
  await tapConfirm();

  release();
  await waitFor(() => expect(screen.queryByText("Checking what is owed…")).toBeNull());
  // Long enough for the reloaded dues to reach the sheet.
  await new Promise((resolve) => setTimeout(resolve, 50));
  await tapConfirm();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(post).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Your last entry was saved.")).toBeInTheDocument();
}
