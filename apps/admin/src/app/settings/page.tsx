"use client";

import type { AdminSettings } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { AppDownloadSettingsCard } from "@/components/app-download";
import { BannedGoodsSettingsCard } from "@/components/banned-goods";
import { CatalogSettingsCard } from "@/components/browse";
import { CloudServerSettingsCard } from "@/components/cloud-server";
// cash build (0171): the rider cash limit, the store alert amount and the two handover times.
import { CashRulesCard } from "@/components/cash";
// closeday build (0187, point 146): the time a store not closed for the day raises the quiet alert.
import { CloseDaySettingsCard } from "@/components/close-day";
// opsreports build (0179).
import { OpsReportRulesCard } from "@/components/rider-report";
// discover build (0118): the home rows (on or off, minimums, combo names).
import { HomeRowsSettingsCard } from "@/components/home-rows";
import { MorningSettingsCard } from "@/components/morning";
// b2border build (0151): Business orders (standing orders' 7 pm message and 9 pm cut-off, checkout's delivery times).
import { B2bOrdersSettingsCard } from "@/components/b2b-orders";
import { B2bAutoPricesSettingsCard } from "@/components/b2b-prices";
// standing build (0173).
import { StandingSwitchCard } from "@/components/standing-board";
// b2bhome build (0154): Business Home (its words and numbers; the starting profiles per type of business).
import { B2bHomeSettingsCard } from "@/components/b2b-home";
import { LoginCodesCard, MissingItemsCard, PaymentOptionsCard, StockLevelSettingsCard, SupportLimitsCard, WalletCreditCard } from "@/components/console-controls";
// forothers build (0120): orders for someone else.
import { ForOthersSettingsCard } from "@/components/for-others";
import { FamilyCartSettingsCard } from "@/components/family-cart";
import { OpeningSoonCard, ReviewerLoginsCard } from "@/components/opening-soon";
import { OptionRow, type OptionScope } from "@/components/option-row";
import { OrderWaitSettingsCard } from "@/components/order-wait";
import { OwnerSettingsCard } from "@/components/owner-settings";
// photocall build (0121): when to try again after no answer on a handwritten list.
import { PhotoOrderSettingsCard } from "@/components/photo-order-settings";
import { PricingSettingsCard } from "@/components/prices";
import { SettingChanges } from "@/components/setting-changes";
// recall build (0195, point 216): small refunds in minutes (kept Off).
import { InstantRefundsCard } from "@/components/instant-refunds";
import { SmsMessagesCard } from "@/components/sms-messages";
// details build (0109): the shelf life by kind.
import { ShelfLifeSettingsCard } from "@/components/shelf-life";
import { StoreOpsSettingsCard } from "@/components/store-ops";
// freshness build (0130): what counts as short-life (the expiry typed when packing), and near expiry.
import { FreshnessSettingsCard } from "@/components/freshness";
// forecast build (0188, point 147).
import { ForecastSettingsCard } from "@/components/forecast-settings";
import { LinkButton, NotForRole, PageHead } from "@/components/page-head";
// reports build (0142): the morning page's levels and the store scorecard's targets.
import { MorningLevelsCard, ScorecardTargetsCard } from "@/components/report-levels";
// speed build (0152): the seven speed targets, the report pages' limit, the catalogue purge alert.
import { SpeedTargetsCard } from "@/components/speed";
// signals build (0181): how much data a real figure needs before it shows beside its estimate.
import { RealFiguresSettingsCard } from "@/components/real-figures";
// search build (0191): how often the AI suggests words for searches that find nothing.
import { SearchWordSettingsCard } from "@/components/search-words";
// aiwait build (0196, point 149): the days before an AI suggestion nobody decided is marked Expired.
import { AiWaitingSettingsCard } from "@/components/ai-waiting";
// reports build (0192, point 155): the complaint line.
import { ComplaintSettingsCard } from "@/components/ration-reports";
import { Card, Spinner } from "@/components/ui";
// veg build (0180): Vegetarian home.
import { VegHomeSettingsCard } from "@/components/veg-home";
// messages build (0186): how many days messages stay in Account > Messages.
import { MessagesKeepCard } from "@/components/account-messages";
import { WalletSwitchCard } from "@/components/wallet-switch";
import { WelcomeHomeSettingsCard } from "@/components/welcome-home";
import { ExtensionSettingsCards, useExtension } from "@/extension";
import { notThereYet, serverStatus, serverStatusKey } from "@/lib/cloud-server";
import { describeError, ownerSettings, qk, tools } from "@/lib/api";
import { isAdmin, useAuth } from "@/stores/auth";

