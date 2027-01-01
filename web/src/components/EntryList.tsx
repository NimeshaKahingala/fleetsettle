import { entryLines } from "../lib/entryNames.js";

/** GAP-347: which entries a sentence is about, by kind. */
export function EntryList({ kinds }: { kinds: readonly string[] }) {
  return (
    <ul className="list-disc pl-5 text-body text-ink-primary">
      {entryLines(kinds).map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
