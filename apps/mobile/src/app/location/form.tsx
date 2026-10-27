import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";

import { Button, Screen, TextField, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { addressesApi, type Address, type AddressInput, type AddressLabel } from "@/lib/api/addresses";
import { goBack, useCloseLocation } from "@/lib/nav";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

const LABELS: { value: AddressLabel; title: string }[] = [
  { value: "home", title: "Home" },
  { value: "work", title: "Work" },
  { value: "other", title: "Other" },
];

/** Create (from the current resolved location) or edit (by id) a saved address. */
export default function AddressFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const profile = useAuth((s) => s.profile);
  const location = useLocation((s) => s.location);

  const existing = useQuery({
    queryKey: queryKeys.addresses(userId),
    queryFn: addressesApi.list,
    enabled: !!userId && !!id,
    select: (rows) => rows.find((a) => a.id === id),
  });

  if (id && !existing.data) {
    return (
      <Screen edges={["top", "bottom"]}>
        <BackRow />
        {existing.isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} />
        ) : (
          <View style={{ gap: spacing.md, marginTop: spacing.xxl, alignItems: "center" }}>
            <Typography tone="muted" center>{existing.isError ? "Could not load this address." : "Address not found."}</Typography>
            {existing.isError ? <Button title="Try again" size="sm" variant="secondary" onPress={() => void existing.refetch()} /> : null}
          </View>
        )}
      </Screen>
    );
  }

  const initial: AddressInput = existing.data
    ? (({ id: _id, user_id: _u, created_at: _c, ...rest }) => rest)(existing.data)
    : {
        label: "home",
        recipient_name: profile?.full_name ?? "",
        recipient_phone: profile?.phone ?? "",
        line1: "",
        line2: location?.line1 ?? "",
        landmark: "",
        city: location?.city ?? "",
        state: location?.state ?? "",
        pincode: location?.pincode ?? "",
        lat: location?.lat ?? 0,
        lng: location?.lng ?? 0,
        is_default: false,
      };

  return <AddressForm key={id ?? "new"} id={id} userId={userId} initial={initial} />;
}

function BackRow() {
  return (
    <Pressable onPress={() => goBack("/location")} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
      <Ionicons name="arrow-back" size={24} color={colors.text} />
    </Pressable>
  );
}

function AddressForm({ id, userId, initial }: { id?: string; userId: string; initial: AddressInput }) {
  const close = useCloseLocation();
  const location = useLocation((s) => s.location);
  const selectSavedAddress = useLocation((s) => s.selectSavedAddress);
  const qc = useQueryClient();
  const [form, setForm] = useState<AddressInput>(initial);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async (): Promise<Address> =>
      id ? addressesApi.update(userId, id, form) : addressesApi.create(userId, form),
    onSuccess: async (saved) => {
      await qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) });
      await selectSavedAddress(saved);
      close();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save address"),
  });

  const remove = useMutation({
    mutationFn: () => addressesApi.remove(id!),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) });
      goBack("/location");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not delete address"),
  });
  const confirmRemove = () =>
    Alert.alert("Delete this address?", "You can add it again later.", [
      { text: "Keep", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => remove.mutate() },
    ]);

  const submit = () => {
    if (!form.line1.trim()) return setError("Enter your house, flat or building");
    if (!/^[1-9][0-9]{5}$/.test(form.pincode)) return setError("Enter a valid 6-digit pincode");
    if (!form.lat || !form.lng) return setError("Choose the location on the previous screen first (use your current location or search).");
    setError(null);
    save.mutate();
  };

  const set = <K extends keyof AddressInput>(key: K, value: AddressInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <Screen scroll keyboard edges={["top", "bottom"]}>
      <BackRow />
      <Typography variant="title" accessibilityRole="header">{id ? "Edit address" : "Save address"}</Typography>
      <Typography tone="muted" style={{ marginBottom: spacing.lg }}>{form.line2 || location?.line1}</Typography>

      <View style={styles.fields}>
        <TextField label="House / Flat / Building" value={form.line1} onChangeText={(v) => set("line1", v)} autoFocus={!id} />
        <TextField label="Area / Street" value={form.line2 ?? ""} onChangeText={(v) => set("line2", v)} />
        <TextField label="Landmark (optional)" value={form.landmark ?? ""} onChangeText={(v) => set("landmark", v)} />
        <View style={styles.inline}>
          <View style={{ flex: 1 }}><TextField label="City" value={form.city} onChangeText={(v) => set("city", v)} /></View>
          <View style={{ width: 130 }}><TextField label="Pincode" value={form.pincode} keyboardType="number-pad" maxLength={6} onChangeText={(v) => set("pincode", v.replace(/\D/g, ""))} /></View>
        </View>
        <TextField label="Receiver name" value={form.recipient_name ?? ""} onChangeText={(v) => set("recipient_name", v)} />
        <TextField label="Receiver phone" value={form.recipient_phone ?? ""} keyboardType="phone-pad" onChangeText={(v) => set("recipient_phone", v)} />

        <Typography variant="label">Save as</Typography>
        <View style={styles.chips}>
          {LABELS.map((l) => {
            const active = form.label === l.value;
            return (
              <Pressable
                key={l.value}
                onPress={() => set("label", l.value)}
                style={[styles.chip, active && styles.chipActive]}
                hitSlop={6}
                accessibilityRole="radio"
                accessibilityLabel={`Save as ${l.title}`}
                accessibilityState={{ selected: active }}
              >
                <Typography variant="label" style={{ color: active ? colors.textOnPrimary : colors.text }}>{l.title}</Typography>
              </Pressable>
            );
          })}
        </View>

        <Pressable
          onPress={() => set("is_default", !form.is_default)}
          style={styles.checkbox}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: form.is_default }}
        >
          <View style={[styles.box, form.is_default && styles.boxActive]}>
            {form.is_default ? <Ionicons name="checkmark" size={14} color={colors.textOnPrimary} /> : null}
          </View>
          <Typography>Make this my default address</Typography>
        </Pressable>
      </View>

      {error ? <Typography variant="label" tone="danger" style={{ marginTop: spacing.md }} accessibilityLiveRegion="polite">{error}</Typography> : null}

      <Button title={id ? "Save changes" : "Save and deliver here"} variant="accent" size="lg" fullWidth loading={save.isPending} onPress={submit} style={{ marginTop: spacing.xl }} />
      {id ? <Button title="Delete address" variant="ghost" fullWidth loading={remove.isPending} onPress={confirmRemove} style={{ marginTop: spacing.sm }} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  fields: { gap: spacing.md },
  inline: { flexDirection: "row", gap: spacing.md },
  chips: { flexDirection: "row", gap: spacing.sm },
  chip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, minHeight: 40, justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  back: { width: 44, height: 44, justifyContent: "center", marginBottom: spacing.xs },
  checkbox: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm, minHeight: 44 },
  box: { width: 22, height: 22, borderRadius: radius.xs, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  boxActive: { backgroundColor: colors.primary, borderColor: colors.primary },
});
