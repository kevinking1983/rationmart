import { Directory, File, Paths } from "expo-file-system";

/**
 * leftovers build (point 24): the photo picker writes a copy of each photo it takes or picks (lists, support
 * photos, the assistant's photos) into the app's own cache folder. These delete those copies: one photo's
 * once it is sent or removed, and the whole picker folder at logout. Delete only: nothing here writes to the
 * phone (scripts/phone-safe.test.mjs lets this one file use expo-file-system, and checks it only deletes).
 * expo-file-system is inside every app build already (a part of Expo), so no new store build is needed.
 */

/** Only a copy in the app's own cache is ever deleted (never a photo in the gallery). */
const inCache = (uri: string): boolean => {
  try {
    return uri.startsWith(Paths.cache.uri);
  } catch {
    return false;
  }
};

/** Deletes the picker's copies of these photos (sent, removed, or left behind with the screen). */
export const deletePickerCopies = (uris: readonly (string | null | undefined)[]): void => {
  for (const uri of uris) {
    if (!uri || !inCache(uri)) continue;
    try {
      const copy = new File(uri);
      if (copy.exists) copy.delete();
    } catch {
      // Gone already, or the folder is busy: the phone empties its cache in time.
    }
  }
};

/** At logout: the picker's whole folder in the cache (every copy left from this login). */
export const clearPickerCopies = (): void => {
  try {
    const folder = new Directory(Paths.cache, "ImagePicker");
    if (folder.exists) folder.delete();
  } catch {
    // Nothing there, or an app build without the module: the phone empties its cache in time.
  }
};
