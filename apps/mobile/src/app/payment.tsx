import { router } from "expo-router";
import { useEffect } from "react";

/**
 * Deep-link landing for ration://payment. The mock checkout (open-source test stack) redirects
 * here; the browser session that opened it reads the URL and closes. On Android the app can also
 * receive the link: step back to where the customer was (checkout) instead of jumping to home.
 */
export default function PaymentReturnScreen() {
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  }, []);
  return null;
}
