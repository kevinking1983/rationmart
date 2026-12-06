import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";

import { useLinkLabel } from "@/lib/api/sources";

/**
 * sources build (0190, review point 151): a poster's, leaflet's or message's link opened in the app. It keeps the
 * label (memory only) for the account and opens Home.
 */
export default function FromLinkScreen() {
  const { label } = useLocalSearchParams<{ label: string }>();
  useEffect(() => {
    useLinkLabel.getState().keep(label);
    router.replace("/");
  }, [label]);
  return null;
}
