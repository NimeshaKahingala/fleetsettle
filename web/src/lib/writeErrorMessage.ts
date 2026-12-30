import { ApiError, NoAnswerError } from "./api.js";

/** UI §9.5's sentence for a read that got no answer, and for a write that was never sent. */
export const CANNOT_REACH_SERVER = "Couldn't reach the server. Check your connection.";

/** Why a write was not saved: the server's own words, or that it may have been (M-58). Never the browser's "Failed to fetch". */
export function writeErrorMessage(error: Error): string {
  return error instanceof ApiError || error instanceof NoAnswerError
    ? error.message
    : CANNOT_REACH_SERVER;
}
