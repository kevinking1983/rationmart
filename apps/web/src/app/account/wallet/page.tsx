"use client";

import Link from "next/link";

import { PageHead, Skeleton } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { WalletCard } from "@/components/wallet/WalletCard";
import { useWalletOn } from "@/lib/wallet";
import { useAuth } from "@/stores/auth";

/** Account > Wallet (0114): only while the Wallet switch is On; otherwise it says so plainly. */
export default function WalletPage() {
  useRequireLogin("/account/wallet");
  const on = useWalletOn();
  const profile = useAuth((s) => s.profile);
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title="Wallet" sub="Your RationMart balance, its settings and activity." back="/account" />
      {!profile ? <Skeleton className="h-40" /> : on ? <WalletCard /> : (
        <p className="rounded-box border border-line bg-card p-4 text-body text-muted">
          The wallet isn&apos;t in use right now. Refunds go back to how you paid. <Link href="/account/orders" className="font-bold text-primary-ink underline">Your orders</Link>
        </p>
      )}
    </div>
  );
}
