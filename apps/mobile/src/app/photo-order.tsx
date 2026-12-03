import Ionicons from "@expo/vector-icons/Ionicons";
import { describeAiError, describePhotoCallError, formatSlot, isVisionUnavailable, slotLabel, type PhotoReading } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BusinessProfileCard } from "@/components/checkout/BusinessProfileCard";
import { OptionCard } from "@/components/checkout/OptionCard";
import { photoCallApi } from "@/components/product/api";
import { addQuantities } from "@/components/product/cart";
import { Closing } from "@/components/product/Closing";
import { InviteOnlyNotice, SectionClosed } from "@/components/sections/Sections";
import { FixByHand } from "@/components/smart/FixByHand";
import { FixWithChat } from "@/components/smart/FixWithChat";
import { ListGuesses } from "@/components/smart/ListGuesses";
import { PhotoProgress } from "@/components/smart/PhotoProgress";
import { cartLines, linesFromReadings, type WorkLine } from "@/components/smart/photoLines";
import { SmartHeader } from "@/components/smart/SmartHeader";
import { AiBadge, Button, Card, Screen, TextField, Typography } from "@/components/ui";
import { aiApi, useAiFeature } from "@/lib/api/ai";
import { b2bApi, gstinValid, useBusinessProfile } from "@/lib/api/b2b";
import { catalogApi } from "@/lib/api/catalog";
import { codBlockedText, useMyDues } from "@/lib/api/door";
import { coerceOrderError } from "@/lib/api/orders";
import { sectionsApi, useSectionStatus } from "@/lib/api/sections";
import { PHOTO_WHY, allowPhotos } from "@/lib/photo";
import { usePaymentOptions } from "@/lib/payments";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { usePendingPhoto } from "@/stores/pendingPhoto";

const MAX_PHOTOS = 5;
/** The steps after sending move on their own: look again this often while the screen is open. */
const POLL_MS = 15_000;

interface PickedPhoto {
  uri: string;
  mimeType: string;
  /** For the AI's first read (photo_reading); not kept on the phone. */
  base64: string | null;
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    scroll: { paddingHorizontal: 16, gap: 14, paddingTop: 4 },
    eyebrowRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    eyebrow: { flex: 1, color: c.goldInk, fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6 },
    featured: { borderWidth: 1.5, borderColor: c.gold },
    thumbs: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    thumb: { width: t.fs(76), height: t.fs(76), borderRadius: t.radius.card, backgroundColor: c.sunken },
    remove: { position: "absolute", top: 4, right: 4, width: 28, height: 28, borderRadius: 14, backgroundColor: c.danger, alignItems: "center", justifyContent: "center" },
    pickRow: { flexDirection: "row", gap: 8 },
    heading: { fontSize: t.fs(15), fontWeight: "800", color: c.ink, marginTop: 6 },
    options: { gap: 8 },
    calm: { borderRadius: t.radius.box, backgroundColor: c.mint, padding: 12 },
    tiles: { flexDirection: "row", gap: 10 },
    tile: { flex: 1, borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, padding: 12, gap: 4, minHeight: t.fs(96) },
    tileOn: { borderColor: c.primaryInk, borderWidth: 1.5 },
    tileHead: { flexDirection: "row", alignItems: "center", gap: 6 },
    tileTitle: { fontSize: t.fs(14), fontWeight: "800", color: c.ink, flexShrink: 1 },
    tileLine: { fontSize: t.fs(11), lineHeight: t.fs(15), color: c.muted },
    footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.line, gap: 6 },
    gate: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  }),
);

/**
 * "Your handwritten list" (Smart ordering, mockup screen 2; photocall build 0121). Snap the list,
 * then:
 * - with Reading list photos on (photo_reading): it is kept as a draft and the AI gives a gentle
 *   first read, "Is this what you wanted?" (soft guesses, never final). "Send to my store" is the main
 *   button: the store reads it and always calls before packing. Or fix it yourself and add it to the
 *   cart: Fix with AI chat (only the changed lines, "Yes, add to cart", marked AI with Report) or Fix
 *   by yourself (by hand); either closes the request as fixed by the customer (no call).
 * - with it off: the photo goes straight to the store (no AI words).
 * After sending: Sent → Store is reading it → We call to confirm → Bill ready to accept, and the
 * store's messages with Reply. Opened with ?id= it follows a list sent before.
 */
