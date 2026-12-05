import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProductImage } from "@/components/catalog/ProductImage";
import { OptionCard } from "@/components/checkout/OptionCard";
import { STATUS_LABEL } from "@/components/orders/status";
import { MAX_PHOTOS, PickedThumbs, readPhotos, usePhotoPicker } from "@/components/support/SupportPhotos";
import { Button, Screen, TextField, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { ordersApi, type OrderItem } from "@/lib/api/orders";
import {
  describeSupportError,
  isOpenTicket,
  isPendingOrder,
  itemIssueBlocked,
  paidOnline,
  supportApi,
  usePlaybooks,
  useSupportSettings,
  useSupportTickets,
  type Playbook,
} from "@/lib/api/support";
import { useWalletOn } from "@/lib/api/wallet";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/stores/auth";
import { formatInr } from "@ration/shared";
import { itemWindowClosed, refundAnswer, refundToSourceText, type RefundChoice } from "@ration/api";
import { goBack } from "@/lib/nav";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/** The only issue that can be raised without an order. */
const OTHER = "other";
const RECENT_ORDERS = 10;

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** "Choose" that turns into a − qty + stepper, capped at the quantity delivered. */
function AffectedItem({ item, quantity, closed, onChange }: { item: OrderItem; quantity: number; closed: string | null; onChange: (q: number) => void }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const tap = (q: number) => () => {
    selectionFeedback();
    onChange(q);
  };
  return (
    <View style={styles.item}>
      <ProductImage uri={item.image_url} size={44} />
      <View style={{ flex: 1 }}>
        <Typography variant="label" numberOfLines={2}>{item.name}</Typography>
        <Typography variant="caption" tone="muted">{item.unit_label} × {item.quantity} · {formatInr(item.line_total)}</Typography>
        {closed ? <Typography variant="caption" tone="danger">{closed}</Typography> : null}
      </View>
      {quantity === 0 && closed ? null : quantity === 0 ? (
        <Pressable onPress={tap(1)} style={[styles.stepper, styles.choose]} accessibilityRole="button" accessibilityLabel={word("help.choose", { name: item.name })}>
          <Typography variant="label" weight="bold" style={{ color: c.primaryInk }}>{word("common.choose")}</Typography>
        </Pressable>
      ) : (
        <View style={[styles.stepper, styles.stepping]}>
          <Pressable onPress={tap(quantity - 1)} hitSlop={8} style={styles.step} accessibilityRole="button" accessibilityLabel={word("common.oneFewer", { name: item.name })}>
            <Ionicons name="remove" size={16} color={c.onPrimary} />
          </Pressable>
          <Typography variant="label" weight="bold" tone="onPrimary" accessibilityLabel={word("help.chosen", { quantity })}>{quantity}</Typography>
          <Pressable
            onPress={tap(quantity + 1)}
            hitSlop={8}
            style={styles.step}
            disabled={quantity >= item.quantity}
            accessibilityRole="button"
            accessibilityLabel={word("common.oneMore2", { name: item.name })}
            accessibilityState={{ disabled: quantity >= item.quantity }}
          >
            <Ionicons name="add" size={16} color={quantity >= item.quantity ? c.onPrimaryMuted : c.onPrimary} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

/**
 * "Get help": pick the issue, the affected items (item issues), photos and where a refund should go.
 * Opened from an order (orderId) or from Help and support, where the customer first picks the order.
 */
export default function NewHelpScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const { orderId: fixedOrderId } = useLocalSearchParams<{ orderId?: string }>();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");

  const [chosenOrderId, setChosenOrderId] = useState<string | null>(null);
  const [noOrder, setNoOrder] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [body, setBody] = useState("");
  // Where the refund goes: asked every time while the wallet is On, nothing chosen for the customer;
  // while Off nothing is asked and it goes back to how they paid (0114).
  const walletOn = useWalletOn();
  const [refundTo, setRefundTo] = useState<RefundChoice | null>(null);
  const photos = usePhotoPicker();

  const orderId = fixedOrderId ?? chosenOrderId;
  const playbooks = usePlaybooks();
  const windowHours = useSupportSettings().data?.complaint_window_hours ?? 48;
  const tickets = useSupportTickets();
  const recent = useQuery({ queryKey: queryKeys.orders(userId), queryFn: ordersApi.list, enabled: !fixedOrderId && !!userId });
  const order = useQuery({ queryKey: queryKeys.order(orderId ?? ""), queryFn: () => ordersApi.get(orderId!), enabled: !!orderId });
  const o = orderId ? order.data : null;
  // Each line's window: 24 hours after delivery for fresh items, 48 for the rest.
  const windows = useQuery({ queryKey: ["complaint-windows", o?.id], queryFn: () => supportApi.complaintWindows(o!.id), enabled: !!o && o.status === "delivered" });
  const [now] = useState(() => Date.now());

  const playbook = playbooks.data?.find((p) => p.category === category);
  // Without an order only "Something else" applies; the B2B shop issue only fits B2B orders.
  const issues = (playbooks.data ?? []).filter((p) => (noOrder ? p.category === OTHER : !!o && (p.category !== "shop_issue" || o.channel === "b2b")));
  const openFor = (p: Playbook) => (orderId ? tickets.data?.find((t) => t.order_id === orderId && t.category === p.category && isOpenTicket(t)) : undefined);
  const affectable = (o?.order_items ?? []).filter((i) => i.quantity > 0 && i.change !== "removed");
  const items = Object.entries(quantities).filter(([, q]) => q > 0).map(([order_item_id, quantity]) => ({ order_item_id, quantity }));
  const online = !!o && paidOnline(o);
  const refundPreference = refundTo;
  // Every problem with items needs a photo, a missing item too (a photo of what arrived).
  const photoNeeded = !!playbook && (playbook.item_issue || playbook.photo_required);
  const asksRefund = !!o && playbook?.remedy.kind === "refund";

  const chooseOrder = (id: string | null) => {
    setChosenOrderId(id);
    setNoOrder(id === null);
    setCategory(id === null ? OTHER : null);
    setQuantities({});
  };
  const changeOrder = () => {
    setChosenOrderId(null);
    setNoOrder(false);
    setCategory(null);
    setQuantities({});
  };

  const submit = useMutation({
    mutationFn: async () => {
      if (!playbook) throw new Error("Choose what went wrong.");
      if (!orderId && !noOrder) throw new Error("ORDER_REQUIRED");
      if (playbook.item_issue && !items.length) throw new Error("ITEMS_REQUIRED");
      if (photoNeeded && !photos.photos.length) throw new Error("PHOTO_REQUIRED");
      // Item issues speak for themselves; anything else needs the customer's words.
      const text = body.trim() || (playbook.item_issue ? playbook.customer_label : "");
      if (!text) throw new Error("Tell us what happened.");
      if (asksRefund && walletOn && !refundTo) throw new Error("Choose where the refund should go.");
      return supportApi.create(
        userId,
        { order_id: noOrder ? null : orderId, category: playbook.category, body: text, items: playbook.item_issue ? items : [], refund_preference: asksRefund ? refundAnswer(walletOn, refundTo) : undefined },
        await readPhotos(photos.photos),
      );
    },
    onSuccess: (ticketId) => {
      void qc.invalidateQueries({ queryKey: queryKeys.supportTickets(userId) });
      router.replace({ pathname: "/help/[id]", params: { id: ticketId } });
    },
  });

  const recentOrders = (recent.data ?? []).filter((r) => !isPendingOrder(r)).slice(0, RECENT_ORDERS);
  const picked = recent.data?.find((r) => r.id === orderId) ?? o;

  return (
    <Screen padded={false} edges={["top"]} keyboard>
      <View style={styles.header}>
        <Pressable onPress={() => goBack("/account/support")} hitSlop={12} style={styles.iconButton} accessibilityRole="button" accessibilityLabel={word("common.back")}>
          <Ionicons name="arrow-back" size={24} color={c.ink} />
        </Pressable>
        <Typography variant="heading" accessibilityRole="header">{word("help.getHelp")}</Typography>
        <View style={styles.iconButton} />
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: 120 + insets.bottom }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <Typography tone="muted">{word("help.tellUsWhatWent")}</Typography>

        {fixedOrderId ? (
          o ? (
            <Typography variant="label" weight="semibold" style={{ marginTop: spacing.md }}>
              {word("common.order2")}{o.order_number} · {STATUS_LABEL[o.status]} · {shortDate(o.delivered_at ?? o.created_at)}
            </Typography>
          ) : null
        ) : (
          <>
            <Typography variant="heading" style={styles.section}>{word("help.whichOrderIsThis")}</Typography>
            {orderId || noOrder ? (
              <OptionCard
                icon={noOrder ? "chatbubble-ellipses-outline" : "receipt-outline"}
                title={noOrder ? word("help.notAboutAnOrder") : word("help.order", { value: picked?.order_number ?? "" })}
                subtitle={noOrder ? word("help.yourAccountTheApp") : picked ? `${shortDate(picked.created_at)} · ${STATUS_LABEL[picked.status]} · ${formatInr(picked.total)}` : undefined}
                selected
                onPress={changeOrder}
                right={<Typography variant="label" weight="semibold" style={{ color: c.primaryInk }}>{word("common.change")}</Typography>}
              />
            ) : recent.isLoading ? (
              <ActivityIndicator color={c.primaryInk} />
            ) : (
              <View style={styles.options}>
                {recentOrders.map((r) => (
                  <OptionCard
                    key={r.id}
                    icon="receipt-outline"
                    title={word("common.order3", { order_number: r.order_number })}
                    subtitle={`${shortDate(r.created_at)} · ${STATUS_LABEL[r.status]} · ${formatInr(r.total)}`}
                    onPress={() => chooseOrder(r.id)}
                  />
                ))}
                <OptionCard icon="chatbubble-ellipses-outline" title={word("help.notAboutAnOrder")} subtitle={word("help.yourAccountTheApp")} onPress={() => chooseOrder(null)} />
              </View>
            )}
          </>
        )}

        {orderId && order.isLoading ? <ActivityIndicator color={c.primaryInk} style={{ marginTop: spacing.xl }} /> : null}
        {orderId && order.isSuccess && !o ? <Typography tone="muted" style={{ marginTop: spacing.xl }}>{word("common.weCouldNotFind")}</Typography> : null}

        {playbooks.isError ? (
          <View style={styles.retry}>
            <Typography tone="danger">{word("help.couldNotLoadThe")}</Typography>
            <Button title={word("common.tryAgain")} size="sm" variant="secondary" onPress={() => void playbooks.refetch()} />
          </View>
        ) : null}
        {issues.length ? (
          <>
            <Typography variant="heading" style={styles.section}>{word("help.whatWentWrong")}</Typography>
            <View style={styles.options}>
              {issues.map((p) => {
                const open = openFor(p);
                const blocked = p.item_issue && o ? itemIssueBlocked(o, windowHours) : null;
                return (
                  <OptionCard
                    key={p.category}
                    icon={p.item_issue ? "cube-outline" : "chatbubble-ellipses-outline"}
                    title={p.customer_label}
                    subtitle={open ? word("help.helpRequestIsIn", { ticket_number: open.ticket_number }) : (blocked ?? undefined)}
                    selected={category === p.category}
                    disabled={!!blocked && !open}
                    onPress={() => (open ? router.replace({ pathname: "/help/[id]", params: { id: open.id } }) : setCategory(p.category))}
                  />
                );
              })}
            </View>
          </>
        ) : null}

        {playbook?.item_issue && o ? (
          <>
            <Typography variant="heading" style={styles.section}>{word("help.whichItems")}</Typography>
            <Typography variant="caption" tone="muted">{word("help.chooseEachAffectedItem")}</Typography>
            <View style={styles.items}>
              {affectable.map((i) => (
                <AffectedItem key={i.id} item={i} quantity={quantities[i.id] ?? 0} closed={itemWindowClosed(windows.data?.find((w) => w.order_item_id === i.id), now)} onChange={(q) => setQuantities((current) => ({ ...current, [i.id]: Math.max(0, Math.min(q, i.quantity)) }))} />
              ))}
            </View>
          </>
        ) : null}

        {playbook ? (
          <>
            <Typography variant="heading" style={styles.section}>{playbook.item_issue ? word("help.anythingElseWeShould") : word("help.tellUsWhatHappened")}</Typography>
            <TextField
              placeholder={playbook.item_issue ? word("help.optionalWhatYouNoticed") : word("help.describeTheProblem")}
              value={body}
              onChangeText={setBody}
              maxLength={2000}
              multiline
              style={{ minHeight: 96, textAlignVertical: "top" }}
            />

            <Typography variant="heading" style={styles.section}>
              {word("help.photos")}{photoNeeded ? word("help.needed") : word("help.optional")}
            </Typography>
            <Typography variant="caption" tone="muted" style={{ marginBottom: spacing.sm }}>
              {photoNeeded ? word("help.addAClearPhoto") : word("help.addUpToPhotos", { MAX_PHOTOS })}
            </Typography>
            <PickedThumbs photos={photos.photos} onRemove={photos.remove} />
            <View style={[styles.pickRow, photos.photos.length ? { marginTop: spacing.sm } : null]}>
              <Button title={word("common.takeAPhoto")} variant="secondary" left={<Ionicons name="camera-outline" size={18} color={c.primaryInk} />} disabled={photos.full} onPress={() => void photos.pick("camera")} style={{ flex: 1 }} />
              <Button title={word("common.fromGallery")} variant="secondary" left={<Ionicons name="images-outline" size={18} color={c.primaryInk} />} disabled={photos.full} onPress={() => void photos.pick("library")} style={{ flex: 1 }} />
            </View>
          </>
        ) : null}

        {asksRefund && o ? (
          <>
            <Typography variant="heading" style={styles.section}>{word("help.ifWeRefundYou")}</Typography>
            {walletOn ? (
              <View style={styles.options}>
                <Typography variant="caption" tone="muted">{word("help.toYourUpiCard")}</Typography>
                <OptionCard icon="card-outline" title={o.payment_method === "cod" ? word("help.bankOrUpiTransfer") : word("help.backToHowI")} subtitle={`${refundToSourceText(o.payment_method)}${online && o.wallet_paid ? word("help.anythingMoreThanYou") : ""}`} selected={refundPreference === "original"} onPress={() => setRefundTo("original")} />
                <OptionCard icon="wallet-outline" title={word("common.rationmartWallet")} subtitle={word("help.instantUseItOn")} selected={refundPreference === "wallet"} onPress={() => setRefundTo("wallet")} />
                <OptionCard icon="pricetag-outline" title={word("help.aCoupon")} subtitle={word("help.aCodeWorthThe")} selected={refundPreference === "coupon"} onPress={() => setRefundTo("coupon")} />
              </View>
            ) : (
              <Typography variant="caption" tone="muted">{refundToSourceText(o.payment_method)}</Typography>
            )}
          </>
        ) : null}

      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
        {submit.error ? (
          <Typography variant="caption" tone="danger" style={{ marginBottom: spacing.xs }} accessibilityLiveRegion="polite">{describeSupportError(submit.error)}</Typography>
        ) : !playbook ? (
          <Typography variant="caption" tone="muted" style={{ marginBottom: spacing.xs }}>{word("help.chooseWhatWentWrong")}</Typography>
        ) : null}
        <Button title={word("help.sendToSupport")} variant="accent" size="lg" fullWidth loading={submit.isPending} disabled={!playbook} onPress={() => submit.mutate()} />
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    scroll: { paddingHorizontal: spacing.lg },
    section: { marginTop: spacing.xl, marginBottom: spacing.sm },
    options: { gap: spacing.sm },
    items: { marginTop: spacing.xs, backgroundColor: c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, paddingHorizontal: spacing.md },
    item: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.lineSoft },
    iconButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    retry: { marginTop: spacing.xl, gap: spacing.sm, alignItems: "flex-start" },
    stepper: { minWidth: 88, minHeight: 36, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
    choose: { backgroundColor: c.card, borderWidth: 1.5, borderColor: c.primaryInk },
    stepping: { backgroundColor: c.primary, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 2 },
    step: { width: 30, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
    pickRow: { flexDirection: "row", gap: spacing.sm },
    footer: {
      position: "absolute", left: 0, right: 0, bottom: 0,
      paddingHorizontal: spacing.lg, paddingTop: spacing.md,
      backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.line,
    },
  }),
);
