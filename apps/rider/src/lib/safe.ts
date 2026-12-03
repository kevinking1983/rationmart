import AsyncStorage from "@react-native-async-storage/async-storage";
import { lockedSafe, type AsyncKeyValue } from "@ration/shared/src/phoneSafe";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

// The phone's locked safe (point 20, 3 Dec 2026): in the delivery app only the login key lives here
// (Android Keystore, the iOS keychain). Readable after the phone's first unlock, so live tracking can
// send while the phone is locked, and never copied to another device (THIS_DEVICE_ONLY).
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

const secureStore: AsyncKeyValue = {
  getItem: (k) => SecureStore.getItemAsync(k, OPTIONS),
  setItem: (k, v) => SecureStore.setItemAsync(k, v, OPTIONS),
  removeItem: (k) => SecureStore.deleteItemAsync(k, OPTIONS),
};

/**
 * The login key that was in plain storage before is moved in on its first read and deleted from plain
 * storage, so no partner is logged out by the update. The app's web preview has no safe: it keeps the
 * key in the browser's storage.
 */
export const safe: AsyncKeyValue = Platform.OS === "web" ? AsyncStorage : lockedSafe(secureStore, { plain: AsyncStorage });
