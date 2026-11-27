import { describeRiderError } from "@ration/api";

import { isNetworkError } from "./network";

/**
 * What a tap that failed says. A tap that did not reach the server (or got no answer in time) is
 * never kept to send later: the rider sees it did not go through and taps again.
 */
export const tapError = (e: unknown): string =>
  isNetworkError(e) ? "Did not go through: no answer from RationMart (check your internet), then try again."
    // 0088: the store checks every item before the order can be picked up.
    : errorCode(e) === "ITEMS_NOT_CHECKED" ? "The store has not finished checking the items yet. Ask them to finish Check items, then tap again."
    : describeRiderError(e);

const errorCode = (e: unknown): string =>
  e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string" ? (e as { message: string }).message : "";
