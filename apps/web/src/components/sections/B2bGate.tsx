"use client";

import { B2B_LOGIN_TEXT } from "@ration/api";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { BusinessDetailsForm } from "@/components/b2b/BusinessDetailsForm";
import { NotHereYet, useBusinessDeliversHere } from "@/components/b2b/NotHereYet";
import { Spinner } from "@/components/ui";
import { useB2bAccess } from "@/lib/b2b";
import { word } from "@ration/shared/src/words";

/**
 * B2B only after login and a GSTIN (decided 25 Nov 2026): a visitor is asked to log in, a login
 * without a business name and a GSTIN that passes is asked for them, and only then does B2B show
 * its shops (nothing to explore before that; the server shows nothing either, 0099).
 * b2border build (0151): "No business delivery here yet" comes first, before the login and GSTIN
 * gate; the business step is the full business form (type of business and receiving hours too).
 */
export function B2bGate() {
  const access = useB2bAccess();
  const here = useBusinessDeliversHere();
  const pathname = usePathname();
  if (here === false) return <NotHereYet />;
  if (access === "loading" || access === "ok" || here === "loading") return <div className="py-20 text-center"><Spinner /></div>;
  if (access === "login") {
    return (
      <div className="py-16 text-center">
        <h2 className="mx-auto max-w-md text-xl font-bold">{B2B_LOGIN_TEXT}</h2>
        <Link href={`/login?next=${encodeURIComponent(pathname || "/")}`} className="mt-4 inline-block rounded-xl bg-gold px-4 py-2 font-semibold text-on-gold">
          {word("common.logIn")}
        </Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-2xl py-8">
      <h1 className="text-2xl font-bold">{word("sections.b2bForYourBusiness")}</h1>
      <p className="mt-1 mb-4 text-sm text-muted">{word("sections.b2bIsForGst")}</p>
      <BusinessDetailsForm />
    </div>
  );
}
