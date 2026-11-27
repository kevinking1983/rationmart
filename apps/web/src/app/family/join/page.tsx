"use client";

import { FAMILY_JOIN_PATH, appSchemeUrl, describeFamilyCartError, familyInviteToken } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { Skeleton } from "@/components/account/parts";
import { familyKey } from "@/components/family/FamilyCart";
import { useAppDownload } from "@/components/layout/GetTheApp";
import { Button } from "@/components/ui";
import { familyCartApi } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/**
 * A family cart invite link (/family/join?code=...; 0122). The family cart lives in the app and on
 * the website: join here once logged in, or open the same link in the RationMart app.
 */
function Join() {
  const router = useRouter();
  const qc = useQueryClient();
  const code = familyInviteToken(useSearchParams().get("code") ?? "");
  const status = useAuth((s) => s.status);
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const { on, link } = useAppDownload();
  const preview = useQuery({ queryKey: ["family-invite", code], queryFn: () => familyCartApi.preview(code!), enabled: !!code && !!userId, retry: false });
  const join = useMutation({
    mutationFn: () => familyCartApi.join(code!),
    onSuccess: (s) => {
      qc.setQueryData(familyKey(userId), s);
      router.replace("/family");
    },
  });
  const here = `${FAMILY_JOIN_PATH}?code=${encodeURIComponent(code ?? "")}`;
  const p = preview.data;

  const body = !code ? (
    <p className="text-body text-muted">This link doesn&apos;t look right. Ask for a new one.</p>
  ) : status === "loading" || (userId && preview.isLoading) ? (
    <Skeleton className="h-24" />
  ) : !userId ? (
    <>
      <p className="text-body text-muted">Someone at home invited you to their family cart: everyone adds, one person checks and pays. Log in to see who and join.</p>
      <Link href={`/login?next=${encodeURIComponent(here)}`} className="block rounded-xl bg-primary px-4 py-3 font-extrabold text-on-primary hover:bg-primary-dark">Log in to join</Link>
    </>
  ) : preview.isError ? (
    <p className="text-body text-danger-ink">{describeFamilyCartError(preview.error)}</p>
  ) : p?.status === "ok" ? (
    <>
      <p className="text-body text-muted">{p.payer} invited you{p.members ? ` · ${p.members} ${p.members === 1 ? "person" : "people"} in it now` : ""}. Add what you need with a note; {p.payer} checks the list and orders.</p>
      <Button size="lg" full loading={join.isPending} onClick={() => join.mutate()}>Join the family cart</Button>
      {join.isError ? <p className="text-caption text-danger-ink" role="alert">{describeFamilyCartError(join.error)}</p> : null}
    </>
  ) : p?.status === "member" ? (
    <>
      <p className="text-body text-muted">You&apos;re already in this family cart.</p>
      <Link href="/family" className="block rounded-xl bg-primary px-4 py-3 font-extrabold text-on-primary hover:bg-primary-dark">Open the family cart</Link>
    </>
  ) : p?.status === "in_another" ? (
    <>
      <p className="text-body text-muted">You&apos;re in another family cart. Leave it first to join {p.payer ? `${p.payer}'s` : "this one"}.</p>
      <Link href="/family" className="block rounded-xl border-[1.5px] border-primary-ink px-4 py-3 font-extrabold text-primary-ink hover:bg-mint">Your family cart</Link>
    </>
  ) : (
    <p className="text-body text-muted">{p?.status === "full" ? "This family cart is full." : p?.status === "expired" ? "This invite link has expired. Ask for a new one." : "This invite link doesn't work. Ask for a new one."}</p>
  );

  return (
    <div className="mx-auto max-w-md space-y-5 py-10 text-center">
      <Image src="/logo-mark.png" alt="" width={64} height={64} className="mx-auto h-16 w-16" />
      <h1 className="text-display font-black">{p?.status === "ok" && p.payer ? `Join ${p.payer}'s family cart` : "You're invited to a family cart"}</h1>
      <div className="space-y-3 rounded-tile border border-line bg-card p-5">{body}</div>
      {code ? (
        <div className="space-y-2">
          <p className="text-caption text-muted">Using the RationMart app?</p>
          <a href={appSchemeUrl("ration", here)} className="block rounded-xl border-[1.5px] border-primary-ink px-4 py-3 font-extrabold text-primary-ink hover:bg-mint">Open in the RationMart app</a>
          <a href={on && link ? link : "/download"} className="block text-label font-bold text-primary-ink underline">Don&apos;t have the app? Get it here</a>
        </div>
      ) : null}
    </div>
  );
}

export default function FamilyJoinPage() {
  return <Suspense><Join /></Suspense>;
}
