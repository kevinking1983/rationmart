import type { SupportSettings } from "./support";

/**
 * customer build (r1): the app's help questions, from the real rules. Item problems: within the fresh
 * window for fresh departments and the longer one for the rest (Console > Settings > Support:
 * fresh_complaint_window_hours, complaint_window_hours; 24 and 48 to start). Cancelling: a placed order
 * cannot be cancelled, except when the store has not accepted it in time (Console > Settings > Order
 * wait: the order page then offers Cancel, with a full refund).
 */
export const helpFaq = (s: Pick<SupportSettings, "complaint_window_hours" | "fresh_complaint_window_hours"> | null | undefined): { q: string; a: string }[] => {
  const other = s?.complaint_window_hours ?? 48;
  const fresh = s?.fresh_complaint_window_hours ?? 24;
  const when = fresh === other
    ? `within ${other} hours of delivery`
    : `within ${fresh} hours of delivery for fresh items (fruit, vegetables, dairy, bread, meat and similar) and ${other} hours for everything else`;
  return [
    { q: "Where is my order?", a: "Open the order from the Orders tab to see its live status. Most orders arrive within the promised time." },
    { q: "An item is missing or damaged", a: `Open the order and tap Get help ${when}. Choose the items, add a photo, and we refund you after a check.` },
    { q: "How do refunds work?", a: "Refunds go back to how you paid: online payments to the UPI, card or bank in 5 to 7 working days; an order paid in cash by bank or UPI transfer." },
    {
      q: "Can I cancel an order?",
      a: "Orders are packed as soon as they are placed, so a placed order cannot be cancelled. One exception: if the store has not accepted your order in time, the order page offers Cancel, with a full refund. If something is wrong with an order, open it and tap Get help: missing, damaged, wrong or late items are put right by our support team.",
    },
  ];
};
