import Ionicons from "@expo/vector-icons/Ionicons";
import { SORT_LABEL, type BrowseOptions, type BrowseSort } from "@ration/api";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";

const SORTS: BrowseSort[] = ["shelf", "popular", "price_asc", "price_desc"];

function Chip({ label, on, onPress, hint, menu }: { label: string; on?: boolean; onPress: () => void; hint?: string; menu?: boolean }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: !!on }} accessibilityHint={hint}>
      <Typography variant="caption" weight="semibold" style={{ color: on ? colors.primary : colors.text }}>{label}</Typography>
      {menu ? <Ionicons name="chevron-down" size={14} color={on ? colors.primary : colors.textMuted} /> : null}
    </Pressable>
  );
}

/** A list to pick one from, rising from the bottom of the screen. */
function Picker({ title, items, value, onPick, onClose }: { title: string; items: { key: string; label: string }[]; value: string; onPick: (key: string) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}>
        <Typography variant="heading" accessibilityRole="header">{title}</Typography>
        <ScrollView style={{ maxHeight: 420 }}>
          {items.map((it) => (
            <Pressable key={it.key} onPress={() => { onPick(it.key); onClose(); }} style={styles.option} accessibilityRole="radio" accessibilityState={{ selected: it.key === value }}>
              <Typography style={{ flex: 1 }}>{it.label}</Typography>
              {it.key === value ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Sort and filter (price, popular, veg, brand) above a category's or a search's products. */
export function BrowseControls({ value, onChange, brands, hasVeg = true }: { value: BrowseOptions; onChange: (v: BrowseOptions) => void; brands: { name: string; count: number }[]; hasVeg?: boolean }) {
  const [open, setOpen] = useState<"sort" | "brand" | null>(null);
  const sort = value.sort ?? "shelf";
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bar} keyboardShouldPersistTaps="handled">
        <Chip label={sort === "shelf" ? "Sort" : SORT_LABEL[sort]} on={sort !== "shelf"} menu onPress={() => setOpen("sort")} hint="Choose the order of the products" />
        {hasVeg ? <Chip label="Veg" on={value.veg === true} onPress={() => onChange({ ...value, veg: value.veg === true ? null : true })} /> : null}
        {hasVeg ? <Chip label="Non-veg" on={value.veg === false} onPress={() => onChange({ ...value, veg: value.veg === false ? null : false })} /> : null}
        {brands.length ? <Chip label={value.brand ?? "Brand"} on={!!value.brand} menu onPress={() => setOpen("brand")} hint="Show one brand only" /> : null}
        {value.veg != null || value.brand || sort !== "shelf" ? <Chip label="Clear" onPress={() => onChange({})} /> : null}
      </ScrollView>
      {open === "sort" ? (
        <Picker title="Sort by" value={sort} items={SORTS.map((s) => ({ key: s, label: SORT_LABEL[s] }))} onPick={(k) => onChange({ ...value, sort: k as BrowseSort })} onClose={() => setOpen(null)} />
      ) : null}
      {open === "brand" ? (
        <Picker title="Brand" value={value.brand ?? ""} items={[{ key: "", label: "All brands" }, ...brands.map((b) => ({ key: b.name, label: `${b.name} (${b.count})` }))]}
          onPick={(k) => onChange({ ...value, brand: k || null })} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: { backgroundColor: colors.background, padding: spacing.lg, gap: spacing.sm, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
  option: { flexDirection: "row", alignItems: "center", minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.divider },
});
