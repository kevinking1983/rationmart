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

export const riderAlert = (
  record: { rider_id: string | null; status: string; order_number: string },
  old: { rider_id: string | null; status: string },
): RiderAlert | null => {
  if (!record.rider_id) return null;
  if (record.rider_id !== old.rider_id) {
    return { title: "New order for you", body: `Order #${record.order_number} is yours. Open RationMart Delivery and accept it now.`, channelId: "new_orders" };
  }
  if (record.status === "ready" && old.status !== "ready") {
    return { title: "Order ready for pickup", body: `Order #${record.order_number} is packed and waiting at the store.`, channelId: "orders" };
  }
  return null;
};
