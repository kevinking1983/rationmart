import Ionicons from "@expo/vector-icons/Ionicons";
import { describeAiError, describePhotoCallError, formatSlot, isVisionUnavailable, slotLabel, type PhotoReading } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { deletePickerCopies } from "@/lib/pickerCopies";
import { usePaymentOptions } from "@/lib/payments";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { usePendingPhoto } from "@/stores/pendingPhoto";
import { word } from "@ration/shared/src/words";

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
  // leftovers build (point 24): the picker's copies on the phone go when the screen closes (sent or not; a sent
  // list is in the store's storage) and when a photo is removed.
  const keptPhotos = useRef(photos);
  useEffect(() => {
    keptPhotos.current = photos;
  }, [photos]);
  useEffect(() => () => deletePickerCopies(keptPhotos.current.map((p) => p.uri)), []);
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
      addQuantities(picked.flatMap((l) => (byId.get(l.productId) ? [{ product: byId.get(l.productId)!, quantity: l.packs }] : [])), store.id, { from: "list", list: "photo" });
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
        <SmartHeader title={word("photoOrder.yourHandwrittenList")} />
        <SectionClosed status={sectionStatus} />
      </Screen>
    );
  }
  if (!store && !requestId) {
    return (
      <Screen padded={false} edges={["top", "bottom"]}>
        <SmartHeader title={word("photoOrder.yourHandwrittenList")} />
        <View style={s.gate}>
          <Ionicons name={b2b ? "storefront-outline" : "location-outline"} size={48} color={c.mintInk} />
          <Typography tone="muted" center>
            {b2b ? word("photoOrder.chooseAWholesaleShop") : word("photoOrder.weNeedADelivery")}
          </Typography>
          <Button title={b2b ? word("common.chooseAShop") : word("common.changeLocation")} onPress={() => (b2b ? router.dismissTo("/(tabs)") : router.push("/location"))} />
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
        <SmartHeader title={word("photoOrder.yourHandwrittenList")} />
        <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}>
          <View style={s.scroll}>
            <PhotoProgress request={request} storeName={storeName} onChanged={() => void mine.refetch()} />
            {request.status === "pending" ? (
              <Button title={word("photoOrder.cancelThisList")} variant="ghost" size="sm" loading={discard.isPending} onPress={() =>
                Alert.alert(word("photoOrder.cancelThisList2"), word("photoOrder.theStoreStopsWorking"), [{ text: word("common.keepIt"), style: "cancel" }, { text: word("photoOrder.cancelList"), style: "destructive", onPress: () => discard.mutate() }])} />
            ) : null}
          </View>
          <Closing title={word("common.howeverYouLikeTo")} />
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
        <SmartHeader title={word("photoOrder.yourHandwrittenList")} />
        <ScrollView contentContainerStyle={{ paddingBottom: 24 + insets.bottom }} keyboardShouldPersistTaps="handled">
          <View style={s.scroll}>
            <Card style={[s.featured, { gap: 12 }]}>
              <View style={s.eyebrowRow}>
                <Text style={s.eyebrow}>{word("common.yourHandwrittenList")}</Text>
                {guessed ? <AiBadge report={{ feature: "photo_reading", asked: word("photoOrder.aPhotoOfA"), recommendationId: readings?.ids.find((x): x is string => !!x) ?? null,
                  answer: () => work.map((l) => `${l.n}. ${l.written || "(not read)"} → ${l.candidates.find((x) => x.product_id === l.productId)?.name ?? "no guess"}`).join("\n") }} /> : null}
              </View>
              {guessed ? (
                <ListGuesses lines={work} photoUri={firstUri} />
              ) : (
                <View style={{ gap: 4 }}>
                  <Typography variant="heading" weight="heavy">{word("photoOrder.yourListIsReady")}</Typography>
                  <Typography variant="label" tone="muted">{readError ?? word("photoOrder.ourStoreTeamReads")}</Typography>
                </View>
              )}
              <View style={s.calm}>
                <Typography variant="label"><Typography variant="label" weight="heavy">{word("photoOrder.notSureNoProblem2")}</Typography>{word("common.ourStoreTeamWill")}</Typography>
              </View>
              <Button title={word("photoOrder.sendToMyStore")} size="lg" fullWidth loading={sendDraft.isPending} onPress={() => sendDraft.mutate()} />
              {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
              {guessed ? (
                <>
                  <Typography variant="label" weight="heavy" style={{ marginTop: 4 }}>{word("photoOrder.orFixItYourself")}</Typography>
                  <View style={s.tiles}>
                    <Pressable onPress={() => setFixMode(fixMode === "chat" ? null : "chat")} style={[s.tile, fixMode === "chat" && s.tileOn]} accessibilityRole="button" accessibilityState={{ selected: fixMode === "chat" }}>
                      <View style={s.tileHead}><Ionicons name="chatbubble-ellipses-outline" size={18} color={c.primaryInk} /><Text style={s.tileTitle}>{word("photoOrder.fixWithAiChat")}</Text></View>
                      <Text style={s.tileLine}>{word("photoOrder.justTellItThe")}</Text>
                    </Pressable>
                    <Pressable onPress={() => setFixMode(fixMode === "hand" ? null : "hand")} style={[s.tile, fixMode === "hand" && s.tileOn]} accessibilityRole="button" accessibilityState={{ selected: fixMode === "hand" }}>
                      <View style={s.tileHead}><Ionicons name="create-outline" size={18} color={c.primaryInk} /><Text style={s.tileTitle}>{word("photoOrder.fixByYourself")}</Text></View>
                      <Text style={s.tileLine}>{word("photoOrder.changeAnyItemSize")}</Text>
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
            <Button title={word("photoOrder.discardThisList")} variant="ghost" size="sm" loading={discard.isPending} onPress={() => discard.mutate()} />
          </View>
          <Closing title={word("common.howeverYouLikeTo")} />
        </ScrollView>
      </Screen>
    );
  }

  if (requestId && !request) {
    return (
      <Screen padded={false} edges={["top"]}>
        <SmartHeader title={word("photoOrder.yourHandwrittenList")} />
        <View style={s.gate}>
          {mine.isError ? (
            <>
              <Typography tone="muted" center>{describePhotoCallError(mine.error)}</Typography>
              <Button title={word("common.tryAgain")} onPress={() => void mine.refetch()} />
            </>
          ) : <Typography tone="muted" center>{word("photoOrder.openingYourList")}</Typography>}
        </View>
      </Screen>
    );
  }

  // ----- Snap the list ------------------------------------------------------------------------
  const busy = readList.isPending || sendNow.isPending;
  const startError = readList.error ?? sendNow.error;
  return (
    <Screen padded={false} edges={["top"]} keyboard>
      <SmartHeader title={word("photoOrder.yourHandwrittenList")} />
      <ScrollView contentContainerStyle={{ paddingBottom: 170 + insets.bottom }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={s.scroll}>
          <Card tone="cream" style={{ gap: 6 }}>
            <View style={s.eyebrowRow}>
              <Text style={s.eyebrow}>{word("common.yourHandwrittenList")}</Text>
              {readingOn ? <AiBadge /> : null}
            </View>
            <Typography variant="heading" weight="heavy">{word("common.gotAHandwrittenList")}</Typography>
            <Typography variant="label" tone="muted">
              {readingOn
                ? word("photoOrder.weTakeAGentleFirst", { storeName })
                : word("photoOrder.readsYourListAnd", { storeName })}
            </Typography>
          </Card>

          {sectionStatus && !sectionStatus.has_access ? <InviteOnlyNotice status={sectionStatus} /> : null}
          {needsBusiness && business.isSuccess ? <BusinessProfileCard footer={word("photoOrder.b2bOrdersNeedYourBusiness")} /> : null}

          <Text style={s.heading}>{word("photoOrder.photosUpTo")}{MAX_PHOTOS})</Text>
          {photos.length ? (
            <View style={s.thumbs}>
              {photos.map((p, i) => (
                <View key={p.uri}>
                  <Image source={{ uri: p.uri }} cachePolicy="memory" style={s.thumb} contentFit="cover" accessibilityLabel={word("photoOrder.listPhoto", { value: i + 1 })} />
                  {/* Inside the thumbnail: Android ignores taps outside a parent's bounds. */}
                  <Pressable onPress={() => { deletePickerCopies([p.uri]); setPhotos(photos.filter((_, j) => j !== i)); }} hitSlop={8} style={s.remove} accessibilityRole="button" accessibilityLabel={word("common.removePhoto", { value: i + 1 })}>
                    <Ionicons name="close" size={16} color={c.onPrimary} />
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}
          <View style={s.pickRow}>
            <Button title={word("common.takeAPhoto")} variant="secondary" left={<Ionicons name="camera-outline" size={18} color={c.primaryInk} />} disabled={photos.length >= MAX_PHOTOS} onPress={() => void pick("camera")} style={{ flex: 1 }} />
            <Button title={word("common.fromGallery")} variant="secondary" left={<Ionicons name="images-outline" size={18} color={c.primaryInk} />} disabled={photos.length >= MAX_PHOTOS} onPress={() => void pick("library")} style={{ flex: 1 }} />
          </View>

          {twoDay ? (
            <>
              <Text style={s.heading}>{word("common.deliverySlot")}</Text>
              {slots.data && slots.data.length === 0 ? <Typography tone="muted">{word("common.noSlotsAreOpen")}</Typography> : null}
              <View style={s.options}>
                {slots.data?.map((sl) => (
                  <OptionCard key={sl.slot_start} icon="calendar-outline" title={formatSlot(sl)} subtitle={slotLabel(sl)} selected={slot === sl.slot_start} disabled={sl.remaining < 1} onPress={() => setSlot(sl.slot_start)} />
                ))}
              </View>
            </>
          ) : null}

          <Text style={s.heading}>{word("photoOrder.deliverTo")}</Text>
          <OptionCard
            icon="location-outline"
            title={location ? location.label : word("common.chooseAddress")}
            subtitle={addressId ? location?.line1 : word("photoOrder.saveAnAddressWith")}
            selected={!!addressId}
            onPress={() => router.push("/location")}
            right={<Typography variant="label" weight="semibold" tone="primary">{word("common.change")}</Typography>}
          />
          {!addressId ? <Button title={word("photoOrder.addHouseFlatDetails")} variant="ghost" fullWidth onPress={() => router.push("/location/form")} /> : null}

          <Text style={s.heading}>{word("common.payment")}</Text>
          <View style={s.options}>
            {codOff && dues.data ? <Typography variant="label" tone="danger">{codBlockedText(dues.data)}</Typography> : null}
            {codOff ? null : <OptionCard icon="cash-outline" title={word("common.payOnDelivery")} subtitle={word("common.cashOrUpiWhen")} selected={pay === "cod"} onPress={() => setPay("cod")} />}
            {onlineOk ? <OptionCard icon="phone-portrait-outline" title={word("photoOrder.payOnlineWhenI")} subtitle={word("common.upiFirstCardsAnd")} selected={pay === "upi"} onPress={() => setPay("upi")} /> : null}
          </View>

          <Text style={s.heading}>{word("photoOrder.note")}</Text>
          <TextField accessibilityLabel={word("photoOrder.noteForTheStore")} placeholder={word("photoOrder.anythingWeShouldKnow")} value={note} onChangeText={setNote} maxLength={300} multiline />
        </View>
      </ScrollView>

      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        {startError ? (
          <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{readList.error ? describeAiError(readList.error) : coerceOrderError(sendNow.error)}</Typography>
        ) : !photos.length ? (
          <Typography variant="caption" tone="muted">{word("photoOrder.addAPhotoOf")}</Typography>
        ) : twoDay && !slot ? (
          <Typography variant="caption" tone="muted">{word("common.chooseADeliverySlot")}</Typography>
        ) : readingOn ? (
          <Typography variant="caption" tone="muted">{word("photoOrder.nothingGoesToThe")}</Typography>
        ) : null}
        <Button
          title={readingOn ? word("photoOrder.checkMyList") : word("photoOrder.sendToMyStore")}
          size="lg"
          fullWidth
          loading={busy}
          disabled={!canStart && !!addressId}
          onPress={() => {
            if (!addressId) {
              Alert.alert(word("common.saveYourAddress"), word("common.weNeedASaved"), [
                { text: word("common.cancel"), style: "cancel" },
                { text: word("common.addAddress"), onPress: () => router.push("/location/form") },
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
