import AsyncStorage from "@react-native-async-storage/async-storage";
import { lockedSafe, type AsyncKeyValue } from "@ration/shared/src/phoneSafe";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

// The phone's locked safe (point 20, 3 Dec 2026): only the login key and the exact delivery pin live
// here (Android Keystore, the iOS keychain). Readable after the phone's first unlock, so the session
// can refresh in the background, and never copied to another device (THIS_DEVICE_ONLY).
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

const secureStore: AsyncKeyValue = {
  getItem: (k) => SecureStore.getItemAsync(k, OPTIONS),
  setItem: (k, v) => SecureStore.setItemAsync(k, v, OPTIONS),
  removeItem: (k) => SecureStore.deleteItemAsync(k, OPTIONS),
};

/**
 * Values that were in plain storage before (the login key, the pin) are moved in on their first read
 * and deleted from plain storage, so nobody is logged out by the update. The app's web preview has no
 * safe: it keeps them in the browser's storage, as the website does.
 */
export const safe: AsyncKeyValue = Platform.OS === "web" ? AsyncStorage : lockedSafe(secureStore, { plain: AsyncStorage });
