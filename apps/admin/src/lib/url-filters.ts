"use client";

import { useEffect } from "react";

const isDay = (s: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/**
 * Filters a page was opened with (the assistant's "Open" links: ?from=&to=&store=&view=; ?setting=). Read once,
 * after the page has loaded, so the page's own defaults stay for everyone else.
 */
export function useUrlFilters(set: { from?: (v: string) => void; to?: (v: string) => void; store?: (v: string) => void; view?: (v: string) => void; setting?: (v: string) => void }) {
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const from = q.get("from");
    const to = q.get("to");
    if (isDay(from)) set.from?.(from);
    if (isDay(to)) set.to?.(to);
    const store = q.get("store");
    if (store && /^[0-9a-f-]{36}$/i.test(store)) set.store?.(store);
    const view = q.get("view");
    if (view) set.view?.(view);
    // Settings changes (0101): a settings card's "All changes to this setting".
    const setting = q.get("setting");
    if (setting && /^[a-z_]{1,60}$/.test(setting)) set.setting?.(setting);
    // Only on the first render: later changes are the person's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * hunt-console: what a page was opened with (`?tab=`, `?edit=`, `?store=&item=`), read once after
 * the page has loaded. Not in a useState initializer: on a click from another Console page (a Next
 * <Link>), the address only changes when the new page is put on screen, so a read while it renders
 * still sees the page the person came from (the link opened the default tab instead).
 */
export function useUrlParams(read: (q: URLSearchParams) => void) {
  useEffect(() => {
    read(new URLSearchParams(window.location.search));
    // Only on the first render: later changes are the person's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
