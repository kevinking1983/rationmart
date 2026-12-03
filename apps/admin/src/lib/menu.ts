// heavy build: the Console's left menu (decided 3 Dec 2026, option a; mockup Console-Menu). On a long
// menu a folded group shows only its title and "Show N ›"; a tap opens its links as a list, and
// "Show less" folds it again. The page's own group is always open (no Show less). A group opened by
// a tap stays open until closed, on every page and after a reload, remembered in this browser only.
// Console 2's Owner and Books groups stay open. Short menus (store staff, support, shop partners)
// never fold. Built once here for Console 1 and Console 2. Plain functions (no React), so the
// node tests (scripts/console-menu.test.mjs) and Console 2's tests can check them.

export type MenuLink = readonly [href: string, label: string];
export interface MenuGroup {
  title: string | null;
  items: readonly MenuLink[];
  /** Never folds (Console 2's Owner and Books). */
  stayOpen?: boolean;
}

/** A menu with more links than this folds the groups the page is not in (the admin's and Console 2's). */
export const FOLD_OVER = 30;

/** Where this browser remembers the groups opened by a tap (their titles). */
export const MENU_OPEN_KEY = "ration-console-menu-open";

/** Whether a menu link is the page shown (or the page's parent: an order under Orders). */
export const linkMatches = (pathname: string, href: string): boolean =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

/** The menu link for the page shown: the longest one that matches ("/orders/history" over "/orders"). */
export const currentHref = (nav: readonly MenuGroup[], pathname: string): string | null => {
  let best: string | null = null;
  for (const g of nav) for (const [href] of g.items) if (linkMatches(pathname, href) && (!best || href.length > best.length)) best = href;
  return best;
};

/** Whether the menu folds at all (only long menus do). */
export const menuFolds = (nav: readonly MenuGroup[]): boolean => nav.reduce((n, g) => n + g.items.length, 0) > FOLD_OVER;

/** A group's key in the remembered list: its title (untitled groups never fold). */
export const groupKey = (g: MenuGroup, i: number): string => g.title ?? `group-${i}`;

/**
 * How one group shows:
 * - "list": its links as a list, with no fold button (a short menu, the page's group, a group that stays open);
 * - "opened": opened by a tap: its links as a list, with "Show less";
 * - "folded": only its title and "Show N ›".
 */
export type GroupView = "list" | "opened" | "folded";

export interface MenuGroupState {
  key: string;
  view: GroupView;
  /** How many links it holds (the N in "Show N ›"). */
  count: number;
}

/** Each group's view for the page shown, with the groups opened by a tap. */
export const menuState = (nav: readonly MenuGroup[], pathname: string, opened: ReadonlySet<string>, pinned: readonly MenuGroup[] = []): MenuGroupState[] => {
  const fold = menuFolds(nav);
  const current = currentHref(nav, pathname);
  const pageGroup = nav.find((g) => g.items.some(([href]) => href === current)) ?? nav[0];
  return nav.map((g, i) => {
    const key = groupKey(g, i);
    const count = g.items.length;
    if (!fold || !g.title || g === pageGroup || g.stayOpen || pinned.includes(g)) return { key, view: "list", count };
    return { key, view: opened.has(key) ? "opened" : "folded", count };
  });
};

/** The fold button's words: "Show 37 ›" on a folded group, "Show less" on a group opened by a tap. */
export const foldLabel = (view: GroupView, count: number): string | null =>
  view === "folded" ? `Show ${count} ›` : view === "opened" ? "Show less" : null;

/** Opens a folded group, or folds one opened by a tap. */
export const toggleOpened = (opened: ReadonlySet<string>, key: string): Set<string> => {
  const next = new Set(opened);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
};

/** The remembered groups from this browser's storage (anything unreadable: none). */
export const readOpened = (raw: string | null | undefined): Set<string> => {
  if (!raw) return new Set();
  try {
    const v: unknown = JSON.parse(raw);
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 60).slice(0, 40) : []);
  } catch {
    return new Set();
  }
};

/** What this browser keeps: the titles, in a stable order. */
export const writeOpened = (opened: ReadonlySet<string>): string => JSON.stringify([...opened].sort());
