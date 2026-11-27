import AsyncStorage from "@react-native-async-storage/async-storage";
import { catalogSource, fetchOpeningSoon, type OpeningSoon } from "@ration/api";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { Address } from "@/lib/api/addresses";
import { b2bApi, retailerAsStore, type Retailer } from "@/lib/api/b2b";
import type { Section } from "@/lib/api/sections";
import { findServingAll, type ServingStore } from "@/lib/api/stores";
import { useCart } from "@/stores/cart";
import { LocationError, getDevicePosition, maps, type ResolvedAddress } from "@/lib/maps";
import { supabase } from "@/lib/supabase";

export interface DeliveryLocation extends ResolvedAddress {
  /** Set when the location is one of the user's saved addresses. */
  addressId?: string;
  addressLabel?: Address["label"];
}

interface LocationState {
  location: DeliveryLocation | null;
  /** The section being shopped: 10-minute, 2-day or B2B. Each has its own location and cart. */
  section: Section;
  /** The location serving each section at the delivery address. */
  stores: Partial<Record<Section, ServingStore>>;
  /** stores[section]: the dark store, godown or (B2B) chosen wholesale shop the current section orders from. */
  store: ServingStore | null;
  /** idle: nothing chosen yet; resolving: looking up store; ready; unserviceable; error */
  status: "idle" | "resolving" | "ready" | "unserviceable" | "error";
  error: string | null;
  /** Why "Use my current location" failed: "blocked" means only the phone's Settings can allow it. */
  errorCode: LocationError["code"] | "failed" | null;
  /**
   * "Opening soon" (Console > Settings, 0116): no store serves yet, so the catalogue stays on the
   * default list even with a location, and a location or checkout says so. Read at launch and with the stores.
   */
  openingSoon: OpeningSoon | null;
  loadOpeningSoon: () => Promise<void>;
  setLocation: (location: DeliveryLocation) => Promise<void>;
  selectSavedAddress: (address: Address) => Promise<void>;
  detectLocation: () => Promise<boolean>;
  refreshStore: () => Promise<void>;
  clear: () => void;
  setSection: (section: Section) => void;
  /** B2B: the shop being ordered from (null to pick another). */
  chooseRetailer: (retailer: Retailer | null) => void;
}

const forSection = (section: Section, stores: Partial<Record<Section, ServingStore>>, located: boolean): Pick<LocationState, "store" | "status"> => {
  const store = stores[section] ?? null;
  return { store, status: !located ? "idle" : store ? "ready" : "unserviceable" };
};

export const useLocation = create<LocationState>()(
  persist(
    (set, get) => ({
      location: null,
      section: "ten_min",
      stores: {},
      store: null,
      status: "idle",
      error: null,
      errorCode: null,
      openingSoon: null,

      loadOpeningSoon: async () => {
        set({ openingSoon: await fetchOpeningSoon(supabase) });
      },

      setLocation: async (location) => {
        set({ location, status: "resolving", error: null, errorCode: null });
        await get().refreshStore();
      },

      selectSavedAddress: async (a) => {
        await get().setLocation({
          lat: a.lat,
          lng: a.lng,
          label: a.label === "other" ? a.line1 : a.label.charAt(0).toUpperCase() + a.label.slice(1),
          line1: [a.line1, a.line2].filter(Boolean).join(", "),
          city: a.city,
          state: a.state,
          pincode: a.pincode,
          addressId: a.id,
          addressLabel: a.label,
        });
      },

      detectLocation: async () => {
        // A failed attempt leaves the current location and its status as they were.
        const before = get().status;
        set({ status: "resolving", error: null, errorCode: null });
        try {
          const point = await getDevicePosition();
          await get().setLocation(await maps.reverseGeocode(point));
          return true;
        } catch (e) {
          set({
            status: before === "resolving" ? (get().location ? "ready" : "idle") : before,
            error: e instanceof Error ? e.message : "Could not get your location. Search for your address instead.",
            errorCode: e instanceof LocationError ? e.code : "failed",
          });
          return false;
        }
      },

      refreshStore: async () => {
        const loc = get().location;
        if (!loc) return;
        try {
          const [served, retailers] = await Promise.all([findServingAll(loc.lat, loc.lng), b2bApi.retailers(loc.lat, loc.lng), get().loadOpeningSoon()]);
          // Keep the chosen B2B shop while it still delivers here, with its latest details.
          const shop = retailers.find((r) => r.id === get().stores?.b2b?.id);
          const stores = { ...served, ...(shop ? { b2b: retailerAsStore(shop) } : {}) };
          set({ stores, ...forSection(get().section, stores, true) });
        } catch {
          set({ status: "error", error: "Could not check whether we deliver here. Check your internet connection and try again.", errorCode: "failed" });
        }
      },

      clear: () => set({ location: null, stores: {}, store: null, status: "idle", error: null, errorCode: null }),

      chooseRetailer: (retailer) => {
        const stores = { ...get().stores, b2b: retailer ? retailerAsStore(retailer) : undefined };
        set({ stores, ...(get().section === "b2b" ? forSection("b2b", stores, !!get().location) : {}) });
      },

      setSection: (section) => {
        if (section === get().section) return;
        useCart.getState().switchSection(section);
        set({ section, ...forSection(section, get().stores ?? {}, !!get().location) });
      },
    }),
    {
      name: "ration.location",
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ location: s.location, section: s.section, stores: s.stores, store: s.store, status: s.status === "ready" || s.status === "unserviceable" ? s.status : "idle", openingSoon: s.openingSoon }),
      // Opening soon (0116) is read at every launch, located or not (checkout says it either way).
      onRehydrateStorage: () => (state) => void state?.loadOpeningSoon(),
    },
  ),
);

/**
 * What the catalogue screens show (0098): the serving store, or before a location is set the
 * section's active default list (10-minute and 2-day; never B2B). Null: nothing to show yet.
 */
// While "opening soon" is on (0116) the default list stays, even with a location.
export const useCatalogSource = (): string | null => useLocation((s) => catalogSource(s.section, s.store, !!s.location && !s.openingSoon?.on));
/** The same, outside React. */
export const catalogSourceNow = (): string | null => {
  const s = useLocation.getState();
  return catalogSource(s.section, s.store, !!s.location && !s.openingSoon?.on);
};