export default function PhotoOrderScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ id?: string }>();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const { location, section, store } = useLocation();
  const sectionStatus = useSectionStatus(section);
  const readingOn = useAiFeature("photo_reading");
  const b2b = section === "b2b";
  const business = useBusinessProfile(b2b);

  // A list photo handed over from elsewhere in the app (held in memory only until sent).
  const [photos, setPhotos] = useState<PickedPhoto[]>(() => {
    const pending = usePendingPhoto.getState().photo;
    return pending ? [{ ...pending, base64: null }] : [];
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

  // The list once it exists on the server: a draft (choose) or sent (the steps).
  const [requestId, setRequestId] = useState<string | null>(params.id ?? null);
  const mine = useQuery({
    queryKey: ["my-photo-request", requestId],
    queryFn: () => photoCallApi.mine(requestId!),
    enabled: !!requestId,
    refetchInterval: (q) => (q.state.data && ["choose", "done", "closed"].includes(q.state.data.step) ? false : POLL_MS),
  });
  const request = mine.data;
  // The AI's guesses: read on this phone just now, else the customer's own readings kept with the draft.
  const [fresh, setFresh] = useState<{ ids: (string | null)[]; readings: PhotoReading[] } | null>(null);
  const readings = useMemo(() => fresh ?? (request ? { ids: request.readings.filter((r) => r.by_customer).map((r) => r.id), readings: request.readings.filter((r) => r.by_customer).map((r) => r.output) } : null), [fresh, request]);
  // The working list: the guesses until the customer changes something.
  const [edited, setLines] = useState<WorkLine[] | null>(null);
  const lines = useMemo(() => edited ?? (readings ? linesFromReadings(readings.readings) : null), [edited, readings]);
  // A draft opened again later: its first photo from the private store (a short-lived link).
  const signedPhoto = useQuery({
    queryKey: ["photo-url", request?.image_paths[0] ?? ""],
    queryFn: () => b2bApi.photoUrl(request!.image_paths[0]!),
    enabled: !photos.length && !!request?.image_paths[0],
    staleTime: 30 * 60_000,
    retry: false,
  });
  const [fixMode, setFixMode] = useState<"chat" | "hand" | null>(null);
  const [fixIds, setFixIds] = useState<string[]>([]);
  const [readError, setReadError] = useState<string | null>(null);

  const pick = async (from: "camera" | "library") => {
    const room = MAX_PHOTOS - photos.length;
    if (room < 1) return;
    if (!(await allowPhotos(from, PHOTO_WHY.photoOrder))) return;
    // base64 only for the AI's read (sent to RATION's own reader, not kept).
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, base64: readingOn };
    const result = from === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true, selectionLimit: room });
    if (result.canceled) return;
    const picked = result.assets.map((a) => ({ uri: a.uri, mimeType: a.mimeType ?? "image/jpeg", base64: a.base64 ?? null }));
    setPhotos((current) => [...current, ...picked].slice(0, MAX_PHOTOS));
  };

  const checks = () => {
    if (!store) throw new Error(b2b ? "Choose a wholesale shop first." : "Choose your delivery location first.");
    if (!addressId) throw new Error("Choose a saved delivery address first (with your house or flat number).");
    if (!photos.length) throw new Error("Add a photo of your list.");
    if (twoDay && !slot) throw new Error("Choose a delivery slot.");
  };
  const bodies = () => Promise.all(photos.map(async (p) => ({ body: await fetch(p.uri).then((r) => r.arrayBuffer()), contentType: p.mimeType })));
  const input = () => ({ store_id: store!.id, address_id: addressId!, note: note.trim() || null, payment_method: pay, slot_start: twoDay ? slot : null });

  // Reading off: straight to the store, as before (no AI words anywhere).
  const sendNow = useMutation({
    mutationFn: async () => {
      checks();
      return b2bApi.createPhotoRequest(userId, input(), await bodies());
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: queryKeys.photoRequests(userId) });
      setRequestId(id);
    },
  });

  // Reading on: kept as a draft (the store does not see it yet), then the AI's gentle first read.
  const readList = useMutation({
    mutationFn: async () => {
      checks();
      const draft = await photoCallApi.createDraft(userId, input(), await bodies());
      setRequestId(draft.id);
      const ids: (string | null)[] = [];
      const got: PhotoReading[] = [];
      try {
        for (const [i, p] of photos.entries()) {
          if (!p.base64) continue;
          const type = p.mimeType === "image/png" || p.mimeType === "image/webp" ? p.mimeType : "image/jpeg";
          const r = await aiApi.photoReading(store!.id, { media_type: type, data: p.base64 }, draft.id, draft.paths[i]);
          ids.push(r.recommendation_id);
          got.push(r.output);
        }
      } catch (e) {
        // The reader is off or busy: the list is safe as a draft; "Send to my store" still works.
        if (!isVisionUnavailable(e)) setReadError(describeAiError(e));
      }
      setFresh({ ids, readings: got });
      setLines(linesFromReadings(got));
      return draft.id;
    },
    onSuccess: () => void mine.refetch(),
  });

  const sendDraft = useMutation({
    mutationFn: () => photoCallApi.send(requestId!),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.photoRequests(userId) });
      void mine.refetch();
    },
  });

  // Fixed by the customer: their own add is the decision on each AI suggestion, then the list closes as fixed.
  const addFixed = useMutation({
    mutationFn: async ({ final, fixId }: { final: WorkLine[]; fixId?: string | null }) => {
      if (!store || !requestId) return;
      const picked = cartLines(final);
      if (!picked.length) throw new Error("Choose at least one item.");
      const products = await catalogApi.byIds(store.id, picked.map((l) => l.productId));
      const byId = new Map(products.map((p) => [p.id, p]));
      addQuantities(picked.flatMap((l) => (byId.get(l.productId) ? [{ product: byId.get(l.productId)!, quantity: l.packs }] : [])), store.id);
      const edited = final.some((l) => l.changed);
      await Promise.allSettled([
        ...(readings?.ids ?? []).filter((x): x is string => !!x).map((id) => aiApi.decide(id, edited ? "edited" : "accepted", "Fixed by the customer and added to the cart")),
        ...[...fixIds, ...(fixId ? [fixId] : [])].map((id) => aiApi.decide(id, "accepted", "Added to the cart by the customer")),
      ]);
      await photoCallApi.closeFixed(requestId);
    },
    onSuccess: () => router.replace("/cart"),
  });

  const discard = useMutation({
    mutationFn: async () => {
      if (requestId) await b2bApi.cancelPhotoRequest(requestId);
      await Promise.allSettled((readings?.ids ?? []).filter((x): x is string => !!x).map((id) => aiApi.decide(id, "rejected", "List discarded")));
    },
    onSuccess: () => router.back(),
  });

  const needsBusiness = b2b && !gstinValid(business.data?.gstin);
  const canStart = !!store && photos.length > 0 && (!twoDay || !!slot) && !needsBusiness && sectionStatus?.has_access !== false;

  if (sectionStatus && !sectionStatus.is_enabled && !requestId) {
    return (
      <Screen padded={false} edges={["top", "bottom"]}>
        <SmartHeader title="Your handwritten list" />
        <SectionClosed status={sectionStatus} />
      </Screen>
    );
  }
  if (!store && !requestId) {
    return (
      <Screen padded={false} edges={["top", "bottom"]}>
        <SmartHeader title="Your handwritten list" />
        <View style={s.gate}>
          <Ionicons name={b2b ? "storefront-outline" : "location-outline"} size={48} color={c.mintInk} />
          <Typography tone="muted" center>
            {b2b ? "Choose a wholesale shop on the home screen first, then send it your list." : "We need a delivery location that RationMart serves before you can send your list."}
          </Typography>
          <Button title={b2b ? "Choose a shop" : "Change location"} onPress={() => (b2b ? router.dismissTo("/(tabs)") : router.push("/location"))} />
        </View>
      </Screen>
    );
  }

  const storeName = store?.name ?? "your store";
  const firstUri = photos[0]?.uri ?? signedPhoto.data ?? null;

  // ----- After sending: the steps and the messages -----------------------------------------------
  if (requestId && request && request.step !== "choose") {
    return (
      <Screen padded={false} edges={["top"]}>
        <SmartHeader title="Your handwritten list" />
        <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}>
          <View style={s.scroll}>
            <PhotoProgress request={request} storeName={storeName} onChanged={() => void mine.refetch()} />
            {request.status === "pending" ? (
              <Button title="Cancel this list" variant="ghost" size="sm" loading={discard.isPending} onPress={() =>
                Alert.alert("Cancel this list?", "The store stops working on it.", [{ text: "Keep it", style: "cancel" }, { text: "Cancel list", style: "destructive", onPress: () => discard.mutate() }])} />
            ) : null}
          </View>
          <Closing title="However you like to shop, we're listening." />
        </ScrollView>
      </Screen>
    );
  }

  // ----- A draft: the AI's soft guesses, Send to my store, or fix it yourself ------------------------
  if (requestId && (request?.step === "choose" || readList.isSuccess)) {
    const work = lines ?? [];
    const guessed = work.length > 0;
    const error = sendDraft.error ? describePhotoCallError(sendDraft.error) : addFixed.error ? (addFixed.error as Error).message : discard.error ? describePhotoCallError(discard.error) : null;
    return (
      <Screen padded={false} edges={["top"]} keyboard>
        <SmartHeader title="Your handwritten list" />
        <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} keyboardShouldPersistTaps="handled">
          <View style={s.scroll}>
            <Card style={[s.featured, { gap: 12 }]}>
              <View style={s.eyebrowRow}>
                <Text style={s.eyebrow}>YOUR HANDWRITTEN LIST</Text>
                {guessed ? <AiBadge report={{ feature: "photo_reading", asked: "(a photo of a list)", recommendationId: readings?.ids.find((x): x is string => !!x) ?? null,
                  answer: () => work.map((l) => `${l.n}. ${l.written || "(not read)"} → ${l.candidates.find((x) => x.product_id === l.productId)?.name ?? "no guess"}`).join("\n") }} /> : null}
              </View>
              {guessed ? (
                <ListGuesses lines={work} photoUri={firstUri} />
              ) : (
                <View style={{ gap: 4 }}>
                  <Typography variant="heading" weight="heavy">Your list is ready to send</Typography>
                  <Typography variant="label" tone="muted">{readError ?? "Our store team reads every list by eye."}</Typography>
                </View>
              )}
              <View style={s.calm}>
                <Typography variant="label"><Typography variant="label" weight="heavy">Not sure? No problem. </Typography>Our store team will read your list and call you to confirm before packing.</Typography>
              </View>
              <Button title="Send to my store" size="lg" fullWidth loading={sendDraft.isPending} onPress={() => sendDraft.mutate()} />
              {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
              {guessed ? (
                <>
                  <Typography variant="label" weight="heavy" style={{ marginTop: 4 }}>Or fix it yourself and add to cart</Typography>
                  <View style={s.tiles}>
                    <Pressable onPress={() => setFixMode(fixMode === "chat" ? null : "chat")} style={[s.tile, fixMode === "chat" && s.tileOn]} accessibilityRole="button" accessibilityState={{ selected: fixMode === "chat" }}>
                      <View style={s.tileHead}><Ionicons name="chatbubble-ellipses-outline" size={18} color={c.primaryInk} /><Text style={s.tileTitle}>Fix with AI chat</Text></View>
                      <Text style={s.tileLine}>Just tell it: “the last one is ajwain, not agarbatti”</Text>
                    </Pressable>
                    <Pressable onPress={() => setFixMode(fixMode === "hand" ? null : "hand")} style={[s.tile, fixMode === "hand" && s.tileOn]} accessibilityRole="button" accessibilityState={{ selected: fixMode === "hand" }}>
                      <View style={s.tileHead}><Ionicons name="create-outline" size={18} color={c.primaryInk} /><Text style={s.tileTitle}>Fix by yourself</Text></View>
                      <Text style={s.tileLine}>Change any item, size or quantity; remove what you don&apos;t need</Text>
                    </Pressable>
                  </View>
                  {fixMode === "chat" && store ? (
                    <FixWithChat storeId={store.id} requestId={requestId} lines={work}
                      onLines={(next, id) => { setLines(next); if (id) setFixIds((f) => [...f, id]); }}
                      onAdd={(final, id) => addFixed.mutate({ final, fixId: id })} adding={addFixed.isPending} />
                  ) : null}
                  {fixMode === "hand" && store ? (
                    <FixByHand storeId={store.id} lines={work} onLines={setLines} onAdd={() => addFixed.mutate({ final: work })} adding={addFixed.isPending} />
                  ) : null}
                </>
              ) : null}
            </Card>
            <Button title="Discard this list" variant="ghost" size="sm" loading={discard.isPending} onPress={() => discard.mutate()} />
          </View>
          <Closing title="However you like to shop, we're listening." />
        </ScrollView>
      </Screen>
    );
  }

  if (requestId && !request) {
    return (
      <Screen padded={false} edges={["top"]}>
        <SmartHeader title="Your handwritten list" />
        <View style={s.gate}>
          {mine.isError ? (
            <>
              <Typography tone="muted" center>{describePhotoCallError(mine.error)}</Typography>
              <Button title="Try again" onPress={() => void mine.refetch()} />
            </>
          ) : <Typography tone="muted" center>Opening your list…</Typography>}
        </View>
      </Screen>
    );
  }

  // ----- Snap the list ------------------------------------------------------------------------
  const busy = readList.isPending || sendNow.isPending;
  const startError = readList.error ?? sendNow.error;
  return (
    <Screen padded={false} edges={["top"]} keyboard>
      <SmartHeader title="Your handwritten list" />
      <ScrollView contentContainerStyle={{ paddingBottom: 170 + insets.bottom }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={s.scroll}>
          <Card tone="cream" style={{ gap: 6 }}>
            <View style={s.eyebrowRow}>
              <Text style={s.eyebrow}>YOUR HANDWRITTEN LIST</Text>
              {readingOn ? <AiBadge /> : null}
            </View>
            <Typography variant="heading" weight="heavy">Got a handwritten list? Just snap it.</Typography>
            <Typography variant="label" tone="muted">
              {readingOn
                ? `We take a gentle first look so you can check it, then ${storeName} reads it and calls you to confirm before packing.`
                : `${storeName} reads your list and calls you to confirm before packing. You check the bill and accept it before anything is final.`}
            </Typography>
          </Card>

          {sectionStatus && !sectionStatus.has_access ? <InviteOnlyNotice status={sectionStatus} /> : null}
          {needsBusiness && business.isSuccess ? <BusinessProfileCard footer="B2B orders need your business name. Save it once and it is used for every B2B order." /> : null}

          <Text style={s.heading}>Photos (up to {MAX_PHOTOS})</Text>
          {photos.length ? (
            <View style={s.thumbs}>
              {photos.map((p, i) => (
                <View key={p.uri}>
                  <Image source={{ uri: p.uri }} cachePolicy="memory" style={s.thumb} contentFit="cover" accessibilityLabel={`List photo ${i + 1}`} />
                  {/* Inside the thumbnail: Android ignores taps outside a parent's bounds. */}
                  <Pressable onPress={() => setPhotos(photos.filter((_, j) => j !== i))} hitSlop={8} style={s.remove} accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`}>
                    <Ionicons name="close" size={16} color={c.onPrimary} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          <View style={s.pickRow}>
            <Button title="Take a photo" variant="secondary" left={<Ionicons name="camera-outline" size={18} color={c.primaryInk} />} disabled={photos.length >= MAX_PHOTOS} onPress={() => void pick("camera")} style={{ flex: 1 }} />
            <Button title="From gallery" variant="secondary" left={<Ionicons name="images-outline" size={18} color={c.primaryInk} />} disabled={photos.length >= MAX_PHOTOS} onPress={() => void pick("library")} style={{ flex: 1 }} />
          </View>

          {twoDay ? (
            <>
              <Text style={s.heading}>Delivery slot</Text>
              {slots.data && slots.data.length === 0 ? <Typography tone="muted">No slots are open right now. Please check again later.</Typography> : null}
              <View style={s.options}>
                {slots.data?.map((sl) => (
                  <OptionCard key={sl.slot_start} icon="calendar-outline" title={formatSlot(sl)} subtitle={slotLabel(sl)} selected={slot === sl.slot_start} disabled={sl.remaining < 1} onPress={() => setSlot(sl.slot_start)} />
                ))}
              </View>
            </>
          ) : null}

          <Text style={s.heading}>Deliver to</Text>
          <OptionCard
            icon="location-outline"
            title={location ? location.label : "Choose address"}
            subtitle={addressId ? location?.line1 : "Save an address with your house or flat number"}
            selected={!!addressId}
            onPress={() => router.push("/location")}
            right={<Typography variant="label" weight="semibold" tone="primary">Change</Typography>}
          />
          {!addressId ? <Button title="Add house / flat details" variant="ghost" fullWidth onPress={() => router.push("/location/form")} /> : null}

          <Text style={s.heading}>Payment</Text>
          <View style={s.options}>
            {codOff && dues.data ? <Typography variant="label" tone="danger">{codBlockedText(dues.data)}</Typography> : null}
            {codOff ? null : <OptionCard icon="cash-outline" title="Pay on delivery" subtitle="Cash or UPI when the order arrives" selected={pay === "cod"} onPress={() => setPay("cod")} />}
            {onlineOk ? <OptionCard icon="phone-portrait-outline" title="Pay online when I accept the bill" subtitle="UPI first; cards and netbanking too" selected={pay === "upi"} onPress={() => setPay("upi")} /> : null}
          </View>

          <Text style={s.heading}>Note</Text>
          <TextField accessibilityLabel="Note for the store" placeholder="Anything we should know? (brands you prefer, substitutes)" value={note} onChangeText={setNote} maxLength={300} multiline />
        </View>
      </ScrollView>

      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        {startError ? (
          <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{readList.error ? describeAiError(readList.error) : coerceOrderError(sendNow.error)}</Typography>
        ) : !photos.length ? (
          <Typography variant="caption" tone="muted">Add a photo of your list to go on.</Typography>
        ) : twoDay && !slot ? (
          <Typography variant="caption" tone="muted">Choose a delivery slot.</Typography>
        ) : readingOn ? (
          <Typography variant="caption" tone="muted">Nothing goes to the store until you say so.</Typography>
        ) : null}
        <Button
          title={readingOn ? "Check my list" : "Send to my store"}
          size="lg"
          fullWidth
          loading={busy}
          disabled={!canStart && !!addressId}
          onPress={() => {
            if (!addressId) {
              Alert.alert("Save your address", "We need a saved address with your house or flat number to deliver.", [
                { text: "Cancel", style: "cancel" },
                { text: "Add address", onPress: () => router.push("/location/form") },
              ]);
              return;
            }
            if (readingOn) readList.mutate();
            else sendNow.mutate();
          }}
        />
      </View>
    </Screen>
  );
}
