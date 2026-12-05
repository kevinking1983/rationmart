import { morningClockText, itemsLine, MORNING_BOOKING_LABEL, morningDate, patternLabel, type MorningBooking, type MorningDay } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button, Card, Screen, Tag, Typography } from "@/components/ui";
import { morningApi, useMyMornings } from "@/lib/api/morning";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const refundTo = (d: string) => (d === "original" ? "back to how you paid" : d === "wallet" ? "to your wallet" : d === "coupon" ? "as a coupon" : "back to you");

/**
 * Account › Morning deliveries (0144, morning build): the booking now (count, done, to come, when it
 * ends, free delivery), each morning's items, this morning's photo at the door, "Something missing or
 * not fresh?" (Help on that morning's order: refunded for that item and day), refunds, the message
 * before it ends, earlier bookings and Book again. Nothing renews by itself.
 */
export default function MorningAccountScreen() {
  const s = useStyles();
  const { colors: c, easyMode } = useTheme();
  const mine = useMyMornings();
  const [photo, setPhoto] = useState<MorningDay | null>(null);
  const bookings = mine.data?.bookings ?? [];
  const now = bookings.find((b) => b.status === "active") ?? null;
  const earlier = bookings.filter((b) => b !== now && b.status !== "pending_payment");
  const lastDone = now ? [...now.days].reverse().find((d) => d.status === "delivered" || d.status === "not_reached") ?? null : null;
  const refunds = bookings.flatMap((b) => b.days.flatMap((d) => d.refunds.map((r) => ({ ...r, on_date: d.on_date }))));
  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: word("common.morningDeliveries2") }} />
      {mine.isLoading ? <ActivityIndicator color={c.primaryInk} style={s.loading} accessibilityLabel={word("common.loading")} /> : null}
      {mine.isError ? (
        <View style={s.center}>
          <Typography tone="muted" center>{word("account.couldNotLoadYourMorning")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void mine.refetch()} />
        </View>
      ) : null}
      {mine.data ? (
        <ScrollView contentContainerStyle={s.list}>
          {now ? <NowCard b={now} /> : (
            <Card tone="cream">
              <Typography variant="heading" accessibilityRole="header">{word("common.milkCurdBreadEggs")}</Typography>
              <Typography variant="caption" tone="muted">{morningClockText(mine.data.window_from)}{word("account.to")}{morningClockText(mine.data.window_to)}{word("account.leftInABag")}{morningClockText(mine.data.cutoff)}{word("account.theNightBefore")}</Typography>
              <Button title={word("account.bookMorningDeliveries")} variant="accent" onPress={() => router.push("/account/morning-book")} style={s.top} />
            </Card>
          )}
          {lastDone ? (
            <Card>
              <Typography variant="micro" tone="muted">{morningDate(lastDone.on_date).toUpperCase()}</Typography>
              {lastDone.status === "delivered" ? (
                <>
                  <Typography variant="label" weight="heavy">{word("account.leftAtYourDoor")}{lastDone.photo_at ? word("account.at2", { value: new Date(lastDone.photo_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) }) : ""}</Typography>
                  <Typography variant="caption" tone="muted">{lastDone.rider ? word("account.by", { rider: lastDone.rider }) : ""}{word("account.inABagAt")}{now?.address.line1}</Typography>
                  {lastDone.photo_path ? <Button title={word("account.seeThePhoto")} variant="ghost" onPress={() => setPhoto(lastDone)} /> : null}
                </>
              ) : <Typography variant="label">{word("account.theRiderCouldNot")}</Typography>}
              {lastDone.order_id ? <Button title={word("account.somethingMissingOrNot")} variant="secondary" onPress={() => router.push({ pathname: "/help/new", params: { orderId: lastDone.order_id! } })} /> : null}
            </Card>
          ) : null}
          {refunds.length ? (
            <Card>
              <Typography variant="micro" tone="muted">{word("account.refunds")}</Typography>
              {refunds.map((r, i) => (
                <View key={i} style={s.line}>
                  <Typography variant="label" style={s.flex}>{r.items ? `${r.items} · ` : ""}{morningDate(r.on_date)}</Typography>
                  <Typography variant="label" tone="mint">{formatInr(r.amount)} {refundTo(r.destination)}</Typography>
                </View>
              ))}
            </Card>
          ) : null}
          {now && !easyMode ? (
            <Card tone="mint">
              <Typography variant="micro" tone="mint">{word("account.theMessageBeforeIt")}</Typography>
              <Typography variant="caption">{word("account.oneMessageTwoDaysBefore")}</Typography>
            </Card>
          ) : null}
          {earlier.length ? (
            <View style={s.block}>
              <Typography variant="label" weight="heavy">{word("account.earlierBookings")}</Typography>
              {earlier.map((b) => (
                <Pressable key={b.id} onPress={() => router.push({ pathname: "/account/morning-calendar", params: { id: b.id } })} style={s.row} accessibilityRole="button">
                  <View style={s.flex}>
                    <Typography variant="label" weight="heavy">{b.deliveries === 1 ? word("account.n1Day") : b.deliveries === 3 && b.first_booking ? word("account.n3DayTrial") : word("account.deliveries2", { deliveries: b.deliveries })}</Typography>
                    <Typography variant="caption" tone="muted">{b.days[0] ? morningDate(b.days[0].on_date) : ""}{b.last_date ? word("account.to2", { last_date: morningDate(b.last_date) }) : ""} · {MORNING_BOOKING_LABEL[b.status]}</Typography>
                  </View>
                  <Typography variant="label">{formatInr(b.payments.filter((p) => p.status === "captured").reduce((n, p) => n + p.amount, 0))}</Typography>
                </Pressable>
              ))}
            </View>
          ) : null}
          {now || earlier.length ? <Button title={mine.data.first_booking ? word("account.bookMorningDeliveries") : word("account.bookAgain10Or")} variant="secondary" onPress={() => router.push("/account/morning-book")} /> : null}
        </ScrollView>
      ) : null}
      <PhotoModal day={photo} onClose={() => setPhoto(null)} />
    </Screen>
  );
}

