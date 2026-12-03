import { router, type Href } from "expo-router";

import { openWithLogin } from "@/lib/login";

/** Where the packages' links need an account first (the screen asks to log in, then goes on). */
const NEEDS_LOGIN: Record<string, string> = {
  "/monthly": "Log in to see your monthly list.",
  "/buy-again": "Log in to see your regulars.",
  "/account/morning-book": "Log in to book morning deliveries.",
  "/account/morning-calendar": "Log in to see your morning deliveries.",
  "/family": "Log in to share a cart with your family.",
  "/list": "Log in to fill your cart from a list.",
  "/photo-order": "Log in to send a photo of your list.",
  "/assistant": "Log in to talk to RationMart.",
};

/**
 * Opens a link from a Home package: the same paths on the app and the website ("/category/<slug>",
 * "/row/<kind>", "/festival?id=", "/search?q=", "/monthly", "/monthly-list", "/product/<slug>").
 */
export function openHomeLink(link: string | null | undefined) {
  if (!link) return;
  const path = link.split("?")[0]!;
  if (path === "/for-you") return router.navigate("/(tabs)/for-you");
  if (path === "/categories") return router.navigate("/(tabs)/categories");
  const reason = NEEDS_LOGIN[path];
  if (reason) return openWithLogin(link as Href, reason);
  router.push(link as Href);
}
