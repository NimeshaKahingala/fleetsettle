import type { ErrorBody, ErrorCode } from "@fleetsettle/shared";

/**
 * §12.1: "the token getter is injected rather than imported, so the API
 * layer never depends on the auth SDK directly" — this is the whole point
 * of P1's Asgardeo decision being reversible on this side too. Nothing
 * here imports `@asgardeo/auth-react`.
 */
export type TokenGetter = () => Promise<string>;

/**
 * Decision 23 (PLATFORM-ADMIN-AND-MULTI-BUSINESS-DESIGN-2026-08-17.md §2):
 * a second, *parallel* getter — not a widened `TokenGetter` — mirroring its
 * shape exactly: read fresh on every call, never a value captured once at
 * construction time. `auth-asgardeo.ts`/`auth-stub.ts` stay untouched;
 * business selection is a membership fact resolved server-side, not an
 * identity one, so it has no business living in the auth modules.
 *
 * `null` covers both "nothing selected yet" and "only one membership, so
 * there is nothing to select" — sending no header in either case is what
 * matches `authMiddleware`'s own step 4a (no header, one membership →
 * resolve it anyway), not an omission.
 */
export type BusinessIdGetter = () => string | null;

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly requestId: string;
  /** GAP-44: the first error `details` a client actually reads — untyped here (the base wire shape), narrowed by the caller against the specific `code` it already checked (`VehicleDoubleBookedDetails`, for `VEHICLE_DOUBLE_BOOKED`). */
  readonly details?: unknown;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    requestId: string,
    details?: unknown,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.details = details;
  }
}

/** M-58: what every sheet says when its save got no answer. Not that it failed: nobody here can know. */
export const MAY_HAVE_BEEN_SAVED =
  "The server didn't answer, so this may have been saved. Check what is recorded before saving it again.";

/**
 * GAP-271: a write that was sent and never answered — the connection failed,
 * or was lost part-way through a reply that said it had worked, or something in
 * between the two gave up waiting (a 5xx not in the API's own words). The
 * server may have saved it. Never used for a read, for a refusal (`ApiError`), or for a
 * write that was never sent. Its message is the sentence itself, because every
 * sheet already shows the message of a save that failed.
 */
export class NoAnswerError extends Error {
  constructor(cause: unknown) {
    super(MAY_HAVE_BEEN_SAVED, { cause });
  }
}

export interface BlobResponse {
  blob: Blob;
  contentType: string;
}

export interface ApiClient {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  put<T>(path: string, body: unknown): Promise<T>;
  patch<T>(path: string, body: unknown): Promise<T>;
  /** A7/GAP-16: the image is the request body, not JSON — `postBinary` sets the caller's own `Content-Type` and expects the usual JSON metadata response back. */
  postBinary<T>(path: string, blob: Blob, contentType: string): Promise<T>;
  /** Fetches an attachment's bytes through the Worker — never a public or presigned URL (A7's plan, decisions 1-2), so this always carries the bearer token. */
  getBlob(path: string): Promise<BlobResponse>;
}

/** The API words every error it sends, its own 500 included (`errorHandler`). A gateway's page is not one. */
const isErrorBody = (body: Partial<ErrorBody> | null): body is ErrorBody =>
  typeof body?.code === "string" &&
  typeof body.error === "string" &&
  typeof body.requestId === "string" &&
  body.requestId !== "";

/** Whether an error came from the API: any 4xx, or a 5xx in its own words, which always carry a request id. */
export const isFromApi = (err: unknown): err is ApiError =>
  err instanceof ApiError && (err.status < 500 || err.requestId !== "");

