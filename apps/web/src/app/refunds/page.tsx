import type { Metadata } from "next";
import { WALLET_STORE_CREDIT } from "@ration/api";

import { WalletOnly } from "@/components/legal/WalletOnly";

export const metadata: Metadata = { title: "Refund and cancellation policy" };

export default function Page() {
  return (
    <article className="max-w-3xl space-y-4 py-10 leading-7">
      <h1 className="text-3xl font-bold">Refund and cancellation policy</h1>
      <p className="text-sm text-muted">Last updated 26 November 2026. Draft for review by the RATION legal advisor before launch.</p>
      <p>Once an order is placed it cannot be cancelled. If something is wrong with it (missing, damaged, wrong or late items), tell us from the order page or Help and our support team will put it right. An order whose online payment did not go through is not placed, and nothing is charged.</p>
      <p>Missing, damaged or incorrect items reported within 24 hours of delivery are refunded after a check.</p>
      <p>Every refund goes back to how you paid: the UPI, card or bank account, in 5 to 7 working days depending on your bank. An order paid in cash on delivery is refunded by bank or UPI transfer; support asks you for the details.</p>
      {/* The wallet part (0114): only while Console > Settings > Wallet is On. */}
      <WalletOnly>
        <p>
          RATION wallet: a refund goes to your wallet only when you choose it: &ldquo;Use my wallet by default&rdquo; in your wallet settings (for
          automatic refunds such as an item missing at packing, a cancelled order or a failed delivery), or your answer when you ask for help. Money
          in the wallet is there at once. {WALLET_STORE_CREDIT}
        </p>
      </WalletOnly>
      <p>Perishable items are not eligible for return once accepted at the door unless they are damaged or expired.</p>
    </article>
  );
}
