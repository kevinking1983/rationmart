import type { ReactNode } from "react";

import { getWalletOn } from "@/lib/walletServer";

/**
 * A legal page's wallet part (store credit, refunds to the wallet by the customer's recorded choice):
 * shown only while Console > Settings > Wallet is On (0114).
 */
export async function WalletOnly({ children }: { children: ReactNode }) {
  return (await getWalletOn()) ? <>{children}</> : null;
}