/** `/api/` and plain segments, then at most one query. */
const PLAIN_PATH = /^\/api(?:\/[A-Za-z0-9_-]+)+(?:\?[^?#\\\s\p{Cc}]*)?$/u;

/** A refused path with everything but the app's own words taken out: `/api/driver/[refused]/view?…`. */
function pathShape(path: string): string {
  const [route = "", ...query] = path.split("?");
  const segments = route.split("/").map((segment) => {
    if (/^[a-z-]*$/.test(segment)) return segment;
    return /^[A-Za-z0-9_-]+$/.test(segment) ? ":id" : "[refused]";
  });
  return segments.join("/") + (query.length > 0 ? "?…" : "");
}

/**
 * GAP-257, the second layer. The shells already refuse an address whose id is
 * not plain (`addressIds.ts`); this stops an id from anywhere else changing
 * which endpoint is asked, reads and writes alike. It sees only the finished
 * path, so a `/` or `?` inside an id looks like the path's own — that is the
 * first layer's to catch.
 *
 * Fails as a 404 would, so a screen says the record is not there and the
 * request is not retried. The warning is the only sign that no server was
 * asked.
 */
function refuseAlteredPath(path: string): void {
  if (!PLAIN_PATH.test(path)) {
    // The shape carries no id, value or token.
    console.warn(`Request refused before sending: ${pathShape(path)}`);
    throw new ApiError(404, "NOT_FOUND", "Not a path this app asks for", "");
  }
}

/**
 * The client never talks to the database (§12.1) — every read and write
 * goes through this, to the Worker API. Retrying a request whose token
 * expired mid-flight, and pausing/resuming the offline mutation queue on a
 * 401, is M-12's job (P12) — this client only does the one request it was
 * asked for.
 */
export function createApiClient(
  baseUrl: string,
  getToken: TokenGetter,
  getBusinessId: BusinessIdGetter,
): ApiClient {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const noAnswer = (cause: unknown): never => {
      throw init?.method === undefined ? cause : new NoAnswerError(cause);
    };
    refuseAlteredPath(path);
    // Before anything is waited for: a held entry's business is known only now (`sendUnder`).
    const businessId = getBusinessId();
    const token = await getToken();
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(businessId !== null ? { "X-Business-Id": businessId } : {}),
        ...init?.headers,
      },
    }).catch(noAnswer);

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as Partial<ErrorBody> | null;
      if (res.status >= 500 && !isErrorBody(body) && init?.method !== undefined) {
        noAnswer(new Error(`HTTP ${res.status.toString()} from in front of the API`));
      }
      throw new ApiError(
        res.status,
        body?.code ?? "INTERNAL_ERROR",
        body?.error ?? res.statusText,
        body?.requestId ?? "",
        body?.details,
      );
    }

    if (res.status === 204) return undefined as T;
    return (await res.json().catch(noAnswer)) as T;
  }

  /**
   * `request<T>()`'s own error handling, for a blob body instead of a JSON
   * one — the two response shapes can't share one code path (`res.json()`
   * and `res.blob()` each consume the body once, and only one applies).
   */
  async function requestBlob(path: string): Promise<BlobResponse> {
    refuseAlteredPath(path);
    const token = await getToken();
    const businessId = getBusinessId();
    const res = await fetch(`${baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        ...(businessId !== null ? { "X-Business-Id": businessId } : {}),
      },
    });

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as Partial<ErrorBody> | null;
      throw new ApiError(
        res.status,
        body?.code ?? "INTERNAL_ERROR",
        body?.error ?? res.statusText,
        body?.requestId ?? "",
        body?.details,
      );
    }

    const blob = await res.blob();
    return { blob, contentType: res.headers.get("content-type") ?? blob.type };
  }

  return {
    get: <T>(path: string) => request<T>(path),
    post: <T>(path: string, body: unknown) =>
      request<T>(path, { method: "POST", body: JSON.stringify(body) }),
    put: <T>(path: string, body: unknown) =>
      request<T>(path, { method: "PUT", body: JSON.stringify(body) }),
    patch: <T>(path: string, body: unknown) =>
      request<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
    // The default header block sets Content-Type: application/json before
    // spreading init?.headers, so this override lands last and wins — the
    // JSON default is never actually sent for a binary body.
    postBinary: <T>(path: string, blob: Blob, contentType: string) =>
      request<T>(path, { method: "POST", body: blob, headers: { "Content-Type": contentType } }),
    getBlob: (path: string) => requestBlob(path),
  };
}
