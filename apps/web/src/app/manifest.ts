import type { MetadataRoute } from "next";

/** The installable website: "Add to home screen" opens it full screen like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RationMart · Groceries in minutes",
    short_name: "RationMart",
    description: "Fresh groceries and daily essentials delivered to your door in minutes.",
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
