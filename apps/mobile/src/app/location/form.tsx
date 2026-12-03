import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";

import { FloorLift } from "@/components/location/FloorLift";
import { Button, Chip, Screen, TextField, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { makeStyles, useTheme } from "@/lib/theme";
import { floorFields, floorFormError, type AddressKind } from "@ration/api";
import { addressesApi, type Address, type AddressInput, type AddressLabel } from "@/lib/api/addresses";
import { goBack, useCloseLocation } from "@/lib/nav";
import { normaliseIndianMobile } from "@/lib/phone";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

const LABELS: { value: AddressLabel; title: string }[] = [
  { value: "home", title: "Home" },
  { value: "work", title: "Work" },
  { value: "other", title: "Other" },
];

// Who the address is for (0120): yours, your family's ("Amma & Nanna"), or someone you send to.
const KINDS: { value: AddressKind; title: string }[] = [
  { value: "mine", title: "Me" },
  { value: "family", title: "My family" },
  { value: "someone_else", title: "Someone else" },
];

/** Create (from the current resolved location) or edit (by id) a saved address. */
export default function AddressFormScreen() {
  const { colors: c } = useTheme();
  const { id, kind } = useLocalSearchParams<{ id?: string; kind?: string }>();
  // m-account build: "Add your family's address" starts as a family address, with the receiver to fill in.
  const family = kind === "family";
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
          <ActivityIndicator color={c.primaryInk} style={{ marginTop: spacing.xxl }} />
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
        kind: family ? "family" : "mine",
        for_name: null,
        saved: true,
        recipient_name: family ? "" : (profile?.full_name ?? ""),
        recipient_phone: family ? "" : (profile?.phone ?? ""),
        line1: "",
        line2: location?.line1 ?? "",
        landmark: "",
        city: location?.city ?? "",
        state: location?.state ?? "",
        pincode: location?.pincode ?? "",
        lat: location?.lat ?? 0,
        lng: location?.lng ?? 0,
        is_default: false,
        // heavy build: asked on the form (required for a new address).
        floor: null,
        lift: null,
      };

  return <AddressForm key={id ?? "new"} id={id} userId={userId} initial={initial} />;
}

function BackRow() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  return (
    <Pressable onPress={() => goBack("/location")} hitSlop={12} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
      <Ionicons name="arrow-back" size={24} color={c.ink} />
    </Pressable>
  );
}

