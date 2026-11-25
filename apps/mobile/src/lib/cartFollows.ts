import { useEffect, useState } from "react";

import { catalogApi } from "@/lib/api/catalog";
import { useCart } from "@/stores/cart";
import { catalogSourceNow, useCatalogSource, useLocation } from "@/stores/location";

/**
 * The cart follows the place being shopped (0098): when the customer sets a location (or changes
 * address or section), the lines move to that store at its prices instead of emptying; what it is
 * out of or does not sell stays, marked, until removed. Mounted once, at the root.
 */
export function useCartFollowsStore() {
  const source = useCatalogSource();
  const cartSource = useCart((s) => s.storeId);
  const hasLines = useCart((s) => Object.keys(s.lines).length > 0);
  // Both are read from the phone's storage after launch; never move a cart before they have been.
  const [ready, setReady] = useState(() => useCart.persist.hasHydrated() && useLocation.persist.hasHydrated());
  useEffect(() => {
    if (ready) return;
    const check = () => setReady(useCart.persist.hasHydrated() && useLocation.persist.hasHydrated());
    const a = useCart.persist.onFinishHydration(check);
    const b = useLocation.persist.onFinishHydration(check);
    check();
    return () => { a(); b(); };
  }, [ready]);

  useEffect(() => {
    if (!ready || !source || !hasLines || cartSource === source) return;
    let cancelled = false;
    const ids = Object.keys(useCart.getState().lines);
    catalogApi
      .byIds(source, ids)
      // Still the place being shopped (the customer may have moved on while this loaded).
      .then((products) => { if (!cancelled && catalogSourceNow() === source) useCart.getState().priceAt(source, ids, products); })
      // Offline or failed: the cart stays where it was and the cart screen prices it again.
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [ready, source, cartSource, hasLines]);
}
