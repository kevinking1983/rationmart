import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PickedThumbs, readPhotos, TicketPhoto, usePhotoPicker } from "@/components/support/SupportPhotos";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { fontSize, radius, spacing } from "@/constants/theme";
import { ordersApi } from "@/lib/api/orders";
import {
  describeSupportError,
  playbookLabel,
  supportApi,
  TICKET_STATUS_CUSTOMER,
  usePlaybooks,
  useSupportSettings,
  type SupportRefund,
  type Ticket,
  type TicketMessage,
} from "@/lib/api/support";
import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";
import { refundMethodText, refundSplitText } from "@ration/api";
import { formatInr, type PaymentMethod } from "@ration/shared";
import { goBack } from "@/lib/nav";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/** New messages arrive over realtime; status and refunds (not published) are polled. */
const POLL_MS = 15_000;

const stamp = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

const refundLine = (r: SupportRefund, method: PaymentMethod | null | undefined) =>
  r.destination === "wallet"
    ? word("help.toYourRationmartWallet")
    : r.destination === "original" && r.to_wallet
      // More than the online payment still held: the rest went back to the wallet it came from (0093).
      ? `${refundSplitText(r.amount - r.to_wallet, method, r.to_wallet)}${r.amount > r.to_wallet ? word("help.thePartIn5", { method: refundMethodText(method) }) : ""}`
    : r.destination === "original"
      ? word("help.toYourOriginalPayment")
      : r.destination === "coupon"
        ? word("help.asACouponIts")
        : word("help.byBankOrUpi", { value: r.reference ? word("help.reference", { reference: r.reference }) : "" });

function Bubble({ message }: { message: TicketMessage }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  if (message.author_kind === "system") {
    return <Typography variant="caption" tone="muted" center style={styles.system}>{message.body}</Typography>;
  }
  const mine = message.author_kind === "customer";
  return (
    <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
      {!mine ? <Typography variant="caption" weight="semibold" style={{ color: c.primaryInk }}>{word("help.rationmartSupport")}</Typography> : null}
      <Typography tone={mine ? "onPrimary" : "default"}>{message.body}</Typography>
      {message.attachments.length ? (
        <View style={styles.attachments}>
          {message.attachments.map((p) => <TicketPhoto key={p} path={p} size={84} />)}
        </View>
      ) : null}
      <Typography variant="caption" tone={mine ? "onPrimary" : "muted"} style={[styles.time, mine && { opacity: 0.8 }]}>{stamp(message.created_at)}</Typography>
    </View>
  );
}

/** 1-5 stars and an optional note once the request is resolved; read-only after rating. */
function RateHelp({ ticket, onRated }: { ticket: Ticket; onRated: () => void }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const [rating, setRating] = useState(0);
  const [note, setNote] = useState("");
  const rate = useMutation({ mutationFn: () => supportApi.rate(ticket.id, rating, note.trim()), onSuccess: onRated });

  if (ticket.rating) {
    return (
      <View style={styles.card}>
        <Typography variant="label" weight="semibold">{word("help.thanksForYourFeedback")}</Typography>
        <View style={styles.stars}>
          {[1, 2, 3, 4, 5].map((v) => <Ionicons key={v} name={v <= ticket.rating! ? "star" : "star-outline"} size={20} color={v <= ticket.rating! ? c.gold : c.muted} />)}
        </View>
        {ticket.rating_note ? <Typography variant="caption" tone="muted">{ticket.rating_note}</Typography> : null}
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Typography variant="heading">{word("help.howDidWeDo")}</Typography>
      <Typography variant="caption" tone="muted">{word("help.rateTheHelpYou")}</Typography>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((v) => (
          <Pressable key={v} onPress={() => setRating(v)} hitSlop={6} style={styles.star} accessibilityRole="radio" accessibilityLabel={word("common.rateOf5", { v })} accessibilityState={{ selected: v === rating }}>
            <Ionicons name={v <= rating ? "star" : "star-outline"} size={32} color={v <= rating ? c.gold : c.muted} />
          </Pressable>
        ))}
      </View>
      {rating ? (
        <>
          <TextField placeholder={word("help.anythingToAddOptional")} value={note} onChangeText={setNote} maxLength={500} multiline />
          <Button title={word("common.sendRating")} size="sm" fullWidth loading={rate.isPending} onPress={() => rate.mutate()} style={{ marginTop: spacing.sm }} />
        </>
      ) : null}
      {rate.error ? <Typography variant="caption" tone="danger">{describeSupportError(rate.error)}</Typography> : null}
    </View>
  );
}

