import { env } from "./env";

/**
 * The Wallet switch (0114) for server-rendered pages (the legal pages' wallet part), from
 * public.wallet_is_on() and refreshed every minute. Off when the database cannot be reached: the wallet
 * stays hidden.
 */
export const getWalletOn = async (): Promise<boolean> => {
  try {
    const res = await fetch(`${env.supabaseUrl}/rest/v1/rpc/wallet_is_on`, {
      method: "POST",
      headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${env.supabaseAnonKey}`, "Content-Type": "application/json" },
      body: "{}",
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? (await res.json()) === true : false;
  } catch {
    return false;
  }
};
