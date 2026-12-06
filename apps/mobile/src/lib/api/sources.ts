import { arrivalDone, cleanSourceLabel, createSourcesApi, sourceAppOf } from "@ration/api";
import * as Updates from "expo-updates";
import { useEffect } from "react";
import { Platform } from "react-native";
import { create } from "zustand";

import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

// sources build (0190, review point 151): where each customer came from. A poster's, leaflet's or message's link
// (https://<website>/from/<label>, or ration://from/<label>) opens the app's /from screen, which keeps the label in
// memory only (nothing is saved on the phone). Once the person is logged in, the label and which app this is (the
// Play Store build, another Android build, an iPhone) go to the account (note_my_arrival), where they wait for the
// first order. Only the label: no trackers, nothing sent to other companies.
export const sourcesApi = createSourcesApi(supabase);

/** The label a link brought in this run of the app (memory only), until the account holds it. */
export const useLinkLabel = create<{ label: string | null; keep: (raw: string | null | undefined) => void; forget: () => void }>((set, get) => ({
  label: null,
  keep: (raw) => {
    const label = cleanSourceLabel(raw);
    if (label && !get().label) set({ label });
  },
  forget: () => set({ label: null }),
}));

/** This app as the server names it: the Play Store build's update channel is "play" (eas.json). */
const thisApp = () => sourceAppOf(Platform.OS, Updates.channel);

/** Logged in: hands the label (if any) and this app to the account, once per login and run, and again for a new label. */
export function useArrivalNote(): void {
  const userId = useAuth((s) => (s.status === "signed_in" ? (s.session?.user.id ?? null) : null));
  const label = useLinkLabel((s) => s.label);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    sourcesApi
      .noteArrival(label, thisApp())
      .then((n) => {
        if (live && label && arrivalDone(n)) useLinkLabel.getState().forget();
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [userId, label]);
}
