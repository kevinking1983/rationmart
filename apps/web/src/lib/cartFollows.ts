"use client";

import { useEffect } from "react";

import { catalogApi } from "@/lib/api";
import { useCart } from "@/stores/cart";
import { catalogSourceNow, useCatalogSource } from "@/stores/location";

/**
 * The cart follows the place being shopped (0098): when the customer sets a location (or changes
 * address or section), the lines move to that store at its prices instead of emptying; what it is
 * out of or does not sell stays, marked, until removed. Mounted once, in the providers.
 */
export function useCartFollowsStore() {
  // Null until the saved location has been read (the cart reads its own storage when it loads).
  const source = useCatalogSource();
  const cartSource = useCart((s) => s.storeId);
  const hasLines = useCart((s) => Object.keys(s.lines).length > 0);

  useEffect(() => {
    if (!source || !hasLines || cartSource === source || !useCart.persist.hasHydrated()) return;
    let cancelled = false;
    const ids = Object.keys(useCart.getState().lines);
    catalogApi
      .byIds(source, ids)
      // Still the place being shopped (the customer may have moved on while this loaded).
      .then((products) => { if (!cancelled && catalogSourceNow() === source) useCart.getState().priceAt(source, ids, products); })
      // Offline or failed: the cart stays where it was and checkout prices it again.
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [source, cartSource, hasLines]);
}