export default function HelpRequestScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  const scroll = useRef<ScrollViewInstance>(null);

  const ticket = useQuery({ queryKey: queryKeys.supportTicket(id), queryFn: () => supportApi.get(id), enabled: !!id, refetchInterval: POLL_MS });
  const playbooks = usePlaybooks();
  const firstResponse = useSupportSettings().data?.first_response_minutes;
  const t = ticket.data?.ticket;
  const refunds = ticket.data?.refunds ?? [];
  const orderId = t?.order_id ?? null;
  const order = useQuery({ queryKey: queryKeys.order(orderId ?? ""), queryFn: () => ordersApi.get(orderId!), enabled: !!orderId });

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.supportTicket(id) });
    void qc.invalidateQueries({ queryKey: queryKeys.supportTickets(userId) });
  };

  // Keep Help and support's list in step with what polling finds, and the wallet balance with refunds.
  const status = t?.status;
  useEffect(() => {
    if (status) void qc.invalidateQueries({ queryKey: queryKeys.supportTickets(userId) });
  }, [status, qc, userId]);
  // Live replies: support_messages is in the realtime publication and RLS hides internal notes.
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`support-ticket-${id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages", filter: `ticket_id=eq.${id}` }, () => {
        void qc.invalidateQueries({ queryKey: queryKeys.supportTicket(id) });
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [id, qc]);
  const refundCount = refunds.length;
  useEffect(() => {
    if (refundCount) void useAuth.getState().refreshProfile();
  }, [refundCount]);

  const [text, setText] = useState("");
  const photos = usePhotoPicker();
  const reply = useMutation({
    mutationFn: async () => {
      const body = text.trim() || (photos.photos.length ? word("help.photoAttached") : "");
      if (!body) throw new Error("Write a message.");
      await supportApi.reply(userId, id, body, await readPhotos(photos.photos));
    },
    onSuccess: () => {
      setText("");
      photos.clear();
      refresh();
    },
  });

  const back = () => goBack("/account/support");
  const seenMessages = useRef(-1);
  const done = t?.status === "resolved" || t?.status === "closed";
  const canSend = (!!text.trim() || photos.photos.length > 0) && !reply.isPending;
  const playbook = playbooks.data?.find((p) => p.category === t?.category);

  return (
    <Screen padded={false} edges={["top"]} keyboard>
      <View style={styles.header}>
        <Pressable onPress={back} hitSlop={12} style={styles.iconButton} accessibilityRole="button" accessibilityLabel={word("common.back")}>
          <Ionicons name="arrow-back" size={24} color={c.ink} />
        </Pressable>
        <Typography variant="heading" accessibilityRole="header">{t ? word("help.helpRequest2", { ticket_number: t.ticket_number }) : word("help.helpRequest")}</Typography>
        <View style={styles.iconButton} />
      </View>

      {ticket.isLoading ? (
        <ActivityIndicator color={c.primaryInk} style={{ marginTop: spacing.xxl }} accessibilityLabel={word("common.loading")} />
      ) : ticket.isError ? (
        <View style={styles.notice}>
          <Typography tone="muted" center>{word("help.couldNotLoadThis")}</Typography>
          <Button title={word("common.tryAgain")} onPress={() => void ticket.refetch()} />
        </View>
      ) : !t || !ticket.data ? (
        <Typography tone="muted" center style={{ marginTop: spacing.xxl }}>{word("help.weCouldNotFind")}</Typography>
      ) : (
        <>
          <ScrollView
            ref={scroll}
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => {
              // Follow new messages, not every size change (typing a rating note must not jump the page).
              const count = ticket.data?.messages.length ?? 0;
              if (count !== seenMessages.current) {
                seenMessages.current = count;
                scroll.current?.scrollToEnd({ animated: false });
              }
            }}
          >
            <View style={styles.card}>
              <Typography variant="heading">{playbookLabel(playbooks.data, t.category)}</Typography>
              <View style={styles.statusRow}>
                <View style={[styles.dot, { backgroundColor: done ? c.mintInk : t.status === "waiting_customer" ? c.gold : c.primaryInk }]} />
                <Typography variant="label" weight="semibold">{TICKET_STATUS_CUSTOMER[t.status]}</Typography>
              </View>
              {t.status === "new" ? (
                <Typography variant="caption" tone="muted">{word("help.aMemberOfOur")}{firstResponse ? word("help.usuallyWithinMinutes", { firstResponse }) : ""}.</Typography>
              ) : null}
              {orderId ? (
                <Pressable onPress={() => router.push({ pathname: "/order/[id]", params: { id: orderId } })} style={styles.orderLink}>
                  <Ionicons name="receipt-outline" size={16} color={c.primaryInk} />
                  <Typography variant="label" weight="semibold" style={{ color: c.primaryInk }}>{word("common.order2")}{order.data?.order_number ?? "…"}</Typography>
                  <Ionicons name="chevron-forward" size={14} color={c.primaryInk} />
                </Pressable>
              ) : null}
              <Typography variant="caption" tone="muted">
                {word("help.raised")}{stamp(t.created_at)}
                {playbook?.remedy.kind === "refund" ? word("help.refunds", { value: t.refund_preference === "wallet" ? word("help.toYourRationmartWallet") : t.refund_preference === "coupon" ? word("help.asACoupon") : word("help.backToHowYou") }) : ""}
              </Typography>
              {refunds.length ? (
                <View style={styles.refunds}>
                  {refunds.map((r) => (
                    <View key={r.id} style={styles.refund}>
                      <Ionicons name="checkmark-circle" size={18} color={c.mintInk} />
                      <Typography variant="label" style={{ flex: 1 }}>
                        <Typography variant="label" weight="bold">{formatInr(r.amount)}</Typography>{word("help.refunded")}{r.destination === "original" && r.to_wallet ? ":" : ""} {refundLine(r, order.data?.payment_method)} · {stamp(r.created_at)}
                      </Typography>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            {ticket.data.messages.map((m) => <Bubble key={m.id} message={m} />)}

            {done ? <RateHelp ticket={t} onRated={refresh} /> : null}
          </ScrollView>

          {t.status === "closed" ? (
            <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
              <Typography variant="caption" tone="muted" center>{word("help.thisRequestIsClosed")}</Typography>
              <Button title={word("common.newHelpRequest")} variant="secondary" fullWidth onPress={() => router.push(orderId ? { pathname: "/help/new", params: { orderId } } : "/help/new")} />
            </View>
          ) : (
            <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
              <PickedThumbs photos={photos.photos} onRemove={photos.remove} size={56} />
              <View style={styles.composeRow}>
                <Pressable onPress={() => void photos.pick("camera")} disabled={photos.full} hitSlop={6} style={styles.tool} accessibilityRole="button" accessibilityLabel={word("common.takeAPhoto")}>
                  <Ionicons name="camera-outline" size={24} color={photos.full ? c.muted : c.primaryInk} />
                </Pressable>
                <Pressable onPress={() => void photos.pick("library")} disabled={photos.full} hitSlop={6} style={styles.tool} accessibilityRole="button" accessibilityLabel={word("help.addAPhotoFrom")}>
                  <Ionicons name="images-outline" size={24} color={photos.full ? c.muted : c.primaryInk} />
                </Pressable>
                <TextInput
                  accessibilityLabel={word("help.messageToSupport")}
                  style={styles.input}
                  placeholder={t.status === "resolved" ? word("help.replyToReopenThis") : word("help.writeAMessage")}
                  placeholderTextColor={c.muted}
                  value={text}
                  onChangeText={setText}
                  maxLength={2000}
                  multiline
                />
                <Pressable onPress={() => reply.mutate()} disabled={!canSend} style={[styles.send, !canSend && { opacity: 0.5 }]} accessibilityRole="button" accessibilityLabel={word("common.send")}>
                  {reply.isPending ? <ActivityIndicator color={c.onPrimary} size="small" /> : <Ionicons name="send" size={18} color={c.onPrimary} />}
                </Pressable>
              </View>
              {reply.error ? <Typography variant="caption" tone="danger">{describeSupportError(reply.error)}</Typography> : null}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
    scroll: { padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
    card: { backgroundColor: c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, padding: spacing.lg, gap: spacing.xs },
    statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    dot: { width: 8, height: 8, borderRadius: 4 },
    orderLink: { flexDirection: "row", alignItems: "center", gap: spacing.xs, alignSelf: "flex-start", paddingVertical: spacing.xs },
    refunds: { gap: spacing.sm, marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.lineSoft },
    refund: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    system: { paddingHorizontal: spacing.xl },
    bubble: { maxWidth: "82%", padding: spacing.md, borderRadius: radius.lg, gap: spacing.xs },
    mine: { alignSelf: "flex-end", backgroundColor: c.primary, borderBottomRightRadius: radius.xs },
    theirs: { alignSelf: "flex-start", backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderBottomLeftRadius: radius.xs },
    attachments: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.xs },
    time: { alignSelf: "flex-end" },
    stars: { flexDirection: "row", gap: spacing.sm, marginVertical: spacing.xs },
    composer: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.line },
    composeRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.md },
    tool: { height: 44, minWidth: 40, alignItems: "center", justifyContent: "center" },
    star: { padding: 4 },
    iconButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    notice: { marginTop: spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.md, alignItems: "center" },
    input: {
      flex: 1, maxHeight: 120, minHeight: 40,
      paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.sm,
      borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, backgroundColor: c.page,
      color: c.ink, fontSize: fontSize.md,
    },
    send: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.primary, alignItems: "center", justifyContent: "center" },
  }),
);
