"use client";

import { MutationCache, useMutation, useQuery, useQueryClient, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import { accountantHome, extensionAccountantNav, extensionName, extensionNav, useExtension } from "@/extension";
import { admin, desk, qk } from "@/lib/api";
import { turnOnSounds, useSoundState } from "@/lib/live";
import { MENU_OPEN_KEY, currentHref, foldLabel, menuState, readOpened, toggleOpened, writeOpened } from "@/lib/menu";
import { useMyShops } from "@/lib/shop";
import { VIEW_AS_LABEL, homeFor, isAccountant, isAdmin, isPartner, isStaff, isSupport, useAuth, type ViewAs } from "@/stores/auth";

import { ConsoleAlertRinger } from "./alert-ringer";
import { BackupCopyBanner } from "./cloud-server";
import { DialogProvider } from "./dialog";
import { SosBanner } from "./door";
import { GateCard, shownPhone, type LoginIconName } from "./login-frame";
import { TwoStepLogin } from "./two-step";
import { Button, Spinner } from "./ui";

type NavGroup = { title: string | null; items: readonly (readonly [string, string])[]; stayOpen?: boolean };

const CONSOLE_NAV: NavGroup[] = [
  {
    // console1 build: every group has a title, so the folded menu can name the one it folds.
    title: "Main",
    items: [
      // reports build (0142): the owner's morning page, first; admins land on it (review point 7).
      ["/morning", "Morning page"],
      ["/", "Dashboard"],
      ["/orders", "Orders"],
      // console1 build: All orders had no menu item (only the board's button reached it).
      ["/orders/history", "All orders"],
      ["/orders/failed", "Failed deliveries"],
      ["/orders/door", "At the door"],
      ["/orders/checks", "Check items log"],
      ["/inventory", "Inventory"],
      // freshness build (0130): spoiled or expired stock, by batch.
      ["/inventory/throw-out", "Throw out"],
      ["/inventory/registers", "Registers"],
      ["/inventory/levels", "Low-stock levels"],
      ["/inventory/default-lists", "Default lists"],
      // b2bprice build (0174): the wholesale shops' prices from government sources, the moves waiting, the backup line.
      ["/inventory/b2b-prices", "B2B prices"],
      ["/stock", "Stock register"],
      // transfer build (0172): transfer sheets on the way, confirmed by the receiving store.
      ["/stock/transfers", "Transfers"],
      ["/stock/batches", "Batches and expiry"],
      // recall build (0195, point 221): a recall in one step, customers told.
      ["/stock/recall", "Recall"],
      ["/stock/checks", "Stock checks"],
      ["/products", "Products"],
      ["/products/review", "To review"],
      ["/products/sizes", "Sizes"],
      ["/products/leeway", "Loose stock leeway"],
      ["/products/links", "Product links"],
      // discover build (0118): what customers asked us to stock.
      ["/products/requests", "Product requests"],
      ["/categories", "Categories"],
      // dishes build (0119): the recipe book and the festival planner (catalogue data the team reviews).
      ["/dishes", "Dishes"],
      ["/festivals", "Festivals"],
      ["/coupons", "Coupons"],
      ["/banners", "Banners"],
      ["/stores", "Stores"],
      ["/stores/log", "Store open/close and busy log"],
      ["/stores/clawbacks", "Shop clawbacks"],
      // reports build (0192, point 157): where customers looked for us and found no store.
      ["/stores/demand", "Where people want us"],
      ["/sections", "Sections"],
      // waitlist build (0139): the waitlist without a login, per area (counts, downloads, "We're now open", the daily limit).
      ["/waitlist", "Area waitlist"],
      ["/people", "People"],
      ["/people/wallet", "Wallet credit"],
      ["/people/deletions", "Account deletions"],
      ["/riders", "Riders and tabs"],
      ["/riders/roster", "Roster (2 day)"],
      ["/riders/rules", "Delivery rules"],
    ],
  },
  {
    title: "Ops",
    items: [
      ["/ops/photo-orders", "Photo orders"],
      ["/ops/cash", "Cash and UPI"],
      ["/ops/packing", "Packing"],
      ["/ops/two-day", "2-day plan"],
      ["/ops/two-day/calendar", "2-day slots"],
      ["/ops/shelves", "Shelf guide"],
      // morning build (0144): morning deliveries' bookings and tomorrow's pick list.
      ["/ops/morning", "Morning deliveries"],
      ["/ops/morning/pick-list", "Morning pick list"],
      // standing build (0173): every standing order and the coming 8 weeks.
      ["/ops/standing", "Standing orders"],
    ],
  },
];

/** Store staff: their locations' orders, photo orders and cash; no stock, catalogue or settings. */
const STAFF_NAV: NavGroup[] = [
  {
    title: null,
    items: [
      ["/", "Dashboard"],
      ["/orders", "Orders"],
      ["/orders/history", "All orders"],
      ["/ops/photo-orders", "Photo orders"],
      ["/ops/cash", "Cash and UPI"],
      // closeday build (0187, point 146): store staff close their store's day (the store's morning page).
      ["/morning", "Close the day"],
      ["/store-support", "Store support"],
      ["/assistant", "Assistant (AI)"],
      ["/ops/packing", "Packing"],
      ["/ops/two-day", "2-day plan"],
      ["/ops/two-day/calendar", "2-day slots"],
      ["/ops/shelves", "Shelf guide"],
      // morning build (0144): morning deliveries for their stores, and the pick list.
      ["/ops/morning", "Morning deliveries"],
      ["/ops/morning/pick-list", "Morning pick list"],
      // freshness build (0130): store staff throw out spoiled or expired stock at their locations.
      ["/inventory/throw-out", "Throw out"],
      // transfer build (0172): store staff confirm what arrived on a transfer sheet, line by line.
      ["/stock/transfers", "Transfers"],
    ],
  },
];
const STAFF_PATHS = /^\/($|orders(\/|$)|ops\/|store-support(\/|$)|assistant$|inventory\/throw-out$|stock\/transfers$|morning$)/;

/** Admins also work the Support desk and decide the refunds that need a second person. */
const ADMIN_NAV: NavGroup[] = [
  ...CONSOLE_NAV,
  {
    title: "Buying",
    items: [
      ["/buying/suggestions", "Reorder suggestions"],
      ["/buying/orders", "Purchase orders"],
      ["/buying/suppliers", "Suppliers"],
      ["/buying/claims", "Supplier claims"],
      ["/buying/scorecard", "Supplier scorecard"],
    ],
  },
  {
    title: "Reports",
    items: [
      ["/control-room", "Control room"],
      ["/reports/margin", "Profit by location"],
      // reports build (0142): the store scorecard and the What-if page (review points 8 and 9).
      ["/reports/scorecard", "Store scorecard"],
      // opsreports build (0179): the rider scorecard and the online log (review point 143).
      ["/reports/riders", "Rider scorecard"],
      ["/reports/what-if", "What-if"],
      ["/reports/stock-health", "Stock health"],
      // freshness build (0130).
      ["/reports/freshness", "Freshness and wastage"],
      ["/reports/unmet-demand", "Unmet customer demand"],
      // search build (0191, point 148): searches finding nothing, adds by position, searches typed again.
      ["/reports/search-quality", "Search quality"],
      ["/reports/usage", "Usage and returning customers"],
      // sources build (0190): where each customer came from (review point 151).
      ["/reports/sources", "Where customers came from"],
      // reports build (0192, points 153 and 155): the monthly ration scorecard and complaints per 100 sold.
      ["/reports/ration-scorecard", "Monthly ration scorecard"],
      ["/reports/complaints", "Complaints per 100 sold"],
      ["/reports/payments", "Payments"],
      ["/reports/login-codes", "Login codes"],
      // speed build (0152): the seven speed targets, report pages, slow questions, catalogue purges.
      ["/reports/speed", "Speed"],
      ["/reports/ask", "Ask your data (AI)"],
      ["/assistant", "Assistant (AI)"],
      ["/reports/forecast", "Forecast (AI)"],
      ["/reports/alerts", "Alerts (AI)"],
    ],
  },
  {
    title: "Admin",
    items: [
      ["/company", "Company"],
      // pricing build (0141): every value that shapes the margin (review point 14).
      ["/pricing", "Pricing and margins"],
      ["/ai", "AI features"],
      // aiwait build (0196, point 149): every AI suggestion waiting for a person, by feature.
      ["/ai/waiting", "AI waiting for you"],
      ["/ai/scorecard", "AI scorecard"],
      ["/ai/reports", "AI reports"],
      ["/rules", "Words, plan and freshness"],
      // notify build (0143): the reminders that reach a closed phone (topics, phrases, rules, admin messages).
      ["/notifications", "Notifications"],
      ["/settings", "Settings"],
      ["/settings/log", "Settings changes"],
    ],
  },
  {
    title: "Support",
    items: [
      ["/support", "Inbox"],
      ["/support/new", "New ticket"],
      ["/support/approvals", "Approvals"],
      // money build (0161): refunds the gateway could not make, retried or paid by transfer (admins).
      ["/support/refunds", "Failed refunds"],
      ["/support/agents", "Agents"],
    ],
  },
];

/** The admin menu with a built-in extension's groups (src/extension), before Admin. */
const ADMIN_NAV_WITH_EXTENSION: NavGroup[] = (() => {
  const at = ADMIN_NAV.findIndex((g) => g.title === "Admin");
  return [...ADMIN_NAV.slice(0, at), ...extensionNav, ...ADMIN_NAV.slice(at)];
})();

/** Support agents: the desk, and orders to read (they act on orders only through a ticket). */
const SUPPORT_NAV: NavGroup[] = [
  {
    title: null,
    items: [
      ["/support", "Inbox"],
      ["/support/new", "New ticket"],
      ["/orders/history", "Orders"],
      ["/orders/door", "At the door"],
      ["/assistant", "Assistant (AI)"],
    ],
  },
];

/** A shop's owner and staff (and admins viewing as a shop) see only that shop. */
const PARTNER_NAV: NavGroup[] = [
  {
    title: null,
    items: [
      ["/partner/dashboard", "Dashboard"],
      ["/partner", "Orders"],
      ["/partner/photo-orders", "Photo orders"],
      // standing build (0173): the shop's standing orders and the coming 8 weeks.
      ["/partner/standing", "Standing orders"],
    ],
  },
  {
    title: "Products",
    items: [
      ["/partner/listing", "Listing and prices"],
      ["/partner/categories", "Categories"],
      ["/partner/stock", "Stock register"],
    ],
  },
  {
    title: "Shop",
    items: [
      ["/partner/team", "Team"],
      ["/partner/delivery", "Delivery partners"],
      ["/partner/hours", "Hours and pauses"],
      ["/partner/alert-check", "Alert check"],
      ["/partner/clawbacks", "Complaints charged"],
      ["/partner/settings", "Shop settings"],
    ],
  },
];

/**
 * "Turn on sounds" (0101): browsers play no sound on a page until it has been clicked once, so a
 * Console opened and left alone stays silent for new orders and alerts. Shown after login until
 * sounds are on (then "Sounds on"); after a reload the browser mutes the page again, and it shows again.
 */
function SoundsButton() {
  const sound = useSoundState();
  if (sound === "unsupported") return null;
  if (sound === "on") {
    return <span className="shrink-0 rounded-full bg-mint px-2 py-0.5 text-xs font-semibold text-mint-ink" title="New orders and alerts ring on this page">Sounds on</span>;
  }
  return (
    <Button size="sm" variant="accent" className="shrink-0 ring-2 ring-gold/50" onClick={() => void turnOnSounds()} title="Browsers keep a page silent until it is clicked once. Click so new orders and alerts ring (you hear the chime once).">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M3 9v6h4l5 5V4L7 9H3Zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4ZM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54Z" /></svg>
      Turn on sounds
    </Button>
  );
}

// heavy build: the menu's rules (which group is open, "Show N ›", "Show less", what this browser
// remembers) are in lib/menu.ts, shared with the node tests and Console 2's.

// The groups opened by a tap, as this browser keeps them (read the same way on every page; another
// tab's change shows too). Storage blocked (a private window): kept for this page only.
const menuListeners = new Set<() => void>();
let menuMemory: string | null = null;
let menuSnapshot: { raw: string | null; set: ReadonlySet<string> } = { raw: null, set: new Set() };
const NONE_OPENED: ReadonlySet<string> = new Set();
const openedNow = (): ReadonlySet<string> => {
  let raw = menuMemory;
  try {
    raw = window.localStorage.getItem(MENU_OPEN_KEY) ?? menuMemory;
  } catch {
    // Storage blocked: the page's own memory.
  }
  if (raw !== menuSnapshot.raw) menuSnapshot = { raw, set: readOpened(raw) };
  return menuSnapshot.set;
};
const saveOpened = (next: ReadonlySet<string>) => {
  menuMemory = writeOpened(next);
  try {
    window.localStorage.setItem(MENU_OPEN_KEY, menuMemory);
  } catch {
    // Not remembered after a reload; it still opens now.
  }
  for (const l of menuListeners) l();
};
const watchOpened = (onChange: () => void) => {
  menuListeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === MENU_OPEN_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    menuListeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
};

/**
 * The left menu (console1 build; heavy build, mockup Console-Menu, decided 3 Dec 2026): titled
 * groups; on a long menu a folded group shows its title and "Show N ›" (one button), a tap opens
 * its links as a list under a gold line and "Show less" folds it again. The page's group is always
 * open; a group opened by a tap stays open until closed (remembered in this browser only);
 * Console 2's Owner and Books stay open. Short menus (staff, support, partner) stay open.
 */
function SideNav({ nav, pathname, badges, pinned = [] }: { nav: readonly NavGroup[]; pathname: string; badges: Record<string, number>; pinned?: readonly NavGroup[] }) {
  // The server's first drawing has no storage: nothing opened by a tap until the browser's copy is read.
  const opened = useSyncExternalStore(watchOpened, openedNow, () => NONE_OPENED);
  const toggle = (key: string) => saveOpened(toggleOpened(opened, key));
  const current = currentHref(nav, pathname);
  const states = menuState(nav, pathname, opened, pinned);
  const link = "rounded-lg px-3 py-1 text-[12.5px] font-semibold leading-snug";
  return (
    <nav className="flex-1 px-2.5" aria-label="Menu">
      {nav.map((g, i) => {
        const { key, view, count } = states[i];
        const waiting = g.items.reduce((n, [href]) => n + (badges[href] ?? 0), 0);
        const words = foldLabel(view, count);
        return (
          <div key={key} className={i ? "pt-3" : ""}>
            {g.title ? (
              words ? (
                <button type="button" aria-expanded={view === "opened"} aria-label={`${g.title}: ${view === "opened" ? "show less" : `show ${count} links`}`} onClick={() => toggle(key)}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-1 text-left hover:bg-sunken">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-gold-ink">{g.title}</span>
                  {view === "folded" && waiting ? <span className="rounded-full bg-gold px-1.5 text-[10px] font-extrabold text-on-gold">{waiting}</span> : null}
                  <span className="ml-auto text-[11.5px] font-bold text-primary-ink">{words}</span>
                </button>
              ) : <p className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-[0.08em] text-gold-ink">{g.title}</p>
            ) : null}
            {view === "folded" ? null : (
              <div className={view === "opened" ? "mt-1 border-t-2 border-gold pt-1" : ""}>
                {g.items.map(([href, label]) => (
                  <Link key={href} href={href} aria-current={href === current ? "page" : undefined} className={`flex items-center justify-between ${link} ${href === current ? "bg-mint font-extrabold text-primary-ink shadow-[inset_3px_0_0_var(--gold)]" : "text-ink hover:bg-sunken"}`}>
                    {label}
                    {badges[href] ? <span className="rounded-full bg-gold px-1.5 text-xs font-extrabold text-on-gold">{badges[href]}</span> : null}
                  </Link>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

// login build: the gates are drawn by GateCard (login-frame.tsx, mockup Login-Console-Gates).
function Centered({ title, icon, children }: { title: string; icon?: LoginIconName; children: React.ReactNode }) {
  return <GateCard title={title} icon={icon}>{children}</GateCard>;
}

/** Which shop the Partner area works on: an admin picks any B2B shop, a partner one of theirs. */
function ShopPicker({ highlight }: { highlight?: boolean }) {
  const setStoreId = useAuth((s) => s.setStoreId);
  const { shops, shop } = useMyShops();
  const list = [...(shops.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const closed = shop && !shop.is_open ? <span className="ml-1 text-xs font-semibold text-danger-ink">Closed</span> : null;
  if (list.length <= 1 && !highlight) return <span className="text-sm font-semibold">{shop?.name}{closed}</span>;
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted">Shop</span>
      <select value={shop?.id ?? ""} onChange={(e) => setStoreId(e.target.value)} className={`h-9 max-w-64 rounded-lg border px-2 ${highlight ? "border-gold bg-cream font-semibold" : "border-line bg-card"}`} aria-label="Shop to work on">
        {list.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code}){s.is_open ? "" : " · closed"}</option>)}
      </select>
      {highlight ? null : closed}
    </label>
  );
}

/** Location filter for admins (every store) and staff (their locations), shop picker for partners with more than one shop. */
function StorePicker({ partnerArea }: { partnerArea: boolean }) {
  const { status, profile, storeId, setStoreId } = useAuth();
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: status === "signed_in" && isAdmin(profile) });
  const { shops } = useMyShops();
  const locations = isAdmin(profile) ? (stores.data ?? []) : (shops.data ?? []);
  if (partnerArea) return <ShopPicker />;
  return (
    <>
      <span className="text-muted">Store</span>
      <select value={storeId ?? ""} onChange={(e) => setStoreId(e.target.value || null)} className="h-9 rounded-lg border border-line bg-card px-2">
        <option value="">{isAdmin(profile) ? "All stores" : "All my locations"}</option>
        {locations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </>
  );
}

function Gate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { status, profile, signOut, viewAs, setViewAs, autoTickets, setAutoTickets, supportOffline, setSupportOffline, session, twoStep } = useAuth();
  const { shops } = useMyShops();
  const extension = useExtension();
  // Admins work in any role's console ("View as"), across every location; in "Admin" they see everything.
  // An admin's (and an accountant's) Console waits for the second step (two-step login, 0067,
  // 0075): the database refuses their work until then anyway.
  const twoStepDone = !(isAdmin(profile) || isAccountant(profile)) || twoStep === "ok";
  const adminUser = isAdmin(profile) && twoStepDone;
  const adminView: ViewAs = adminUser ? viewAs : "admin";
  // Partners work only in /partner; staff never do (the database ties that area to a shop's members).
  // Support agents work in /support and may read orders; only support agents and admins open /support.
  const area = adminUser
    ? (adminView === "partner" ? "partner" : adminView === "support" ? "support" : "console")
    : isPartner(profile) ? "partner" : isStaff(profile) ? "console" : isSupport(profile) ? "support" : isAccountant(profile) ? "books" : null;
  const inPartnerArea = pathname === "/partner" || pathname.startsWith("/partner/");
  const inSupport = pathname === "/support" || pathname.startsWith("/support/");
  const readsOrders = /^\/orders\/[^/]+$/.test(pathname);
  // The accountant (the company's CA): only the Books, which Console 2 brings (read and download).
  const inBooks = pathname === "/x/books" || pathname.startsWith("/x/books/");
  const allowed =
    adminUser && adminView === "admin" ? true
    : area === "partner" ? inPartnerArea
      : area === "console" ? !inPartnerArea && STAFF_PATHS.test(pathname)
        : area === "support" ? (inSupport && pathname !== "/support/approvals" && pathname !== "/support/agents" && pathname !== "/support/refunds") || readsOrders || pathname === "/assistant"
          : area === "books" ? inBooks
            : true;
  const misplaced = status === "signed_in" && twoStepDone && !allowed;
  const pending = useQuery({ queryKey: qk.supportApprovals("pending"), queryFn: () => desk.approvals("pending"), enabled: status === "signed_in" && adminUser, refetchInterval: 30_000 });
  // Support agents (and admins working as one) are online while the console is open: the heartbeat
  // also hands them waiting tickets.
  // In the support view an admin is online unless they chose to appear offline; elsewhere only with Receive tickets on.
  const hiddenInSupport = adminUser && adminView === "support" && supportOffline;
  const agent = status === "signed_in" && (profile?.role === "support" || (adminUser && (adminView === "support" ? !supportOffline : autoTickets)));
  const qc = useQueryClient();
  const autoDeliveries = useQuery({ queryKey: ["admin-auto-deliveries"], queryFn: () => admin.autoWork.deliveries(session!.user.id), enabled: adminUser && !!session });
  const toggleDeliveries = useMutation({
    mutationFn: (on: boolean) => admin.autoWork.setDeliveries(on),
    onSuccess: (on) => qc.setQueryData(["admin-auto-deliveries"], on),
  });
  const toggleTickets = async (on: boolean) => {
    if (adminView === "support") {
      // Appear offline: no new tickets, and the desk shows them offline; the inbox still works.
      if (!on) await desk.goOffline().catch(() => undefined);
      setSupportOffline(!on);
      return;
    }
    if (!on) await desk.goOffline().catch(() => undefined);
    setAutoTickets(on);
  };
  const home = adminUser ? ({ admin: "/morning", staff: "/", support: "/support", partner: "/partner/dashboard" } as const)[adminView] : area === "books" ? accountantHome : homeFor(profile);
  const switchView = async (v: ViewAs) => {
    if (adminView === "support" && v !== "support") await desk.goOffline().catch(() => undefined);
    setViewAs(v);
    router.replace(({ admin: "/morning", staff: "/", support: "/support", partner: "/partner/dashboard" } as const)[v]);
  };
  const load = useQuery({ queryKey: qk.supportHeartbeat, queryFn: desk.heartbeat, enabled: agent, refetchInterval: 60_000, refetchIntervalInBackground: true });
  const logOut = async () => {
    if (agent) await desk.goOffline().catch(() => undefined);
    await signOut();
  };

  useEffect(() => {
    if (status === "signed_out" && pathname !== "/login") router.replace("/login");
    else if (misplaced) router.replace(home);
  }, [status, pathname, router, misplaced, home]);

  if (pathname === "/login") return <>{children}</>;
  if (status === "loading") return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (status === "signed_out") return null;
  if (!twoStepDone) return <TwoStepLogin />;
  if (area === "books" && !extension.on) {
    if (extension.checking) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
    return (
      <Centered title="The Books are in Console 2" icon="book">
        <p className="mt-2 max-w-md text-muted">
          {extension.failed
            ? "The Books are not answering right now. This page tries again shortly."
            : `This account (${shownPhone(profile?.phone)}) is the company's accountant: it reads and downloads the Books, which open only in Console 2 on the company's private network. Ask the owner for its address.`}
        </p>
        <Button className="mt-4" variant="secondary" onClick={() => logOut()}>Log out</Button>
      </Centered>
    );
  }
  if (misplaced) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (!area) {
    return (
      <Centered title="Business accounts only" icon="person">
        <p className="mt-2 text-muted">This account ({profile?.phone}) is not a RATION staff, support or retailer account. Customers and riders use the RATION apps. Ask an admin if you need access.</p>
        <Button className="mt-4" variant="secondary" onClick={() => logOut()}>Log out</Button>
      </Centered>
    );
  }
  if (area === "partner" && shops.isLoading) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (area === "console" && !isAdmin(profile) && shops.isLoading) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (area === "console" && !isAdmin(profile) && !shops.data?.length) {
    return (
      <Centered title="No location assigned yet" icon="store">
        <p className="mt-2 text-muted">{shops.error ? "Could not load your locations. Refresh to try again." : `This account (${shownPhone(profile?.phone)}) is not assigned to a dark store or godown. Ask an admin to add you to your location's staff.`}</p>
        <Button className="mt-4" variant="secondary" onClick={() => logOut()}>Log out</Button>
      </Centered>
    );
  }
  if (area === "partner" && !shops.data?.length) {
    return (
      <Centered title={adminUser ? "No B2B shops yet" : "No shop linked yet"} icon={adminUser ? "store" : "people"}>
        <p className="mt-2 text-muted">
          {shops.error ? "Could not load your shops. Refresh to try again."
            : adminUser ? "Add a retailer on Stores first, then view it as a shop."
              : `This account (${shownPhone(profile?.phone)}) is not linked to a shop. Ask RATION to add you to your shop's staff.`}
        </p>
        {adminUser ? <Button className="mt-4" onClick={() => void switchView("admin")}>Back to Admin</Button> : <Button className="mt-4" variant="secondary" onClick={() => logOut()}>Log out</Button>}
      </Centered>
    );
  }

  const nav = area === "books" ? (extensionAccountantNav as NavGroup[]) : area === "partner" ? PARTNER_NAV : area === "support" ? SUPPORT_NAV : adminView === "admin" && adminUser ? (extension.on ? ADMIN_NAV_WITH_EXTENSION : ADMIN_NAV) : STAFF_NAV;
  const badges: Record<string, number> = { "/support/approvals": pending.data?.length ?? 0 };
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col overflow-y-auto border-r border-line bg-card md:flex">
        <div className="flex items-center gap-2 px-4 pb-2 pt-4">
          {/* The trademark coin as it is (32 px, room around it, nothing on it). */}
          <Image src="/logo.png" alt="" width={32} height={32} className="h-8 w-8 shrink-0" />
          <div className="min-w-0 leading-tight">
            <p className="text-sm font-black">RationMart{extension.on && extensionName ? <span className="ml-1.5 rounded-tag bg-gold px-1.5 py-0.5 align-middle text-[10px] font-extrabold text-on-gold">{extensionName}</span> : null}</p>
            <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Business Console · {area === "partner" ? "Partner" : area === "support" ? "Support" : area === "books" ? "Books" : "Admin"}</p>
          </div>
        </div>
        <SideNav nav={nav} pathname={pathname} badges={badges} pinned={nav === ADMIN_NAV_WITH_EXTENSION ? (extensionNav as NavGroup[]).filter((g) => g.stayOpen !== false) : undefined} />
        <div className="mx-3 mt-4 border-t border-line px-2 py-3 text-xs">
          <p className="truncate font-bold">{profile?.full_name ?? profile?.phone}</p>
          <p className="text-muted">{profile?.role}</p>
          <button type="button" onClick={() => logOut()} className="mt-1 cursor-pointer font-bold text-gold-ink hover:underline">Log out</button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex min-h-14 flex-wrap items-center gap-2 border-b border-line bg-card px-4 py-2 md:px-6">
          <nav className="no-scrollbar flex gap-1 overflow-x-auto md:hidden">
            {nav.flatMap((g) => g.items).map(([href, label]) => <Link key={href} href={href} aria-current={href === currentHref(nav, pathname) ? "page" : undefined} className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${href === currentHref(nav, pathname) ? "bg-primary text-on-primary" : "text-muted hover:bg-sunken"}`}>{label}{badges[href] ? ` (${badges[href]})` : ""}</Link>)}
          </nav>
          {adminUser ? (
            <label className="flex shrink-0 items-center gap-2 text-sm">
              <span className="text-muted">View as</span>
              <select value={adminView} onChange={(e) => void switchView(e.target.value as ViewAs)} className="h-9 rounded-lg border border-gold bg-cream px-2 font-semibold">
                {(Object.keys(VIEW_AS_LABEL) as ViewAs[]).map((v) => <option key={v} value={v}>{VIEW_AS_LABEL[v]}</option>)}
              </select>
            </label>
          ) : null}
          {adminUser && area === "partner" ? <ShopPicker highlight /> : null}
          {/* Sounds for new orders and alerts: everyone who gets them (not the support desk or the Books). */}
          {area === "console" || area === "partner" || adminUser ? <SoundsButton /> : null}
          {adminUser ? (
            <div className="flex shrink-0 items-center gap-1 text-xs">
              <Button
                size="sm"
                variant={agent ? "primary" : "secondary"}
                title={adminView === "support"
                  ? "Off: you stay in the support view but show as offline, so no tickets are handed to you (tickets you have not answered go back to the queue after 10 minutes)"
                  : "Get support tickets automatically while the console is open (Support > Agents sets which and how many)"}
                onClick={() => void toggleTickets(!agent)}
              >
                {adminView === "support" ? (agent ? "Online: on" : "Appear offline") : `Receive tickets: ${agent ? "on" : "off"}`}
              </Button>
              <Button
                size="sm"
                variant={autoDeliveries.data ? "primary" : "secondary"}
                loading={toggleDeliveries.isPending}
                title="Get deliveries automatically while you are online in the RATION Delivery app"
                onClick={() => toggleDeliveries.mutate(!autoDeliveries.data)}
              >
                Receive deliveries: {autoDeliveries.data ? "on" : "off"}
              </Button>
            </div>
          ) : null}
          {area !== "support" && area !== "books" && !(adminUser && area === "partner") ? <div className="ml-auto flex items-center gap-2 text-sm"><StorePicker partnerArea={area === "partner" || (adminUser && inPartnerArea)} /></div> : null}
          {hiddenInSupport ? (
            <div className="ml-auto flex items-center gap-2 text-xs">
              <span className="rounded-full bg-sunken px-2 py-0.5 font-semibold text-muted" title="Agents and the desk see you as offline; no tickets are handed to you">Offline (hidden)</span>
            </div>
          ) : null}
          {agent && load.data ? (
            <div className="ml-auto flex items-center gap-2 text-xs">
              <span className="rounded-full bg-mint px-2 py-0.5 font-semibold text-mint-ink">Online</span>
              {load.data.handles_customer ? <span>Customer {load.data.customer_open}/{load.data.customer_limit}</span> : null}
              {load.data.handles_store ? <span>Store {load.data.store_open}/{load.data.store_limit}</span> : null}
            </div>
          ) : null}
        </header>
        {adminUser && area === "partner" ? (
          <p className="border-b border-gold bg-cream px-4 py-1.5 text-xs">
            You are working in this shop with admin rights: everything its owner can do except adding its people (the shop&apos;s owner adds staff), and the shop settings only RATION may change. Switch shops with <b>Shop</b> above.
          </p>
        ) : null}
        {/* Riders' emergency alerts (0073): on every page for admins until one marks them handled. */}
        {adminUser ? <SosBanner /> : null}
        {/* The owner's PC has not copied a backup for days (0115, cloud build). */}
        {adminUser ? <BackupCopyBanner /> : null}
        {/* speed build (0152): changed catalogue pages Cloudflare has not forgotten: leftovers build (0185) made it one of
            the Console's alerts (Dashboard > Alerts), no longer a banner here. */}
        {/* Cold-wait and road-map alerts (0095): a sound and a pop-up on every page while the Console is open. */}
        {adminUser || (area === "console" && profile?.role === "store_staff") ? <ConsoleAlertRinger /> : null}
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => {
    // After any save, the open "Last changes" lists under the settings cards (0101) read the log again.
    const c: QueryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: 15_000, retry: 1 } },
      mutationCache: new MutationCache({ onSuccess: () => void c.invalidateQueries({ queryKey: ["setting-changes"] }) }),
    });
    return c;
  });
  const initialise = useAuth((s) => s.initialise);
  useEffect(() => initialise(), [initialise]);
  return <QueryClientProvider client={client}><DialogProvider><Gate>{children}</Gate></DialogProvider></QueryClientProvider>;
}
