"use client";

import { privacyNoticeAgreed } from "@ration/api";
import { privacyNotice, type Company } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui";
import { privacyNoticeApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

const ICON: Record<ReturnType<typeof privacyNotice>["points"][number]["icon"], string> = {
  phone: "📱", location: "📍", orders: "🧾", usage: "🔍", ai: "🤖", share: "🤝", rights: "✅",
};

/** Pages the customer can read while the notice waits (the policies it points to). */
const READABLE = ["/privacy", "/terms", "/refunds", "/shipping", "/contact", "/about"];

/**
 * The privacy notice at first login (DPDP Act): one screen, what we collect and why, and "I agree",
 * whose time is saved on the server (privacy_notice_agree, once per version). Shown to a logged-in
 * customer until they agree to the current version; the same notice as the app's. A new version
 * (PRIVACY_NOTICE_VERSION) asks again.
 */
export function PrivacyNoticeGate({ company }: { company: Company }) {
  const userId = useAuth((s) => (s.status === "signed_in" ? s.session?.user.id : undefined));
  const signOut = useAuth((s) => s.signOut);
  const pathname = usePathname();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const key = ["privacy-notice", userId ?? ""] as const;
  const mine = useQuery({ queryKey: key, queryFn: () => privacyNoticeApi.mine(), enabled: !!userId, staleTime: Infinity, retry: 1 });
  const agree = useMutation({
    mutationFn: () => privacyNoticeApi.agree("web"),
    onSuccess: (ack) => {
      qc.setQueryData(key, ack);
      setError(null);
    },
    onError: () => setError(word("common.couldNotSaveCheck")),
  });

  // Not logged in, still loading, or the check failed (never block the shop on a failed read).
  if (!userId || !mine.isSuccess || privacyNoticeAgreed(mine.data)) return null;
  if (READABLE.some((p) => pathname === p)) return null;

  const n = privacyNotice(company);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-overlay sm:items-center" role="dialog" aria-modal="true" aria-labelledby="privacy-notice-title">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-sheet bg-page p-5 shadow-xl sm:rounded-sheet">
        <h2 id="privacy-notice-title" className="text-title font-extrabold">{n.title}</h2>
        <p className="mt-1 text-body text-muted">{n.intro}</p>
        <ul className="mt-4 space-y-3">
          {n.points.map((p) => (
            <li key={p.icon} className="flex gap-3 text-body">
              <span aria-hidden className="text-heading leading-5">{ICON[p.icon]}</span>
              <span>{p.text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-body">
          {word("legal.theFull")}<Link href="/privacy" className="text-primary-ink underline">{word("common.privacyPolicy2")}</Link>{word("common.and")}<Link href="/terms" className="text-primary-ink underline">{word("common.termsOfService")}</Link>{word("legal.explainTheDetails")}
        </p>
        <p className="mt-1 text-caption text-muted">{n.footer}</p>
        {error ? <p className="mt-2 text-body text-danger-ink" role="alert">{error}</p> : null}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
          <Button full loading={agree.isPending} onClick={() => agree.mutate()}>{n.agree}</Button>
          <Button full variant="ghost" onClick={() => void signOut()}>{word("common.notNowLogOut")}</Button>
        </div>
      </div>
    </div>
  );
}
