"use client";

import { KEEP_AT_LOGOUT, keysToWipe } from "@ration/shared/src/phoneSafe";

import { useRecentSearches } from "@/stores/recentSearches";
import { useVoice } from "@/stores/voice";

/**
 * Logout leaves this browser clean (point 20, 3 Dec 2026, the same as the apps): everything this site
 * saved goes but the language and the theme (with Easy mode). The caller has already signed out and
 * reset the cart and the location. The login itself is in the site's cookie, which sign-out removes.
 */
export const wipeBrowser = (): void => {
  useRecentSearches.getState().clear();
  useVoice.setState(useVoice.getInitialState());
  for (const store of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const s = store();
      const keys = Array.from({ length: s.length }, (_, i) => s.key(i)).filter((k): k is string => k !== null);
      for (const k of keysToWipe(keys, KEEP_AT_LOGOUT.web)) s.removeItem(k);
    } catch {
      // Storage blocked (a private window): nothing was saved there.
    }
  }
};
