"use client";

import { WALLET_SWITCH_STALE_MS, createWalletApi } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { supabase } from "./supabase";

/** The Wallet switch (0114): Console > Settings > Wallet. */
export const walletApi = createWalletApi(supabase);

export const walletSwitchKey = ["wallet-switch"] as const;

/**
 * Whether the wallet shows (balance, "Use wallet" at checkout, the wallet choice on refunds and help
 * requests, wallet settings and lines). False until it is read and when it cannot be: Off hides it.
 */
export const useWalletOn = (): boolean => {
  const q = useQuery({ queryKey: walletSwitchKey, queryFn: walletApi.isOn, staleTime: WALLET_SWITCH_STALE_MS });
  return q.data === true;
};
