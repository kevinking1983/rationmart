/**
 * Who may ask for an order's time: whoever holds its share link (with or without a login; the
 * database checks the link: unknown, turned off, expired), or a logged-in person who may see the
 * order (its customer, admins, the store's staff: the same check as the order page's rider details).
 */
import { HttpError } from "../_shared/http.ts";
import { computeEta, type Eta, type EtaOptions, type RoutePoints } from "./eta.ts";

export const SHARE_TOKEN = /^[0-9a-f]{32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface EtaDeps extends EtaOptions {
  /** The route points by a share link (throws the database's refusal). */
  pointsByToken(token: string): Promise<RoutePoints | null>;
  /** Throws 401/403 unless the caller may see this order. */
  checkOrder(orderId: string): Promise<void>;
  /** The route points by order, once the caller is checked. */
  pointsByOrder(orderId: string): Promise<RoutePoints | null>;
}

export const handleEta = async (deps: EtaDeps, body: unknown): Promise<Eta> => {
  const b = (body ?? {}) as { token?: unknown; order_id?: unknown };
  if (typeof b.token === "string") {
    if (!SHARE_TOKEN.test(b.token)) throw new HttpError(400, "SHARE_NOT_FOUND");
    return computeEta(await deps.pointsByToken(b.token), deps);
  }
  if (typeof b.order_id === "string" && UUID.test(b.order_id)) {
    await deps.checkOrder(b.order_id);
    return computeEta(await deps.pointsByOrder(b.order_id), deps);
  }
  throw new HttpError(400, "BAD_REQUEST");
};
