import { ApiError } from "./api.js";

/** UI §9.5's sentence for a request that got no answer. */
export const CANNOT_REACH_SERVER = "Couldn't reach the server. Check your connection.";

/** Why a write was not saved: the server's own words, or, with no answer, never the browser's "Failed to fetch". */
export function writeErrorMessage(error: Error): string {
  return error instanceof ApiError ? error.message : CANNOT_REACH_SERVER;
}
