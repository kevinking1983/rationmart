"use client";

import type { Profile } from "@ration/api";
import type { Session } from "@supabase/supabase-js";
import { create } from "zustand";

import { profileApi } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { wipeBrowser } from "@/lib/wipe";
import { useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { usePendingPhoto } from "@/stores/pendingPhoto";

interface AuthState {
  status: "loading" | "signed_out" | "signed_in";
  session: Session | null;
  profile: Profile | null;
  initialise: () => () => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  session: null,
  profile: null,

  initialise: () => {
    supabase.auth.getSession().then(({ data }) => {
      set({ session: data.session, status: data.session ? "signed_in" : "signed_out" });
      if (data.session) void get().refreshProfile();
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      set({ session, status: session ? "signed_in" : "signed_out", profile: session ? get().profile : null });
      if (session) void get().refreshProfile();
    });
    return () => sub.subscription.unsubscribe();
  },

  refreshProfile: async () => {
    const userId = get().session?.user.id;
    if (!userId) return;
    // `undefined` = request failed (keep the current profile); `null` = no row exists for
    // this user, which means the session belongs to a user this database no longer has
    // (for example after a local `db reset`). Keeping such a session breaks every insert
    // that references profiles, so drop it.
    const profile = await profileApi.get(userId).catch(() => undefined);
    if (profile) set({ profile });
    else if (profile === null) await get().signOut();
  },

  signOut: async () => {
    await supabase.auth.signOut();
    // Logout leaves this browser clean (decided 23 Nov 2026): the cart and the delivery location go
    // too; the account keeps its saved addresses. A visitor's cart moved into the account at login
    // simply by staying here.
    useCart.getState().reset();
    useLocation.getState().clear();
    usePendingPhoto.getState().set(null);
    // Point 20 (3 Dec 2026): everything else this site saved goes too; the language and theme stay.
    wipeBrowser();
    set({ session: null, profile: null, status: "signed_out" });
  },
}));