function NowCard({ b }: { b: MorningBooking }) {
  const s = useStyles();
  return (
    <Card>
      <View style={s.line}>
        <Typography variant="micro" tone="muted">{word("account.now")}</Typography>
        {b.fee_per_morning === 0 ? <Tag label={word("account.freeDelivery")} tone="mint" /> : null}
      </View>
      <Typography variant="heading" accessibilityRole="header">{b.deliveries}{word("account.deliveries")}{patternLabel(b.pattern).toLowerCase()}</Typography>
      <Typography variant="caption" tone="muted">
        {b.done}{word("account.done")}{b.to_come}{word("account.toCome")}{b.last_date ? word("account.ends", { last_date: morningDate(b.last_date) }) : ""}
        {b.days.filter((d) => d.kind === "extra" && d.status !== "skipped").map((d) => ` · extra day ${morningDate(d.on_date)}`).join("")}
      </Typography>
      <Typography variant="label">{word("account.eachMorning3")}{itemsLine(b.items)} · {formatInr(b.items.reduce((n, i) => n + i.unit_price * i.quantity, 0))}</Typography>
      <View style={s.actions}>
        <Button title={word("account.openTheCalendar")} onPress={() => router.push({ pathname: "/account/morning-calendar", params: { id: b.id } })} />
        <Button title={word("account.changeItems")} variant="secondary" onPress={() => router.push({ pathname: "/account/morning-calendar", params: { id: b.id, panel: "more" } })} />
      </View>
    </Card>
  );
}

function PhotoModal({ day, onClose }: { day: MorningDay | null; onClose: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const url = useQuery({ queryKey: ["morning-photo", day?.photo_path], queryFn: () => morningApi.customer.photoUrl(day!.photo_path!), enabled: !!day?.photo_path, staleTime: 5 * 60_000 });
  return (
    <Modal visible={!!day} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={word("common.closeThePhoto")}>
        {url.data ? <Image source={{ uri: url.data }} cachePolicy="memory" style={s.photo} contentFit="contain" accessibilityLabel={word("account.theRiderSPhotoOf")} /> : url.isLoading ? <ActivityIndicator color={c.onPrimary} /> : <Typography tone="onPrimary">{word("account.thePhotoCouldNot")}</Typography>}
        <Typography tone="onPrimary" variant="caption">{word("account.tapToClose")}</Typography>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    list: { padding: t.space.lg, gap: t.space.md, paddingBottom: 48 },
    loading: { marginTop: t.space.xl },
    center: { marginTop: t.space.xl, gap: t.space.md, alignItems: "center", paddingHorizontal: t.space.lg },
    top: { marginTop: t.space.sm, alignSelf: "flex-start" },
    line: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: t.space.sm },
    actions: { gap: t.space.sm, marginTop: t.space.sm },
    block: { gap: t.space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.md, padding: t.space.md, backgroundColor: c.card, borderRadius: t.radius.card, borderWidth: 1, borderColor: c.line, minHeight: t.touch },
    flex: { flex: 1 },
    backdrop: { flex: 1, backgroundColor: c.overlay, alignItems: "center", justifyContent: "center", gap: t.space.md, padding: t.space.lg },
    photo: { width: "100%", aspectRatio: 3 / 4, borderRadius: t.radius.card },
  }),
);
