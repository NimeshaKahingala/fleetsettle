import { useState } from "react";

/** A sheet opened and closed by its parent, as every screen does it. */
export function ReopenableSheet({
  children,
}: {
  children: (open: boolean, setOpen: (open: boolean) => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)}>
        toggle
      </button>
      {children(open, setOpen)}
    </>
  );
}
