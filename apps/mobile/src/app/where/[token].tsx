import Ionicons from "@expo/vector-icons/Ionicons";
import { SHARE_TOKEN, describeForOthersError, floorFields, floorFormError, type LocationRequestForReceiver } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { forOthers } from "@/components/forOthers/api";
import { FloorLift } from "@/components/location/FloorLift";
import { PinMapOrNothing, pinMapAvailable } from "@/components/location/PinMapOrNothing";
import { LoginPrompt } from "@/components/LoginPrompt";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { selectionFeedback } from "@/lib/haptics";
import { DEFAULT_MAP_START, LocationError, getDevicePosition, getRoughPosition, maps, type GeoPoint, type ResolvedAddress } from "@/lib/maps";
import { goBack } from "@/lib/nav";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/**
 * "<first name> wants to send you something. Where should it go?" (https://rationmart.in/where/<token>,
 * docs/for-others.md): the receiver puts the pin on their door (GPS or the map), adds the house and a
 * landmark, and may share their phone number with the sender for this delivery. Only the sender
 * sees the answer; it can be changed while the link works. Nothing here changes the receiver's own
 * delivery address in the app.
 */
export default function WhereScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { token = "" } = useLocalSearchParams<{ token: string }>();
  const signedIn = useAuth((st) => st.status === "signed_in");
  const valid = SHARE_TOKEN.test(token);
  const key = ["location-request-view", token];
  const view = useQuery({ queryKey: key, queryFn: () => forOthers.locationRequest.view(token), enabled: signedIn && valid, retry: false });
  const r = view.data;

  const header = (
    <View style={s.header}>
      <Pressable onPress={() => goBack()} hitSlop={8} style={s.round} accessibilityRole="button" accessibilityLabel={word("common.back")}>
        <Ionicons name="chevron-back" size={20} color={c.ink} />
      </Pressable>
      <Typography variant="heading" weight="heavy" accessibilityRole="header" style={{ flex: 1 }}>{word("where.shareWhereItShould")}</Typography>
    </View>
  );

  if (!signedIn) {
    return (
      <Screen padded={false}>
        {header}
        <LoginPrompt icon="location-outline" title={word("where.someoneWantsToSend")} body={word("where.logInToShow")} next={`/where/${token}`} reason={word("where.logInToShare")} />
      </Screen>
    );
  }

  const stop = !valid
    ? "This link doesn't look right. Ask for it to be sent again."
    : view.isError ? describeForOthersError(view.error)
    : r?.is_mine ? describeForOthersError(new Error("OWN_REQUEST"))
    : r?.answered_by_other ? describeForOthersError(new Error("ALREADY_ANSWERED"))
    : r?.status === "expired" ? describeForOthersError(new Error("REQUEST_EXPIRED"))
    : r?.status === "cancelled" ? describeForOthersError(new Error("REQUEST_CANCELLED"))
    : null;

  return (
    <Screen padded={false} keyboard>
      {header}
      {stop ? (
        <View style={s.notice}>
          <Ionicons name="link-outline" size={44} color={c.mintInk} />
          <Typography tone="muted" center>{stop}</Typography>
          <Button title={word("common.shopOnRationmart")} onPress={() => router.replace("/(tabs)")} />
        </View>
      ) : !r ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: 40 }} accessibilityLabel={word("common.loading")} />
      ) : (
        <AnswerForm token={token} request={r} bottom={insets.bottom} onSent={(next) => qc.setQueryData(key, next)} />
      )}
    </Screen>
  );
}

