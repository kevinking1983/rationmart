import Ionicons from "@expo/vector-icons/Ionicons";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Alert, Linking, Pressable, StyleSheet, View } from "react-native";

import { colors, radius, spacing } from "@/constants/theme";
import { supportApi } from "@/lib/api/support";
import { queryKeys } from "@/lib/query";

export const MAX_PHOTOS = 5;

export interface PickedPhoto {
  uri: string;
  mimeType: string;
}

/** Photos for a help request or reply, from the camera or the gallery (same approach as the photo order). */
export function usePhotoPicker(max = MAX_PHOTOS) {
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);

  const pick = async (from: "camera" | "library") => {
    const room = max - photos.length;
    if (room < 1) return;
    const permission = from === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(from === "camera" ? "Allow camera access" : "Allow photo access", "RATION needs it to add photos to your help request.", [
        { text: "Not now", style: "cancel" },
        { text: "Open settings", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7 };
    const result = from === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true, selectionLimit: room });
    if (result.canceled) return;
    const picked = result.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType ?? "image/jpeg" }));
    setPhotos((current) => [...current, ...picked].slice(0, max));
  };

  return {
    photos,
    full: photos.length >= max,
    pick,
    remove: (index: number) => setPhotos((current) => current.filter((_, i) => i !== index)),
    clear: () => setPhotos([]),
  };
}

/** Storage takes the raw bytes; read each picked file back from its local URI. */
export const readPhotos = (photos: PickedPhoto[]) =>
  Promise.all(photos.map(async (p) => ({ body: await fetch(p.uri).then((r) => r.arrayBuffer()), contentType: p.mimeType })));

/** Picked (not yet sent) photos with a remove button on each. */
export function PickedThumbs({ photos, onRemove, size = 72 }: { photos: PickedPhoto[]; onRemove: (index: number) => void; size?: number }) {
  if (!photos.length) return null;
  return (
    <View style={styles.thumbs}>
      {photos.map((p, i) => (
        <View key={p.uri}>
          <Image source={{ uri: p.uri }} style={[styles.thumb, { width: size, height: size }]} contentFit="cover" />
          <Pressable onPress={() => onRemove(i)} hitSlop={8} style={styles.remove} accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`}>
            <Ionicons name="close" size={14} color={colors.textOnPrimary} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

/** A photo on the conversation (private bucket): signed URL, opens full size on tap. */
export function TicketPhoto({ path, size = 72 }: { path: string; size?: number }) {
  const url = useQuery({ queryKey: queryKeys.supportPhoto(path), queryFn: () => supportApi.photoUrl(path), staleTime: 30 * 60_000 }).data;
  return (
    <Pressable onPress={() => url && void WebBrowser.openBrowserAsync(url)} disabled={!url} accessibilityRole="imagebutton" accessibilityLabel="Attached photo">
      <Image source={url ? { uri: url } : undefined} style={[styles.thumb, { width: size, height: size }]} contentFit="cover" transition={150} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  thumbs: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  thumb: { borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  // Inside the thumbnail: Android ignores taps outside a parent's bounds.
  remove: { position: "absolute", top: 4, right: 4, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.danger, alignItems: "center", justifyContent: "center" },
});
