import { createProfileApi, type Profile } from "@ration/api";
import type { Session } from "@supabase/supabase-js";
import { create } from "zustand";

import { unregisterPush } from "@/lib/push";
import { supabase } from "@/lib/supabase";
import { wipePhone } from "@/lib/wipe";

const profileApi = createProfileApi(supabase);

interface AuthState {
  status: "loading" | "signed_out" | "signed_in";
  session: Session | null;
  profile: Profile | null;
  /** The profile could not be loaded (offline): not the same as "not a partner". */
  profileFailed: boolean;
  initialise: () => () => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  session: null,
  profile: null,
  profileFailed: false,
  initialise: () => {
    const load = async (session: Session | null) => {
      const profile = session ? await profileApi.get(session.user.id).catch(() => undefined) : null;
      if (session && profile === null) {
        // Session for a user this database no longer has (e.g. after a local `db reset`).
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        set({ session: null, profile: null, profileFailed: false, status: "signed_out" });
        return;
      }
      set({ session, profile: profile ?? null, profileFailed: !!session && profile === undefined, status: session ? "signed_in" : "signed_out" });
    };
    // A failed read of the stored session must not leave the splash screen up forever.
    supabase.auth
      .getSession()
      .then(({ data }) => load(data.session))
      .catch(() => set({ session: null, profile: null, profileFailed: false, status: "signed_out" }));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session?.user.id !== get().session?.user.id) void load(session);
    });
    return () => sub.subscription.unsubscribe();
  },
  refreshProfile: async () => {
    const id = get().session?.user.id;
    if (!id) return;
    const profile = await profileApi.get(id).catch(() => undefined);
    if (profile) set({ profile, profileFailed: false });
    else if (profile === null) await get().signOut();
    else set({ profileFailed: true });
  },
  signOut: async () => {
    await unregisterPush();
    // "local" clears this phone's session even when offline (a global sign-out needs the network
    // and would otherwise leave the partner logged in on the next launch).
    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    // Point 20 (3 Dec 2026): everything else leaves the phone too; only the language stays.
    await wipePhone();
    set({ session: null, profile: null, profileFailed: false, status: "signed_out" });
  },
}));

/** Riders use the app; so can admins (to act as a rider anywhere), recorded under their own account. */
export const isRider = (p: Profile | null) => p?.role === "rider" || p?.role === "admin";
