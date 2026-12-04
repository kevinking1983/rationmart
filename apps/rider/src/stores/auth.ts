import { createProfileApi, type Profile } from "@ration/api";
import { signOutOnPhone, startLogin } from "@ration/shared/src/phoneSafe";
import type { Session } from "@supabase/supabase-js";
import { create } from "zustand";

import { stopPublishing } from "@/lib/location";
import { unregisterPush } from "@/lib/push";
import { safe } from "@/lib/safe";
import { LOGIN_KEY, supabase } from "@/lib/supabase";
import { wipePhone } from "@/lib/wipe";
import { useRider } from "@/stores/rider";

const profileApi = createProfileApi(supabase);

/**
 * Is the client's login live (its key good, refreshed if it had to be)? A profile read without one goes
 * out as nobody and finds no profile: that must not count as "this account is gone".
 */
const loginIsLive = async (): Promise<boolean> => !!(await supabase.auth.getSession().catch(() => null))?.data.session;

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
      if (session && profile === null && (await loginIsLive())) {
        // Session for a user this database no longer has (e.g. after a local `db reset`, or the account
        // deleted): every way out goes through signOut, which stops sharing the location (M11).
        await get().signOut();
        return;
      }
      // The login ended some other way (the server ended it): location sharing stops too (M11). Only
      // on the phone: without a login the server cannot be told, and signOut has told it already.
      if (!session && get().status === "signed_in") {
        await stopPublishing().catch(() => undefined);
        useRider.setState({ online: false, position: null });
      }
      set({ session, profile: profile ?? null, profileFailed: !!session && !profile, status: session ? "signed_in" : "signed_out" });
    };
    // riders build (R58): a login key past its hour is used at once and refreshed in the background, so
    // a weak network no longer holds the splash for ~30 s and then shows the partner logged out. Until
    // the refresh is done the profile cannot be read: "Could not load your account" with Try again.
    startLogin({ readStored: () => safe.getItem(LOGIN_KEY), getSession: async () => (await supabase.auth.getSession()).data.session })
      .then(({ session, kept }) => (kept ? set({ session, profile: null, profileFailed: true, status: "signed_in" }) : load(session)))
      // A failed read of the stored session must not leave the splash screen up forever.
      .catch(() => set({ session: null, profile: null, profileFailed: false, status: "signed_out" }));
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // The start is handled above (its "no login" after a failed refresh would log a kept partner out).
      if (event === "INITIAL_SESSION") return;
      // A new person, logged out, or the refresh of a kept login done (the profile can be read now).
      if (session?.user.id !== get().session?.user.id || (session && get().profileFailed)) void load(session);
    });
    return () => sub.subscription.unsubscribe();
  },
  refreshProfile: async () => {
    const id = get().session?.user.id;
    if (!id) return;
    const profile = await profileApi.get(id).catch(() => undefined);
    if (profile) set({ profile, profileFailed: false });
    else if (profile === null && (await loginIsLive())) await get().signOut();
    else set({ profileFailed: true });
  },
  signOut: async () => {
    // M11: every way out (Log out on the Account tab or on "Not a partner", the account gone) stops
    // sharing the location first and tells the server the partner is offline (best effort).
    await useRider.getState().goOfflineForLogout();
    await unregisterPush();
    // M12: the login key leaves the safe first, even offline with an expired key (supabase-js alone kept
    // it then); the server ends the login too when the key is still good.
    await signOutOnPhone({
      safe,
      key: LOGIN_KEY,
      signOut: () => supabase.auth.signOut({ scope: "local" }),
      revoke: (token) => supabase.auth.admin.signOut(token, "local"),
    });
    // Point 20 (3 Dec 2026): everything else leaves the phone too; only the language stays.
    await wipePhone();
    set({ session: null, profile: null, profileFailed: false, status: "signed_out" });
  },
}));

/** Riders use the app; so can admins (to act as a rider anywhere), recorded under their own account. */
export const isRider = (p: Profile | null) => p?.role === "rider" || p?.role === "admin";
