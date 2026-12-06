import * as ImagePicker from "expo-image-picker";

import { askPermission } from "@/lib/permissions";
import { deletePickerCopies } from "@/lib/pickerCopies";

export type PickedPhoto = { uri: string; media_type: "image/jpeg" | "image/png" | "image/webp"; data: string };

/** Why each feature asks for the camera or the photos (the line on the permission screen). */
export const PHOTO_WHY = {
  list: "Take or pick a photo of your shopping list and RationMart reads it and fills your cart.",
  product: "Take or pick a photo of a product and RationMart finds it in the shop.",
  photoOrder: "Send the store a photo of your shopping list and they pack it for you.",
  support: "Add photos to your help request so we can see what went wrong.",
} as const;

/**
 * Camera or photo access, asked kindly (lib/permissions.ts): the why screen first, Android's popup
 * after Allow, "Open settings" when Android has blocked it. True when allowed.
 */
export const allowPhotos = async (from: "camera" | "library", why: string): Promise<boolean> =>
  (await askPermission(from === "camera" ? "camera" : "photos", { why })) === "granted";

/**
 * A photo from the camera or the gallery, as base64 for the AI service (read there, not kept).
 * Null when the customer cancelled or did not allow access; throws when it is too large.
 */
export const pickPhoto = async (from: "camera" | "library", why: string): Promise<PickedPhoto | null> => {
  if (!(await allowPhotos(from, why))) return null;
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, base64: true };
  const res = from === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (res.canceled || !res.assets[0]?.base64) return null;
  const a = res.assets[0];
  // leftovers build (point 24): the photo is read (base64), so the picker's copy on the phone goes now.
  deletePickerCopies(res.assets.map((x) => x.uri));
  if ((a.base64?.length ?? 0) > 6_000_000) throw new Error("The photo is too large. Take it again a little further away.");
  const type = a.mimeType === "image/png" || a.mimeType === "image/webp" ? a.mimeType : "image/jpeg";
  return { uri: a.uri, media_type: type, data: a.base64! };
};
