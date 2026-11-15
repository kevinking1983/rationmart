"use client";

// The Console's side of the extension contract (types.ts): whether the signed-in person may use the
// built-in extension, and the places where pages show it. Without an extension (none.ts) every place
// stays empty and the Console is exactly as it is on its own.
import extension from "@ration/console-extension";
import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/stores/auth";

import type { ExtensionNavGroup, ExtensionPage, OrderPanelProps, PeopleToolsProps, StatsReport, StatsSource } from "./types";

export type * from "./types";

/**
 * Whether the signed-in person may use the built-in extension; never without one. Its answer holds
 * for the sign-in. When it cannot tell (canUse failed, e.g. its service is not answering), nothing
 * of it shows (`failed`) and it is asked again every 15 seconds and when the window is used again.
 */
export function useExtension(): { on: boolean; checking: boolean; failed: boolean } {
  const profile = useAuth((s) => s.profile);
  const canUse = extension.canUse;
  const allowed = useQuery({
    queryKey: ["console-extension", profile?.id ?? ""],
    queryFn: async () => (profile && canUse ? (await canUse(profile)) === true : false),
    enabled: !!profile && !!canUse,
    staleTime: Infinity,
    refetchInterval: (q) => (q.state.status === "error" ? 15_000 : false),
    refetchOnWindowFocus: (q) => q.state.status === "error",
  });
  const on = allowed.data === true;
  return { on, checking: allowed.isLoading, failed: allowed.isError && !on };
}

/** The extension's short name, shown in the menu while it is in use. */
export const extensionName = extension.name ?? null;
/** The extension's menu groups (admin view). */
export const extensionNav: readonly ExtensionNavGroup[] = extension.nav ?? [];
/** The accountant's whole menu (pages under /x/books), from the extension. */
export const extensionAccountantNav: readonly ExtensionNavGroup[] = extension.accountantNav ?? [];
/** Where an accountant lands: the first page of their menu. */
export const accountantHome = extensionAccountantNav[0]?.items[0]?.[0] ?? "/x/books";
/** Whether the extension has tools for the People list (the list then gets a column for them). */
export const hasPeopleTools = !!extension.PeopleTools;

/** The extension's page for /x/<slug...>: the longest key that matches, and the rest of the address. */
export function extensionPage(slug: readonly string[]): { Page: ExtensionPage; path: string[] } | null {
  const pages = extension.pages ?? {};
  for (let n = slug.length; n > 0; n--) {
    const key = slug.slice(0, n).join("/");
    if (Object.prototype.hasOwnProperty.call(pages, key)) return { Page: pages[key], path: slug.slice(n) };
  }
  return null;
}

const OrderPanel = extension.OrderPanel;
const HomeBanner = extension.HomeBanner;
const SettingsCards = extension.SettingsCards;
const PeopleTools = extension.PeopleTools;
const StatsFilter = extension.StatsFilter;
const noStatsSource = (): StatsSource | null => null;
const useExtensionStats = extension.useStatsSource ?? noStatsSource;

/** On an order's page, under its actions. */
export function ExtensionOrderPanel(props: OrderPanelProps) {
  const { on } = useExtension();
  return on && OrderPanel ? <OrderPanel {...props} /> : null;
}

/** On the dashboard, above the tiles. */
export function ExtensionHomeBanner() {
  const { on } = useExtension();
  return on && HomeBanner ? <HomeBanner /> : null;
}

/** On Settings, after the Console's own cards. */
export function ExtensionSettingsCards() {
  const { on } = useExtension();
  return on && SettingsCards ? <SettingsCards /> : null;
}

/** On People: above the list (no person), or at the end of a person's row. */
export function ExtensionPeopleTools(props: PeopleToolsProps) {
  const { on } = useExtension();
  return on && PeopleTools ? <PeopleTools {...props} /> : null;
}

/** Beside the title of the dashboard or a report: the extension's filter. */
export function ExtensionStatsFilter({ report }: { report: StatsReport }) {
  const { on } = useExtension();
  return on && StatsFilter ? <StatsFilter report={report} /> : null;
}

/**
 * Where the dashboard and the reports take their numbers from: the extension's source while its
 * filter is on, otherwise null (the Console's own). Its key belongs in the report's query key.
 */
export function useStatsSource(): StatsSource | null {
  const { on } = useExtension();
  const source = useExtensionStats();
  return on ? source : null;
}
