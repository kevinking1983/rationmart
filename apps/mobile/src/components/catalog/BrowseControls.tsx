import Ionicons from "@expo/vector-icons/Ionicons";
import { SORT_LABEL, type BrowseOptions, type BrowseSort } from "@ration/api";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet } from "react-native";

import { Chip, Sheet, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

const SORTS: BrowseSort[] = ["shelf", "popular", "price_asc", "price_desc"];

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    bar: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
    option: { flexDirection: "row", alignItems: "center", minHeight: t.touch, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
  }),
);

/** A list to pick one from, in a bottom sheet. */
function Picker({ title, items, value, onPick, onClose }: { title: string; items: { key: string; label: string }[]; value: string; onPick: (key: string) => void; onClose: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <Sheet visible onClose={onClose} title={title}>
      {items.map((it) => (
        <Pressable key={it.key} onPress={() => { onPick(it.key); onClose(); }} style={s.option} accessibilityRole="radio" accessibilityState={{ selected: it.key === value }}>
          <Typography style={{ flex: 1 }} weight={it.key === value ? "bold" : undefined}>{it.label}</Typography>
          {it.key === value ? <Ionicons name="checkmark" size={20} color={c.primaryInk} /> : null}
        </Pressable>
      ))}
    </Sheet>
  );
}

/** Sort and filter (price, popular, veg, brand) above a category's or a search's products. */
export function BrowseControls({ value, onChange, brands, hasVeg = true }: { value: BrowseOptions; onChange: (v: BrowseOptions) => void; brands: { name: string; count: number }[]; hasVeg?: boolean }) {
  const s = useStyles();
  const [open, setOpen] = useState<"sort" | "brand" | null>(null);
  const sort = value.sort ?? "shelf";
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.bar} keyboardShouldPersistTaps="handled">
        <Chip label={sort === "shelf" ? "Sort" : SORT_LABEL[sort]} selected={sort !== "shelf"} menu onPress={() => setOpen("sort")} hint="Choose the order of the products" />
        {hasVeg ? <Chip label="Veg" selected={value.veg === true} onPress={() => onChange({ ...value, veg: value.veg === true ? null : true })} /> : null}
        {hasVeg ? <Chip label="Non-veg" selected={value.veg === false} onPress={() => onChange({ ...value, veg: value.veg === false ? null : false })} /> : null}
        {brands.length ? <Chip label={value.brand ?? "Brand"} selected={!!value.brand} menu onPress={() => setOpen("brand")} hint="Show one brand only" /> : null}
        {value.veg != null || value.brand || sort !== "shelf" ? <Chip label="Clear" onPress={() => onChange({})} /> : null}
      </ScrollView>
      {open === "sort" ? (
        <Picker title="Sort by" value={sort} items={SORTS.map((k) => ({ key: k, label: SORT_LABEL[k] }))} onPick={(k) => onChange({ ...value, sort: k as BrowseSort })} onClose={() => setOpen(null)} />
      ) : null}
      {open === "brand" ? (
        <Picker title="Brand" value={value.brand ?? ""} items={[{ key: "", label: "All brands" }, ...brands.map((b) => ({ key: b.name, label: `${b.name} (${b.count})` }))]}
          onPick={(k) => onChange({ ...value, brand: k || null })} onClose={() => setOpen(null)} />
      ) : null}
    </>
  );
}