type Flag = { [K in keyof AdminSettings]: AdminSettings[K] extends boolean ? K : never }[keyof AdminSettings];
type Option = { key: Flag; label: string; scope: OptionScope; hint: string };

// Sub-settings, one card each. Every option is a statement answered by a "Yes" tick; the hint says
// what happens ticked and unticked.
const GROUPS: { title: string; hint: string; options: Option[] }[] = [
  {
    title: "Freshness promise",
    hint: "Items in categories with a freshness promise (Admin > Words, plan and freshness) reach customers with at least that many days before expiry, or they get a full refund through support (issue: Close to its expiry date or not fresh). Picking skips batches that would break the promise; if nothing else is left the order still goes and shows in the control room.",
    options: [
      { key: "freshness_promise", label: "Keep the freshness promise", scope: "10 min, 2 day (B2C)", hint: "Ticked: product pages show the promise and picking keeps it. Unticked: the promise is hidden and picking takes the first to expire as usual." },
    ],
  },
];

// `pair`: two cards in a row that sit side by side on a wide window (Wallet and Wallet credit, as drawn).
type Section = { id: string; title: string; hint: string; cards: { id: string; anchor?: string; title: string; el: ReactNode; hidden?: boolean; pair?: boolean }[] };

/** The section on screen now, so "On this page" can mark it (the mockups' highlighted section). */
function useSectionInView(ids: string[], ready: boolean): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  // Empty until the sections are drawn (the settings load first), so the observer starts then.
  const key = ready ? ids.join(",") : "";
  useEffect(() => {
    if (!key || typeof IntersectionObserver === "undefined") return;
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = key.split(",").find((id) => seen.get(id));
      if (first) setCurrent(first);
    }, { rootMargin: "0px 0px -60% 0px" });
    for (const id of key.split(",")) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [key]);
  return current;
}

