import type { AppearanceMode } from "@ration/shared";

// Light / Dark / Auto and Easy mode on the website (docs/design-system.md). Kept in this browser
// only, like the app keeps them on the phone: Account > Settings > Appearance.

export const APPEARANCE_KEY = "ration.appearance";
export const EASY_KEY = "ration.easy";

export const isAppearanceMode = (v: unknown): v is AppearanceMode => v === "light" || v === "dark" || v === "auto";

/** The location store's key (stores/location.ts): only its section is read here. */
export const LOCATION_KEY = "ration.location";

/**
 * Runs inline in <head> before the first paint (layout.tsx), so a dark page never flashes white:
 * data-theme="light" | "dark" from the saved choice (Auto: the browser's prefers-color-scheme), and
 * data-easy when Easy mode is on. Storage blocked (private windows): light, as before. leftovers build (point 22):
 * data-section="b2b" for a visitor last on Business, so a product page's saved description (household words) is not
 * shown for a moment before the B2B gate (globals.css hides it; stores/location.ts keeps the mark in step).
 */
export const APPEARANCE_SCRIPT = `(function(){var d=document.documentElement;try{var m=localStorage.getItem(${JSON.stringify(APPEARANCE_KEY)});var dark=m==="dark"||(m!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);d.setAttribute("data-theme",dark?"dark":"light");if(localStorage.getItem(${JSON.stringify(EASY_KEY)})==="1")d.setAttribute("data-easy","1");var l=JSON.parse(localStorage.getItem(${JSON.stringify(LOCATION_KEY)})||"null");if(l&&l.state&&l.state.section==="b2b")d.setAttribute("data-section","b2b")}catch(e){d.setAttribute("data-theme","light")}})();`;