function AnswerForm({ token, request: r, bottom, onSent }: { token: string; request: LocationRequestForReceiver; bottom: number; onSent: (r: LocationRequestForReceiver) => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const from = r.from_first_name;
  const earlier = r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null;
  const [point, setPoint] = useState<GeoPoint | null>(earlier);
  const [place, setPlace] = useState<ResolvedAddress | null>(null);
  const [start, setStart] = useState<{ point: GeoPoint; zoom: number } | null>(earlier ? { point: earlier, zoom: 17 } : null);
  const [house, setHouse] = useState(r.line1 ?? "");
  const [landmark, setLandmark] = useState(r.landmark ?? "");
  const [sharePhone, setSharePhone] = useState(!!r.share_phone);
  // leftovers build (0185): heavy items to the door; the floor and the lift, as the address forms ask.
  const [floor, setFloor] = useState<number | null>(r.floor ?? null);
  const [lift, setLift] = useState<boolean | null>(r.lift ?? null);
  const [locating, setLocating] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState(!r.answered_by_me);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Name the place under the pin (the area, city and pincode go to the sender with the point).
  const lookUp = (p: GeoPoint) => {
    setPoint(p);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void maps.reverseGeocode(p).then(setPlace), 400);
  };
  const locate = async () => {
    setLocating(true);
    setProblem(null);
    try {
      const p = await getDevicePosition();
      setStart({ point: p, zoom: 17 });
      lookUp(p);
    } catch (e) {
      setProblem(e instanceof LocationError && e.code === "blocked"
        ? word("where.locationAccessIsOff")
        : word("where.weCouldnTRead"));
    } finally {
      setLocating(false);
    }
  };
  // The map starts at the earlier answer, else where the phone last was (without asking), else the city.
  useEffect(() => {
    if (earlier) {
      void maps.reverseGeocode(earlier).then(setPlace);
      return;
    }
    void getRoughPosition().then((p) => setStart(p ? { point: p, zoom: 16 } : DEFAULT_MAP_START));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = useMutation({
    mutationFn: async () => {
      if (!point) throw new Error("Put the pin on your door first, or use your current location.");
      if (!house.trim()) throw new Error("Add your house, flat or building, so the delivery partner finds the door.");
      const floorProblem = floorFormError(floor, lift);
      if (floorProblem) throw new Error(floorProblem);
      const named = place ?? (await maps.reverseGeocode(point));
      return forOthers.locationRequest.answer(token, {
        lat: point.lat,
        lng: point.lng,
        line1: house.trim(),
        landmark: landmark.trim() || null,
        sharePhone,
        area: named.line1 || null,
        city: named.city || null,
        state: named.state || null,
        pincode: named.pincode || null,
        ...floorFields(floor, lift),
      });
    },
    onSuccess: (next) => {
      setProblem(null);
      setEditing(false);
      onSent(next);
    },
    onError: (e) => setProblem(describeForOthersError(e)),
  });

  if (!editing) {
    return (
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 24 + bottom }]}>
        <View style={s.done}>
          <View style={s.tick}><Ionicons name="checkmark" size={22} color={c.onPrimary} /></View>
          <Typography variant="heading" weight="heavy">{word("common.sentTo")}{from}</Typography>
          <Typography tone="muted">{from}{word("common.canNowSendIt")}{[r.line1, r.landmark ? `near ${r.landmark}` : null].filter(Boolean).join(", ") || word("common.yourPlace")}{word("common.youCanChangeIt")}</Typography>
          <Button title={word("common.changeThePlace")} variant="secondary" onPress={() => setEditing(true)} style={{ alignSelf: "flex-start" }} />
        </View>
        <Button title={word("common.shopOnRationmart")} variant="ghost" onPress={() => router.replace("/(tabs)")} />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: 24 + bottom }]} keyboardShouldPersistTaps="handled">
      <View style={s.hero}>
        <Typography variant="small" weight="heavy" tone="goldOnGreen" style={{ letterSpacing: 0.6 }}>{word("common.aDeliveryForYou")}</Typography>
        <Typography variant="title" tone="onPrimary">{from}{word("common.wantsToSendYou")}</Typography>
        <Typography variant="caption" tone="onPrimaryMuted">{word("common.only")}{from}{word("common.seesItForThis")}</Typography>
      </View>

      {pinMapAvailable && start ? (
        <View style={s.map}>
          <PinMapOrNothing center={start.point} zoom={start.zoom} onMove={lookUp} onLocate={() => void locate()} locating={locating} />
        </View>
      ) : null}
      <Button
        title={locating ? word("where.findingYou") : word("common.useMyCurrentLocation")}
        variant="secondary"
        loading={locating}
        left={<Ionicons name="locate-outline" size={18} color={c.primaryInk} />}
        onPress={() => void locate()}
      />
      {point ? (
        <View style={s.place} accessibilityLiveRegion="polite">
          <Ionicons name="location" size={18} color={c.primaryInk} />
          <Typography variant="label" weight="semibold" style={{ flex: 1 }}>{place?.line1 || place?.label || word("where.thePinOnThe")}</Typography>
        </View>
      ) : null}
      {pinMapAvailable ? <Typography variant="caption" tone="muted">{word("where.dragTheMapOr")}</Typography> : null}

      <TextField label={word("common.houseFlatOrBuilding")} placeholder={word("common.forExamplePlot14")} value={house} onChangeText={setHouse} maxLength={120} />
      <TextField label={word("common.landmarkOptional")} placeholder={word("common.forExampleNearThe")} value={landmark} onChangeText={setLandmark} maxLength={120} />
      <FloorLift floor={floor} lift={lift} onFloor={setFloor} onLift={setLift} />

      <Pressable
        onPress={() => {
          selectionFeedback();
          setSharePhone((v) => !v);
        }}
        style={s.check}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: sharePhone }}
      >
        <View style={[s.box, sharePhone && s.boxOn]}>{sharePhone ? <Ionicons name="checkmark" size={14} color={c.onPrimary} /> : null}</View>
        <Typography variant="label" style={{ flex: 1 }}>{word("common.shareMyPhoneNumber")}{from}{word("common.forThisDelivery")}</Typography>
      </Pressable>

      {problem ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{problem}</Typography> : null}
      <Button title={word("where.sendTo", { from })} size="lg" fullWidth loading={send.isPending} onPress={() => send.mutate()} />
    </ScrollView>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, backgroundColor: c.card, borderBottomWidth: 1, borderBottomColor: c.line },
    round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.line, alignItems: "center", justifyContent: "center" },
    scroll: { padding: 12, gap: 12 },
    hero: { backgroundColor: c.primary, borderRadius: t.radius.tile, padding: 16, gap: 4 },
    map: { height: 260, borderRadius: t.radius.tile, overflow: "hidden", borderWidth: 1, borderColor: c.line },
    place: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.mint, borderRadius: 12, padding: 12 },
    check: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: t.touch },
    box: { width: 22, height: 22, borderRadius: 5, borderWidth: 1.5, borderColor: c.muted, alignItems: "center", justifyContent: "center" },
    boxOn: { backgroundColor: c.primary, borderColor: c.primary },
    done: { backgroundColor: c.mint, borderRadius: t.radius.tile, padding: 16, gap: 8 },
    tick: { width: t.fs(40), height: t.fs(40), borderRadius: t.fs(20), backgroundColor: c.primary, alignItems: "center", justifyContent: "center" },
    notice: { alignItems: "center", gap: 12, padding: 24, marginTop: 24 },
  }),
);
