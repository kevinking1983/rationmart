import Ionicons from "@expo/vector-icons/Ionicons";
import { type AssistCard, type AssistRoute, type AssistantLang, Intents } from "@ration/api";
import { formatInr } from "@ration/shared";
import { type Href, router } from "expo-router";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { AiBadge, Button, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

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
  const styles = useStyles();
  const { colors: c } = useTheme();
  const text = rtl ? styles.rtl : undefined;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return (
    <View style={styles.card} testID="assistant-card">
      <View style={styles.row}>
        <AiBadge />
        <Typography variant="caption" tone="muted" style={{ flex: 1 }}>{word("common.aiUnderstoodYourRequest")}</Typography>
      </View>
      {card.rows.map((r, i) => (
        <Typography key={i} weight={i === 0 ? "semibold" : undefined} variant={i === 0 ? undefined : "caption"} style={text} accessibilityLiveRegion={i === 0 ? "polite" : "none"}>{r}</Typography>
      ))}

      {card.kind === "products" ? (
        <View>
          {card.products.map((p) => (
            <View key={p.product_id} style={styles.product}>
              <Typography variant="caption" style={{ flex: 1 }}>
                {p.name} · {p.unit}{p.is_veg === true ? word("common.veg") : p.is_veg === false ? word("common.nonVeg") : ""}
              </Typography>
              <Typography variant="caption" weight="semibold">{p.available ? formatInr(p.price) : word("common.outOfStock2")}</Typography>
              {p.available ? <Button title={word("common.add2")} size="sm" variant="secondary" disabled={busy} onPress={() => onAdd(p.product_id)} accessibilityLabel={word("common.add5", { name: p.name })} /> : null}
            </View>
          ))}
          {card.notify ? <Button title={word("assistant.tellMeWhenIs", { name: card.notify.name })} size="sm" variant="secondary" disabled={busy} onPress={onNotify} /> : null}
        </View>
      ) : null}

      {card.kind === "confirm" ? (
        <View style={{ gap: 8 }}>
          {card.change.type === "cart_quantity" ? (
            <View style={styles.row}>
              <Typography variant="caption" tone="muted">{card.change.name}</Typography>
              <Button title="−" size="sm" variant="secondary" accessibilityLabel={word("common.fewer")} onPress={() => onEdit(Intents.setQuantityIn(card, card.change.type === "cart_quantity" ? card.change.quantity - 1 : 0))} />
              <Typography accessibilityLiveRegion="polite">{card.change.quantity}</Typography>
              <Button title="+" size="sm" variant="secondary" accessibilityLabel={word("common.more2")} onPress={() => onEdit(Intents.setQuantityIn(card, card.change.type === "cart_quantity" ? card.change.quantity + 1 : 1))} />
            </View>
          ) : null}
          {card.choices.length > 1 ? (
            <View accessibilityRole="radiogroup" accessibilityLabel={word("common.editChooseAnother")}>
              {card.choices.map((ch, i) => {
                const on = same(ch.change, card.change);
                return (
                  <Pressable key={i} onPress={() => onEdit(Intents.chooseIn(card, i))} style={[styles.option, on && styles.optionOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                    <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={20} color={c.primaryInk} />
                    <Typography variant="caption" style={{ flex: 1 }}>{ch.label}</Typography>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <Button title={word("common.accept")} loading={busy} onPress={onAccept} accessibilityHint={word("assistant.makesThisChangeFor")} />
          <Button title={word("common.reject")} variant="ghost" onPress={onReject} accessibilityHint={word("common.nothingChanges")} />
        </View>
      ) : null}

      {card.kind === "ticket" ? (
        <View style={{ gap: 8 }}>
          <Typography variant="caption" tone="muted">{word("common.order")}{card.draft.order_number}{word("assistant.tickTheItemsThis")}</Typography>
          {card.draft.items.map((i) => (
            <Pressable key={i.order_item_id} onPress={() => onEdit(Intents.editDraft(card, { toggle: i.order_item_id }, lang))} style={styles.option} accessibilityRole="checkbox" accessibilityState={{ checked: i.chosen }}>
              <Ionicons name={i.chosen ? "checkbox" : "square-outline"} size={20} color={c.primaryInk} />
              <Typography variant="caption" style={{ flex: 1 }}>{i.name} · {i.unit_label} × {i.quantity}</Typography>
            </Pressable>
          ))}
          <TextInput
            value={card.draft.body}
            onChangeText={(t) => onEdit(Intents.editDraft(card, { body: t }, lang))}
            multiline
            maxLength={2000}
            style={[styles.input, text]}
            accessibilityLabel={word("common.messageToRationmartSupport")}
          />
          <Typography variant="caption" tone="muted">{word("common.refundsFollowRationmartS")}</Typography>
          <Button title={word("common.send")} loading={busy} onPress={onAccept} accessibilityHint={word("assistant.sendsThisHelpRequest")} />
          <Button title={word("common.reject")} variant="ghost" onPress={onReject} accessibilityHint={word("common.nothingIsSent")} />
        </View>
      ) : null}

      {card.links.length ? (
        <View style={styles.row}>
          {card.links.map((l, i) => (
            <Pressable key={i} onPress={() => router.push(routeFor(l.to))} hitSlop={8} accessibilityRole="link" style={{ minHeight: 44, justifyContent: "center" }}>
              <Typography variant="label" weight="semibold" tone="primary">{l.label}</Typography>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { gap: 8, padding: 14, borderRadius: t.radius.box, backgroundColor: c.card, borderWidth: 1, borderColor: c.line },
    row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
    product: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: t.touch, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    option: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: t.touch, paddingHorizontal: 8, borderRadius: t.radius.button },
    optionOn: { backgroundColor: c.mint },
    input: { minHeight: 88, padding: 10, borderRadius: t.radius.button, borderWidth: 1, borderColor: c.line, fontSize: t.fs(14), color: c.ink, backgroundColor: c.card, textAlignVertical: "top" },
    rtl: { writingDirection: "rtl", textAlign: "right" },
  }),
);
