"use client";

import type { Profile } from "@ration/api";
import type { Session } from "@supabase/supabase-js";
import { cleanUpWhenServerEnds } from "@ration/shared/src/phoneSafe";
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

/** customer build (b2 apps): set while signOut() runs, so its "signed out" event is not taken for the server's. */
let signingOut = false;

/**
 * Logout leaves this browser clean (decided 23 Nov 2026): the cart and the delivery location go too;
 * the account keeps its saved addresses. Point 20 (3 Dec 2026): everything else this site saved goes
 * too; the language and theme stay. (The page's cached account data goes in Providers, which holds it.)
 */
const clearAccountFromBrowser = (): void => {
  useCart.getState().reset();
  useLocation.getState().clear();
  usePendingPhoto.getState().set(null);
  wipeBrowser();
};

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  session: null,
  profile: null,

  initialise: () => {
    supabase.auth.getSession().then(({ data }) => {
      set({ session: data.session, status: data.session ? "signed_in" : "signed_out" });
      if (data.session) void get().refreshProfile();
    });
    // The server ending the login (account closed, login revoked) cleans up below, from this file's load.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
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
    signingOut = true;
    try {
      await supabase.auth.signOut();
      // A visitor's cart moved into the account at login simply by staying here.
      clearAccountFromBrowser();
      set({ session: null, profile: null, status: "signed_out" });
    } finally {
      signingOut = false;
    }
  },
}));

// customer build (b2 apps) and rvcust (review finding 1): the server ended the login (account closed,
// login revoked): the same clean-up as Sign out. Listening from this file's load, not from initialise():
// a saved login refused while the browser starts is removed before getSession() answers (the store is
// still loading), and its one "signed out" can come before the page calls initialise() at all. Set up
// before initialise()'s listener, so it runs first and still sees the session of a later sign-out.
if (typeof window !== "undefined") {
  cleanUpWhenServerEnds(supabase.auth, {
    state: () => useAuth.getState(),
    signingOut: () => signingOut,
    cleanUp: () => {
      clearAccountFromBrowser();
      useAuth.setState({ session: null, profile: null, status: "signed_out" });
    },
  });
}
