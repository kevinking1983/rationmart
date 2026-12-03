import AsyncStorage from "@react-native-async-storage/async-storage";
import { KEEP_AT_LOGOUT, keysToWipe } from "@ration/shared/src/phoneSafe";
import { Image } from "expo-image";

import { queryClient } from "@/lib/query";

/**
 * Logout leaves the phone clean (point 20, 3 Dec 2026): everything but the assistant's language goes
 * (the delivery app has no theme to keep), with the orders and customers held in memory and any
 * saved photos. The caller has already signed out, which empties the login key from the safe.
 */
export const wipePhone = async (): Promise<void> => {
  queryClient.clear();
  try {
    await AsyncStorage.multiRemove(keysToWipe(await AsyncStorage.getAllKeys(), KEEP_AT_LOGOUT.rider));
  } catch {
    // Storage busy: nothing personal is kept there in any case.
  }
  Image.clearMemoryCache().catch(() => undefined);
  await Image.clearDiskCache().catch(() => undefined);
};
