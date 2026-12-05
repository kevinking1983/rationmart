import Ionicons from "@expo/vector-icons/Ionicons";
import { describeFamilyCartError, FAMILY_LINE_MAX, FAMILY_NOTE_MAX, type FamilyCartState, type FamilyLine } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { Button, Sheet, TextField, Typography } from "@/components/ui";
import { catalogApi, type Product } from "@/lib/api/catalog";
import { accountKeys, familyCartApi } from "@/lib/api/myAccount";
import { tapFeedback } from "@/lib/haptics";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { useCatalogSource } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    result: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, minHeight: t.fs(56), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.lineSoft },
    photo: { borderRadius: t.radius.button, overflow: "hidden", backgroundColor: c.mint },
    picked: { gap: 12, paddingVertical: 4 },
    stepper: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", backgroundColor: c.primary, borderRadius: t.radius.button },
    stepButton: { width: t.touch, height: t.fs(40), alignItems: "center", justifyContent: "center" },
    count: { minWidth: t.fs(32), alignItems: "center" },
    empty: { paddingVertical: 16 },
  }),
);

/** − 2 + on green (the mockup's stepper), from 1 to the most a line can hold. */
export function Stepper({ value, onChange, max = FAMILY_LINE_MAX }: { value: number; onChange: (n: number) => void; max?: number }) {
  const s = useStyles();
  const { colors: c, fs } = useTheme();
  const step = (d: number) => {
    const n = Math.min(max, Math.max(1, value + d));
    if (n !== value) {
      tapFeedback();
      onChange(n);
    }
  };
  return (
    <View style={s.stepper} accessibilityRole="adjustable" accessibilityLabel={word("family.quantity", { value })}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === "increment" ? 1 : -1)}>
      <Pressable onPress={() => step(-1)} style={s.stepButton} accessibilityLabel={word("common.oneLess")}><Ionicons name="remove" size={fs(18)} color={c.onPrimary} /></Pressable>
      <View style={s.count}><Typography variant="cardTitle" tone="onPrimary">{value}</Typography></View>
      <Pressable onPress={() => step(1)} style={s.stepButton} accessibilityLabel={word("common.oneMore")}><Ionicons name="add" size={fs(18)} color={c.onPrimary} /></Pressable>
    </View>
  );
}

/** After a change the server returns the whole family cart: put it straight in the cache. */
const useSetFamily = () => {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id ?? "");
  return (state: FamilyCartState) => qc.setQueryData(accountKeys.familyCart(userId), state);
};

/**
 * "Add to the list": find a product at your store, choose how many, add a note ("the green one, not
 * the red") and it goes on the family's list with your name.
 */
