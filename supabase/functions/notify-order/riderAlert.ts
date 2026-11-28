/**
 * The push a rider gets when an order changes (pure, for tests). A new order given to the rider
 * goes on the delivery app's "new_orders" channel (loudest, on the lock screen) and says it must be
 * accepted in time (the accept timer, migration 0085); "ready for pickup" stays on "orders".
 */
export interface RiderAlert {
  title: string;
  body: string;
  channelId: "new_orders" | "orders";
}

/**
 * How the rider came to have the order (rider_alert_kind, 0138; hunt-server): "offer" an automatic
 * assignment with the accept timer, "own" taken by the rider themselves (no push: they know),
 * "assigned" given by the store or an admin (nothing to accept, so the text does not ask for it).
 */
export type RiderAlertKind = "offer" | "own" | "assigned";

export const riderAlert = (
  record: { rider_id: string | null; status: string; order_number: string },
  old: { rider_id: string | null; status: string },
  kind: RiderAlertKind = "offer",
): RiderAlert | null => {
  if (!record.rider_id) return null;
  if (record.rider_id !== old.rider_id) {
    if (kind === "own") return null;
    if (kind === "assigned") {
      return { title: "Order assigned to you", body: `Order #${record.order_number} was given to you. Open RationMart Delivery to see it.`, channelId: "new_orders" };
    }
    return { title: "New order for you", body: `Order #${record.order_number} is yours. Open RationMart Delivery and accept it now.`, channelId: "new_orders" };
  }
  if (record.status === "ready" && old.status !== "ready") {
    return { title: "Order ready for pickup", body: `Order #${record.order_number} is packed and waiting at the store.`, channelId: "orders" };
  }
  return null;
};
