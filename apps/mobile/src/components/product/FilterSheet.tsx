import Ionicons from "@expo/vector-icons/Ionicons";
import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

export interface SheetGroup {
  key: string;
  label: string;
  /** Several options can be on (checkboxes); otherwise one (radio). */
  multi: boolean;
  options: { key: string; label: string; count?: number }[];
}

const SORT = "__sort";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: c.overlay },
    sheet: { height: "82%", backgroundColor: c.card, borderTopLeftRadius: t.radius.sheet, borderTopRightRadius: t.radius.sheet, overflow: "hidden" },
    head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 18, paddingBottom: 10 },
    title: { fontSize: t.fs(18), fontWeight: "800", color: c.ink },
    close: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.sunken, alignItems: "center", justifyContent: "center" },
    find: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginBottom: 10, minHeight: t.touch, paddingHorizontal: 12, borderRadius: t.radius.button, backgroundColor: c.sunken },
    findInput: { flex: 1, fontSize: t.fs(14), color: c.ink, paddingVertical: 8 },
    panels: { flex: 1, flexDirection: "row", borderTopWidth: 1, borderTopColor: c.line },
    left: { width: "34%", backgroundColor: c.sunken, borderRightWidth: 1, borderRightColor: c.line },
    group: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: t.touch + 4, paddingHorizontal: 14, borderLeftWidth: 3, borderLeftColor: "transparent" },
    groupOn: { backgroundColor: c.card, borderLeftColor: c.primary },
    groupText: { flexShrink: 1, fontSize: t.fs(13), fontWeight: "700", color: c.ink },
    badge: { minWidth: 18, height: 18, borderRadius: 9, backgroundColor: c.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
    badgeText: { color: c.onPrimary, fontSize: t.fs(10), fontWeight: "800" },
    option: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: t.touch + 4, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    optionText: { flex: 1, fontSize: t.fs(13), color: c.ink },
    count: { fontSize: t.fs(12), color: c.muted },
    empty: { padding: 16, fontSize: t.fs(13), color: c.muted },
    foot: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.card },
  }),
);

/**
 * "Filters and sort" (mockup screen 3): the groups on the left with how many options are on, the
 * options on the right with how many products each would show, a search over the filters, and
 * "Clear all" / "Show N items". Choices apply as they are tapped; the results behind update.
 * Used by search and by the category pages (each passes the groups it can filter on).
 */
export function FilterSheet({ visible, onClose, groups, sortOptions, sort, onSort, value, onToggle, onClear, total, start }: {
  visible: boolean;
  onClose: () => void;
  groups: SheetGroup[];
  sortOptions: { key: string; label: string }[];
  sort: string;
  onSort: (key: string) => void;
  value: Record<string, string[] | undefined>;
  onToggle: (group: string, key: string) => void;
  onClear: () => void;
  /** Products the choices show now ("Show 24 items"). */
  total: number;
  /** The group to open on ("sort" from the Sort chip). */
  start?: "sort" | string;
}) {
  const s = useStyles();
  const { colors: c, dark } = useTheme();
  const insets = useSafeAreaInsets();
  // Mounted when it opens (the screens render it only while open), so it starts on the group asked for.
  const [active, setActive] = useState<string>(start && start !== "sort" ? start : SORT);
  const [find, setFind] = useState("");
  const all = useMemo(() => [{ key: SORT, label: word("common.sortBy"), multi: false, options: sortOptions } as SheetGroup, ...groups], [groups, sortOptions]);
  const words = find.trim().toLowerCase();
  // Searching the filters shows every group with an option that matches.
  const shownGroups = words ? all.filter((g) => g.label.toLowerCase().includes(words) || g.options.some((o) => o.label.toLowerCase().includes(words))) : all;
  const current = shownGroups.find((g) => g.key === active) ?? shownGroups[0];
  const options = current
    ? words && !current.label.toLowerCase().includes(words) ? current.options.filter((o) => o.label.toLowerCase().includes(words)) : current.options
    : [];
  const onCount = (g: SheetGroup) => (g.key === SORT ? 0 : (value[g.key]?.length ?? 0));
  const isOn = (g: SheetGroup, key: string) => (g.key === SORT ? sort === key : (value[g.key] ?? []).includes(key));
  const pick = (g: SheetGroup, key: string) => {
    selectionFeedback();
    if (g.key === SORT) onSort(key);
    else onToggle(g.key, key);
  };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={s.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={word("common.close")} accessibilityRole="button" />
        <View style={s.sheet} accessibilityViewIsModal>
          <View style={s.head}>
            <Text style={s.title} accessibilityRole="header">{word("product.filtersAndSort")}</Text>
            <Pressable onPress={onClose} style={s.close} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("product.closeFilters")}>
              <Ionicons name="close" size={20} color={c.ink} />
            </Pressable>
          </View>
          <View style={s.find}>
            <Ionicons name="search" size={16} color={c.muted} />
            <TextInput value={find} onChangeText={setFind} placeholder={word("product.searchTheFilters2")} placeholderTextColor={c.muted} style={s.findInput}
              accessibilityLabel={word("product.searchTheFilters")} autoCorrect={false} keyboardAppearance={dark ? "dark" : "light"} />
          </View>
          <View style={s.panels}>
            <ScrollView style={s.left} accessibilityRole="tablist">
              {shownGroups.map((g) => {
                const on = g.key === current?.key;
                const n = onCount(g);
                return (
                  <Pressable key={g.key} onPress={() => setActive(g.key)} style={[s.group, on && s.groupOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}
                    accessibilityLabel={`${g.label}${n ? word("product.on", { n }) : ""}`}>
                    <Text style={s.groupText} numberOfLines={2}>{g.label}</Text>
                    {n ? <View style={s.badge}><Text style={s.badgeText}>{n}</Text></View> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
            <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
              {!current ? <Text style={s.empty}>{word("product.noFilterByThatName")}</Text> : null}
              {current && options.map((o) => {
                const on = isOn(current, o.key);
                const icon = current.multi ? (on ? "checkbox" : "square-outline") : on ? "radio-button-on" : "radio-button-off";
                return (
                  <Pressable key={o.key} onPress={() => pick(current, o.key)} style={s.option}
                    accessibilityRole={current.multi ? "checkbox" : "radio"} accessibilityState={{ checked: on }}
                    accessibilityLabel={`${o.label}${o.count != null ? word("product.item", { count: o.count, value: o.count === 1 ? "" : word("common.s") }) : ""}`}>
                    <Text style={s.optionText}>{o.label}</Text>
                    {o.count != null ? <Text style={s.count}>{o.count}</Text> : null}
                    <Ionicons name={icon} size={22} color={on ? c.primaryInk : c.muted} />
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
          <View style={[s.foot, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <Button title={word("product.clearAll")} variant="secondary" onPress={onClear} style={{ flex: 1 }} />
            <Button title={total ? word("product.showItem", { total, value: total === 1 ? "" : word("common.s") }) : word("product.nothingMatches")} disabled={!total} onPress={onClose} style={{ flex: 1.6 }} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
