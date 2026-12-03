import type { MetadataRoute } from "next";

import { getOpeningSoon } from "@/lib/openingSoon";

/** The installable website: "Add to home screen" opens it full screen like an app. */
// Honest while Opening soon (waitlist build): no "in minutes" before the first store opens.
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const soon = await getOpeningSoon();
  return {
    name: soon.on ? `RationMart · Opening soon in ${soon.city}` : "RationMart · Groceries in minutes",
    short_name: "RationMart",
    description: soon.on ? `Fresh groceries and daily essentials from neighbourhood stores. Opening soon in ${soon.city}.` : "Fresh groceries and daily essentials delivered to your door in minutes.",
    id: "/",
    start_url: "/?source=home-screen",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#FFFCF6",
    theme_color: "#123C2D",
    categories: ["shopping", "food"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
