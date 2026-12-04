/**
 * The Wallet switch (0114, decided 26 Nov 2026): Console > Settings > Wallet, On or Off, logged, and Off
 * to start with. While Off everything about the wallet is hidden from customers (balance, "Use wallet"
 * at checkout, the wallet choice on refunds and help requests, wallet settings, wallet lines) and every
 * refund goes back to how the customer paid. A fixed setting the team controls, not AI.
 */
import type { Client } from "./client";

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;

const call = async <T>(client: Client, fn: string, args?: Record<string, unknown>): Promise<T> => {
  const { data, error } = await (client as unknown as { rpc: UntypedRpc }).rpc(fn, args);
  if (error) throw error;
  return data as T;
};

/** The one line every wallet screen shows while the wallet is On. */
export const WALLET_STORE_CREDIT = "Store credit: spent only on RationMart; it cannot be withdrawn or transferred.";

/** How long screens keep the switch before asking again (the Console's change reaches them within this). */
export const WALLET_SWITCH_STALE_MS = 60_000;

export interface WalletSettings {
  is_on: boolean;
  updated_at: string;
  updated_by_name: string | null;
  /** Customers holding a balance now, and how much in all (paise): what stays hidden while Off. */
  customers_with_balance: number;
  balances: number;
  /** Customers who chose "use my wallet by default" (used only while On). */
  wallet_by_default: number;
  /** money build (0161): the referral reward to each side (paise), and rewards earned while the wallet
   *  was Off, kept owed and paid when it is switched On (count, and paise to both sides in all). */
  referral_reward: number;
  referral_owed: number;
  referral_owed_amount: number;
}

/** Why a change was refused, in plain words (null: not a wallet error). */
export const describeWalletError = (e: unknown): string | null => {
  const m = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  if (m.includes("WALLET_OFF")) return "The wallet is switched off (Console > Settings > Wallet), so nothing can go to or come from it. Refunds go back to how the customer paid; goodwill goes as a coupon.";
  return null;
};

/** The customer's words when something needs the wallet while it is Off. */
export const WALLET_OFF_CUSTOMER = "The wallet is not available. Refunds go back to how you paid.";

export const createWalletApi = (client: Client) => ({
  /** For everyone (no login needed). Off when it cannot be read: the wallet stays hidden. */
  isOn: async (): Promise<boolean> => {
    try {
      return (await call<boolean | null>(client, "wallet_is_on")) === true;
    } catch {
      return false;
    }
  },
  /** Admins: the switch and who changed it last. */
  settings: (): Promise<WalletSettings> => call(client, "admin_wallet_settings"),
  /** Admins: On or Off, logged under the admin. */
  update: (on: boolean): Promise<WalletSettings> => call(client, "admin_update_wallet_settings", { p_on: on }),
  /** money build (0161). For everyone: the referral reward each side gets (paise); null when it cannot be read. */
  referralReward: async (): Promise<number | null> => {
    try {
      const v = await call<number | null>(client, "referral_reward");
      return typeof v === "number" ? v : null;
    } catch {
      return null;
    }
  },
  /** money build (0161). Admins: the referral reward (paise, ₹0 to ₹1,000), logged under the admin. */
  updateReferralReward: (paise: number): Promise<WalletSettings> => call(client, "admin_update_referral_reward", { p_amount: paise }),
});

/** Where a help request's refund can go, as the customer is asked (the database holds the same rule). */
export type RefundChoice = "original" | "wallet" | "coupon";

/**
 * What the customer is offered for a help request's refund. While the wallet is Off nothing is asked:
 * the refund goes back to how they paid (an order paid in cash: by bank or UPI transfer), so the list is
 * empty. While On they are always asked: back to how they paid (UPI, card or bank; a cash order by bank
 * or UPI transfer), to the wallet, or a coupon. Nothing is chosen for them.
 */
export const refundChoices = (walletOn: boolean): RefundChoice[] => (walletOn ? ["original", "wallet", "coupon"] : []);

/**
 * What a help request saves as the customer's answer: their choice while the wallet is On, nothing
 * while Off or when they did not answer (the database then keeps "back to how they paid").
 */
export const refundAnswer = (walletOn: boolean, choice: RefundChoice | null | undefined): RefundChoice | undefined =>
  choice && refundChoices(walletOn).includes(choice) ? choice : undefined;

/** "Back to how you paid", in the customer's words for this order. */
export const refundToSourceText = (paymentMethod: string | null | undefined, settlement = "5 to 7 working days to the original payment method"): string =>
  paymentMethod === "cod"
    ? "This order was paid in cash, so support sends the refund by bank or UPI transfer and asks you for the details."
    : paymentMethod === "ration_wallet"
      ? "This order was paid from your RationMart wallet, so the refund goes back there."
      : `Back to the UPI, card or bank you paid with. It takes ${settlement}.`;

/**
 * The Console's first choice for a help request's refund: the customer's answer, else back to how they
 * paid: the online payment when there is one, the wallet for an order paid from it (while On), a
 * manual bank/UPI transfer for cash. Never the wallet while it is Off.
 */
export const defaultRefundDestination = (o: {
  preference: "wallet" | "original" | "coupon" | null | undefined;
  canOriginal: boolean;
  walletOn: boolean;
  paidFromWallet?: boolean;
}): "wallet" | "original" | "manual" | "coupon" => {
  if (o.preference === "coupon") return "coupon";
  if (o.preference === "wallet" && o.walletOn) return "wallet";
  if (o.canOriginal) return "original";
  if (o.paidFromWallet && o.walletOn) return "wallet";
  return "manual";
};