export function AddToFamilySheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const s = useStyles();
  const { colors: c, fs } = useTheme();
  const source = useCatalogSource();
  const setFamily = useSetFamily();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [picked, setPicked] = useState<Product | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [note, setNote] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  const results = useQuery({
    queryKey: ["family-search", source, debounced],
    queryFn: () => catalogApi.search(source!, debounced, 20),
    enabled: visible && !!source && debounced.length >= 2,
  });
  const add = useMutation({
    mutationFn: () => familyCartApi.add(picked!.id, quantity, note),
    onSuccess: (state) => {
      setFamily(state);
      setPicked(null);
      setQuantity(1);
      setNote("");
      setQuery("");
      onClose();
    },
  });
  const close = () => {
    setPicked(null);
    add.reset();
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={picked ? picked.name : word("family.addToTheList")}
      subtitle={picked ? picked.unit_label : word("family.everyoneSeesWhoAdded")}
      footer={picked ? (
        <View style={{ gap: 8 }}>
          {add.isError ? <Typography variant="caption" tone="danger">{describeFamilyCartError(add.error)}</Typography> : null}
          <Button title={word("family.addToTheList2", { quantity })} fullWidth loading={add.isPending} onPress={() => add.mutate()} />
          <Button title={word("family.chooseSomethingElse")} variant="ghost" fullWidth onPress={() => setPicked(null)} />
        </View>
      ) : undefined}
    >
      {picked ? (
        <View style={s.picked}>
          <Stepper value={quantity} onChange={setQuantity} max={Math.min(FAMILY_LINE_MAX, Math.max(1, picked.available))} />
          <TextField
            label={word("family.aNoteForWhoever")}
            placeholder={word("family.forExampleTheGreen")}
            value={note}
            onChangeText={setNote}
            maxLength={FAMILY_NOTE_MAX}
            hint={`${note.length}/${FAMILY_NOTE_MAX}`}
          />
        </View>
      ) : (
        <View>
          <TextField
            accessibilityLabel={word("family.searchForAnItem")}
            placeholder={word("family.searchForExampleMilk")}
            value={query}
            onChangeText={setQuery}
            autoFocus
            returnKeyType="search"
            prefix={<Ionicons name="search" size={fs(18)} color={c.muted} />}
          />
          {!source ? (
            <Typography variant="caption" tone="muted" style={s.empty}>{word("family.setYourDeliveryLocation")}</Typography>
          ) : results.isFetching ? (
            <ActivityIndicator color={c.primaryInk} style={s.empty} />
          ) : debounced.length >= 2 && !results.data?.length ? (
            <Typography variant="caption" tone="muted" style={s.empty}>{word("family.nothingFoundFor")}{debounced}{word("family.tryAnotherWord")}</Typography>
          ) : (
            (results.data ?? []).map((p) => (
              <Pressable key={p.id} onPress={() => { setPicked(p); setQuantity(1); }} style={s.result} accessibilityRole="button" accessibilityLabel={`${p.name}, ${p.unit_label}, ${formatInr(p.price)}`}>
                <View style={s.photo}><ProductImage uri={p.images[0]} size={fs(44)} /></View>
                <View style={{ flex: 1 }}>
                  <Typography variant="label" weight="bold" numberOfLines={2}>{p.name}</Typography>
                  <Typography variant="small" tone="muted">{p.unit_label} · {formatInr(p.price)}</Typography>
                </View>
                <Ionicons name="add-circle" size={fs(26)} color={c.primaryInk} />
              </Pressable>
            ))
          )}
        </View>
      )}
    </Sheet>
  );
}

/** Change a line you may change (yours; any for the payer): how many, the note, or take it off. */
export function EditLineSheet({ line, onClose }: { line: FamilyLine | null; onClose: () => void }) {
  const s = useStyles();
  const setFamily = useSetFamily();
  const [quantity, setQuantity] = useState(line?.quantity ?? 1);
  const [note, setNote] = useState(line?.note ?? "");
  const save = useMutation({ mutationFn: () => familyCartApi.update(line!.id, quantity, note), onSuccess: (st) => { setFamily(st); onClose(); } });
  const remove = useMutation({ mutationFn: () => familyCartApi.remove(line!.id), onSuccess: (st) => { setFamily(st); onClose(); } });
  const error = save.error ?? remove.error;
  return (
    <Sheet
      visible={!!line}
      onClose={onClose}
      title={line?.name}
      subtitle={line ? word("family.addedBy", { unit_label: line.unit_label, value: line.mine ? word("family.you") : line.added_by }) : undefined}
      footer={
        <View style={{ gap: 8 }}>
          {error ? <Typography variant="caption" tone="danger">{describeFamilyCartError(error)}</Typography> : null}
          <Button title={word("common.save")} fullWidth loading={save.isPending} onPress={() => save.mutate()} />
          <Button title={word("family.takeItOffThe")} variant="ghost" fullWidth loading={remove.isPending} onPress={() => remove.mutate()} />
        </View>
      }
    >
      <View style={s.picked}>
        <Stepper value={quantity} onChange={setQuantity} />
        <TextField label={word("family.noteOptional")} value={note} onChangeText={setNote} maxLength={FAMILY_NOTE_MAX} hint={`${note.length}/${FAMILY_NOTE_MAX}`} />
      </View>
    </Sheet>
  );
}
