"use client";

import { errorMessage, type MyProductRequest } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { PageHead, Skeleton } from "@/components/account/parts";
import { useRequireLogin } from "@/components/account/useRequireLogin";
import { Button, TextField, Tag, formatDate } from "@/components/ui";
import { discoverApi } from "@/lib/api";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const STATUS: Record<MyProductRequest["status"], { label: string; tone: "mint" | "cream" | "muted" }> = {
  open: { label: word("account.asked"), tone: "cream" },
  added: { label: word("account.itSIn"), tone: "mint" },
  declined: { label: word("account.notThisTime"), tone: "muted" },
};

const requestError = (e: unknown): string => {
  const code = errorMessage(e).split(":")[0];
  return code === "TOO_MANY_REQUESTS" ? "You've asked for a lot today. Please try again tomorrow." : code === "BAD_REQUEST" ? "Write what you're looking for in a few words." : "Couldn't send it. Check your internet and try again.";
};

/** Account > Request a product (0118): ask for something we don't stock; we tell you when it arrives. */
export default function RequestsPage() {
  const userId = useRequireLogin("/account/requests");
  const qc = useQueryClient();
  const storeId = useLocation((s) => s.store?.id ?? null);
  const [words, setWords] = useState("");
  const [sent, setSent] = useState(false);
  const key = ["product-requests", userId];
  const mine = useQuery({ queryKey: key, queryFn: discoverApi.myRequests, enabled: !!userId });
  const ask = useMutation({
    mutationFn: () => discoverApi.requestProduct(words.trim(), storeId),
    onSuccess: () => {
      setWords("");
      setSent(true);
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  return (
    <div className="mx-auto max-w-2xl space-y-4 py-6">
      <PageHead title={word("account.requestAProduct")} sub={word("account.canTFindSomething")} back="/account" />
      <form className="space-y-3 rounded-box border border-line bg-card p-4" onSubmit={(e) => { e.preventDefault(); if (words.trim().length >= 2) { setSent(false); ask.mutate(); } }}>
        <TextField label={word("common.whatShouldWeStock")} name="words" placeholder={word("common.forExampleAashirvaadMultigrain")} maxLength={120} value={words} onChange={(e) => setWords(e.target.value)} error={ask.isError ? requestError(ask.error) : null} />
        <Button type="submit" loading={ask.isPending} disabled={words.trim().length < 2}>{word("account.sendRequest")}</Button>
        {sent ? <p className="text-label font-bold text-mint-ink" role="status">{word("account.thanksWeLlLook")}</p> : null}
      </form>
      {mine.isLoading ? <Skeleton className="h-24" /> : mine.data?.length ? (
        <section aria-labelledby="asked-title">
          <h2 id="asked-title" className="mb-2 mt-6 text-section font-extrabold">{word("account.whatYouAskedFor")}</h2>
          <ul className="divide-y divide-line-soft rounded-box border border-line bg-card">
            {mine.data.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-card-title font-extrabold leading-tight">{r.words}</p>
                  <p className="text-caption text-muted">
                    {formatDate(r.created_at)}
                    {r.product ? <> · <Link href={`/product/${r.product.slug}`} className="font-bold text-primary-ink underline">{word("account.see")}{r.product.name}</Link></> : null}
                  </p>
                </div>
                <Tag label={STATUS[r.status].label} tone={STATUS[r.status].tone} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
