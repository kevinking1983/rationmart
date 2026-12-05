import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { Button, TextField, Typography } from "@/components/ui";
import {
  b2bOrdersApi,
  BUSINESS_TYPES,
  BUSINESS_WAITLIST_CONSENT,
  businessJoinedText,
  describeBusinessWaitlistError,
  joinOpenWaitlist,
  notHereYetText,
  OPEN_WAITLIST_PRIVACY,
  waitlistPhone,
  type OpenWaitlistResult,
} from "@/lib/api/b2b";
import { installId } from "@/lib/installId";
import { supabase } from "@/lib/supabase";
import { makeStyles, useTheme } from "@/lib/theme";
import { useLocation, type DeliveryLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/** The area the not-here-yet line names: the place's own name, or a saved address's city. */
export const areaOf = (l: DeliveryLocation): string => (l.addressId ? l.city : l.label.split(",")[0] ?? "").trim() || l.city;

/**
 * b2border build (0151): whether a wholesale shop delivers to the chosen place, asked before the login
 * and GSTIN gate (there is nothing to log in for where none does). "loading" until it is known; true
 * with no location (the gate's own steps ask for it).
 */
export const useBusinessDeliversHere = (): boolean | "loading" => {
  const location = useLocation((s) => s.location);
  const q = useQuery({
    queryKey: ["b2b-delivers-here", location?.lat ?? 0, location?.lng ?? 0],
    queryFn: () => b2bOrdersApi.deliversHere(location!.lat, location!.lng),
    enabled: !!location,
    staleTime: 5 * 60_000,
  });
  if (!location) return true;
  if (q.isLoading) return "loading";
  // Not known (offline): the gate's own steps follow; they say so if nothing delivers.
  return q.data ?? true;
};

/**
 * "No business delivery here yet." (the B2B-NotHereYet mockup): Tell me when, onto the area's business
 * list without a login (the waitlist-join function, Business tag; business name and type optional).
 * Nothing of it is kept on the phone.
 */
export function NotHereYet() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const location = useLocation((st) => st.location);
  const tenMin = useLocation((st) => st.stores.ten_min ?? null);
  const twoDay = useLocation((st) => st.stores.two_day ?? null);
  const setSection = useLocation((st) => st.setSection);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [area, setArea] = useState(() => (location ? areaOf(location) : ""));
  const [consent, setConsent] = useState(false);
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<OpenWaitlistResult | null>(null);
  const ten = waitlistPhone(phone);
  const errors = { name: name.trim() ? null : "Enter your name.", phone: ten ? null : "Enter a 10-digit Indian mobile number.", area: area.trim() ? null : "Type your area." };
  const join = useMutation({
    mutationFn: async () =>
      joinOpenWaitlist(
        supabase,
        { name, phone: ten ?? phone, area, lat: location?.lat ?? null, lng: location?.lng ?? null, pincode: location?.pincode ?? null, consent, business: true, business_name: businessName, business_type: type },
        { from: "app", device: await installId() },
      ),
    onSuccess: setDone,
  });
  const submit = () => {
    setTried(true);
    if (errors.name || errors.phone || errors.area || !consent) return;
    join.mutate();
  };
  const where = location ? `${location ? areaOf(location) : ""}${location.pincode ? `, ${location.pincode}` : ""}` : null;

  return (
    <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Ionicons name="storefront-outline" size={40} color={c.mintInk} />
      <Typography variant="title" accessibilityRole="header">{word("b2b.noBusinessDeliveryHere")}</Typography>
      <Typography tone="muted">{notHereYetText(where)}</Typography>
      {done ? (
        <View style={s.box} accessibilityLiveRegion="polite">
          <View style={s.row}>
            <Ionicons name="checkmark-circle" size={20} color={c.primaryInk} />
            <Typography variant="label" weight="semibold" style={{ flex: 1 }}>
              {done === "already" ? word("b2b.youReAlreadyOn", { area: area.trim() }) : businessJoinedText(area)}
            </Typography>
          </View>
        </View>
      ) : (
        <View style={s.box}>
          <TextField label={word("common.yourName")} value={name} onChangeText={setName} maxLength={80} autoComplete="name" textContentType="name" error={tried ? errors.name : null} />
          <TextField label={word("common.mobileNumber")} prefix={<Typography weight="semibold">+91</Typography>} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={16} error={tried ? errors.phone : null} />
          <TextField label={word("b2b.businessNameOptional")} value={businessName} onChangeText={setBusinessName} maxLength={120} />
          <Typography variant="label" weight="semibold">{word("b2b.typeOfBusinessOptional")}</Typography>
          <View style={s.wrap}>
            {BUSINESS_TYPES.map((t) => {
              const on = type === t.value;
              return (
                <Pressable key={t.value} onPress={() => setType(on ? null : t.value)} style={[s.choice, on && s.choiceOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                  <Typography variant="caption" weight={on ? "heavy" : "medium"} tone={on ? "primary" : "default"}>{t.label}</Typography>
                </Pressable>
              );
            })}
          </View>
          <TextField label={word("common.yourArea")} value={area} onChangeText={setArea} maxLength={60} placeholder={word("common.forExampleKondapur")} error={tried ? errors.area : null} />
          <Pressable onPress={() => setConsent(!consent)} style={s.row} accessibilityRole="checkbox" accessibilityState={{ checked: consent }}>
            <Ionicons name={consent ? "checkbox" : "square-outline"} size={22} color={consent ? c.primaryInk : c.muted} />
            <Typography variant="caption" style={{ flex: 1 }}>{BUSINESS_WAITLIST_CONSENT}</Typography>
          </Pressable>
          {tried && !consent ? <Typography variant="caption" tone="danger">{word("common.tickTheBoxTo")}</Typography> : null}
          <Typography variant="caption" tone="muted">
            {OPEN_WAITLIST_PRIVACY}{" "}
            <Text style={s.link} accessibilityRole="link" onPress={() => router.push({ pathname: "/account/legal", params: { page: "privacy" } })}>{word("common.privacyNotice")}</Text>
          </Typography>
          <Button title={word("b2b.tellMeWhen")} loading={join.isPending} onPress={submit} />
          {join.isError ? <Typography variant="caption" tone="danger" accessibilityRole="alert">{describeBusinessWaitlistError(join.error)}</Typography> : null}
        </View>
      )}
      {tenMin || twoDay ? (
        <View style={s.box}>
          <Typography variant="label">{tenMin && twoDay ? word("b2b.n10MinuteAnd2") : tenMin ? word("b2b.n10MinuteDeliveryIs") : word("b2b.n2DayDeliveryIs")}</Typography>
          <Button title={tenMin ? word("b2b.shop10Min") : word("b2b.shop2Day")} variant="secondary" size="sm" onPress={() => setSection(tenMin ? "ten_min" : "two_day")} />
        </View>
      ) : null}
      <Button title={word("common.changeLocation")} variant="ghost" onPress={() => router.push("/location")} />
    </ScrollView>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { padding: 16, paddingBottom: 120, gap: 12 },
    box: { gap: 10, padding: 14, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    row: { flexDirection: "row", alignItems: "center", gap: 8 },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    choice: { borderWidth: 1, borderColor: c.line, borderRadius: t.radius.pill, paddingHorizontal: 10, minHeight: t.touch - 8, justifyContent: "center" },
    choiceOn: { borderColor: c.primaryInk, backgroundColor: c.mint },
    link: { color: c.primaryInk, fontSize: t.fs(12), fontWeight: "700", textDecorationLine: "underline" },
  }),
);
