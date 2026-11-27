import Ionicons from "@expo/vector-icons/Ionicons";
import { type AssistCard, type AssistRoute, type AssistantLang, Intents } from "@ration/api";
import { formatInr } from "@ration/shared";
import { type Href, router } from "expo-router";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { AiChip } from "@/components/assistant/AiResults";
import { Button, Typography } from "@/components/ui";
import { colors, fontSize, radius, spacing } from "@/constants/theme";

/** Where a card's link goes in the app. */
export const routeFor = (to: AssistRoute): Href => {
  switch (to.page) {
    case "order":
      return { pathname: "/order/[id]", params: { id: to.id } };
    case "orders":
      return "/(tabs)/orders";
    case "help":
      return "/account/support";
    case "help_new":
      return to.order ? { pathname: "/help/new", params: { orderId: to.order } } : "/help/new";
    case "ticket":
      return { pathname: "/help/[id]", params: { id: to.id } };
    case "wallet":
      return "/account/wallet";
    case "memory":
      return "/account/memory";
    case "plan":
      return "/account/plan";
    case "checkout":
      return "/cart";
    case "home":
      return "/(tabs)";
    case "refunds":
      return "/account/legal";
    case "search":
      return { pathname: "/search", params: { q: to.q } };
    case "location":
      return "/location";
  }
};

interface Props {
  card: AssistCard;
  lang: AssistantLang;
  rtl?: boolean;
  busy: boolean;
  onAccept: () => void;
  onReject: () => void;
  onEdit: (card: AssistCard) => void;
  onAdd: (productId: string) => void;
  onNotify: () => void;
}

/**
 * The assistant's answer to anything beyond adding items. Labelled AI (the AI understood what was
 * asked); names, prices, statuses and amounts come from RATION's database. A change waits for
 * Accept, can be edited, or rejected; information is just shown.
 */
export function AssistantCard({ card, lang, rtl, busy, onAccept, onReject, onEdit, onAdd, onNotify }: Props) {
  const text = rtl ? styles.rtl : undefined;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return (
    <View style={styles.card} testID="assistant-card">
      <View style={styles.row}>
        <AiChip />
        <Typography variant="caption" tone="muted" style={{ flex: 1 }}>AI understood your request. The details below are from RationMart.</Typography>
      </View>
      {card.rows.map((r, i) => (
        <Typography key={i} weight={i === 0 ? "semibold" : undefined} variant={i === 0 ? undefined : "caption"} style={text} accessibilityLiveRegion={i === 0 ? "polite" : "none"}>{r}</Typography>
      ))}

      {card.kind === "products" ? (
        <View>
          {card.products.map((p) => (
            <View key={p.product_id} style={styles.product}>
              <Typography variant="caption" style={{ flex: 1 }}>
                {p.name} · {p.unit}{p.is_veg === true ? " · veg" : p.is_veg === false ? " · non-veg" : ""}
              </Typography>
              <Typography variant="caption" weight="semibold">{p.available ? formatInr(p.price) : "Out of stock"}</Typography>
              {p.available ? <Button title="Add" size="sm" variant="secondary" disabled={busy} onPress={() => onAdd(p.product_id)} accessibilityLabel={`Add ${p.name}`} /> : null}
            </View>
          ))}
          {card.notify ? <Button title={`Tell me when ${card.notify.name} is back`} size="sm" variant="secondary" disabled={busy} onPress={onNotify} /> : null}
        </View>
      ) : null}

      {card.kind === "confirm" ? (
        <View style={{ gap: spacing.sm }}>
          {card.change.type === "cart_quantity" ? (
            <View style={styles.row}>
              <Typography variant="caption" tone="muted">{card.change.name}</Typography>
              <Button title="−" size="sm" variant="secondary" accessibilityLabel="Fewer" onPress={() => onEdit(Intents.setQuantityIn(card, card.change.type === "cart_quantity" ? card.change.quantity - 1 : 0))} />
              <Typography accessibilityLiveRegion="polite">{card.change.quantity}</Typography>
              <Button title="+" size="sm" variant="secondary" accessibilityLabel="More" onPress={() => onEdit(Intents.setQuantityIn(card, card.change.type === "cart_quantity" ? card.change.quantity + 1 : 1))} />
            </View>
          ) : null}
          {card.choices.length > 1 ? (
            <View accessibilityRole="radiogroup" accessibilityLabel="Edit: choose another">
              {card.choices.map((c, i) => {
                const on = same(c.change, card.change);
                return (
                  <Pressable key={i} onPress={() => onEdit(Intents.chooseIn(card, i))} style={[styles.option, on && styles.optionOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                    <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={20} color={colors.primary} />
                    <Typography variant="caption" style={{ flex: 1 }}>{c.label}</Typography>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <Button title="Accept" loading={busy} onPress={onAccept} accessibilityHint="Makes this change for you" />
          <Button title="Reject" variant="ghost" onPress={onReject} accessibilityHint="Nothing changes" />
        </View>
      ) : null}

      {card.kind === "ticket" ? (
        <View style={{ gap: spacing.sm }}>
          <Typography variant="caption" tone="muted">Order {card.draft.order_number}: tick the items this is about, and edit the message if you like.</Typography>
          {card.draft.items.map((i) => (
            <Pressable key={i.order_item_id} onPress={() => onEdit(Intents.editDraft(card, { toggle: i.order_item_id }, lang))} style={styles.option} accessibilityRole="checkbox" accessibilityState={{ checked: i.chosen }}>
              <Ionicons name={i.chosen ? "checkbox" : "square-outline"} size={20} color={colors.primary} />
              <Typography variant="caption" style={{ flex: 1 }}>{i.name} · {i.unit_label} × {i.quantity}</Typography>
            </Pressable>
          ))}
          <TextInput
            value={card.draft.body}
            onChangeText={(t) => onEdit(Intents.editDraft(card, { body: t }, lang))}
            multiline
            maxLength={2000}
            style={[styles.input, text]}
            accessibilityLabel="Message to RationMart support"
          />
          <Typography variant="caption" tone="muted">Refunds follow RationMart&apos;s rules; support checks the order first. You can add photos on the request after sending.</Typography>
          <Button title="Send" loading={busy} onPress={onAccept} accessibilityHint="Sends this help request" />
          <Button title="Reject" variant="ghost" onPress={onReject} accessibilityHint="Nothing is sent" />
        </View>
      ) : null}

      {card.links.length ? (
        <View style={styles.row}>
          {card.links.map((l, i) => (
            <Pressable key={i} onPress={() => router.push(routeFor(l.to))} hitSlop={8} accessibilityRole="link" style={{ minHeight: 44, justifyContent: "center" }}>
              <Typography variant="label" weight="semibold" style={{ color: colors.primary }}>{l.label}</Typography>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  product: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  option: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: radius.md },
  optionOn: { backgroundColor: colors.primaryTint },
  input: { minHeight: 88, padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, fontSize: fontSize.md, color: colors.text, textAlignVertical: "top" },
  rtl: { writingDirection: "rtl", textAlign: "right" },
});
