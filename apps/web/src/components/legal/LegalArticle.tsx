import Link from "next/link";

import { LEGAL_DRAFT_NOTE, LEGAL_PAGE_KEYS, legalPage, type Company, type LegalPageKey } from "@ration/shared";

import { getWalletOn } from "@/lib/walletServer";

import { InfoShell } from "./InfoShell";
import { LaunchingSoon } from "./LaunchingSoon";
import { word } from "@ration/shared/src/words";

const HREF: Record<LegalPageKey, string> = { terms: "/terms", privacy: "/privacy", refunds: "/refunds", shipping: "/shipping" };

/**
 * One legal page (terms, privacy, refunds, shipping) from the shared drafts (packages/shared/src/legal.ts):
 * the same text the customer app shows. wallet: false leaves out the wallet's sections; not given, they
 * follow Console > Settings > Wallet (wallet_is_on, 0114): shown only while it is On.
 */
export async function LegalArticle({ page, company, wallet }: { page: LegalPageKey; company: Company; wallet?: boolean }) {
  const p = legalPage(page, company, { wallet: wallet ?? (await getWalletOn()) });
  return (
    <InfoShell current={HREF[page] as "/terms"}>
    <article className="space-y-6 leading-7">
      <header className="space-y-2">
        <h1 className="text-display font-black">{p.title}</h1>
        <p className="text-body text-muted">{word("common.lastUpdated")}{p.updated}.</p>
        <p className="rounded-lg bg-cream px-3 py-2 text-body font-semibold text-gold-ink">{LEGAL_DRAFT_NOTE}</p>
        {/* opensoon build: "launching soon" with the planned areas while opening soon is on (0116). */}
        <LaunchingSoon />
      </header>
      {p.sections.map((s, i) => (
        <section key={i} id={s.id} className="scroll-mt-24 space-y-2">
          {s.heading ? <h2 className="text-title font-extrabold">{s.heading}</h2> : null}
          {s.body.map((b, j) => <p key={j}>{b}</p>)}
        </section>
      ))}
      <nav className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-4 text-body" aria-label={word("legal.otherPolicies")}>
        {LEGAL_PAGE_KEYS.filter((k) => k !== page).map((k) => (
          <Link key={k} href={HREF[k]} className="text-primary-ink underline">{legalPage(k, company).title}</Link>
        ))}
        {/* w-account build: Account's "Terms, privacy and grievance officer" lands here; the officer is on Contact. */}
        <Link href="/contact#grievance" className="text-primary-ink underline">{word("legal.contactAndGrievanceOfficer")}</Link>
      </nav>
    </article>
    </InfoShell>
  );
}
