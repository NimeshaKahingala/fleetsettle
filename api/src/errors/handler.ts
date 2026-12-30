import type { ErrorHandler } from "hono";
import { WireFormatError, type ErrorBody } from "@fleetsettle/shared";
import type { Env } from "../types.js";
import { HTTPException } from "hono/http-exception";
import {
  isDatedAfterVehicleArchivedViolation,
  isInvalidDateViolation,
  isGivenUpForAnotherSave,
  isLeaseDaysTakenViolation,
  isNumericOutOfRangeViolation,
  isPartyArchivedViolation,
  isUniqueViolation,
  isUnstorableTextViolation,
  isVehicleArchivedViolation,
} from "../db/pg-error.js";
import {
  AppError,
  DatedAfterVehicleArchivedError,
  LeaseOverlapsError,
  PartyArchivedError,
  TryAgainError,
  ValidationError,
  VehicleArchivedForNewWorkError,
  VehicleDoubleBookedError,
} from "./app-error.js";

/**
 * The one global `app.onError` (IG §3.3). Handlers throw; this is the only
 * place an error becomes an HTTP response, so the shape on the wire cannot
 * drift between flows. It also emits the request's log line for the error
 * path — `error` level with a stack for a 5xx, `warn` for a 4xx (IG §3.4) —
 * and marks the request so the logger middleware does not log it a second
 * time on the way back out.
 */
/**
 * GAP-239 review item 5: Hono's own validator throws `HTTPException(400)`
 * for a body that does not parse ("Malformed JSON in request body"). It was
 * not an `AppError`, so it reached the 500 branch below. Narrowed to a 400
 * `HTTPException` — Hono's other uses of the class (a 401 from its own
 * auth helpers, none of which this app mounts) keep falling through.
 */
function isMalformedBody(err: unknown): boolean {
  return err instanceof HTTPException && err.status === 400;
}

export const errorHandler: ErrorHandler<Env> = (err, c) => {
  const requestId = c.get("requestId");

  // GAP-178/B13. Mapped here rather than at each domain call site, and
  // deliberately against this codebase's own convention for DB-enforced
  // invariants (the ~25 `isPeriodClosedViolation` catches).
  //
  // Claude's review of PR #117 found the mapping had no caller at all, so an
  // ordinary write against an archived party surfaced as an unexplained 500.
  // Adding it to every domain catch would be ~25 edits that a write path
  // added next year would silently miss — which is the same drift argument
  // that made migration 0031 a trigger rather than a lock on each write
  // path. The guard covers every money write path by construction, so its
  // mapping should too.
  //
  // GAP-264: migration 0044's vehicle guard is mapped here for the same reason.
  //
  // GAP-278: so is migration 0047's, which an extension or a closing date can
  // also meet, and the calendar's one-booking-a-day rule, which confirming a
  // hold can meet now that a rental reserves its days when it starts.
  //
  // `assert_period_open` stays per-site: a caller sometimes wants to handle
  // PERIOD_CLOSED rather than return it, and several do.
  // NL-1: the same reasoning as the archive guard just above — defence in
  // depth for a calendar-invalid date reaching Postgres by some path other
  // than `asBusinessDate`, which already rejects one at the schema layer.
  //
  // L-1/NL-1, 31 Aug 2026: `WireFormatError` is "this string is not a valid
  // wire value", thrown by `money.ts`'s `parse()` and `dates.ts`'s
  // `asBusinessDate()` and by nothing else. Most callers reach those through
  // a zod schema first (`moneyWireSchema`/`businessDateSchema`), where a bad
  // value never gets this far — but several handlers call
  // `asBusinessDate(body.someField)` directly on a field typed as a bare
  // string, with no zod-level shape+calendar check in front of it
  // (`expense.spentOn`, `advance.issuedOn`, several others). For those this
  // is the only signal a bad date ever produces, and it would otherwise
  // reach here as an uncaught exception — a 500, not the 400 both codecs'
  // own messages already describe.
  //
  // Narrowed from a bare `err instanceof TypeError` after review (both
  // Copilot and claude[bot] on PR #170, and they were right). That version
  // was justified by a grep finding no third `throw new TypeError`, which is
  // true and beside the point: the engine raises `TypeError` itself for a
  // whole family of ordinary bugs nobody writes as a `throw` — a null deref,
  // mixing BigInt with Number, `JSON.stringify` on a bigint a handler forgot
  // to `toWire`. Every one of those would have been reported to the caller
  // as a 400 with the raw internal message, logged at `warn`, and stripped
  // of its stack (only attached at `error`, below) — a real server bug
  // dressed up as the user's own typo. See `wire-format-error.ts`.
  // GAP-239 second review: an unstorable character or an overflowing number
  // is the caller's mistake only when the caller sent something. On a read
  // nothing was sent, so the same SQLSTATE is a server-computed value going
  // wrong — a real bug, which stays a 500 and is logged with its stack
  // rather than reported to the user as "too large to save".
  const carriesInput = c.req.method !== "GET" && c.req.method !== "HEAD";
  const mapped = isPartyArchivedViolation(err)
    ? new PartyArchivedError()
    : isVehicleArchivedViolation(err)
      ? new VehicleArchivedForNewWorkError()
      : isDatedAfterVehicleArchivedViolation(err)
        ? new DatedAfterVehicleArchivedError()
        : isLeaseDaysTakenViolation(err)
          ? new LeaseOverlapsError()
          : isUniqueViolation(err, "one_arrangement_per_vehicle_day")
            ? new VehicleDoubleBookedError()
            : carriesInput && isGivenUpForAnotherSave(err)
              ? new TryAgainError()
              : isInvalidDateViolation(err)
                ? new ValidationError("Not a valid calendar date")
                : err instanceof WireFormatError
                  ? new ValidationError(err.message)
                  : carriesInput && isUnstorableTextViolation(err)
                    ? new ValidationError(
                        "Some text contains a character that cannot be saved — remove it and try again",
                      )
                    : carriesInput && isNumericOutOfRangeViolation(err)
                      ? new ValidationError("A number is too large to save")
                      : isMalformedBody(err)
                        ? new ValidationError("The request body is not valid JSON")
                        : err;
  const appError = mapped instanceof AppError ? mapped : undefined;
  const status = appError?.status ?? 500;
  const level = status >= 500 ? "error" : "warn";

  // eslint-disable-next-line no-console -- IG §3.4: the one sanctioned structured-log emission point for the error path
  console.log(
    JSON.stringify({
      level,
      requestId,
      method: c.req.method,
      path: c.req.path,
      status,
      businessId: c.get("businessId"),
      userId: c.get("userId"),
      // eslint-disable-next-line no-restricted-syntax -- log timestamp (a UTC instant), not a business date
      timestamp: new Date().toISOString(),
      ...(level === "error" ? { stack: err instanceof Error ? err.stack : undefined } : {}),
    }),
  );
  c.set("errorLogged", true);

  const body: ErrorBody = {
    error: appError?.message ?? "Internal error",
    code: appError?.code ?? "INTERNAL_ERROR",
    requestId,
    ...(appError?.details !== undefined ? { details: appError.details } : {}),
  };

  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "X-Request-Id": requestId },
  });
};