function AddressForm({ id, userId, initial }: { id?: string; userId: string; initial: AddressInput }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const close = useCloseLocation();
  const location = useLocation((s) => s.location);
  const selectSavedAddress = useLocation((s) => s.selectSavedAddress);
  const qc = useQueryClient();
  const [form, setForm] = useState<AddressInput>(initial);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async (): Promise<Address> => {
      const phone = form.recipient_phone?.trim() ? (normaliseIndianMobile(form.recipient_phone) ?? form.recipient_phone.trim()) : null;
      const clean: AddressInput = { ...form, ...floorFields(form.floor, form.lift), recipient_name: form.recipient_name?.trim() || null, recipient_phone: phone, for_name: form.kind === "family" ? form.for_name?.trim() || null : null };
      return id ? addressesApi.update(userId, id, clean) : addressesApi.create(userId, clean);
    },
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
    // heavy build: the floor (and the lift above the ground floor); an address saved before asks now.
    const floorError = floorFormError(form.floor, form.lift);
    if (floorError) return setError(floorError);
    if (!/^[1-9][0-9]{5}$/.test(form.pincode)) return setError("Enter a valid 6-digit pincode");
    if (!form.lat || !form.lng) return setError("Choose the location on the previous screen first (use your current location or search).");
    if (others) {
      // The delivery partner hands it to them and calls them first, so both are needed.
      if (!form.recipient_name?.trim()) return setError("Enter the name of who receives it");
      if (!normaliseIndianMobile(form.recipient_phone ?? "")) return setError("Enter their 10-digit mobile number");
    }
    setError(null);
    save.mutate();
  };

  const set = <K extends keyof AddressInput>(key: K, value: AddressInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const kindNow: AddressKind = form.kind ?? "mine";
  const others = kindNow !== "mine";
  const setKind = (k: AddressKind) =>
    setForm((f) => ({
      ...f,
      kind: k,
      // Only your own address can be the default, and only family addresses have a family name.
      is_default: k === "mine" ? f.is_default : false,
      for_name: k === "family" ? f.for_name : null,
    }));

  return (
    <Screen scroll keyboard edges={["top", "bottom"]}>
      <BackRow />
      <Typography variant="title" accessibilityRole="header">{id ? "Edit address" : kindNow === "family" ? "Your family's address" : "Save address"}</Typography>
      <Typography tone="muted" style={{ marginBottom: spacing.lg }}>{form.line2 || location?.line1}</Typography>

      <View style={styles.fields}>
        <TextField label="House / Flat / Building" value={form.line1} onChangeText={(v) => set("line1", v)} autoFocus={!id} />
        {/* heavy build (mockup Address-App): the floor and the lift, after House / Flat / Building. */}
        <FloorLift
          floor={form.floor ?? null}
          lift={form.lift ?? null}
          onFloor={(n) => setForm((f) => ({ ...f, floor: n, lift: n === 0 ? null : f.lift ?? null }))}
          onLift={(v) => set("lift", v)}
        />
        <TextField label="Area / Street" value={form.line2 ?? ""} onChangeText={(v) => set("line2", v)} />
        <TextField label="Landmark (optional)" value={form.landmark ?? ""} onChangeText={(v) => set("landmark", v)} />
        <View style={styles.inline}>
          <View style={{ flex: 1 }}><TextField label="City" value={form.city} onChangeText={(v) => set("city", v)} /></View>
          <View style={{ width: 130 }}><TextField label="Pincode" value={form.pincode} keyboardType="number-pad" maxLength={6} onChangeText={(v) => set("pincode", v.replace(/\D/g, ""))} /></View>
        </View>
        <Typography variant="label" weight="bold">Who is this address for?</Typography>
        <View style={styles.chips}>
          {KINDS.map((k) => <Chip key={k.value} label={k.title} selected={kindNow === k.value} onPress={() => setKind(k.value)} accessibilityLabel={`For ${k.title}`} />)}
        </View>
        {kindNow === "family" ? (
          <TextField label="Who lives here" placeholder="For example: Amma & Nanna" value={form.for_name ?? ""} onChangeText={(v) => set("for_name", v)} maxLength={60} hint="Shown when you choose who an order is for" />
        ) : null}
        <TextField label={others ? "Who receives it" : "Receiver name"} value={form.recipient_name ?? ""} onChangeText={(v) => set("recipient_name", v)} autoCapitalize="words" maxLength={80} />
        <TextField
          label={others ? "Their mobile number" : "Receiver phone"}
          value={form.recipient_phone ?? ""}
          keyboardType="phone-pad"
          maxLength={14}
          onChangeText={(v) => set("recipient_phone", v)}
          hint={others ? "The delivery partner calls them, and sees the number only while the order is on its way" : undefined}
        />

        {others ? null : (
          <>
            <Typography variant="label" weight="bold">Save as</Typography>
            <View style={styles.chips}>
              {LABELS.map((l) => <Chip key={l.value} label={l.title} selected={form.label === l.value} onPress={() => set("label", l.value)} accessibilityLabel={`Save as ${l.title}`} />)}
            </View>

            <Pressable
              onPress={() => set("is_default", !form.is_default)}
              style={styles.checkbox}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: form.is_default }}
            >
              <View style={[styles.box, form.is_default && styles.boxActive]}>
                {form.is_default ? <Ionicons name="checkmark" size={14} color={c.onPrimary} /> : null}
              </View>
              <Typography>Make this my default address</Typography>
            </Pressable>
          </>
        )}
      </View>

      {error ? <Typography variant="label" tone="danger" style={{ marginTop: spacing.md }} accessibilityLiveRegion="polite">{error}</Typography> : null}

      <Button title={id ? "Save changes" : others ? "Save and deliver to them" : "Save and deliver here"} variant="accent" size="lg" fullWidth loading={save.isPending} onPress={submit} style={{ marginTop: spacing.xl }} />
      {id ? <Button title="Delete address" variant="ghost" fullWidth loading={remove.isPending} onPress={confirmRemove} style={{ marginTop: spacing.sm }} /> : null}
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    fields: { gap: spacing.md },
    inline: { flexDirection: "row", gap: spacing.md },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    back: { width: 44, height: 44, justifyContent: "center", marginBottom: spacing.xs },
    checkbox: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm, minHeight: 44 },
    box: { width: 22, height: 22, borderRadius: radius.xs, borderWidth: 1.5, borderColor: c.line, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
    boxActive: { backgroundColor: c.primary, borderColor: c.primaryInk },
  }),
);
