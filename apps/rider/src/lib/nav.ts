import { router, type Href } from "expo-router";

/** Back to the previous screen, or to `fallback` when there is none (e.g. opened from a notification). */
export const goBack = (fallback: Href = "/(tabs)") => (router.canGoBack() ? router.back() : router.replace(fallback));
