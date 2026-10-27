import { router, useNavigation, type Href } from "expo-router";
import { useCallback } from "react";

/**
 * Back that always does something: a screen opened first (a notification, a link, after a
 * restart) has no history, so go to `fallback` instead of doing nothing.
 */
export const goBack = (fallback: Href = "/(tabs)") => (router.canGoBack() ? router.back() : router.replace(fallback));

/**
 * Closes the whole location flow (set location, confirm, address form) and returns to the screen
 * that opened it (home, cart, a photo order…), however many location screens are open.
 */
export function useCloseLocation() {
  const navigation = useNavigation();
  return useCallback(() => {
    // This screen's navigator is the location stack; its parent holds the screen that opened it.
    const parent = navigation.getParent();
    if (parent?.canGoBack()) parent.goBack();
    else router.replace("/(tabs)");
  }, [navigation]);
}
