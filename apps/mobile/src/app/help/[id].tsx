import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { PickedThumbs, readPhotos, TicketPhoto, usePhotoPicker } from "@/components/support/SupportPhotos";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { colors, fontSize, radius, spacing } from "@/constants/theme";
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
import { formatInr } from "@ration/shared";
import { goBack } from "@/lib/nav";

/** New messages arrive over realtime; status and refunds (not published) are polled. */
const POLL_MS = 15_000;

const stamp = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const refundLine = (r: SupportRefund) =>
  r.destination === "wallet"
    ? "to your RATION wallet"
    : r.destination === "original"
      ? "to your original payment method (5 to 7 working days)"
      : `by bank or UPI transfer${r.reference ? ` (reference ${r.reference})` : ""}`;

function Bubble({ message }: { message: TicketMessage }) {
  if (message.author_kind === "system") {
    return <Typography variant="caption" tone="muted" center style={styles.system}>{message.body}</Typography>;
  }
  const mine = message.author_kind === "customer";
  return (
    <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
      {!mine ? <Typography variant="caption" weight="semibold" style={{ color: colors.primary }}>RATION support</Typography> : null}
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
  const [rating, setRating] = useState(0);
  const [note, setNote] = useState("");
  const rate = useMutation({ mutationFn: () => supportApi.rate(ticket.id, rating, note.trim()), onSuccess: onRated });

  if (ticket.rating) {
    return (
      <View style={styles.card}>
        <Typography variant="label" weight="semibold">Thanks for your feedback</Typography>
        <View style={styles.stars}>
          {[1, 2, 3, 4, 5].map((v) => <Ionicons key={v} name={v <= ticket.rating! ? "star" : "star-outline"} size={20} color={v <= ticket.rating! ? colors.rating : colors.textMuted} />)}
        </View>
        {ticket.rating_note ? <Typography variant="caption" tone="muted">{ticket.rating_note}</Typography> : null}
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Typography variant="heading">How did we do?</Typography>
      <Typography variant="caption" tone="muted">Rate the help you got with this request.</Typography>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((v) => (
          <Pressable key={v} onPress={() => setRating(v)} hitSlop={6} style={styles.star} accessibilityRole="radio" accessibilityLabel={`Rate ${v} of 5`} accessibilityState={{ selected: v === rating }}>
            <Ionicons name={v <= rating ? "star" : "star-outline"} size={32} color={v <= rating ? colors.rating : colors.textMuted} />
          </Pressable>
        ))}
      </View>
      {rating ? (
        <>
          <TextField placeholder="Anything to add? (optional)" value={note} onChangeText={setNote} maxLength={500} multiline />
          <Button title="Send rating" size="sm" fullWidth loading={rate.isPending} onPress={() => rate.mutate()} style={{ marginTop: spacing.sm }} />
        </>
      ) : null}
      {rate.error ? <Typography variant="caption" tone="danger">{describeSupportError(rate.error)}</Typography> : null}
    </View>
  );
}

export default function HelpRequestScreen() {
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
  const orderChanges = ticket.data?.orderChanges ?? [];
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
      const body = text.trim() || (photos.photos.length ? "Photo attached" : "");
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
        <Pressable onPress={back} hitSlop={12} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Typography variant="heading" accessibilityRole="header">{t ? `Help request #${t.ticket_number}` : "Help request"}</Typography>
        <View style={styles.iconButton} />
      </View>

      {ticket.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Loading" />
      ) : ticket.isError ? (
        <View style={styles.notice}>
          <Typography tone="muted" center>Could not load this help request. Check your internet connection.</Typography>
          <Button title="Try again" onPress={() => void ticket.refetch()} />
        </View>
      ) : !t || !ticket.data ? (
        <Typography tone="muted" center style={{ marginTop: spacing.xxl }}>We could not find this help request.</Typography>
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
                <View style={[styles.dot, { backgroundColor: done ? colors.success : t.status === "waiting_customer" ? colors.accent : colors.primary }]} />
                <Typography variant="label" weight="semibold">{TICKET_STATUS_CUSTOMER[t.status]}</Typography>
              </View>
              {t.status === "new" ? (
                <Typography variant="caption" tone="muted">A member of our support team will reply here{firstResponse ? `, usually within ${firstResponse} minutes` : ""}.</Typography>
              ) : null}
              {orderId ? (
                <Pressable onPress={() => router.push({ pathname: "/order/[id]", params: { id: orderId } })} style={styles.orderLink}>
                  <Ionicons name="receipt-outline" size={16} color={colors.primary} />
                  <Typography variant="label" weight="semibold" style={{ color: colors.primary }}>Order #{order.data?.order_number ?? "…"}</Typography>
                  <Ionicons name="chevron-forward" size={14} color={colors.primary} />
                </Pressable>
              ) : null}
              <Typography variant="caption" tone="muted">
                Raised {stamp(t.created_at)}
                {playbook?.remedy.kind === "refund" ? ` · Refunds to ${t.refund_preference === "original" ? "your original payment method" : "your RATION wallet"}` : ""}
              </Typography>
              {refunds.length ? (
                <View style={styles.refunds}>
                  {refunds.map((r) => (
                    <View key={r.id} style={styles.refund}>
                      <Ionicons name="checkmark-circle" size={18} color={colors.success} />
                      <Typography variant="label" style={{ flex: 1 }}>
                        <Typography variant="label" weight="bold">{formatInr(r.amount)}</Typography> refunded {refundLine(r)} · {stamp(r.created_at)}
                      </Typography>
                    </View>
                  ))}
                </View>
              ) : null}
              {orderChanges.length ? (
                <View style={styles.refunds}>
                  <Typography variant="label" weight="semibold">Changes to your order from this request</Typography>
                  {orderChanges.map((c) => (
                    <Typography key={c.item_id} variant="label">
                      {c.name} <Typography variant="label" tone="muted">· {c.unit_label}</Typography>: {c.from} → {c.to === 0 ? "removed" : c.to}
                    </Typography>
                  ))}
                  <Typography variant="caption" tone="muted">Your order still shows what you placed; any refund for these appears above.</Typography>
                </View>
              ) : null}
            </View>

            {ticket.data.messages.map((m) => <Bubble key={m.id} message={m} />)}

            {done ? <RateHelp ticket={t} onRated={refresh} /> : null}
          </ScrollView>

          {t.status === "closed" ? (
            <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
              <Typography variant="caption" tone="muted" center>This request is closed. If you still need help, raise a new request.</Typography>
              <Button title="New help request" variant="secondary" fullWidth onPress={() => router.push(orderId ? { pathname: "/help/new", params: { orderId } } : "/help/new")} />
            </View>
          ) : (
            <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
              <PickedThumbs photos={photos.photos} onRemove={photos.remove} size={56} />
              <View style={styles.composeRow}>
                <Pressable onPress={() => void photos.pick("camera")} disabled={photos.full} hitSlop={6} style={styles.tool} accessibilityRole="button" accessibilityLabel="Take a photo">
                  <Ionicons name="camera-outline" size={24} color={photos.full ? colors.textMuted : colors.primary} />
                </Pressable>
                <Pressable onPress={() => void photos.pick("library")} disabled={photos.full} hitSlop={6} style={styles.tool} accessibilityRole="button" accessibilityLabel="Add a photo from the gallery">
                  <Ionicons name="images-outline" size={24} color={photos.full ? colors.textMuted : colors.primary} />
                </Pressable>
                <TextInput
                  accessibilityLabel="Message to support"
                  style={styles.input}
                  placeholder={t.status === "resolved" ? "Reply to reopen this request" : "Write a message"}
                  placeholderTextColor={colors.textMuted}
                  value={text}
                  onChangeText={setText}
                  maxLength={2000}
                  multiline
                />
                <Pressable onPress={() => reply.mutate()} disabled={!canSend} style={[styles.send, !canSend && { opacity: 0.5 }]} accessibilityRole="button" accessibilityLabel="Send">
                  {reply.isPending ? <ActivityIndicator color={colors.textOnPrimary} size="small" /> : <Ionicons name="send" size={18} color={colors.textOnPrimary} />}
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

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.xs },
  statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  orderLink: { flexDirection: "row", alignItems: "center", gap: spacing.xs, alignSelf: "flex-start", paddingVertical: spacing.xs },
  refunds: { gap: spacing.sm, marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  refund: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  system: { paddingHorizontal: spacing.xl },
  bubble: { maxWidth: "82%", padding: spacing.md, borderRadius: radius.lg, gap: spacing.xs },
  mine: { alignSelf: "flex-end", backgroundColor: colors.primary, borderBottomRightRadius: radius.xs },
  theirs: { alignSelf: "flex-start", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: radius.xs },
  attachments: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, marginTop: spacing.xs },
  time: { alignSelf: "flex-end" },
  stars: { flexDirection: "row", gap: spacing.sm, marginVertical: spacing.xs },
  composer: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  composeRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.md },
  tool: { height: 44, minWidth: 40, alignItems: "center", justifyContent: "center" },
  star: { padding: 4 },
  iconButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  notice: { marginTop: spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.md, alignItems: "center" },
  input: {
    flex: 1, maxHeight: 120, minHeight: 40,
    paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.sm,
    borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background,
    color: colors.text, fontSize: fontSize.md,
  },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
});
