/**
 * What the customer is told about their order, kept apart from index.ts so it can be tested
 * without a database or a push service.
 */

export interface OrderMessage {
  title: string;
  body: string;
}

/** The customer's message for each order status ({n} is the order number). */
export const MESSAGES: Record<string, OrderMessage> = {
  awaiting_customer: { title: "Please review your order", body: "Order #{n} has changes or a bill for you to check. Open it to accept or decline." },
  pending_payment: { title: "Order confirmed: pay now", body: "Order #{n} is confirmed. Complete the payment within 2 hours to keep it." },
  placed: { title: "Order confirmed", body: "The store has your order #{n}. We will update you as it moves." },
  accepted: { title: "Being prepared", body: "Your order #{n} is being prepared at the store." },
  packing: { title: "Packing now", body: "Your items for #{n} are being packed." },
  ready: { title: "Packed and ready", body: "Order #{n} is packed and waiting for its delivery partner." },
  picked_up: { title: "Rider picked up", body: "Your rider has picked up order #{n}." },
  out_for_delivery: { title: "On the way", body: "Order #{n} is out for delivery. Keep your phone handy." },
  delivered: { title: "Delivered", body: "Order #{n} has been delivered. Enjoy!" },
  cancelled: { title: "Order cancelled", body: "Order #{n} was cancelled. Any payment is being refunded." },
  refunded: {
    title: "Order refunded",
    body: "Order #{n} has been refunded. It goes back to how you paid, unless you chose your RationMart wallet; to UPI or a card it usually takes 5 to 7 working days. Open the order to see where it went.",
  },
};

/** The message for a status with the order number filled in, or null when the customer is not told. */
export const orderMessage = (status: string, orderNumber: string): OrderMessage | null => {
  const m = MESSAGES[status];
  return m ? { title: m.title, body: m.body.replaceAll("{n}", orderNumber) } : null;
};

interface InsertedOrder {
  status: string;
  order_number: string;
}

/**
 * A new order (the database's insert trigger): the customer hears straight away about a bill to
 * check (a photo order), and about an order placed at once (cash on delivery or the RATION
 * wallet; online orders start waiting for payment and are confirmed by an update). B2B orders
 * waiting for the shop to confirm stock are not confirmed to the customer yet.
 */
export const newOrderMessage = (o: InsertedOrder): OrderMessage | null =>
  o.status === "awaiting_customer" || o.status === "placed" ? orderMessage(o.status, o.order_number) : null;

/**
 * "We deliver here now": the one message a customer on the area waitlist gets when an admin
 * notifies the waitlist for a new store's area (admin_notify_area_waitlist, migration 0084).
 */
export const areaOpenMessage = (kind: string, area: string | null): { title: string; body: string } => {
  const where = area?.trim() ? ` to ${area.trim()}` : " where you asked";
  return kind === "godown"
    ? { title: "We deliver here now", body: `RationMart now delivers${where}, in 2 days. Open the app to start shopping.` }
    : { title: "We deliver here now", body: `RationMart now delivers${where} in minutes. Open the app to start shopping.` };
};

// discover build (0118) ---------------------------------------------------------------------------
/** A product the customer asked for (Request a product) is now in the catalogue. */
export const productAddedMessage = (name: string): OrderMessage => ({
  title: `It's in: ${name.trim() || "the item you asked for"}`,
  body: "You asked for it, and it's here now. Open RationMart to add it to your cart.",
});

/**
 * Whether the customer gets order-status pushes: on unless they switched order updates off
 * (Account > Notifications; notification_prefs, 0118). No row means the default, on.
 */
export const orderUpdatesOn = (prefs: { order_updates?: boolean | null } | null | undefined): boolean => prefs?.order_updates !== false;

/**
 * Whether a push for this order status follows the order-updates switch. A bill waiting for the
 * customer (awaiting_customer: built from their photo, or changes to accept) is something they must
 * answer within hours, not a status update, so it is always sent; every other status follows the switch.
 */
export const followsOrderUpdates = (status: string): boolean => status !== "awaiting_customer";

/**
 * photocall build (0121): the store's message about a handwritten list (send_photo_request_message).
 * The executive's own words, cut to fit a notification; the customer answers on the list in the app.
 */
export const photoMessage = (body: string): { title: string; body: string } => {
  const text = body.replace(/\s+/g, " ").trim();
  return { title: "A message about your list", body: text.length > 178 ? `${text.slice(0, 177)}…` : text || "Your store has a question about your list. Open the app to answer." };
};

// morning build (0144) ----------------------------------------------------------------------------

