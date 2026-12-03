import { createProfileApi, type Profile } from "@ration/api";
import type { Session } from "@supabase/supabase-js";
import { create } from "zustand";

import { unregisterPush } from "@/lib/push";
import { queryClient } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { wipePhone } from "@/lib/wipe";
import { useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { usePendingPhoto } from "@/stores/pendingPhoto";

export type { Profile };
const profileApi = createProfileApi(supabase);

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
    supabase.auth
      .getSession()
      .then(({ data }) => {
        set({ session: data.session, status: data.session ? "signed_in" : "signed_out" });
        if (data.session) void get().refreshProfile();
      })
      // Never leave the splash screen up: without a readable session, start logged out.
      .catch(() => set({ session: null, status: "signed_out" }));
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
    await unregisterPush();
    // "local" clears this phone's session even when offline (a global sign-out needs the network
    // and would otherwise leave the person logged in on the next launch).
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    // Logout leaves the phone clean (decided 23 Nov 2026): the cart and the delivery location go
    // too (the account keeps its saved addresses for next time), and nothing of the account stays
    // in memory. A visitor's cart moved into the account at login simply by staying on the phone.
    useCart.getState().reset();
    useLocation.getState().clear();
    usePendingPhoto.getState().set(null);
    queryClient.clear();
    // Point 20 (3 Dec 2026): everything else leaves the phone too (searches, the assistant's
    // settings, the pin in the safe, the saved photos); only the language and the theme stay.
    await wipePhone();
    set({ session: null, profile: null, status: "signed_out" });
  },
}));
