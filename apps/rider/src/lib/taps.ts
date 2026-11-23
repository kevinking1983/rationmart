import { describeRiderError } from "@ration/api";

import { isNetworkError } from "./network";

/**
 * What a tap that failed says. A tap that did not reach the server (or got no answer in time) is
 * never kept to send later: the rider sees it did not go through and taps again.
 */
export const tapError = (e: unknown): string =>
  isNetworkError(e) ? "Did not go through: no answer from RATION (check your internet), then try again." : describeRiderError(e);
