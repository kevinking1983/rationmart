import * as ImagePicker from "expo-image-picker";
import { Alert, Linking } from "react-native";

export type PickedPhoto = { uri: string; media_type: "image/jpeg" | "image/png" | "image/webp"; data: string };

/**
 * A photo from the camera or the gallery, as base64 for the AI service (read there, not kept).
 * Null when the customer cancelled or did not allow access; throws when it is too large.
 */
export const pickPhoto = async (from: "camera" | "library", why: string): Promise<PickedPhoto | null> => {
  const permission = from === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    Alert.alert(from === "camera" ? "Allow camera access" : "Allow photo access", why, [
      { text: "Not now", style: "cancel" },
      { text: "Open settings", onPress: () => void Linking.openSettings() },
    ]);
    return null;
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, base64: true };
  const res = from === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (res.canceled || !res.assets[0]?.base64) return null;
  const a = res.assets[0];
  if ((a.base64?.length ?? 0) > 6_000_000) throw new Error("The photo is too large. Take it again a little further away.");
  const type = a.mimeType === "image/png" || a.mimeType === "image/webp" ? a.mimeType : "image/jpeg";
  return { uri: a.uri, media_type: type, data: a.base64! };
};
