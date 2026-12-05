"use client";

import { RUNS_OUT_TEXT, RUNS_OUT_TITLE } from "@ration/api";

import { useWalletOn } from "@/lib/wallet";

/**
 * checkout build (0176, next-level review point 135): what happens when an item runs out while the
 * order is packed. Not a choice any more: the store always calls first (What RationMart remembers).
 */
export function RunsOut() {
  const walletOn = useWalletOn();
  return (
    <section aria-labelledby="runs-out">
      <h2 id="runs-out" className="text-card-title font-extrabold">{RUNS_OUT_TITLE}</h2>
      <p className="mt-1 text-body text-muted">{RUNS_OUT_TEXT}</p>
      {/* Money back goes back to how the customer paid; "use my wallet by default" is in the wallet's
          settings (Account), shown only while the Wallet switch is On (0114). */}
      <p className="mt-2 text-caption text-muted">Money back for missing items and cancellations goes back to how you paid{walletOn ? ", or to your RationMart wallet if you chose that in your wallet settings" : ""}.</p>
    </section>
  );
}
