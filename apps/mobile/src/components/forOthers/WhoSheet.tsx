import Ionicons from "@expo/vector-icons/Ionicons";
import { FOR_WHOM_CHOICES, describeForOthersError, floorFields, floorFormError, locationRequestMessage, locationRequestUrl, openingSoonLine, promiseLabel, type ForWhom, type MyLocationRequest } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Share, StyleSheet, Switch, View } from "react-native";

import { FloorLift } from "@/components/location/FloorLift";
import { Button, Sheet, TextField, Typography } from "@/components/ui";
import { addressesApi, type Address, type AddressInput } from "@/lib/api/addresses";
import { findServingAll } from "@/lib/api/stores";
import { selectionFeedback } from "@/lib/haptics";
import { maps } from "@/lib/maps";
import { normaliseIndianMobile } from "@/lib/phone";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

import { firstNameOf, receiverProblem, sameSpot } from "../cart/checkoutRules";
import { SITE_URL, forOthers } from "./api";
import { locationOfAddress, locationOfFamily, locationOfReceiver, placeLabel, shortPlace } from "./places";
import { EMPTY_DRAFT, useWho, type ReceiverPoint } from "./who";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    choices: { gap: 8, marginTop: 4 },
    who: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1.5, borderColor: c.line, borderRadius: t.radius.box, padding: 12, minHeight: t.touch + 12, backgroundColor: c.card },
    whoOn: { borderWidth: 2, borderColor: c.primaryInk, backgroundColor: c.mint },
    dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: c.muted },
    dotOn: { borderWidth: 6, borderColor: c.primaryInk },
    part: { marginTop: 6, borderTopWidth: 1, borderStyle: "dashed", borderTopColor: c.line, paddingTop: 10, gap: 10 },
    pick: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 10, minHeight: t.touch, backgroundColor: c.card },
    pickOn: { borderColor: c.primaryInk, backgroundColor: c.mint },
    label: { marginBottom: -4 },
    ways: { flexDirection: "row", gap: 8 },
    way: { flex: 1, borderWidth: 1.5, borderColor: c.line, borderRadius: 12, padding: 10, gap: 2, minHeight: t.touch + 16, backgroundColor: c.card },
    wayOn: { borderColor: c.primaryInk },
    place: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.mint, borderRadius: 12, padding: 12 },
    waiting: { backgroundColor: c.cream, borderRadius: 12, padding: 12, gap: 6 },
    toggle: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: t.touch },
    privacy: { flexDirection: "row", gap: 10, backgroundColor: c.sunken, borderRadius: 12, padding: 12 },
    linkRow: { flexDirection: "row", gap: 16, flexWrap: "wrap" },
  }),
);

const pointOfAnswer = async (r: MyLocationRequest): Promise<ReceiverPoint | null> => {
  if (r.status !== "answered" || r.lat == null || r.lng == null) return null;
  // The receiver's phone named the area; when it could not, look the point up here.
  const named = r.city && r.pincode ? null : await maps.reverseGeocode({ lat: r.lat, lng: r.lng });
  return {
    lat: r.lat,
    lng: r.lng,
    house: r.line1 ?? "",
    area: r.area ?? named?.line1 ?? "",
    landmark: r.landmark ?? null,
    city: r.city ?? named?.city ?? "",
    state: r.state ?? named?.state ?? "",
    pincode: r.pincode ?? named?.pincode ?? "",
    requestId: r.id,
    // leftovers build (0185): the receiver's floor and lift, when they gave them.
    floor: r.floor ?? null,
    lift: r.lift ?? null,
  };
};

/**
 * "Who is this order for?" (the WhoFor mockup; docs/for-others.md): Me, My family (saved family
 * addresses, + add family) or Someone else (name and phone typed, where to deliver by asking them
 * for their location through a shared link, or the map; a note; save for next time). The order is
 * then placed with that address and its for_whom follows. No SMS: links go through the phone's own
 * share menu. Fixed rules only; nothing here is AI.
 */