/**
 * A morning-deliveries order (channel "morning"): no doorbell, so no "on the way" at 5:30 am; only
 * the bag at the door (a message the customer waits for: says what happened).
 */
export const morningOrderMessage = (status: string): OrderMessage | null =>
  status === "delivered" ? { title: "Left at your door", body: "Your morning delivery is at your door. The rider's photo is in the app." } : null;

/** The one message two days before a booking's last delivery (run_morning_jobs, 0144). No renewal. */
export const morningEndsMessage = (dayName: string): OrderMessage => ({
  title: "Morning deliveries",
  body: `Your morning deliveries end on ${dayName.trim() || "the day after tomorrow"}. Book the next ones anytime.`,
});

// b2border build (0151) ---------------------------------------------------------------------------

/** "6:30 am", "8 am", "9 pm" from "HH:MM" (India time, as the standing order keeps it). */
export const clockWords = (hhmm: string): string => {
  const [h, m] = hhmm.split(":").map((x) => Number(x));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
};

/** "6:30 to 8 am"; "11 am to 1 pm" when the two halves of the day differ. */
export const windowWords = (from: string, to: string): string => {
  const a = clockWords(from);
  const b = clockWords(to);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
};

/** ₹18,420 (or ₹18,420.50) from paise, in Indian grouping. */
export const rupees = (paise: number): string =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export interface StandingEvening {
  day_name: string;
  amount: number;
  store_name: string;
  items: number;
  window_from: string;
  window_to: string;
  cutoff: string;
  payment: string;
}

/**
 * The evening before a standing order's day (run_b2b_jobs, 0151): the business's own order, in its
 * words. The day's amount at this evening's prices, as an estimate (standing build, 0173: the bill is
 * made at the prices when it leaves the shop); what comes, from whom and when; until when it can be
 * changed or skipped. A message the business waits for, so it is always sent.
 */
export const standingEveningMessage = (r: StandingEvening): OrderMessage => {
  const day = r.day_name.trim() || "Tomorrow";
  const items = `${r.items} ${r.items === 1 ? "item" : "items"}`;
  const pay = r.payment === "prepaid" ? " Pay online when the bill is made, or at the door." : "";
  return {
    title: `${day}'s order: about ${rupees(r.amount)}`,
    body: `${r.store_name} · ${items} · ${windowWords(r.window_from, r.window_to)}. Estimate at today's prices; the bill uses the prices when it leaves the shop. Change or skip by ${clockWords(r.cutoff)}.${pay}`,
  };
};

// standing build (0173) -----------------------------------------------------------------------------

/** A prepaid standing order's bill, made as it leaves the shop (core.standing_bill). */
export interface StandingBill {
  order_number: string;
  /** What is left to pay (paise). */
  amount: number;
  /** An online payment is open for the bill (else: at the door only). */
  pay_online: boolean;
}

/**
 * The bill of a prepaid standing order, made just before it leaves the shop at the prices then: pay it
 * online in the app now, or at the door. No word about the estimate (owner: no warning when it is above).
 */
export const standingBillMessage = (r: StandingBill): OrderMessage => ({
  title: `Your bill: ${rupees(r.amount)}`,
  body: r.pay_online
    ? `Order #${r.order_number} is on its way. Pay online in the app now, or at the door (cash or UPI).`
    : `Order #${r.order_number} is on its way. Pay at the door (cash or UPI).`,
});

/** Standing orders turned off or on again in the Console's Settings (admin_set_standing_on). */
export const standingSwitchMessage = (on: boolean, dayName?: string | null): OrderMessage =>
  on
    ? {
      title: "Standing orders are back",
      body: dayName?.trim()
        ? `Your standing orders run again. The next one comes on ${dayName.trim()}; the evening before, we send its amount.`
        : "Your standing orders run again. The evening before each one, we send its amount.",
    }
    : {
      title: "Standing orders are paused",
      body: "RationMart has paused standing orders for now. Nothing new goes to the shop; an order already sent still comes. We'll message you when they restart.",
    };

/**
 * The shop's message when an order it accepted from stock moves on from waiting for payment: paid
 * online, or (a prepaid standing order unpaid by its delivery day, 0151) paid at the door.
 */
export const b2bPackMessage = (orderNumber: string, paymentMethod: string | null | undefined): OrderMessage =>
  paymentMethod === "cod"
    ? { title: "New B2B order", body: `Order #${orderNumber} will be paid at the door (cash or UPI). Please pack it.` }
    : { title: "New B2B order", body: `Order #${orderNumber} is paid. Please pack it.` };
