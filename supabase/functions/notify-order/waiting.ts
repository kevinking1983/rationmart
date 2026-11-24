/** The stages of an order nobody accepts (migration 0086): the store's manager, the admins, the customer's cancel. */
export type WaitingStage = "store" | "admins" | "cancel";
type Message = { title: string; body: string };

/** The words for each stage of an order nobody accepts: for staff, and for the customer. */
export const waitingMessages = (stage: WaitingStage, n: string, channel: string): { staff: Message | null; customer: Message | null } => {
  const b2b = channel === "b2b";
  const waitFor = b2b ? "confirmed" : "accepted";
  return {
    staff:
      stage === "store"
        ? { title: "Order waiting to be accepted", body: `Order #${n} has not been ${waitFor} yet. Please ${b2b ? "confirm" : "accept"} it now.` }
        : stage === "admins"
          ? { title: "Nobody has accepted an order", body: `Order #${n} is still not ${waitFor}, after the store was alerted. It is red in the control room.` }
          : null,
    customer:
      stage === "admins"
        ? { title: "Your order is being confirmed", body: `The store is taking longer to confirm order #${n}. We're on it.` }
        : stage === "cancel"
          ? { title: "Still not confirmed", body: `Sorry, order #${n} is still not confirmed. You can wait, or cancel it from the order page for a full refund.` }
          : null,
  };
};
