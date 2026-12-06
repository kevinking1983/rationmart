import AsyncStorage from "@react-native-async-storage/async-storage";
import { KEEP_AT_LOGOUT, PIN_KEY, keysToWipe } from "@ration/shared/src/phoneSafe";
import { Image } from "expo-image";
import { Platform } from "react-native";

import { clearPickerCopies } from "@/lib/pickerCopies";
import { safe } from "@/lib/safe";
import { useRecentSearches } from "@/stores/recentSearches";
import { useVoice } from "@/stores/voice";

/** Public photos (products, categories, banners, brands) saved on the phone: at most 250 MB (point 24). */
export const PHOTO_CACHE_BYTES = 250 * 1024 * 1024;

/**
 * Sets the photo cache's limit once at launch. iOS takes it here; on Android expo-image's cache
 * (Glide's, in the app's private cache folder) is fixed at Glide's default, which is the same 250 MB,
 * and the phone may empty it when space runs short.
 */
export const capPhotoCache = (): void => {
  if (Platform.OS !== "ios") return;
  try {
    Image.configureCache({ maxDiskSize: PHOTO_CACHE_BYTES });
  } catch {
    // An older app build without it: the phone's own limit applies until the next store build.
  }
};

/**
 * Logout leaves the phone clean (point 20, 3 Dec 2026): everything but the language and the theme
 * goes, the saved photos too. The caller has already signed out (which empties the login key from
 * the safe) and reset the cart and the location.
 */
export const wipePhone = async (): Promise<void> => {
  useRecentSearches.getState().clear();
  useVoice.setState(useVoice.getInitialState());
  await safe.removeItem(PIN_KEY).catch(() => undefined);
  try {
    await AsyncStorage.multiRemove(keysToWipe(await AsyncStorage.getAllKeys(), KEEP_AT_LOGOUT.mobile));
  } catch {
    // Storage busy: the stores above are already empty, and so is what they save.
  }
  Image.clearMemoryCache().catch(() => undefined);
  await Image.clearDiskCache().catch(() => undefined);
  // leftovers build (point 24): the photo picker's copies (lists, support photos) go too.
  clearPickerCopies();
};
