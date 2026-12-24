import { format, type Minor } from "@fleetsettle/shared";
import type { AuditLogEntry, BusinessMemberResponse } from "@fleetsettle/shared/schemas";
import type { TimelineEntry } from "../../components/Timeline.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { formatTimestamp } from "../../lib/formatTimestamp.js";

export type HistoryEntityTable = "driver" | "customer" | "vehicle";

type FieldKind = "text" | "money" | "date" | "km" | "rhythm" | "weekday" | "vehicleType";

interface FieldSpec {
  /** The label the form itself uses for this field — never the column name. */
  label: string;
  kind: FieldKind;
}

/**
 * GAP-239/F-1.12: the columns a person can see change, keyed by the
 * snake_case name `to_jsonb(NEW)` gives them in `audit_log` (migration
 * 0002's trigger). A column absent from this map is either a housekeeping
 * column (`created_at`, `number_verified_at`, the `voided_*` trio, which
 * have their own sentences below) or one nothing in this client edits; it is
 * never rendered as a raw name.
 */
const FIELDS: Record<HistoryEntityTable, Record<string, FieldSpec>> = {
  driver: {
    name: { label: "Name", kind: "text" },
    mobile: { label: "Mobile", kind: "text" },
    licence_expiry: { label: "Licence expiry", kind: "date" },
    driver_day_fee_minor: { label: "Driver day fee", kind: "money" },
    driver_trip_fee_minor: { label: "Driver trip fee", kind: "money" },
    settlement_rhythm: { label: "Settlement rhythm", kind: "rhythm" },
    settlement_weekday: { label: "Settlement day", kind: "weekday" },
  },
  customer: {
    name: { label: "Name", kind: "text" },
    nic: { label: "NIC", kind: "text" },
    registration_no: { label: "Registration number", kind: "text" },
    contact_person: { label: "Contact person", kind: "text" },
    mobile: { label: "Mobile", kind: "text" },
    address: { label: "Address", kind: "text" },
  },
  vehicle: {
    registration: { label: "Registration", kind: "text" },
    vehicle_type: { label: "Vehicle type", kind: "vehicleType" },
    service_interval_km: { label: "Kilometres between services", kind: "km" },
    purchase_cost_minor: { label: "Purchase cost", kind: "money" },
  },
};

const NOUN: Record<HistoryEntityTable, string> = {
  driver: "Driver",
  customer: "Customer",
  vehicle: "Vehicle",
};

/** 0=Sunday..6=Saturday — `weekdayOf`'s own convention (GAP-135), the same list `CreateDriverForm` shows. */
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * `to_jsonb` writes a `bigint` column as a JSON number, so a money value
 * arrives here as a `number` — the one place in this client one can. It is
 * converted straight back to `Minor` and never used as a number: an amount
 * that is not an exact integer (it never is one, in LKR cents) is refused
 * rather than rounded.
 */
function asMinor(value: unknown): Minor | undefined {
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value) as Minor;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value) as Minor;
  return undefined;
}

function display(kind: FieldKind, value: unknown): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  switch (kind) {
    case "money": {
      const minor = asMinor(value);
      return minor !== undefined ? `Rs ${format(minor)}` : undefined;
    }
    case "date":
      return typeof value === "string" ? formatShortDate(value.slice(0, 10)) : undefined;
    case "km":
      return typeof value === "number" ? `${value.toLocaleString("en-GB")} km` : undefined;
    case "rhythm":
      return value === "daily" ? "Daily" : value === "weekly" ? "Weekly" : undefined;
    case "weekday":
      return typeof value === "number" ? WEEKDAYS[value] : undefined;
    case "vehicleType":
    case "text":
      return typeof value === "string" ? value : undefined;
  }
}

function quoted(kind: FieldKind, shown: string): string {
  return kind === "text" ? `“${shown}”` : shown;
}

/** One sentence per changed field: "Name changed from “Kamal Slva” to “Kamal Silva”". */
function fieldSentence(spec: FieldSpec, before: unknown, after: unknown): string {
  const from = display(spec.kind, before);
  const to = display(spec.kind, after);
  if (from === undefined && to !== undefined)
    return `${spec.label} set to ${quoted(spec.kind, to)}`;
  if (from !== undefined && to === undefined)
    return `${spec.label} removed (was ${quoted(spec.kind, from)})`;
  if (from !== undefined && to !== undefined)
    return `${spec.label} changed from ${quoted(spec.kind, from)} to ${quoted(spec.kind, to)}`;
  return `${spec.label} changed`;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** The sentences one audit row stands for — usually one, several when one save changed several fields. */
function sentencesFor(table: HistoryEntityTable, entry: AuditLogEntry): string[] {
  const noun = NOUN[table];
  const before = entry.before ?? {};
  const after = entry.after ?? {};

  if (entry.action === "insert") return [`${noun} added`];
  if (entry.action === "void") {
    const reason = after["voided_reason"];
    return [typeof reason === "string" && reason !== "" ? `Archived — “${reason}”` : "Archived"];
  }

  const sentences: string[] = [];
  if (before["voided_at"] != null && after["voided_at"] == null) sentences.push("Unarchived");
  if (table === "vehicle" && !same(before["lifecycle"], after["lifecycle"])) {
    sentences.push(
      after["lifecycle"] === "archived"
        ? "Archived"
        : after["lifecycle"] === "disposed"
          ? "Disposed of"
          : "Unarchived",
    );
  }
  if (table === "driver" && !same(before["linked_user_id"], after["linked_user_id"])) {
    sentences.push(after["linked_user_id"] == null ? "Account unlinked" : "Account linked");
  }

  for (const [column, spec] of Object.entries(FIELDS[table])) {
    if (!same(before[column], after[column])) {
      sentences.push(fieldSentence(spec, before[column], after[column]));
    }
  }

  // A changed mobile clears verification as a side effect (A-39); said only
  // when verification changed on its own.
  if (
    "number_verified_at" in after &&
    before["number_verified_at"] == null &&
    after["number_verified_at"] != null
  ) {
    sentences.push("Mobile number confirmed");
  }

  return sentences.length > 0 ? sentences : ["Other details updated"];
}

/**
 * F-1.12/F-8.6: a driver's, customer's or vehicle's audit trail in the
 * words the forms use — who changed what, from what to what, and when.
 * `paymentAuditEntryToTimeline`'s sibling: the same member lookup, the
 * same "The system" / "A former member" fallbacks, but a field-by-field
 * differ, because an edit sheet can change several fields in one save.
 * One Timeline row per changed field, each with the same who/when.
 */
export function entityAuditEntryToTimeline(
  table: HistoryEntityTable,
  entry: AuditLogEntry,
  members: BusinessMemberResponse[],
): TimelineEntry[] {
  // A current member with no display name is "A member", not "A former
  // member" — `displayName` is nullable and the two are different facts.
  const member = members.find((m) => m.userId === entry.changedBy);
  const who =
    member !== undefined
      ? (member.displayName ?? "A member")
      : entry.changedBy !== null
        ? "A former member"
        : "The system";
  const whenLabel = formatTimestamp(entry.changedAt, { withTime: true });
  return sentencesFor(table, entry).map((description, i) => ({
    key: `${entry.id}-${String(i)}`,
    who,
    whenLabel,
    description,
  }));
}
