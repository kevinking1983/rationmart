/**
 * The RATION wallet plus another way to pay (0089): the wallet pays what it can and the rest is
 * paid online or on delivery. place_order answers what the wallet paid (wallet_paid) and what is
 * left (to_pay); the gateway's order is opened for the rest only.
 */

/** What place_order answers. */
export interface PlacedOrder {
  order_id: string;
  order_number: string;
  status: string;
  total: number;
  payment_method?: string;
  /** Paise the RATION wallet paid (the whole total on a wallet order). */
  wallet_paid?: number;
  /** Paise still to pay online or on delivery. */
  to_pay?: number;
}

/**
 * The amount to open the gateway's checkout for, or null when there is none to open: the order is
 * not waiting for an online payment (cash on delivery, or the wallet covered everything), or
 * nothing is left to pay. Answers from before 0089 carry no to_pay: the total.
 */
export const onlineAmount = (placed: PlacedOrder, online: boolean): number | null => {
  if (!online || placed.status !== "pending_payment") return null;
  const due = typeof placed.to_pay === "number" ? placed.to_pay : placed.total;
  return due > 0 ? due : null;
};

/** An open Cashfree order is offered again only when it is for exactly what is still due (its amount is in rupees). */
export const sameAmount = (gatewayRupees: number, duePaise: number): boolean => Math.round(gatewayRupees * 100) === duePaise;
