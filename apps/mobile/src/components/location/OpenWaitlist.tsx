import {
  OPEN_WAITLIST_CONSENT,
  OPEN_WAITLIST_OTHER_AREA,
  OPEN_WAITLIST_PRIVACY,
  OPEN_WAITLIST_SPOT_FIRST,
  describeOpenWaitlistError,
  joinOpenWaitlist,
  matchPlannedArea,
  openWaitlistDone,
  waitlistPhone,
  type OpenWaitlistResult,
} from "@ration/api";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button, Chip, TextField, Typography } from "@/components/ui";
import { installId } from "@/lib/installId";
import { waitlistPushToken } from "@/lib/push";
import { supabase } from "@/lib/supabase";
import { makeStyles, useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { gap: 10, marginTop: 8, padding: 12, borderRadius: t.radius.box, backgroundColor: c.card },
    row: { flexDirection: "row", alignItems: "center", gap: 8 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    label: { color: c.ink, fontSize: t.fs(13), fontWeight: "600" },
    link: { color: c.primaryInk, fontSize: t.fs(12), fontWeight: "700", textDecorationLine: "underline" },
  }),
);

/**
 * "Join the list" without a login (waitlist build, decided 30 Nov 2026): name, an Indian mobile and the
 * area; no login and no SMS. The app is not asked the "are you human?" check (it cannot show it yet);
 * this phone's install id and its internet address carry the daily limits. Each number once per area.
 * at: the place the customer chose, when they did. Starts as one "Join the list" button.
 * waitlist build (0175, point 132): the spot decides who is told when a store opens, so without one the
 * button opens the place picker (as for an address); the form then shows with the spot.
 */
export function OpenWaitlistForm({ at }: { at?: { lat: number; lng: number; label?: string; pincode?: string } | null }) {
  const [open, setOpen] = useState(false);
  if (!at) {
    return (
      <View style={{ marginTop: 8, gap: 6 }}>
        <Typography variant="caption" tone="muted">{OPEN_WAITLIST_SPOT_FIRST}</Typography>
        <View style={{ alignSelf: "flex-start" }}>
          <Button title="Choose your spot" size="sm" variant="secondary" onPress={() => router.push("/location")} accessibilityHint="Opens the map to choose where you live" />
        </View>
      </View>
    );
  }
  if (!open) return <View style={{ marginTop: 8, alignSelf: "flex-start" }}><Button title="Join the list" size="sm" variant="secondary" onPress={() => setOpen(true)} /></View>;
  return <JoinForm at={at} />;
}

function JoinForm({ at }: { at: { lat: number; lng: number; label?: string; pincode?: string } }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const planned = useLocation((st) => st.openingSoon?.areas ?? []);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [choice, setChoice] = useState(() => matchPlannedArea(planned, at?.label) ?? (planned.length ? "" : OPEN_WAITLIST_OTHER_AREA));
  const [typed, setTyped] = useState("");
  const [consent, setConsent] = useState(false);
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<{ result: OpenWaitlistResult; area: string } | null>(null);

  const area = choice === OPEN_WAITLIST_OTHER_AREA ? typed.trim() : choice;
  const ten = waitlistPhone(phone);
  const errors = { name: name.trim() ? null : "Enter your name.", phone: ten ? null : "Enter a 10-digit Indian mobile number.", area: area ? null : "Choose or type your area." };
  const join = useMutation({
    // waitlist build (0175): with the spot, and the notification token when the person allows notifications.
    mutationFn: async () => {
      const pushToken = await waitlistPushToken();
      return joinOpenWaitlist(supabase, { name, phone: ten ?? phone, area, lat: at.lat, lng: at.lng, pincode: at.pincode ?? null, consent, push_token: pushToken }, { from: "app", device: await installId() });
    },
    onSuccess: (result) => setDone({ result, area }),
  });

  if (done) {
    return (
      <View style={s.box} accessibilityLiveRegion="polite">
        <View style={s.row}>
          <Ionicons name="checkmark-circle" size={20} color={c.primaryInk} />
          <Typography variant="caption" weight="semibold" style={{ flex: 1 }}>{openWaitlistDone(done.result, done.area)}</Typography>
        </View>
        <Pressable onPress={() => { setDone(null); setPhone(""); setName(""); setConsent(false); setTried(false); join.reset(); }} accessibilityRole="button" hitSlop={8}>
          <Text style={s.link}>Add another number</Text>
        </Pressable>
      </View>
    );
  }
  const submit = () => {
    setTried(true);
    if (errors.name || errors.phone || errors.area || !consent) return;
    join.mutate();
  };
  return (
    <View style={s.box}>
      <TextField label="Your name" value={name} onChangeText={setName} maxLength={80} autoComplete="name" textContentType="name" error={tried ? errors.name : null} />
      <TextField label="Mobile number" prefix={<Typography weight="semibold">+91</Typography>} value={phone} onChangeText={setPhone} keyboardType="phone-pad"
        autoComplete="tel" maxLength={16} error={tried ? errors.phone : null} />
      {planned.length ? (
        <View style={{ gap: 6 }}>
          <Text style={s.label}>Your area</Text>
          <View style={s.chips}>
            {[...planned, OPEN_WAITLIST_OTHER_AREA].map((a) => <Chip key={a} label={a} selected={choice === a} onPress={() => setChoice(a)} />)}
          </View>
          {tried && errors.area && choice !== OPEN_WAITLIST_OTHER_AREA ? <Typography variant="caption" tone="danger">{errors.area}</Typography> : null}
        </View>
      ) : null}
      {choice === OPEN_WAITLIST_OTHER_AREA ? (
        <TextField label={planned.length ? "Type your area" : "Your area"} value={typed} onChangeText={setTyped} maxLength={60} placeholder="For example: Kondapur" error={tried ? errors.area : null} />
      ) : null}
      <Pressable onPress={() => setConsent(!consent)} style={s.row} accessibilityRole="checkbox" accessibilityState={{ checked: consent }}>
        <Ionicons name={consent ? "checkbox" : "square-outline"} size={22} color={consent ? c.primaryInk : c.muted} />
        <Typography variant="caption" style={{ flex: 1 }}>{OPEN_WAITLIST_CONSENT}</Typography>
      </Pressable>
      {tried && !consent ? <Typography variant="caption" tone="danger">Tick the box to say we may message you once.</Typography> : null}
      <Typography variant="caption" tone="muted">
        {OPEN_WAITLIST_PRIVACY}{" "}
        <Text style={s.link} accessibilityRole="link" onPress={() => router.push({ pathname: "/account/legal", params: { page: "privacy" } })}>Privacy notice</Text>
      </Typography>
      <View style={{ alignSelf: "flex-start" }}>
        <Button title="Join the list" size="sm" loading={join.isPending} onPress={submit} />
      </View>
      {join.isError ? <Typography variant="caption" tone="danger" accessibilityRole="alert">{describeOpenWaitlistError(join.error)}</Typography> : null}
    </View>
  );
}