export function WhoSheet() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const profile = useAuth((st) => st.profile);
  const { open, tab, draft, note, set, setDraft } = useWho();
  const location = useLocation((st) => st.location);
  const setLocation = useLocation((st) => st.setLocation);
  const [error, setError] = useState<string | null>(null);

  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId && open });
  const family = useQuery({ queryKey: ["family-addresses", userId], queryFn: forOthers.familyAddresses, enabled: !!userId && open });
  const mine = (addresses.data ?? []).filter((a) => (a.kind ?? "mine") === "mine");
  const savedOthers = (addresses.data ?? []).filter((a) => a.kind === "someone_else");
  const current = (addresses.data ?? []).find((a) => a.id === location?.addressId) ?? null;

  // "Ask <name> for their location": poll while the sheet is open and the link is waiting.
  const token = draft.request?.token ?? null;
  const request = useQuery({
    queryKey: ["location-request", token],
    queryFn: () => forOthers.locationRequest.mine(token!),
    enabled: open && !!token,
    refetchInterval: (q) => (q.state.data?.status === "waiting" ? 5000 : false),
  });
  const answered = request.data?.status === "answered" ? request.data : null;
  useEffect(() => {
    if (!answered || draft.point?.requestId === answered.id) return;
    void pointOfAnswer(answered).then((point) => {
      if (!point) return;
      const shared = answered.phone ? normaliseIndianMobile(answered.phone) : null;
      useWho.getState().setDraft({ point, house: "", floor: point.floor ?? null, lift: point.lift ?? null, ...(shared && !useWho.getState().draft.phone.trim() ? { phone: shared.slice(2) } : {}) });
    });
  }, [answered, draft.point?.requestId]);

  // Does a store deliver to the receiver's point? (the same lookup as any address)
  const point = draft.point;
  const serving = useQuery({ queryKey: ["serving-at", point?.lat, point?.lng], queryFn: () => findServingAll(point!.lat, point!.lng), enabled: open && !!point, staleTime: 60_000 });
  const quick = serving.data?.ten_min;
  // Honest while Opening soon (waitlist build).
  const soon = useLocation((st) => st.openingSoon);
  const served = !!serving.data && !!(serving.data.ten_min || serving.data.two_day);

  const name = draft.name.trim();
  // The receiver's first name in the sheet's words; plain words until it is typed.
  const who = firstNameOf(name);
  const them = who ?? "them";
  const phone = normaliseIndianMobile(draft.phone);
  const close = () => {
    setError(null);
    set({ open: false });
  };

  /** Me or a saved address: deliver there; any one-time receiver is dropped. */
  const choose = async (loc: Parameters<typeof setLocation>[0]) => {
    selectionFeedback();
    set({ oneTime: null, before: null, open: false });
    setError(null);
    await setLocation(loc);
  };
  const pickTab = (value: ForWhom) => {
    selectionFeedback();
    setError(null);
    if (value === "me") {
      set({ tab: "me" });
      // The customer's own address: the one chosen now, or their default (listed first).
      if (current && (current.kind ?? "mine") === "mine") return;
      if (mine[0]) void choose(locationOfAddress(mine[0]));
    } else if (value === "family") set({ tab: (family.data?.length ?? 0) > 0 ? "family" : "family-new" });
    else set({ tab: "someone_else" });
  };

  const ask = useMutation({
    mutationFn: async () => {
      if (!name) throw new Error("Type their name first, so the message greets them.");
      // A link already waiting is shared again; a new one otherwise.
      const live = request.data?.status === "waiting" ? request.data : null;
      let t = live?.token;
      if (!t) {
        const made = await forOthers.locationRequest.create(name);
        t = made.token;
        setDraft({ request: { id: made.id, token: made.token }, point: null });
      }
      await Share.share({ message: locationRequestMessage(locationRequestUrl(SITE_URL, t), name) });
    },
    onError: (e) => setError(describeForOthersError(e)),
  });
  const cancelAsk = useMutation({
    mutationFn: async () => {
      if (token) await forOthers.locationRequest.cancel(token);
      setDraft({ request: null });
    },
    onError: (e) => setError(describeForOthersError(e)),
  });

  const pickOnMap = () => {
    // The map picker is a screen of its own: close the sheet and open it again with the point on return.
    const st = useWho.getState();
    set({ open: false, picking: { from: location ? { lat: location.lat, lng: location.lng } : null }, before: st.before ?? (location?.addressId ? location : null) });
    router.push("/location");
  };

  const deliver = useMutation({
    mutationFn: async () => {
      const familyNew = tab === "family-new";
      const problem = receiverProblem({ name: draft.name, phoneOk: !!phone, hasPoint: !!point, house: draft.house, needsHouse: !!point && !point.house, forName: draft.forName, family: familyNew });
      if (problem) throw new Error(problem);
      if (serving.isSuccess && !served) throw new Error("We don't deliver there yet. Pick another place.");
      // leftovers build (0185): the floor and the lift, as the address forms ask them (heavy items to the door).
      const floorProblem = floorFormError(draft.floor, draft.lift);
      if (floorProblem) throw new Error(floorProblem);
      const fl = floorFields(draft.floor, draft.lift);
      const p = { ...point!, ...fl };
      const house = draft.house.trim() || p.house;
      const input: AddressInput = {
        label: "other",
        recipient_name: name || null,
        recipient_phone: phone,
        line1: house,
        line2: p.area || null,
        landmark: p.landmark,
        city: p.city,
        state: p.state,
        pincode: p.pincode,
        lat: p.lat,
        lng: p.lng,
        is_default: false,
        kind: familyNew ? "family" : "someone_else",
        for_name: familyNew ? draft.forName.trim() || null : null,
        saved: familyNew || draft.save,
        location_request_id: p.requestId,
        ...fl,
      };
      if (input.saved) {
        const a: Address = await addressesApi.create(userId, input);
        await Promise.all([qc.invalidateQueries({ queryKey: queryKeys.addresses(userId) }), qc.invalidateQueries({ queryKey: ["family-addresses", userId] })]);
        set({ oneTime: null, before: null });
        await setLocation(locationOfAddress(a));
      } else {
        // Not saved: the address is made at Place order (a fresh one for each try), so only the details are kept.
        const st = useWho.getState();
        set({ oneTime: { name, phone: phone!, point: { ...p, house } }, before: st.before ?? (location?.addressId ? location : null) });
        await setLocation(locationOfReceiver(name, { ...p, house }));
      }
      set({ draft: { ...EMPTY_DRAFT, save: draft.save }, open: false });
    },
    onSuccess: () => setError(null),
    onError: (e) => setError(e instanceof Error ? describeForOthersError(e) : word("forOthers.couldNotSaveCheck")),
  });

  const chosen: ForWhom = tab === "family" || tab === "family-new" ? "family" : tab;
  const ownLine = (current && (current.kind ?? "mine") === "mine" ? current : mine[0]) ?? null;
  const familyFirst = family.data?.[0];
  const hint = (v: ForWhom) =>
    v === "me" ? (ownLine ? `${placeLabel(ownLine)} · ${[ownLine.line1, ownLine.line2].filter(Boolean).join(", ")}` : word("forOthers.addYourAddress"))
      : v === "family" ? (familyFirst ? `${familyFirst.for_name} · ${shortPlace(familyFirst)}${(family.data?.length ?? 0) > 1 ? word("forOthers.andMore", { value: family.data!.length - 1 }) : ""}` : word("forOthers.yourParentsOrFamily"))
        : FOR_WHOM_CHOICES.find((x) => x.value === v)!.hint;

  const receiverForm = tab === "someone_else" || tab === "family-new";
  const waiting = request.data?.status === "waiting";
  const stopped = request.data && (request.data.status === "expired" || request.data.status === "cancelled");
  const footer = receiverForm ? (
    <View style={{ gap: 6 }}>
      {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      <Button
        title={tab === "family-new" ? word("forOthers.saveAndDeliverTo", { value: draft.forName.trim() || firstNameOf(name) || word("common.them") }) : word("forOthers.deliverTo", { value: firstNameOf(name) ?? word("common.them") })}
        size="lg"
        fullWidth
        loading={deliver.isPending}
        onPress={() => deliver.mutate()}
      />
    </View>
  ) : undefined;

  return (
    <Sheet visible={open} onClose={close} title={word("common.whoIsThisOrder")} subtitle={word("forOthers.pickWhoReceivesIt")} footer={footer}>
      <View style={s.choices} accessibilityRole="radiogroup" accessibilityLabel={word("forOthers.whoIsThisOrder")}>
        {FOR_WHOM_CHOICES.map((x) => {
          const on = chosen === x.value;
          return (
            <Pressable key={x.value} onPress={() => pickTab(x.value)} style={[s.who, on && s.whoOn]} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${x.title}. ${hint(x.value)}`}>
              <View style={[s.dot, on && s.dotOn]} />
              <View style={{ flex: 1 }}>
                <Typography variant="body" weight="heavy">{x.value === "me" && profile?.full_name ? word("forOthers.me", { full_name: firstNameOf(profile.full_name) }) : x.title}</Typography>
                <Typography variant="caption" tone="muted" numberOfLines={2}>{hint(x.value)}</Typography>
              </View>
            </Pressable>
          );
        })}
      </View>

      {tab === "me" ? (
        <View style={s.part}>
          {mine.length > 1
            ? mine.map((a) => {
                const on = a.id === location?.addressId;
                return (
                  <Pressable key={a.id} onPress={() => void choose(locationOfAddress(a))} style={[s.pick, on && s.pickOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                    <Ionicons name={a.label === "work" ? "briefcase-outline" : "home-outline"} size={18} color={on ? c.primaryInk : c.muted} />
                    <View style={{ flex: 1 }}>
                      <Typography variant="label" weight="bold">{placeLabel(a)}</Typography>
                      <Typography variant="caption" tone="muted" numberOfLines={1}>{[a.line1, a.line2].filter(Boolean).join(", ")}</Typography>
                    </View>
                  </Pressable>
                );
              })
            : null}
          <Pressable onPress={() => { close(); router.push("/location"); }} hitSlop={8} accessibilityRole="button">
            <Typography variant="label" weight="heavy" tone="primary">{word("forOthers.addOrChangeMy")}</Typography>
          </Pressable>
        </View>
      ) : null}

      {tab === "family" ? (
        <View style={s.part}>
          {(family.data ?? []).map((a) => {
            const on = a.id === location?.addressId;
            return (
              <Pressable key={a.id} onPress={() => void choose(locationOfFamily(a))} style={[s.pick, on && s.pickOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                <Ionicons name="people-outline" size={18} color={on ? c.primaryInk : c.muted} />
                <View style={{ flex: 1 }}>
                  <Typography variant="label" weight="bold">{a.for_name}</Typography>
                  <Typography variant="caption" tone="muted" numberOfLines={1}>{[a.line1, a.line2, a.city].filter(Boolean).join(", ")}</Typography>
                </View>
              </Pressable>
            );
          })}
          <Pressable onPress={() => { setDraft({ ...EMPTY_DRAFT }); set({ tab: "family-new" }); }} hitSlop={8} accessibilityRole="button">
            <Typography variant="label" weight="heavy" tone="primary">{word("common.addFamily")}</Typography>
          </Pressable>
        </View>
      ) : null}

      {tab === "someone_else" && savedOthers.length ? (
        <View style={s.part}>
          <Typography variant="caption" weight="bold" tone="muted">{word("forOthers.peopleYouVeSent")}</Typography>
          {savedOthers.map((a) => {
            const on = a.id === location?.addressId;
            return (
              <Pressable key={a.id} onPress={() => void choose(locationOfAddress(a))} style={[s.pick, on && s.pickOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                <Ionicons name="person-outline" size={18} color={on ? c.primaryInk : c.muted} />
                <View style={{ flex: 1 }}>
                  <Typography variant="label" weight="bold">{a.recipient_name}</Typography>
                  <Typography variant="caption" tone="muted" numberOfLines={1}>{[a.line1, a.line2].filter(Boolean).join(", ")}</Typography>
                </View>
              </Pressable>
            );
          })}
          <Typography variant="caption" weight="bold" tone="muted">{word("forOthers.orSomeoneNew")}</Typography>
        </View>
      ) : null}

      {receiverForm ? (
        <View style={s.part}>
          {tab === "family-new" ? (
            <TextField label={word("forOthers.whoIsItFor")} placeholder={word("forOthers.forExampleAmmaNanna")} value={draft.forName} onChangeText={(v) => setDraft({ forName: v })} maxLength={60} />
          ) : null}
          <TextField label={word("common.whoReceivesIt")} placeholder={word("forOthers.theirName")} value={draft.name} onChangeText={(v) => setDraft({ name: v })} maxLength={80} autoCapitalize="words" />
          <TextField
            label={word("common.receiverSPhone")}
            placeholder={word("forOthers.n10DigitMobileNumber")}
            prefix={<Typography tone="muted">+91</Typography>}
            keyboardType="phone-pad"
            value={draft.phone}
            onChangeText={(v) => setDraft({ phone: v.replace(/[^\d ]/g, "") })}
            maxLength={14}
            hint={word("forOthers.theDeliveryPartnerCalls")}
          />

          <Typography variant="caption" weight="bold" tone="muted" style={s.label}>{word("common.whereToDeliver")}</Typography>
          <View style={s.ways}>
            <Pressable onPress={() => ask.mutate()} disabled={ask.isPending} style={[s.way, (waiting || point?.requestId) && s.wayOn]} accessibilityRole="button" accessibilityLabel={word("forOthers.askForTheirLocation", { them })}>
              <Typography variant="caption" weight="heavy" tone="primary">{word("forOthers.ask")}{them}{word("forOthers.forTheirLocation")}</Typography>
              <Typography variant="small" tone="muted" weight="regular">{word("forOthers.weMakeALink")}</Typography>
            </Pressable>
            <Pressable onPress={pickOnMap} style={[s.way, point && !point.requestId && s.wayOn]} accessibilityRole="button" accessibilityLabel={word("forOthers.searchOrPinOnMap")}>
              <Typography variant="caption" weight="heavy">{word("forOthers.searchOrPinOn")}</Typography>
              <Typography variant="small" tone="muted" weight="regular">{word("forOthers.ifYouKnowThe")}</Typography>
            </Pressable>
          </View>

          {waiting && !point ? (
            <View style={s.waiting} accessibilityLiveRegion="polite">
              <Typography variant="label" weight="bold">{word("common.waitingFor")}{who ?? word("common.them")}{word("common.toShareTheirLocation")}</Typography>
              <Typography variant="caption" tone="muted">{word("forOthers.itShowsHereAs")}</Typography>
              <View style={s.linkRow}>
                <Pressable onPress={() => ask.mutate()} hitSlop={8} accessibilityRole="button"><Typography variant="caption" weight="heavy" tone="primary">{word("forOthers.sendTheLinkAgain")}</Typography></Pressable>
                <Pressable onPress={() => cancelAsk.mutate()} hitSlop={8} accessibilityRole="button"><Typography variant="caption" weight="heavy" tone="muted">{word("forOthers.cancelTheRequest")}</Typography></Pressable>
              </View>
            </View>
          ) : null}
          {stopped && !point ? (
            <View style={s.waiting}>
              <Typography variant="label" weight="bold">{request.data?.status === "expired" ? word("forOthers.thatLinkHasStopped") : word("forOthers.thatRequestWasCancelled")}</Typography>
              <Pressable onPress={() => { setDraft({ request: null }); ask.mutate(); }} hitSlop={8} accessibilityRole="button"><Typography variant="caption" weight="heavy" tone="primary">{word("common.askAgain")}</Typography></Pressable>
            </View>
          ) : null}

          {point ? (
            <View style={s.place} accessibilityLiveRegion="polite">
              <Ionicons name="location-outline" size={18} color={c.primaryInk} />
              <View style={{ flex: 1 }}>
                <Typography variant="caption" weight="heavy">{[point.house, point.area].filter(Boolean).join(", ") || point.city}</Typography>
                <Typography variant="caption" tone="muted">{[point.landmark ? `Near ${point.landmark}` : null, point.requestId ? `shared by ${them}` : null].filter(Boolean).join(" · ") || point.city}</Typography>
              </View>
              <Typography variant="small" weight="heavy" tone={serving.isSuccess && !served ? "danger" : "mint"}>
                {serving.isLoading ? word("forOthers.checking") : !served ? word("forOthers.weDonTDeliver") : soon?.on ? openingSoonLine(soon) : quick ? word("forOthers.deliversIn", { quick: promiseLabel(quick, "min") }) : word("forOthers.n2DayDelivery")}
              </Typography>
            </View>
          ) : null}
          {point && !point.house ? (
            <TextField label={word("common.houseFlatOrBuilding")} placeholder={word("forOthers.forExamplePlot14")} value={draft.house} onChangeText={(v) => setDraft({ house: v })} maxLength={120} />
          ) : null}
          {point ? <FloorLift floor={draft.floor} lift={draft.lift} onFloor={(floor) => setDraft({ floor })} onLift={(lift) => setDraft({ lift })} /> : null}

          <TextField
            label={word("common.noteForTheDelivery")}
            placeholder={who ? word("forOthers.forExampleRingTheBell", { who }) : word("forOthers.forExampleRingThe")}
            value={note}
            onChangeText={(v) => set({ note: v })}
            maxLength={200}
          />

          {tab === "someone_else" ? (
            <Pressable onPress={() => setDraft({ save: !draft.save })} style={s.toggle} accessibilityRole="switch" accessibilityState={{ checked: draft.save }}>
              <Switch value={draft.save} onValueChange={(v) => setDraft({ save: v })} trackColor={{ true: c.primary, false: c.line }} thumbColor={c.onPrimary} accessibilityLabel={word("forOthers.saveForNextTime", { them })} />
              <Typography variant="label" weight="semibold" style={{ flex: 1 }}>{word("forOthers.save")}{them}{word("forOthers.forNextTime")}</Typography>
            </Pressable>
          ) : null}

          <View style={s.privacy}>
            <Ionicons name="shield-checkmark-outline" size={18} color={c.muted} />
            <Typography variant="caption" style={{ flex: 1 }}>
              {word("common.yourDeliveryPartnerSees")}<Typography variant="caption" weight="heavy">{who ? word("forOthers.s", { who }) : word("forOthers.theReceiverS")}{word("common.nameAndNumber")}</Typography>{word("common.andCalls")}{them}{word("common.notYouTheyCall")}{who ?? word("forOthers.theReceiver")}{word("forOthers.doesnTPickUp")}{who ? word("forOthers.s", { who }) : word("common.their")}{word("common.numberIsHiddenFrom")}
            </Typography>
          </View>
          <Typography variant="caption" tone="muted">{word("forOthers.afterYouOrderYou")}{them}{word("forOthers.canFollowTheDelivery")}</Typography>
        </View>
      ) : null}
    </Sheet>
  );
}

/** Is the delivery location the one-time receiver's point? (The customer may have moved it since.) */
export const useOneTimeActive = () => {
  const oneTime = useWho((w) => w.oneTime);
  const location = useLocation((st) => st.location);
  return oneTime && location && !location.addressId && sameSpot(oneTime.point, location) ? oneTime : null;
};
