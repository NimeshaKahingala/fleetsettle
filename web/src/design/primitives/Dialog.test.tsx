import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { Dialog, DialogConfirmFooter } from "./Dialog.js";

test("renders title/description and confirms via the footer's primary action", async () => {
  const user = userEvent.setup();
  const onConfirm = vi.fn();
  const onOpenChange = vi.fn();

  render(
    <Dialog
      open
      onOpenChange={onOpenChange}
      title="Close July permanently?"
      description="Trip #21 is still open."
      footer={
        <DialogConfirmFooter
          confirmLabel="Close July"
          onConfirm={onConfirm}
          onCancel={() => {
            onOpenChange(false);
          }}
        />
      }
    />,
  );

  expect(screen.getByRole("dialog", { name: "Close July permanently?" })).toBeInTheDocument();
  expect(screen.getByText("Trip #21 is still open.")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Close July" }));
  expect(onConfirm).toHaveBeenCalledOnce();

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("the confirm and cancel actions stack, never side by side (§4.3)", () => {
  render(
    <Dialog
      open
      onOpenChange={vi.fn()}
      title="Delete this record?"
      footer={
        <DialogConfirmFooter
          confirmLabel="Delete"
          variant="destructive"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      }
    />,
  );

  const footer = screen.getByRole("button", { name: "Delete" }).parentElement;
  expect(footer).toHaveClass("flex-col");
});

test("confirmDisabled keeps the confirm action visible but inert (RequestQueueScreen's decline sheet, a required reason not yet filled in)", async () => {
  const user = userEvent.setup();
  const onConfirm = vi.fn();

  render(
    <Dialog
      open
      onOpenChange={vi.fn()}
      title="Decline this request?"
      footer={
        <DialogConfirmFooter
          confirmLabel="Decline request"
          variant="destructive"
          confirmDisabled
          onConfirm={onConfirm}
          onCancel={vi.fn()}
        />
      }
    />,
  );

  const confirmButton = screen.getByRole("button", { name: "Decline request" });
  expect(confirmButton).toBeDisabled();
  await user.click(confirmButton);
  expect(onConfirm).not.toHaveBeenCalled();
});

function Confirm() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Close this month
      </button>
      <Dialog open={open} onOpenChange={setOpen} title="Close July permanently?" />
    </>
  );
}

test.each(["button", "Escape", "outside"])(
  "closing by %s gives focus back to what opened it (GAP-265)",
  async (way) => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    render(<Confirm />);
    await user.click(screen.getByRole("button", { name: "Close this month" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    if (way === "button") await user.click(screen.getByRole("button", { name: "Close" }));
    else if (way === "Escape") await user.keyboard("{Escape}");
    else await user.click(document.querySelector(".fixed.inset-0") as Element);

    expect(dialog).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Close this month" })).toHaveFocus(),
    );
  },
);

/** `aria-haspopup="dialog"` is left off, as it is on a button that saves. */
function Refused() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <h1>CAB-1001</h1>
      <button onClick={() => setOpen(true)}>Book trip</button>
      <Dialog open={open} onOpenChange={setOpen} title="Vehicle is already booked" />
    </>
  );
}

test("the button whose save was refused does not get focus back (GAP-265)", async () => {
  const user = userEvent.setup();
  render(<Refused />);
  await user.click(screen.getByRole("button", { name: "Book trip" }));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.getByRole("heading", { name: "CAB-1001" })).toHaveFocus());
});
