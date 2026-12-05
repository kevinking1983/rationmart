import Ionicons from "@expo/vector-icons/Ionicons";
import type { PlanLine } from "@ration/api";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { rupees } from "@/components/home/words";
import { selectionFeedback } from "@/lib/haptics";
import { goBack } from "@/lib/nav";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

export const useCookStyles = makeStyles((c, t) =>
  StyleSheet.create({
    bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingTop: 4 },
    back: { width: t.touch, height: t.touch, alignItems: "center", justifyContent: "center" },
    head: { paddingHorizontal: 16, paddingTop: 2, gap: 2 },
    title: { fontSize: t.fs(24), lineHeight: t.fs(30), fontWeight: "900", color: c.ink },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted },
    hint: { marginTop: 10, backgroundColor: c.mint, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
    hintText: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.ink },
    bold: { fontWeight: "800" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16, paddingTop: 12 },
    box: { marginHorizontal: 16, marginTop: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.tile, padding: 14 },
    boxHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
    dishName: { fontSize: t.fs(17), lineHeight: t.fs(22), fontWeight: "800", color: c.ink },
    stepper: { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: c.sunken, borderRadius: 10, padding: 3 },
    stepBtn: { width: t.fs(32), height: t.fs(32), alignItems: "center", justifyContent: "center", borderRadius: 8 },
    stepText: { fontSize: t.fs(13), fontWeight: "800", color: c.ink, minWidth: t.fs(64), textAlign: "center" },
    line: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderTopWidth: 1, borderTopColor: c.lineSoft, marginTop: 6, minHeight: t.touch },
    box18: { width: t.fs(20), height: t.fs(20), borderRadius: 5, borderWidth: 1.5, borderColor: c.primaryInk, alignItems: "center", justifyContent: "center" },
    boxOn: { backgroundColor: c.primary, borderColor: c.primary },
    boxOff: { borderColor: c.line, backgroundColor: c.sunken },
    lineText: { flex: 1, fontSize: t.fs(13), lineHeight: t.fs(18), color: c.ink },
    lineSub: { fontSize: t.fs(11), lineHeight: t.fs(15), color: c.muted },
    lineHave: { fontSize: t.fs(11), lineHeight: t.fs(15), fontWeight: "700", color: c.mintInk },
    linePrice: { fontSize: t.fs(13), fontWeight: "700", color: c.ink },
    note: { fontSize: t.fs(12), lineHeight: t.fs(17), fontWeight: "700", color: c.mintInk, marginTop: 8, textAlign: "center" },
    muted: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.muted, marginTop: 8 },
    link: { fontSize: t.fs(13), fontWeight: "700", color: c.primaryInk, textAlign: "center", paddingVertical: 10 },
    section: { fontSize: t.fs(18), lineHeight: t.fs(24), fontWeight: "800", color: c.ink },
  }),
);

/** A back arrow, a big title and its line (Cook tonight, a week of meals, the festival planner). */
export function ScreenTitle({ title, sub }: { title: string; sub?: string }) {
  const s = useCookStyles();
  const { colors: c } = useTheme();
  return (
    <>
      <View style={s.bar}>
        <Pressable onPress={() => goBack()} hitSlop={8} style={s.back} accessibilityRole="button" accessibilityLabel={word("common.back")}>
          <Ionicons name="arrow-back" size={24} color={c.ink} />
        </Pressable>
      </View>
      <View style={s.head}>
        <Text style={s.title} accessibilityRole="header">{title}</Text>
        {sub ? <Text style={s.sub}>{sub}</Text> : null}
      </View>
    </>
  );
}

