import type { QueryKey } from "@tanstack/react-query";
import { formatTimestamp } from "../lib/formatTimestamp.js";
import { useNotRefreshed } from "../lib/useNotRefreshed.js";

/**
 * M-28: beside a figure that a form only shows, when the read it came from could
 * not be made again. The form saves what is typed all the same.
 */
export function MayBeOld({ reads }: { reads: readonly QueryKey[] }) {
  const note = useNotRefreshed(reads);
  return note === null || note.readAt === null ? null : (
    <span className="block text-body-sm text-ink-primary">
      May be out of date: read on{" "}
      {formatTimestamp(new Date(note.readAt).toISOString(), { withTime: true })}.
    </span>
  );
}
