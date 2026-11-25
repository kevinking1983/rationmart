import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BusinessProfileCard } from "@/components/checkout/BusinessProfileCard";
import { OptionCard } from "@/components/checkout/OptionCard";
import { InviteOnlyNotice, SectionClosed } from "@/components/sections/Sections";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { b2bApi, gstinValid, useBusinessProfile } from "@/lib/api/b2b";
import { codBlockedText, useMyDues } from "@/lib/api/door";
import { coerceOrderError } from "@/lib/api/orders";
import { sectionsApi, useSectionStatus } from "@/lib/api/sections";
import { queryKeys } from "@/lib/query";
import { usePaymentOptions } from "@/lib/payments";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { usePendingPhoto } from "@/stores/pendingPhoto";
import { formatSlot, slotLabel } from "@ration/api";
import { goBack } from "@/lib/nav";

const MAX_PHOTOS = 5;

interface PickedPhoto {
  uri: string;
  mimeType: string;
}

/**
 * Order with a photo of a handwritten list (any section). The store builds the bill from it; the
 * bill then appears as an order to accept, like a B2B shop's proposed changes.
 */
export default function PhotoOrderScreen() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const { location, section, store } = useLocation();
  const sectionStatus = useSectionStatus(section);
  const b2b = section === "b2b";
  const business = useBusinessProfile(b2b);

  // A list photo handed over from Shopping list to cart (the AI could not read it well).
  const [photos, setPhotos] = useState<PickedPhoto[]>(() => {
    const pending = usePendingPhoto.getState().photo;
    return pending ? [pending] : [];
  });
  useEffect(() => () => usePendingPhoto.getState().set(null), []);
  const [note, setNote] = useState("");
  const [chosen, setPay] = useState<"cod" | "upi">("cod");
  const onlineOk = usePaymentOptions().online;
  // Open dues turn cash on delivery off (0073).
  const dues = useMyDues();
  const codOff = !!dues.data?.cod_blocked;
  const pay = chosen === "cod" && codOff && onlineOk ? "upi" : chosen;
  const [slot, setSlot] = useState<string | null>(null);
  const twoDay = section === "two_day";
  const slots = useQuery({ queryKey: queryKeys.slots(store?.id ?? ""), queryFn: () => sectionsApi.slots(store!.id), enabled: twoDay && !!store, staleTime: 30_000 });
  const addressId = location?.addressId ?? null;

  const pick = async (from: "camera" | "library") => {
    const room = MAX_PHOTOS - photos.length;
    if (room < 1) return;
    const permission = from === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert(from === "camera" ? "Allow camera access" : "Allow photo access", "RATION needs it to send your shopping list.", [
        { text: "Not now", style: "cancel" },
        { text: "Open settings", onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.7 };
    const result = from === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true, selectionLimit: room });
    if (result.canceled) return;
    const picked = result.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType ?? "image/jpeg" }));
    setPhotos((current) => [...current, ...picked].slice(0, MAX_PHOTOS));
  };

  const submit = useMutation({
    mutationFn: async () => {
      if (!store) throw new Error(b2b ? "Choose a wholesale shop first." : "Choose your delivery location first.");
      if (!addressId) throw new Error("Choose a saved delivery address first (with your house or flat number).");
      if (!photos.length) throw new Error("Add a photo of your list.");
      if (twoDay && !slot) throw new Error("Choose a delivery slot.");
      // Storage takes the raw bytes; read each picked file back from its local URI.
      const bodies = await Promise.all(photos.map(async (p) => ({ body: await fetch(p.uri).then((r) => r.arrayBuffer()), contentType: p.mimeType })));
      return b2bApi.createPhotoRequest(
        userId,
        { store_id: store.id, address_id: addressId, note: note.trim() || null, payment_method: pay, slot_start: twoDay ? slot : null },
        bodies,
      );
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.photoRequests(userId) });
      // Back to the tabs already underneath (not a second copy of them), on Orders.
      router.dismissTo("/(tabs)/orders");
      Alert.alert("List sent", `${store?.name ?? "The store"} is building your bill. You will be asked to accept it on the Orders tab.`);
    },
  });

  const send = () => {
    if (!addressId) {
      Alert.alert("Save your address", "We need a saved address with your house or flat number to deliver.", [
        { text: "Cancel", style: "cancel" },
        { text: "Add address", onPress: () => router.push("/location/form") },
      ]);
      return;
    }
    submit.mutate();
  };

  const needsBusiness = b2b && !gstinValid(business.data?.gstin);
  const canSend = !!store && photos.length > 0 && (!twoDay || !!slot) && !needsBusiness && sectionStatus?.has_access !== false;

  const header = (
    <View style={styles.header}>
      <Pressable onPress={() => goBack()} hitSlop={12} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="arrow-back" size={24} color={colors.text} />
      </Pressable>
      <Typography variant="heading" accessibilityRole="header">Order with a photo</Typography>
      <View style={styles.iconButton} />
    </View>
  );

  if (sectionStatus && !sectionStatus.is_enabled) {
    return (
      <Screen padded={false} edges={["top", "bottom"]}>
        {header}
        <SectionClosed status={sectionStatus} />
      </Screen>
    );
  }

  if (!store) {
    return (
      <Screen padded={false} edges={["top", "bottom"]}>
        {header}
        <View style={styles.gate}>
          <Ionicons name={b2b ? "storefront-outline" : "location-outline"} size={48} color={colors.primaryLight} />
          <Typography tone="muted" center>
            {b2b ? "Choose a wholesale shop on the home screen first, then send it your list." : "We need a delivery location that RATION serves before you can send your list."}
          </Typography>
          <Button title={b2b ? "Choose a shop" : "Change location"} onPress={() => (b2b ? router.dismissTo("/(tabs)") : router.push("/location"))} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen padded={false} edges={["top"]} keyboard>
      {header}
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 150 + insets.bottom }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Typography tone="muted">
          Take a clear photo of your handwritten list. {store.name} builds the bill from it; you check the items and total and accept before anything is final.
        </Typography>

        {sectionStatus && !sectionStatus.has_access ? <InviteOnlyNotice status={sectionStatus} /> : null}
        {needsBusiness && business.isSuccess ? (
          <View style={styles.section}>
            <BusinessProfileCard footer="B2B orders need your business name. Save it once and it is used for every B2B order." />
          </View>
        ) : null}

        <Typography variant="heading" style={styles.section}>Photos (up to {MAX_PHOTOS})</Typography>
        {photos.length ? (
          <View style={styles.thumbs}>
            {photos.map((p, i) => (
              <View key={p.uri}>
                <Image source={{ uri: p.uri }} style={styles.thumb} contentFit="cover" accessibilityLabel={`List photo ${i + 1}`} />
                {/* Inside the thumbnail: Android ignores taps outside a parent's bounds. */}
                <Pressable onPress={() => setPhotos(photos.filter((_, j) => j !== i))} hitSlop={8} style={styles.remove} accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`}>
                  <Ionicons name="close" size={16} color={colors.textOnPrimary} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
        <View style={styles.pickRow}>
          <Button title="Take a photo" variant="secondary" left={<Ionicons name="camera-outline" size={18} color={colors.primary} />} disabled={photos.length >= MAX_PHOTOS} onPress={() => void pick("camera")} style={{ flex: 1 }} />
          <Button title="From gallery" variant="secondary" left={<Ionicons name="images-outline" size={18} color={colors.primary} />} disabled={photos.length >= MAX_PHOTOS} onPress={() => void pick("library")} style={{ flex: 1 }} />
        </View>

        {twoDay ? (
          <>
            <Typography variant="heading" style={styles.section}>Delivery slot</Typography>
            {slots.data && slots.data.length === 0 ? <Typography tone="muted">No slots are open right now. Please check again later.</Typography> : null}
            <View style={styles.options}>
              {slots.data?.map((s) => (
                <OptionCard
                  key={s.slot_start}
                  icon="calendar-outline"
                  title={formatSlot(s)}
                  subtitle={slotLabel(s)}
                  selected={slot === s.slot_start}
                  disabled={s.remaining < 1}
                  onPress={() => setSlot(s.slot_start)}
                />
              ))}
            </View>
          </>
        ) : null}

        <Typography variant="heading" style={styles.section}>Deliver to</Typography>
        <OptionCard
          icon="location-outline"
          title={location ? location.label : "Choose address"}
          subtitle={addressId ? location?.line1 : "Save an address with your house or flat number"}
          selected={!!addressId}
          onPress={() => router.push("/location")}
          right={<Typography variant="label" weight="semibold" style={{ color: colors.primary }}>Change</Typography>}
        />
        {!addressId ? (
          <Button title="Add house / flat details" variant="ghost" fullWidth onPress={() => router.push("/location/form")} style={{ marginTop: spacing.xs }} />
        ) : null}

        <Typography variant="heading" style={styles.section}>Payment</Typography>
        <View style={styles.options}>
          {codOff && dues.data ? <Typography variant="label" tone="danger">{codBlockedText(dues.data)}</Typography> : null}
          {codOff ? null : <OptionCard icon="cash-outline" title="Pay on delivery" subtitle="Cash or UPI when the order arrives" selected={pay === "cod"} onPress={() => setPay("cod")} />}
          {onlineOk ? <OptionCard icon="phone-portrait-outline" title="Pay online when I accept the bill" subtitle="UPI first; cards and netbanking too" selected={pay === "upi"} onPress={() => setPay("upi")} /> : null}
        </View>

        <Typography variant="heading" style={styles.section}>Note</Typography>
        <TextField accessibilityLabel="Note for the store" placeholder="Anything we should know? (brands you prefer, substitutes)" value={note} onChangeText={setNote} maxLength={300} multiline />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        {submit.error ? (
          <Typography variant="caption" tone="danger" style={{ marginBottom: spacing.xs }} accessibilityLiveRegion="polite">{coerceOrderError(submit.error)}</Typography>
        ) : !photos.length ? (
          <Typography variant="caption" tone="muted" style={{ marginBottom: spacing.xs }}>Add a photo of your list to send it.</Typography>
        ) : twoDay && !slot ? (
          <Typography variant="caption" tone="muted" style={{ marginBottom: spacing.xs }}>Choose a delivery slot.</Typography>
        ) : null}
        <Button
          title="Send my list"
          variant="accent"
          size="lg"
          fullWidth
          loading={submit.isPending}
          disabled={!canSend && !!addressId}
          onPress={send}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  scroll: { paddingHorizontal: spacing.lg },
  section: { marginTop: spacing.xl, marginBottom: spacing.sm },
  gate: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, padding: spacing.xl },
  thumbs: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.sm },
  thumb: { width: 72, height: 72, borderRadius: radius.md, backgroundColor: colors.surfaceMuted },
  iconButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  remove: { position: "absolute", top: 4, right: 4, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.danger, alignItems: "center", justifyContent: "center" },
  pickRow: { flexDirection: "row", gap: spacing.sm },
  options: { gap: spacing.sm },
  footer: {
    position: "absolute", left: 0, right: 0, bottom: 0,
    paddingHorizontal: spacing.lg, paddingTop: spacing.md,
    backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border,
  },
});
