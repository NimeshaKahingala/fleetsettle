import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test } from "vitest";
import { AttachmentLightbox } from "./AttachmentThumbnail.js";

function Photo() {
  const [viewing, setViewing] = useState(false);
  return (
    <>
      <button onClick={() => setViewing(true)}>Receipt 1 of 1</button>
      {viewing ? (
        <AttachmentLightbox
          url="blob:receipt"
          title="Receipt"
          alt="Receipt, full size"
          onClose={() => setViewing(false)}
        />
      ) : null}
    </>
  );
}

/** No "outside": the viewer covers the whole window. */
test.each(["button", "Escape"])(
  "a photo closed by %s gives focus back to its thumbnail (GAP-265)",
  async (way) => {
    const user = userEvent.setup();
    render(<Photo />);
    await user.click(screen.getByRole("button", { name: "Receipt 1 of 1" }));
    expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);

    if (way === "button") await user.click(screen.getByRole("button", { name: /^Close/ }));
    else await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Receipt 1 of 1" })).toHaveFocus(),
    );
  },
);
