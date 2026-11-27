import Link from "next/link";

import { LEGAL_DRAFT_NOTE, LEGAL_PAGE_KEYS, legalPage, type Company, type LegalPageKey } from "@ration/shared";

import { getWalletOn } from "@/lib/walletServer";

import { LaunchingSoon } from "./LaunchingSoon";

const HREF: Record<LegalPageKey, string> = { terms: "/terms", privacy: "/privacy", refunds: "/refunds", shipping: "/shipping" };

/**
 * One legal page (terms, privacy, refunds, shipping) from the shared drafts (packages/shared/src/legal.ts):
 * the same text the customer app shows. wallet: false leaves out the wallet's sections; not given, they
 * follow Console > Settings > Wallet (wallet_is_on, 0114): shown only while it is On.
 */
export async function LegalArticle({ page, company, wallet }: { page: LegalPageKey; company: Company; wallet?: boolean }) {
  const p = legalPage(page, company, { wallet: wallet ?? (await getWalletOn()) });
  return (
    <article className="max-w-3xl space-y-6 py-10 leading-7">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">{p.title}</h1>
        <p className="text-sm text-muted">Last updated {p.updated}.</p>
        <p className="rounded-lg bg-accent-tint px-3 py-2 text-sm font-semibold text-gold-text">{LEGAL_DRAFT_NOTE}</p>
        {/* opensoon build: "launching soon" with the planned areas while opening soon is on (0116). */}
        <LaunchingSoon />
      </header>
      {p.sections.map((s, i) => (
        <section key={i} className="space-y-2">
          {s.heading ? <h2 className="text-xl font-semibold">{s.heading}</h2> : null}
          {s.body.map((b, j) => <p key={j}>{b}</p>)}
        </section>
      ))}
      <nav className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-4 text-sm" aria-label="Other policies">
        {LEGAL_PAGE_KEYS.filter((k) => k !== page).map((k) => (
          <Link key={k} href={HREF[k]} className="text-primary underline">{legalPage(k, company).title}</Link>
        ))}
      </nav>
    </article>
  );
}
