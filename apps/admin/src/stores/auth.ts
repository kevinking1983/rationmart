"use client";

import type { Profile } from "@ration/api";
import type { Session } from "@supabase/supabase-js";
import { create } from "zustand";

import { profileApi } from "@/lib/api";
import { supabase } from "@/lib/supabase";

/** Admins can work as any role (across every location): the console then looks as it does for that role. */
export type ViewAs = "admin" | "staff" | "support" | "partner";
export const VIEW_AS_LABEL: Record<ViewAs, string> = { admin: "Admin", staff: "Store staff (all locations)", support: "Support agent", partner: "B2B shop (owner)" };
const VIEW_AS_KEY = "ration-admin-view-as";
const AUTO_TICKETS_KEY = "ration-admin-auto-tickets";
const SUPPORT_OFFLINE_KEY = "ration-admin-support-offline";
const savedViewAs = (): ViewAs => {
  try {
    const v = localStorage.getItem(VIEW_AS_KEY);
    return v === "staff" || v === "support" || v === "partner" ? v : "admin";
  } catch {
    return "admin";
  }
};

interface AuthState {
  status: "loading" | "signed_out" | "signed_in";
  session: Session | null;
  profile: Profile | null;
  /** Staff: the location filter (null = all). Partners: the shop they are working on. */
  storeId: string | null;
  setStoreId: (id: string | null) => void;
  /** Admins only: which role's console they are working in. */
  viewAs: ViewAs;
  setViewAs: (v: ViewAs) => void;
  /** Admins only: take support tickets automatically in any view (on in the support view unless supportOffline). */
  autoTickets: boolean;
  setAutoTickets: (on: boolean) => void;
  /** Admins only: work in the support view while showing as offline (no tickets handed out to them). */
  supportOffline: boolean;
  setSupportOffline: (on: boolean) => void;
  initialise: () => () => void;
  signOut: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  session: null,
  profile: null,
  storeId: null,
  setStoreId: (storeId) => set({ storeId }),
  viewAs: typeof window === "undefined" ? "admin" : savedViewAs(),
  setViewAs: (viewAs) => {
    try {
      localStorage.setItem(VIEW_AS_KEY, viewAs);
    } catch {
      // the choice then lasts until the page is reloaded
    }
    set({ viewAs, storeId: null });
  },
  autoTickets: typeof window !== "undefined" && (() => {
    try {
      return localStorage.getItem(AUTO_TICKETS_KEY) === "on";
    } catch {
      return false;
    }
  })(),
  setAutoTickets: (autoTickets) => {
    try {
      localStorage.setItem(AUTO_TICKETS_KEY, autoTickets ? "on" : "off");
    } catch {
      // lasts until the page is reloaded
    }
    set({ autoTickets });
  },
  supportOffline: typeof window !== "undefined" && (() => {
    try {
      return localStorage.getItem(SUPPORT_OFFLINE_KEY) === "on";
    } catch {
      return false;
    }
  })(),
  setSupportOffline: (supportOffline) => {
    try {
      localStorage.setItem(SUPPORT_OFFLINE_KEY, supportOffline ? "on" : "off");
    } catch {
      // lasts until the page is reloaded
    }
    set({ supportOffline });
  },
  initialise: () => {
    const load = async (session: Session | null) => {
      const profile = session ? await profileApi.get(session.user.id).catch(() => undefined) : null;
      if (session && profile === null) {
        // Session for a user this database no longer has (e.g. after a local `db reset`).
        await supabase.auth.signOut();
        set({ session: null, profile: null, status: "signed_out" });
        return;
      }
      set({ session, profile: profile ?? null, status: session ? "signed_in" : "signed_out" });
    };
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session?.user.id !== get().session?.user.id) void load(session);
    });
    return () => sub.subscription.unsubscribe();
  },
  signOut: async () => {
    await supabase.auth.signOut();
    set({ session: null, profile: null, storeId: null, status: "signed_out" });
  },
}));

export const isStaff = (p: Profile | null) => !!p && (p.role === "store_staff" || p.role === "admin");
/** Can work the Support desk (as the database's is_support): support agents and admins. */
export const isSupport = (p: Profile | null) => !!p && (p.role === "support" || p.role === "admin");
export const isAdmin = (p: Profile | null) => p?.role === "admin";
/** Retailer owner or staff: sees only the Partner area. (Profile["role"] does not list 'partner' yet.) */
export const isPartner = (p: Profile | null) => p?.role === "partner";

/** Where each business role lands after login: the console, the Partner area or the Support desk. */
export const homeFor = (p: Profile | null) => (isPartner(p) ? "/partner/dashboard" : isStaff(p) ? "/" : isSupport(p) ? "/support" : "/");
