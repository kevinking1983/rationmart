"use client";

import type { Profile } from "@ration/api";
import type { Session } from "@supabase/supabase-js";
import { create } from "zustand";

import { profileApi } from "@/lib/api";
import { supabase } from "@/lib/supabase";

interface AuthState {
  status: "loading" | "signed_out" | "signed_in";
  session: Session | null;
  profile: Profile | null;
  /** Staff: the location filter (null = all). Partners: the shop they are working on. */
  storeId: string | null;
  setStoreId: (id: string | null) => void;
  initialise: () => () => void;
  signOut: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  session: null,
  profile: null,
  storeId: null,
  setStoreId: (storeId) => set({ storeId }),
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
export const homeFor = (p: Profile | null) => (isPartner(p) ? "/partner" : isStaff(p) ? "/" : isSupport(p) ? "/support" : "/");
