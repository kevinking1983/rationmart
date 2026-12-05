import { createProfileApi, type Profile } from "@ration/api";
import { cleanUpWhenServerEnds, signOutOnPhone, startLogin } from "@ration/shared/src/phoneSafe";
import type { Session } from "@supabase/supabase-js";
import { create } from "zustand";

import { unregisterPush } from "@/lib/push";
import { queryClient } from "@/lib/query";
import { safe } from "@/lib/safe";
import { LOGIN_KEY, supabase } from "@/lib/supabase";
import { wipePhone } from "@/lib/wipe";
import { useCart } from "@/stores/cart";
import { useLocation } from "@/stores/location";
import { usePendingPhoto } from "@/stores/pendingPhoto";

export type { Profile };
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
  initialise: () => () => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

/** customer build (b2 apps): set while the app's own signOut() runs, so its "signed out" event is not taken for the server's. */
let signingOut = false;

/**
 * Logout leaves the phone clean (decided 23 Nov 2026): the cart and the delivery location go too (the
 * account keeps its saved addresses for next time), and nothing of the account stays in memory. Point
 * 20 (3 Dec 2026): everything else leaves the phone too (searches, the assistant's settings, the pin in
 * the safe, the saved photos); only the language and the theme stay. Also when the server ends the login.
 */
const clearAccountFromPhone = async (): Promise<void> => {
  useCart.getState().reset();
  useLocation.getState().clear();
  usePendingPhoto.getState().set(null);
  queryClient.clear();
  await wipePhone();
};

export const useAuth = create<AuthState>((set, get) => ({
  status: "loading",
  session: null,
  profile: null,

  initialise: () => {
    // riders build (R58): a login key past its hour is used at once and refreshed in the background, so
    // a weak network no longer holds the splash for ~30 s and then shows the person logged out. The
    // profile is read once the refresh is done (the token-refreshed event below).
    startLogin({ readStored: () => safe.getItem(LOGIN_KEY), getSession: async () => (await supabase.auth.getSession()).data.session })
      .then(({ session, kept }) => {
        set({ session: session as Session | null, status: session ? "signed_in" : "signed_out" });
        if (session && !kept) void get().refreshProfile();
      })
      // Never leave the splash screen up: without a readable session, start logged out.
      .catch(() => set({ session: null, status: "signed_out" }));
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // The start is handled above (its "no login" after a failed refresh would log a kept person out).
      if (event === "INITIAL_SESSION") return;
      // The server ending the login (account closed, login revoked) cleans up below, from this file's load.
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
    else if (profile === null && (await loginIsLive())) await get().signOut();
  },

  signOut: async () => {
    signingOut = true;
    try {
      await unregisterPush();
      // M12 (riders build): the login key leaves the safe first, even offline with an expired key
      // (supabase-js alone kept it then, and the next launch logged the person in again); the server
      // ends the login too when the key is still good.
      await signOutOnPhone({
        safe,
        key: LOGIN_KEY,
        signOut: () => supabase.auth.signOut({ scope: "local" }),
        revoke: (token) => supabase.auth.admin.signOut(token, "local"),
      });
      // A visitor's cart moved into the account at login simply by staying on the phone.
      await clearAccountFromPhone();
      set({ session: null, profile: null, status: "signed_out" });
    } finally {
      signingOut = false;
    }
  },
}));

// customer build (b2 apps) and rvcust (review finding 1): the server ended the login (account closed,
// login revoked): the same clean-up as Log out, so the next person on this phone finds nothing of this
// account. Listening from this file's load, not from initialise(): a saved login refused while the app
// starts (when the key read at start was not kept, or could not be read) is removed before getSession()
// answers, and its one "signed out" can come before the app calls initialise() at all; a kept login
// (R58) would then have stayed "signed in" with a dead key. Set up before initialise()'s listener, so it
// runs first and still sees the session.
cleanUpWhenServerEnds(supabase.auth, {
  state: () => useAuth.getState(),
  signingOut: () => signingOut,
  cleanUp: () => {
    void clearAccountFromPhone().catch(() => undefined);
    useAuth.setState({ session: null, profile: null, status: "signed_out" });
  },
});
