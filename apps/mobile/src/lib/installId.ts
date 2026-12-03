import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "ration.install-id";
let cached: string | null = null;

const fresh = (): string => `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;

/**
 * This install's own id (waitlist build): a random id made once and kept on the phone, for the
 * waitlist's daily limit ("at most 4 numbers a day from one phone"). The waitlist-join function hashes
 * it before the database sees it. Reinstalling the app makes a new one, which is why the limit per
 * internet address is there too. Nothing else reads it.
 */
export const installId = async (): Promise<string> => {
  if (cached) return cached;
  try {
    const saved = await AsyncStorage.getItem(KEY);
    if (saved && saved.length >= 8) return (cached = saved);
    const id = fresh();
    await AsyncStorage.setItem(KEY, id);
    return (cached = id);
  } catch {
    return (cached = fresh());
  }
};
