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
import { word } from "@ration/shared/src/words";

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
    <p className="text-body text-muted">{word("family.thisLinkDoesnT")}</p>
  ) : status === "loading" || (userId && preview.isLoading) ? (
    <Skeleton className="h-24" />
  ) : !userId ? (
    <>
      <p className="text-body text-muted">{word("family.someoneAtHomeInvited")}</p>
      <Link href={`/login?next=${encodeURIComponent(here)}`} className="block rounded-xl bg-primary px-4 py-3 font-extrabold text-on-primary hover:bg-primary-dark">{word("family.logInToJoin")}</Link>
    </>
  ) : preview.isError ? (
    <p className="text-body text-danger-ink">{describeFamilyCartError(preview.error)}</p>
  ) : p?.status === "ok" ? (
    <>
      <p className="text-body text-muted">{p.payer}{word("family.invitedYou")}{p.members ? word("family.inItNow2", { members: p.members, value: p.members === 1 ? word("common.person") : word("common.people2") }) : ""}{word("family.addWhatYouNeed")}{p.payer}{word("family.checksTheListAndOrders")}</p>
      <Button size="lg" full loading={join.isPending} onClick={() => join.mutate()}>{word("family.joinTheFamilyCart")}</Button>
      {join.isError ? <p className="text-caption text-danger-ink" role="alert">{describeFamilyCartError(join.error)}</p> : null}
    </>
  ) : p?.status === "member" ? (
    <>
      <p className="text-body text-muted">{word("family.youReAlreadyIn")}</p>
      <Link href="/family" className="block rounded-xl bg-primary px-4 py-3 font-extrabold text-on-primary hover:bg-primary-dark">{word("family.openTheFamilyCart")}</Link>
    </>
  ) : p?.status === "in_another" ? (
    <>
      <p className="text-body text-muted">{word("family.youReInAnother")}{p.payer ? word("family.s", { payer: p.payer }) : word("family.thisOne")}.</p>
      <Link href="/family" className="block rounded-xl border-[1.5px] border-primary-ink px-4 py-3 font-extrabold text-primary-ink hover:bg-mint">{word("family.yourFamilyCart")}</Link>
    </>
  ) : (
    <p className="text-body text-muted">{p?.status === "full" ? word("family.thisFamilyCartIs") : p?.status === "expired" ? word("family.thisInviteLinkHas") : word("family.thisInviteLinkDoesn")}</p>
  );

  return (
    <div className="mx-auto max-w-md space-y-5 py-10 text-center">
      <Image src="/logo.png" alt="" width={64} height={64} className="mx-auto h-16 w-16" />
      <h1 className="text-display font-black">{p?.status === "ok" && p.payer ? word("family.joinSFamilyCart", { payer: p.payer }) : word("family.youReInvitedTo")}</h1>
      <div className="space-y-3 rounded-tile border border-line bg-card p-5">{body}</div>
      {code ? (
        <div className="space-y-2">
          <p className="text-caption text-muted">{word("family.usingTheRationmartApp")}</p>
          <a href={appSchemeUrl("ration", here)} className="block rounded-xl border-[1.5px] border-primary-ink px-4 py-3 font-extrabold text-primary-ink hover:bg-mint">{word("common.openInTheRationmart")}</a>
          <a href={on && link ? link : "/download"} className="block text-label font-bold text-primary-ink underline">{word("common.donTHaveThe")}</a>
        </div>
      ) : null}
    </div>
  );
}

export default function FamilyJoinPage() {
  return <Suspense><Join /></Suspense>;
}
