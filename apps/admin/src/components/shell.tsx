"use client";

import { useQuery, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { admin, desk, qk } from "@/lib/api";
import { useMyShops } from "@/lib/shop";
import { homeFor, isAdmin, isPartner, isStaff, isSupport, useAuth } from "@/stores/auth";

import { Button, Spinner } from "./ui";

type NavGroup = { title: string | null; items: readonly (readonly [string, string])[] };

const CONSOLE_NAV: NavGroup[] = [
  {
    title: null,
    items: [
      ["/", "Dashboard"],
      ["/orders", "Orders"],
      ["/inventory", "Inventory"],
      ["/stock", "Stock register"],
      ["/products", "Products"],
      ["/categories", "Categories"],
      ["/coupons", "Coupons"],
      ["/banners", "Banners"],
      ["/stores", "Stores"],
      ["/sections", "Sections"],
      ["/people", "People"],
    ],
  },
  {
    title: "Ops",
    items: [
      ["/ops/photo-orders", "Photo orders"],
      ["/ops/cash", "Cash and UPI"],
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
      ["/ops/photo-orders", "Photo orders"],
      ["/ops/cash", "Cash and UPI"],
      ["/store-support", "Store support"],
    ],
  },
];
const STAFF_PATHS = /^\/($|orders(\/|$)|ops\/|store-support(\/|$))/;

/** Admins also work the Support desk and decide the refunds that need a second person. */
const ADMIN_NAV: NavGroup[] = [
  ...CONSOLE_NAV,
  {
    title: "Support",
    items: [
      ["/support", "Inbox"],
      ["/support/new", "New ticket"],
      ["/support/approvals", "Approvals"],
      ["/support/agents", "Agents"],
    ],
  },
  // Admins can work as any role: a store's staff (above, plus Store support) or any B2B shop.
  {
    title: "Store staff view",
    items: [["/store-support", "Store support"]],
  },
  {
    title: "Shop view (any shop)",
    items: [
      ["/partner", "Shop orders"],
      ["/partner/listing", "Shop listing"],
      ["/partner/photo-orders", "Shop photo orders"],
      ["/partner/delivery", "Shop delivery partners"],
    ],
  },
];

/** Support agents: the desk, and orders to read (they act on orders only through a ticket). */
const SUPPORT_NAV: NavGroup[] = [
  {
    title: null,
    items: [
      ["/support", "Inbox"],
      ["/support/new", "New ticket"],
      ["/orders/history", "Orders"],
    ],
  },
];

/** Retailer staff see only their shop. */
const PARTNER_NAV: NavGroup[] = [
  {
    title: null,
    items: [
      ["/partner", "Orders"],
      ["/partner/listing", "Listing"],
      ["/partner/photo-orders", "Photo orders"],
      ["/partner/delivery", "Delivery partners"],
    ],
  },
];

function Centered({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center p-6 text-center">
      <div>
        <h1 className="text-xl font-bold">{title}</h1>
        {children}
      </div>
    </div>
  );
}

/** Location filter for admins (every store) and staff (their locations), shop picker for partners with more than one shop. */
function StorePicker({ partnerArea }: { partnerArea: boolean }) {
  const { status, profile, storeId, setStoreId } = useAuth();
  const stores = useQuery({ queryKey: qk.stores, queryFn: admin.stores.list, enabled: status === "signed_in" && isAdmin(profile) });
  const { shops, shop } = useMyShops();
  const locations = isAdmin(profile) ? (stores.data ?? []) : (shops.data ?? []);
  if (partnerArea) {
    const list = shops.data ?? [];
    if (list.length <= 1) return <span className="text-sm font-semibold">{shop?.name}{shop && !shop.is_open ? <span className="ml-2 font-normal text-danger">Closed</span> : null}</span>;
    return (
      <>
        <span className="text-muted">Shop</span>
        <select value={shop?.id ?? ""} onChange={(e) => setStoreId(e.target.value)} className="h-9 rounded-lg border border-border bg-surface px-2">
          {list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </>
    );
  }
  return (
    <>
      <span className="text-muted">Store</span>
      <select value={storeId ?? ""} onChange={(e) => setStoreId(e.target.value || null)} className="h-9 rounded-lg border border-border bg-surface px-2">
        <option value="">{isAdmin(profile) ? "All stores" : "All my locations"}</option>
        {locations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </>
  );
}

function Gate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { status, profile, signOut } = useAuth();
  const { shops } = useMyShops();
  // Partners work only in /partner; staff and admins never do (the database ties that area to a shop's members).
  // Support agents work in /support and may read orders; only support agents and admins open /support.
  const area = isPartner(profile) ? "partner" : isStaff(profile) ? "console" : isSupport(profile) ? "support" : null;
  const inPartnerArea = pathname === "/partner" || pathname.startsWith("/partner/");
  const inSupport = pathname === "/support" || pathname.startsWith("/support/");
  const readsOrders = /^\/orders\/[^/]+$/.test(pathname);
  const allowed =
    isAdmin(profile) ? true
    : area === "partner" ? inPartnerArea
      : area === "console" ? !inPartnerArea && (isAdmin(profile) || STAFF_PATHS.test(pathname)) && (!inSupport || isSupport(profile))
        : area === "support" ? (inSupport && pathname !== "/support/approvals" && pathname !== "/support/agents") || readsOrders
          : true;
  const misplaced = status === "signed_in" && !allowed;
  const pending = useQuery({ queryKey: qk.supportApprovals("pending"), queryFn: () => desk.approvals("pending"), enabled: status === "signed_in" && isAdmin(profile), refetchInterval: 30_000 });
  // Support agents are online while the console is open: the heartbeat also hands them waiting tickets.
  const agent = status === "signed_in" && profile?.role === "support";
  const load = useQuery({ queryKey: qk.supportHeartbeat, queryFn: desk.heartbeat, enabled: agent, refetchInterval: 60_000, refetchIntervalInBackground: true });
  const logOut = async () => {
    if (agent) await desk.goOffline().catch(() => undefined);
    await signOut();
  };

  useEffect(() => {
    if (status === "signed_out" && pathname !== "/login") router.replace("/login");
    else if (misplaced) router.replace(homeFor(profile));
  }, [status, pathname, router, misplaced, profile]);

  if (pathname === "/login") return <>{children}</>;
  if (status === "loading" || misplaced) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (status === "signed_out") return null;
  if (!area) {
    return (
      <Centered title="Business accounts only">
        <p className="mt-2 text-muted">This account ({profile?.phone}) is not a RATION staff, support or retailer account. Customers and riders use the RATION apps. Ask an admin if you need access.</p>
        <Button className="mt-4" variant="secondary" onClick={() => logOut()}>Log out</Button>
      </Centered>
    );
  }
  if (area === "partner" && shops.isLoading) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (area === "console" && !isAdmin(profile) && shops.isLoading) return <div className="grid min-h-screen place-items-center"><Spinner /></div>;
  if (area === "console" && !isAdmin(profile) && !shops.data?.length) {
    return (
      <Centered title="No location assigned yet">
        <p className="mt-2 text-muted">{shops.error ? "Could not load your locations. Refresh to try again." : `This account (${profile?.phone}) is not assigned to a dark store or godown. Ask an admin to add you to your location's staff.`}</p>
        <Button className="mt-4" variant="secondary" onClick={() => logOut()}>Log out</Button>
      </Centered>
    );
  }
  if (area === "partner" && !shops.data?.length) {
    return (
      <Centered title="No shop linked yet">
        <p className="mt-2 text-muted">{shops.error ? "Could not load your shops. Refresh to try again." : `This account (${profile?.phone}) is not linked to a shop. Ask RATION to add you to your shop's staff.`}</p>
        <Button className="mt-4" variant="secondary" onClick={() => logOut()}>Log out</Button>
      </Centered>
    );
  }

  const nav = area === "partner" ? PARTNER_NAV : area === "support" ? SUPPORT_NAV : isAdmin(profile) ? ADMIN_NAV : STAFF_NAV;
  const badges: Record<string, number> = { "/support/approvals": pending.data?.length ?? 0 };
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-56 shrink-0 flex-col bg-primary-dark text-ivory md:flex">
        <div className="px-5 py-5 text-lg font-extrabold tracking-wide"><span className="mr-2 inline-grid h-7 w-7 place-items-center rounded bg-accent text-sm text-ink">R</span>RATION {area === "partner" ? "Partner" : area === "support" ? "Support" : "Admin"}</div>
        <nav className="flex-1 space-y-0.5 px-3">
          {nav.map((g) => (
            <div key={g.title ?? "main"} className={g.title ? "pt-4" : ""}>
              {g.title ? <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-widest text-ivory/50">{g.title}</p> : null}
              {g.items.map(([href, label]) => (
                <Link key={href} href={href} className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${pathname === href ? "bg-white/15 font-semibold" : "hover:bg-white/10"}`}>
                  {label}
                  {badges[href] ? <span className="rounded-full bg-accent px-1.5 text-xs font-bold text-ink">{badges[href]}</span> : null}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-white/10 p-3 text-xs">
          <p className="truncate font-medium">{profile?.full_name ?? profile?.phone}</p>
          <p className="text-ivory/60">{profile?.role}</p>
          <button type="button" onClick={() => logOut()} className="mt-2 text-accent hover:underline">Log out</button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-border bg-surface px-4 py-2">
          <nav className="no-scrollbar flex gap-1 overflow-x-auto md:hidden">
            {nav.flatMap((g) => g.items).map(([href, label]) => <Link key={href} href={href} className={`shrink-0 rounded px-2 py-1 text-xs ${pathname === href ? "bg-primary text-white" : "text-muted"}`}>{label}{badges[href] ? ` (${badges[href]})` : ""}</Link>)}
          </nav>
          {area !== "support" ? <div className="ml-auto flex items-center gap-2 text-sm"><StorePicker partnerArea={area === "partner" || (isAdmin(profile) && inPartnerArea)} /></div> : null}
          {agent && load.data ? (
            <div className="ml-auto flex items-center gap-2 text-xs">
              <span className="rounded-full bg-success-tint px-2 py-0.5 font-semibold text-success">Online</span>
              {load.data.handles_customer ? <span>Customer {load.data.customer_open}/{load.data.customer_limit}</span> : null}
              {load.data.handles_store ? <span>Store {load.data.store_open}/{load.data.store_limit}</span> : null}
            </div>
          ) : null}
        </header>
        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } }));
  const initialise = useAuth((s) => s.initialise);
  useEffect(() => initialise(), [initialise]);
  return <QueryClientProvider client={client}><Gate>{children}</Gate></QueryClientProvider>;
}