export default function SettingsPage() {
  const qc = useQueryClient();
  const admin = isAdmin(useAuth((s) => s.profile));
  const settings = useQuery({ queryKey: qk.adminSettings, queryFn: tools.settings.get, enabled: admin });
  // The owner's card shows only to the company owner (the database checks it again on every change).
  const owner = useQuery({ queryKey: qk.isOwner, queryFn: ownerSettings.isOwner, enabled: admin });
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: tools.settings.set,
    onSuccess: (s) => {
      setError(null);
      qc.setQueryData(qk.adminSettings, s);
    },
    onError: (e) => setError(describeError(e)),
  });
  // The cloud server card hides itself until the server answers (not deployed yet); so does its line
  // in the contents. The same query as the card, so it is asked once.
  const server = useQuery({ queryKey: serverStatusKey, queryFn: serverStatus, enabled: admin, retry: (n, e) => !notThereYet(e) && n < 2 });
  const cloud = !(server.error && notThereYet(server.error));
  const console2 = useExtension().on;
  const inView = useSectionInView(["company", "orders", "stock", "money", "customers", "reports", ...(console2 ? ["console-2"] : [])], admin && !!settings.data);

  if (!admin) return <NotForRole crumbs={["Admin"]} title="Settings" />;
  const s = settings.data;
  if (!s) return <Spinner />;

  // console-b build (wave 2): the same cards, saved as before, grouped into sections with a small
  // table of contents at the top. Each card sits in its own anchor (/settings#login-codes) so other
  // pages can link straight to it.
  const sections: Section[] = [
    {
      id: "company",
      title: "Company and launch",
      hint: "Who we are, opening the first store, the app stores' reviewers and the server.",
      cards: [
        {
          id: "company", title: "Company", el: (
            // Settings > Company (brandlegal build): the details every page and bill shows live on the Company page.
            <Card title="Company">
              <p className="text-sm text-muted">
                Registered office, CIN, GSTIN, FSSAI licence (or &ldquo;applied for&rdquo;), support phone and email, the grievance officer and the trademark sign: the website&apos;s footer, About and Contact, both apps and the legal pages show them.{" "}
                <Link href="/company" className="font-bold text-primary-ink">Open Company ›</Link>
              </p>
            </Card>
          ),
        },
        // opensoon build: applying before any store opens.
        { id: "opening-soon", title: "Opening soon", el: <OpeningSoonCard /> },
        { id: "reviewer-logins", title: "Reviewer logins and the demo store", el: <ReviewerLoginsCard /> },
        // Production on the cloud server (0115, cloud build): the laptop AI rule and the backup copies. The card has its own anchor.
        { id: "", anchor: "cloud-server", title: "Cloud server", el: <CloudServerSettingsCard />, hidden: !cloud },
        { id: "owner", title: "Owner settings", el: <OwnerSettingsCard />, hidden: !owner.data },
      ],
    },
    {
      id: "orders",
      title: "Orders and delivery",
      hint: "What happens to an order between the customer and the door.",
      cards: [
        { id: "orders-nobody-accepts", title: "Orders nobody accepts", el: <OrderWaitSettingsCard /> },
        // photocall build (0121): handwritten lists, always call.
        { id: "handwritten-lists", title: "Handwritten lists", el: <PhotoOrderSettingsCard /> },
        // Order for someone else (0120, forothers build): the new-address distance and how long links work.
        { id: "for-someone-else", title: "Order for someone else", el: <ForOthersSettingsCard /> },
        // familycart build (0122): the family cart's limits.
        { id: "family-cart", title: "Family cart", el: <FamilyCartSettingsCard /> },
        { id: "missing-item-refunds", title: "Missing-item refunds", el: <MissingItemsCard /> },
        // console build (r4, 0165): refund and goodwill limits, repeat claims, reply times.
        { id: "support-limits", title: "Support limits", el: <SupportLimitsCard /> },
        // morning build (0144): the window, the cut-off, when the orders are made, the stores, the end message.
        { id: "morning-deliveries", title: "Morning deliveries", el: <MorningSettingsCard /> },
        // b2border build (0151): the evening message, the cut-off and the delivery times offered at checkout.
        { id: "business-orders", title: "Business orders", el: <B2bOrdersSettingsCard /> },
        // standing build (0173): standing orders on or off.
        { id: "standing-orders", title: "Standing orders", el: <StandingSwitchCard /> },
        // opsreports build (0179): the 2-day bag labels' bag size and the rider scorecard's "reached the store" distance.
        { id: "ops-report-rules", title: "2-day bags and the rider report", el: <OpsReportRulesCard /> },
        // closeday build (0187, point 146): Close the day's alert time.
        { id: "close-the-day", title: "Close the day", el: <CloseDaySettingsCard /> },
      ],
    },
    {
      id: "stock",
      title: "Stock and freshness",
      hint: "Keeping shelves full and food fresh, and what we never sell.",
      cards: [
        ...GROUPS.map((g) => ({
          id: "freshness-promise", title: g.title, el: (
            <Card title={g.title}>
              <p className="mb-4 text-xs text-muted">{g.hint}</p>
              <div className="space-y-4">
                {g.options.map((o, i) => (
                  <OptionRow key={o.key} n={i + 1} label={o.label} scope={o.scope} hint={o.hint} checked={!!s[o.key]} disabled={save.isPending} onChange={(v) => save.mutate({ [o.key]: v })} />
                ))}
              </div>
              <SettingChanges setting="console_options" />
            </Card>
          ),
        })),
        // details build (0109): the shelf life by kind.
        { id: "shelf-life", title: "Shelf life by kind", el: <ShelfLifeSettingsCard /> },
        // freshness build (0130).
        { id: "short-life", title: "Short-life items and expiry", el: <FreshnessSettingsCard /> },
        { id: "cold-chain", title: "Cold chain", el: <StoreOpsSettingsCard /> },
        { id: "low-stock-levels", title: "Low-stock levels", el: <StockLevelSettingsCard /> },
        // forecast build (0188, point 147): the forecast's month start and festivals.
        { id: "forecast-calendar", title: "Forecast: month start and festivals", el: <ForecastSettingsCard /> },
        // Banned goods (0110, the "banned" build). The card has its own anchor.
        { id: "", anchor: "banned-goods", title: "Banned goods", el: <BannedGoodsSettingsCard /> },
      ],
    },
    {
      id: "money",
      title: "Prices and money",
      hint: "Price limits, how customers pay, the wallet, rider cash and small refunds in minutes.",
      cards: [
        { id: "prices", title: "Price guard limits, staffing and price areas", el: <PricingSettingsCard /> },
        // b2bprice build (0174): the wholesale shops' prices from government sources (On / Off, how often, the move held, the formula per group).
        { id: "b2b-auto-prices", title: "Automatic B2B prices", el: <B2bAutoPricesSettingsCard /> },
        { id: "payment-options", title: "Payment options", el: <PaymentOptionsCard /> },
        // Settings > Wallet (0114, wallet build): On / Off for customers, logged.
        { id: "wallet", title: "Wallet", el: <WalletSwitchCard />, pair: true },
        { id: "wallet-credit", title: "Wallet credit by admins", el: <WalletCreditCard />, pair: true },
        // cash build (0171): rider cash limit, store alert amount, handover times (also on Riders > Delivery rules).
        { id: "rider-cash", title: "Rider cash", el: <CashRulesCard admin={admin} /> },
        // recall build (0195, point 216): small refunds at the instant speed (kept Off), the amount and the fee.
        { id: "instant-refunds", title: "Small refunds in minutes", el: <InstantRefundsCard /> },
      ],
    },
    {
      id: "customers",
      title: "Customers, the apps and the website",
      hint: "What customers see and the messages they get.",
      cards: [
        // discover build (0118): the home rows (on or off, minimums, combo names).
        { id: "home-rows", title: "Home rows", el: <HomeRowsSettingsCard /> },
        // b2bhome build (0154): the Business Home and its starting profiles per type of business.
        { id: "business-home", title: "Business Home", el: <B2bHomeSettingsCard /> },
        // veg build (0180): "My home is vegetarian" (point 136): the counts and the shelves without food.
        { id: "vegetarian-home", title: "Vegetarian home", el: <VegHomeSettingsCard /> },
        { id: "ratings", title: "Ratings and the area waitlist", el: <CatalogSettingsCard /> },
        { id: "app-download", title: "App download on the website", el: <AppDownloadSettingsCard /> },
        { id: "login-codes", title: "Login codes", el: <LoginCodesCard /> },
        { id: "sms-messages", title: "SMS messages", el: <SmsMessagesCard /> },
        // messages build (0186, point 150): Account > Messages kept N days.
        { id: "messages-in-account", title: "Messages in Account", el: <MessagesKeepCard /> },
        // sources build (0190): one welcome offer per home (review point 152), kept Off.
        { id: "welcome-per-home", title: "One welcome offer per home", el: <WelcomeHomeSettingsCard /> },
      ],
    },
    // reports build (0142): what turns the morning page red and the scorecard's colours.
    {
      id: "reports",
      title: "Reports",
      hint: "When a morning number turns red, the store scorecard's targets, the speed targets and signals, when real figures show, the AI's words for searches, when AI suggestions nobody decides expire, and the complaint line.",
      cards: [
        { id: "morning-levels", title: "Morning page levels", el: <MorningLevelsCard /> },
        { id: "scorecard-targets", title: "Store scorecard targets", el: <ScorecardTargetsCard /> },
        // speed build (0152): review point 18's targets, shown on Reports > Speed.
        { id: "speed-targets", title: "Speed targets", el: <SpeedTargetsCard /> },
        // signals build (0181, point 215).
        { id: "real-figures", title: "Real figures", el: <RealFiguresSettingsCard /> },
        // search build (0191, point 148): the AI's words for searches that find nothing (how often, which searches).
        { id: "search-words", title: "AI words for searches that find nothing", el: <SearchWordSettingsCard /> },
        // aiwait build (0196, point 149): Console > AI > Waiting for you; Expired after N days.
        { id: "ai-waiting", title: "AI suggestions nobody decides", el: <AiWaitingSettingsCard /> },
        // reports build (0192, point 155): above how many complaints per 100 sold a product is highlighted.
        { id: "complaint-line", title: "Complaint line", el: <ComplaintSettingsCard /> },
      ],
    },
  ];
  const shown = sections.map((x) => ({ ...x, cards: x.cards.filter((c) => !c.hidden) }));

  const cardBox = (c: Section["cards"][number]) => c.id ? <div key={c.title} id={c.id} className="scroll-mt-4">{c.el}</div> : <div key={c.title} className="scroll-mt-4 [&>div]:scroll-mt-4">{c.el}</div>;
  // Cards in order; two `pair` cards in a row share one line on a wide window.
  const cardRows = (cards: Section["cards"]) => {
    const out: ReactNode[] = [];
    for (let i = 0; i < cards.length; i++) {
      if (cards[i].pair && cards[i + 1]?.pair) {
        out.push(<div key={`${cards[i].title}+`} className="grid items-start gap-4 xl:grid-cols-2">{cardBox(cards[i])}{cardBox(cards[i + 1])}</div>);
        i++;
      } else out.push(cardBox(cards[i]));
    }
    return out;
  };
  const navLink = (id: string) => `block rounded-lg px-2 py-1.5 ${inView === id ? "bg-mint" : "hover:bg-sunken"}`;

  // console3 build (p30): the approved Settings boards: "On this page" as a column on the left that
  // stays in view (the section on screen marked), the sections and their cards on the right.
  return (
    <div className="space-y-4">
      <PageHead crumbs={["Admin"]} title="Settings" sub={<>
        <p>Brackets say which sections an option is for: 10 min, 2 day, B2B, or 10 min and 2 day (B2C). Every change is logged under the admin who made it: &ldquo;Last changes&rdquo; under each card, and all of them on <Link href="/settings/log" className="font-bold text-primary-ink">Settings changes</Link>.</p>
      </>} actions={<LinkButton href="/settings/log" variant="secondary">Settings changes</LinkButton>} />
      {error ? <p className="text-sm text-danger-ink">{error}</p> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="rounded-box border border-line bg-card p-3 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          <p className="px-2 text-[11px] font-extrabold tracking-wide text-primary-ink">ON THIS PAGE</p>
          <ol className="mt-2 space-y-1">
            {shown.map((x, i) => (
              <li key={x.id} className={navLink(x.id)}>
                <a href={`#${x.id}`} className="text-sm font-extrabold text-ink hover:text-primary-ink hover:underline">{i + 1}. {x.title}</a>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  {x.cards.map((c, k) => (
                    <span key={c.title}>{k ? " · " : ""}<a href={`#${c.anchor ?? c.id}`} className="hover:text-primary-ink hover:underline">{c.title}</a></span>
                  ))}
                </p>
              </li>
            ))}
            {console2 ? <li className={navLink("console-2")}><a href="#console-2" className="text-sm font-extrabold text-ink hover:text-primary-ink hover:underline">{shown.length + 1}. Console 2</a><p className="mt-0.5 text-xs text-muted">Where the ticks start on its forms</p></li> : null}
          </ol>
        </nav>
        <div className="min-w-0 space-y-8">
          {shown.map((x, i) => (
            <section key={x.id} id={x.id} aria-labelledby={`${x.id}-title`} className="scroll-mt-4 space-y-4">
              <div className="border-b border-line pb-2">
                <h2 id={`${x.id}-title`} className="text-section font-extrabold text-ink">{i + 1}. {x.title}</h2>
                <p className="text-xs text-muted">{x.hint}</p>
              </div>
              {cardRows(x.cards)}
            </section>
          ))}
          {/* Console 2's own cards (the owner extension): nothing in Console 1. */}
          {console2 ? (
            <section id="console-2" aria-labelledby="console-2-title" className="scroll-mt-4 space-y-4">
              <div className="border-b border-line pb-2">
                <h2 id="console-2-title" className="text-section font-extrabold text-ink">{shown.length + 1}. Console 2</h2>
                <p className="text-xs text-muted">The owner&apos;s tools: where the ticks start on its forms.</p>
              </div>
              <ExtensionSettingsCards />
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
