import Ionicons from "@expo/vector-icons/Ionicons";
import { describeMorningError, formatTimeIst, morningDate, type MorningDoor } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { Stack, router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { Button, Card, Screen, Typography } from "@/components/ui";
import { morningApi } from "@/lib/api";
import { env } from "@/lib/env";
import { MAX_ROUTE_STOPS, googleRouteUrl, openInMaps, openUrl } from "@/lib/maps";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";

/**
 * The Morning round (0144, morning build): the doors in route order (the road map's order where it
 * answered, else nearest first from the store), the door in hand with its bag and items, a photo of
 * the bag at the door as the proof (no doorbell, no code), Navigate, and "Can't reach the door" (a
 * ticket for support; the bag goes back to the store). Done opens the next door. The photo is taken
 * on the website's photo page in the phone's browser (this app has no camera module of its own).
 */
export default function MorningRoundScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const { store, day, round } = useLocalSearchParams<{ store: string; day: string; round: string }>();
  const q = useQuery({ queryKey: queryKeys.mornings, queryFn: morningApi.rider.rounds, refetchInterval: 60_000 });
  const [photo, setPhoto] = useState<{ orderId: string; path: string } | null>(null);
  const [taking, setTaking] = useState(false);
  const info = q.data?.rounds.find((r) => r.store_id === store && r.day === day && String(r.round) === round) ?? null;
  const doors = (q.data?.doors ?? []).filter((d) => d.store_id === store && d.day === day && String(d.round) === round).sort((a, b) => a.seq - b.seq);
  const finished = (d: MorningDoor) => d.status === "delivered" || d.day_status === "delivered" || d.day_status === "not_reached";
  const done = doors.filter(finished);
  const left = doors.filter((d) => !finished(d));
  const now = left[0] ?? null;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.mornings });
    void qc.invalidateQueries({ queryKey: queryKeys.active });
  };
  const fail = (e: unknown) => Alert.alert("Could not do that", describeMorningError(e) ?? "Please try again.");

  const deliver = useMutation({
    mutationFn: (d: { orderId: string; path: string }) => morningApi.rider.door(d.orderId, d.path),
    onSuccess: () => { setPhoto(null); refresh(); },
    onError: fail,
  });
  const cantReach = useMutation({
    mutationFn: (orderId: string) => morningApi.rider.cantReach(orderId),
    onSuccess: (r) => { Alert.alert("Support has it", `Ticket ${r.ticket_number}. Bring the bag back to the store.`); refresh(); },
    onError: fail,
  });

  const takePhoto = async (d: MorningDoor) => {
    if (!env.siteUrl) {
      Alert.alert("The photo page is not set up", "Ask an admin: this build has no website address for the photo page.");
      return;
    }
    setTaking(true);
    try {
      const up = await morningApi.rider.photoUpload(d.order_id);
      const back = Linking.createURL("morning-photo");
      const url = `${env.siteUrl}/door-photo#p=${encodeURIComponent(up.path)}&t=${encodeURIComponent(up.token)}&back=${encodeURIComponent(back)}`;
      const r = await WebBrowser.openAuthSessionAsync(url, back);
      const got = r.type === "success" ? new URL(r.url.replace(/^[a-z0-9+.-]+:\/*/i, "https://app/")).searchParams.get("photo") : null;
      // Some phones close the browser without the way back; the server checks the photo is there either way.
      setPhoto({ orderId: d.order_id, path: got || up.path });
    } catch (e) {
      fail(e);
    } finally {
      setTaking(false);
    }
  };

  const url = info ? googleRouteUrl({ lat: info.store_lat, lng: info.store_lng }, left.filter((d) => d.address.lat != null && d.address.lng != null).map((d) => ({ lat: d.address.lat!, lng: d.address.lng! }))) : null;
  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ headerShown: true, title: `Morning round ${round ?? ""}${day ? ` · ${morningDate(day)}` : ""}` }} />
      <ScrollView contentContainerStyle={s.list} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={c.primaryInk} />}>
        {q.isLoading ? <ActivityIndicator color={c.primaryInk} size="large" style={s.loading} accessibilityLabel="Loading" /> : null}
        {info ? (
          <Card eyebrow={info.store}>
            <Typography variant="heading">{done.length} done · {left.length} to go</Typography>
            <Typography variant="caption" tone="muted">Order of doors from the road map; without it, nearest first from the store. Pay as for other drops.</Typography>
            {url ? <Button title="Open the route in Google Maps" variant="secondary" left={<Ionicons name="navigate" size={18} color={c.primaryInk} />} onPress={() => openUrl(url)} style={s.top} /> : null}
            {left.length > MAX_ROUTE_STOPS ? <Typography variant="caption" tone="muted">Google Maps shows the next {MAX_ROUTE_STOPS} doors.</Typography> : null}
          </Card>
        ) : null}
        {done.map((d) => (
          <View key={d.order_id} style={[s.door, s.doneDoor]}>
            <View style={s.no}><Typography variant="label" weight="black" tone="onPrimary">{d.seq}</Typography></View>
            <View style={s.flex}>
              <Typography variant="label" weight="heavy" numberOfLines={1}>{[d.address.line1, d.address.line2].filter(Boolean).join(", ")}</Typography>
              <Typography variant="caption" tone="muted">{d.for} · {d.items}</Typography>
            </View>
            <Typography variant="caption" tone={d.day_status === "not_reached" ? "danger" : "mint"}>{d.day_status === "not_reached" ? "Not reached" : `✓ Photo${d.photo_at ? ` ${formatTimeIst(d.photo_at)}` : ""}`}</Typography>
          </View>
        ))}
        {now ? (
          <Card tone="outline">
            <Typography variant="eyebrow">DOOR {done.length + 1} OF {doors.length} · NOW</Typography>
            <Typography variant="heading">{[now.address.line1, now.address.line2].filter(Boolean).join(", ")}</Typography>
            {now.address.landmark ? <Typography variant="caption" tone="muted">{now.address.landmark}</Typography> : null}
            <Typography variant="label">For {now.for} · bag {now.bag}</Typography>
            <Typography variant="caption" tone="muted">In the bag:</Typography>
            <Typography variant="label" weight="heavy">{now.items}</Typography>
            <Typography variant="caption" tone="muted">Leave the bag at the door. No doorbell, no code. Take one clear photo of the bag at the door.</Typography>
            {now.status !== "out_for_delivery" ? (
              <Typography variant="label" tone="danger">This round has not started yet. Start it from the Deliveries tab.</Typography>
            ) : (
              <View style={s.actions}>
                <Button title={photo?.orderId === now.order_id ? "Take the photo again" : "Take the photo at the door"} size="lg" fullWidth loading={taking}
                  left={<Ionicons name="camera" size={20} color={c.onPrimary} />} onPress={() => void takePhoto(now)} />
                <View style={s.row}>
                  <Button title="Navigate" variant="secondary" style={s.flex}
                    disabled={now.address.lat == null} onPress={() => now.address.lat != null && openInMaps({ lat: now.address.lat, lng: now.address.lng! }, now.for)} />
                  <Button title="Can't reach the door" variant="outline" style={s.flex} loading={cantReach.isPending}
                    onPress={() => Alert.alert("Can't reach the door?", "Gate locked, no entry: support gets a ticket with your location and time; the bag comes back to the store.", [
                      { text: "Go back", style: "cancel" },
                      { text: "Tell support", style: "destructive", onPress: () => cantReach.mutate(now.order_id) },
                    ])} />
                </View>
                <Button title={`Done · door ${done.length + 1}`} variant="accent" size="lg" fullWidth disabled={photo?.orderId !== now.order_id} loading={deliver.isPending}
                  onPress={() => photo && deliver.mutate(photo)} accessibilityHint="On after the photo; then the next door opens" />
              </View>
            )}
          </Card>
        ) : doors.length ? (
          <Card tone="mint">
            <Typography variant="heading">Round done</Typography>
            <Typography>Every door of this round is done. Thank you.</Typography>
            <Button title="Back to deliveries" variant="secondary" onPress={() => router.back()} style={s.top} />
          </Card>
        ) : q.data ? <Typography tone="muted" center>This round has no doors of yours.</Typography> : null}
        {left.slice(1).map((d) => (
          <View key={d.order_id} style={s.door}>
            <View style={[s.no, s.noNext]}><Typography variant="label" weight="black">{d.seq}</Typography></View>
            <View style={s.flex}>
              <Typography variant="label" weight="heavy" numberOfLines={1}>{[d.address.line1, d.address.line2].filter(Boolean).join(", ")}</Typography>
              <Typography variant="caption" tone="muted">{d.for} · {d.items}</Typography>
            </View>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    list: { padding: t.space.md, paddingBottom: 60, gap: t.space.sm },
    loading: { marginTop: t.space.xl },
    top: { marginTop: t.space.sm },
    actions: { gap: t.space.sm, marginTop: t.space.sm },
    row: { flexDirection: "row", gap: t.space.sm },
    flex: { flex: 1 },
    door: { flexDirection: "row", alignItems: "center", gap: t.space.md, padding: t.space.sm, borderRadius: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.line },
    doneDoor: { opacity: 0.75 },
    no: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.primary, alignItems: "center", justifyContent: "center" },
    noNext: { backgroundColor: c.sunken },
  }),
);
