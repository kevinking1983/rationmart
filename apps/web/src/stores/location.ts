"use client";

import { catalogSource, fetchOpeningSoon, retailerAsStore, type Address, type OpeningSoon, type Retailer, type Section, type ServingStore } from "@ration/api";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { b2bApi, storesApi } from "@/lib/api";
import { getBrowserPosition, maps, type ResolvedAddress } from "@/lib/maps";
import { supabase } from "@/lib/supabase";
import { useCart } from "@/stores/cart";

export interface DeliveryLocation extends ResolvedAddress {
  addressId?: string;
  addressLabel?: Address["label"];
}

interface LocationState {
  location: DeliveryLocation | null;
  /** The section being shopped: 10-minute, 2-day or B2B. Each has its own location and cart. */
  section: Section;
  /** The location serving each section at the delivery address. */
  stores: Partial<Record<Section, ServingStore>>;
  /** stores[section]: the dark store or godown the current section orders from. */
  store: ServingStore | null;
  status: "idle" | "resolving" | "ready" | "unserviceable" | "error";
  error: string | null;
  /** True once persisted state has been read on the client (set by markLocationHydrated). */
  hydrated: boolean;
  /**
   * "Opening soon" (Console > Settings, 0116): no store serves yet, so the catalogue stays on the
   * default list even with a location, and a location or checkout says so. Read with the stores.
   */
  openingSoon: OpeningSoon | null;
  loadOpeningSoon: () => Promise<void>;
  setLocation: (location: DeliveryLocation) => Promise<void>;
  selectSavedAddress: (address: Address) => Promise<void>;
  detectLocation: () => Promise<boolean>;
  refreshStore: () => Promise<void>;
  /** Logout: the delivery location leaves this browser (the account keeps its saved addresses). */
  clear: () => void;
  /** A saved address was edited or deleted: the delivery point follows (deleted: it stays, unsaved). */
  addressChanged: (id: string, address: Address | null) => Promise<void>;
  setSection: (section: Section) => void;
  /** B2B: the shop being ordered from (null to pick another). */
  chooseRetailer: (retailer: Retailer | null) => void;
}

const forSection = (section: Section, stores: Partial<Record<Section, ServingStore>>, located: boolean): Pick<LocationState, "store" | "status"> => {
  const store = stores[section] ?? null;
  return { store, status: !located ? "idle" : store ? "ready" : "unserviceable" };
};

export const useLocation = create<LocationState>()(
  persist<LocationState>(
    (set, get) => ({
      location: null,
      section: "ten_min",
      stores: {},
      store: null,
      status: "idle",
      error: null,
      hydrated: false,
      openingSoon: null,

      loadOpeningSoon: async () => {
        set({ openingSoon: await fetchOpeningSoon(supabase) });
      },

      setLocation: async (location) => {
        set({ location, status: "resolving", error: null });
        await get().refreshStore();
      },

      selectSavedAddress: async (a) => {
        await get().setLocation({
          lat: a.lat,
          lng: a.lng,
          // w-account build: a family or someone-else address reads as who it is for ("Amma & Nanna", "Ravi").
          label: a.kind === "family" ? (a.for_name ?? a.recipient_name ?? "Family") : a.kind === "someone_else" ? (a.recipient_name ?? "Someone else") : a.label === "other" ? a.line1 : a.label.charAt(0).toUpperCase() + a.label.slice(1),
          line1: [a.line1, a.line2].filter(Boolean).join(", "),
          city: a.city,
          state: a.state,
          pincode: a.pincode,
          addressId: a.id,
          addressLabel: a.label,
        });
      },

      detectLocation: async () => {
        set({ status: "resolving", error: null });
        const point = await getBrowserPosition();
        if (!point) {
          set({ status: get().location ? "ready" : "idle", error: "Location permission was not granted" });
          return false;
        }
        try {
          await get().setLocation(await maps.reverseGeocode(point));
          return true;
        } catch (e) {
          set({ status: "error", error: e instanceof Error ? e.message : "Could not resolve your location" });
          return false;
        }
      },

      refreshStore: async () => {
        const loc = get().location;
        if (!loc) return;
        try {
          const [served, retailers] = await Promise.all([storesApi.findServingAll(loc.lat, loc.lng), b2bApi.retailers(loc.lat, loc.lng), get().loadOpeningSoon()]);
          // Keep the chosen B2B shop while it still delivers here, with its latest details.
          const shop = retailers.find((r) => r.id === get().stores?.b2b?.id);
          const stores = { ...served, ...(shop ? { b2b: retailerAsStore(shop) } : {}) };
          set({ stores, ...forSection(get().section, stores, true) });
        } catch (e) {
          set({ status: "error", error: e instanceof Error ? e.message : "Could not check serviceability" });
        }
      },

      clear: () => set({ location: null, stores: {}, store: null, status: "idle", error: null }),

      addressChanged: async (id, address) => {
        const loc = get().location;
        if (!loc || loc.addressId !== id) return;
        if (address) await get().selectSavedAddress(address);
        else set({ location: { ...loc, addressId: undefined, addressLabel: undefined } });
      },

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
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ location: s.location, section: s.section, stores: s.stores, store: s.store, status: s.status === "ready" || s.status === "unserviceable" ? s.status : "idle", openingSoon: s.openingSoon }) as LocationState,
    },
  ),
);

/**
 * Call from a client effect after mount: flips `hydrated` once localStorage has been read,
 * without causing a server/client markup mismatch.
 */
export const markLocationHydrated = (): (() => void) => {
  // Opening soon (0116) is read once per visit, located or not (checkout says it either way).
  void useLocation.getState().loadOpeningSoon();
  if (useLocation.persist.hasHydrated()) useLocation.setState({ hydrated: true });
  return useLocation.persist.onFinishHydration(() => useLocation.setState({ hydrated: true }));
};

/**
 * What the catalogue pages show (0098): the serving store, or before a location is set the
 * section's active default list (10-minute and 2-day; never B2B). Null: nothing to show yet (also
 * until the saved location has been read).
 */
// While "opening soon" is on (0116) the default list stays, even with a location.
export const useCatalogSource = (): string | null => useLocation((s) => (s.hydrated ? catalogSource(s.section, s.store, !!s.location && !s.openingSoon?.on) : null));

/** The same, outside React. */
export const catalogSourceNow = (): string | null => {
  const s = useLocation.getState();
  return s.hydrated ? catalogSource(s.section, s.store, !!s.location && !s.openingSoon?.on) : null;
};