/** − 4 people + (1 to 12). */
export function PeopleStepper({ value, onChange, min = 1, max = 12 }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  const s = useCookStyles();
  const { colors: c } = useTheme();
  const step = (d: number) => {
    const n = Math.min(max, Math.max(min, value + d));
    if (n !== value) {
      selectionFeedback();
      onChange(n);
    }
  };
  return (
    <View style={s.stepper} accessibilityRole="adjustable" accessibilityLabel={word("cook.people", { value })}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === "increment" ? 1 : -1)}>
      <Pressable onPress={() => step(-1)} style={s.stepBtn} disabled={value <= min} accessibilityRole="button" accessibilityLabel={word("common.fewerPeople")} hitSlop={4}>
        <Ionicons name="remove" size={18} color={value <= min ? c.muted : c.ink} />
      </Pressable>
      <Text style={s.stepText}>{value} {value === 1 ? word("common.person") : word("common.people2")}</Text>
      <Pressable onPress={() => step(1)} style={s.stepBtn} disabled={value >= max} accessibilityRole="button" accessibilityLabel={word("common.morePeople")} hitSlop={4}>
        <Ionicons name="add" size={18} color={value >= max ? c.muted : c.ink} />
      </Pressable>
    </View>
  );
}

/** Why a line is not ticked, in kind words. */
const lineWhy = (l: PlanLine): { text: string; have: boolean } | null =>
  !l.product
    ? { text: word("cook.notInStockHere"), have: false }
    : l.have
      ? { text: word("common.probablyAlreadyInYour"), have: true }
      : l.basic
        ? { text: word("cook.mostKitchensHaveThis"), have: true }
        : l.optional
          ? { text: word("cook.optional"), have: false }
          : l.enough === false
            ? { text: word("common.onlyALittleIn"), have: false }
            : null;

/**
 * A recipe's or festival's list: each line with its amount, the product and packs that cover it,
 * and a tick. Lines start ticked when the customer probably needs them (the API's `suggested`);
 * the customer changes any tick, and only ticked lines go to the cart.
 */
export function PlanList({ lines, ticked, onToggle }: { lines: PlanLine[]; ticked: ReadonlySet<string>; onToggle: (label: string) => void }) {
  const s = useCookStyles();
  const { colors: c } = useTheme();
  return (
    <View>
      {lines.map((l) => {
        const on = ticked.has(l.label);
        const can = !!l.product && !!l.quantity;
        const why = lineWhy(l);
        return (
          <Pressable
            key={l.label}
            onPress={() => can && onToggle(l.label)}
            disabled={!can}
            style={s.line}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled: !can }}
            accessibilityLabel={`${l.amount} ${l.label}${l.product ? `, ${l.product.name}${l.quantity && l.quantity > 1 ? word("common.packs", { quantity: l.quantity }) : ""}, ${rupees(l.line_total ?? 0)}` : ""}${why ? `. ${why.text}` : ""}`}
          >
            <View style={[s.box18, on ? s.boxOn : !can ? s.boxOff : null]}>
              {on ? <Ionicons name="checkmark" size={14} color={c.onPrimary} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.lineText}><Text style={s.bold}>{l.amount}</Text> {l.label}</Text>
              {l.product ? <Text style={s.lineSub} numberOfLines={1}>{l.product.name}{l.quantity && l.quantity > 1 ? ` × ${l.quantity}` : ""}</Text> : null}
              {why ? <Text style={why.have ? s.lineHave : s.lineSub}>{why.text}</Text> : null}
            </View>
            {can && l.line_total != null ? <Text style={s.linePrice}>{rupees(l.line_total)}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The ticked lines' count and total. */
export const tickedTotal = (lines: PlanLine[], ticked: ReadonlySet<string>) => {
  const chosen = lines.filter((l) => ticked.has(l.label) && l.product && l.quantity);
  return { count: chosen.length, total: chosen.reduce((sum, l) => sum + (l.line_total ?? 0), 0) };
};

/** The labels ticked at first: the API's suggestion, only where there is something to add. */
export const firstTicks = (lines: PlanLine[]) => new Set(lines.filter((l) => l.suggested && l.product && l.quantity).map((l) => l.label));

/**
 * The ticks of one list: the API's suggestion until the customer changes one; a new list (another
 * dish, more people, another store) starts from its own suggestion again.
 */
export function useTicks(listKey: string | null, lines: PlanLine[]) {
  const [mine, setMine] = useState<{ key: string; set: Set<string> } | null>(null);
  const ticked = listKey && mine?.key === listKey ? mine.set : firstTicks(lines);
  const toggle = (label: string) => {
    if (!listKey) return;
    const next = new Set(ticked);
    if (next.has(label)) next.delete(label);
    else next.add(label);
    setMine({ key: listKey, set: next });
  };
  return { ticked, toggle };
}
