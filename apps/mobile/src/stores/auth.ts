import { createProfileApi, type Profile } from "@ration/api";
import type { Session } from "@supabase/supabase-js";
import { create } from "zustand";

import { unregisterPush } from "@/lib/push";
import { supabase } from "@/lib/supabase";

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
    set({ session: null, profile: null, status: "signed_out" });
  },
}));
