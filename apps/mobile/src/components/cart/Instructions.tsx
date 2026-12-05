import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { saveNoteDefault } from "@ration/api";

import { TextField, Typography } from "@/components/ui";
import { useWho } from "@/components/forOthers/who";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles, useTheme } from "@/lib/theme";

import { INSTRUCTIONS, type Instruction } from "./checkoutRules";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, marginTop: 12, gap: 10 },
    row: { gap: 8, paddingRight: 4 },
    tile: { width: t.fs(104), minHeight: t.fs(84), borderWidth: 1.5, borderColor: c.line, borderRadius: t.radius.card, padding: 10, gap: 8, backgroundColor: c.card },
    on: { borderColor: c.primaryInk, backgroundColor: c.mint },
    box18: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: c.muted, alignItems: "center", justifyContent: "center" },
    boxOn: { backgroundColor: c.primary, borderColor: c.primary },
    saveRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: t.touch },
  }),
);

/**
 * "Delivery instructions" (the Cart mockup): tiles to tick and a note, sent with the order as its
 * note, which the delivery partner sees. (The mockup's voice note is left out: the app has no
 * recorded notes yet.) checkout build (0176, point 127): with a saved address (`canSave`) they are
 * filled in from it; a change is for this order unless "Save for next time at this address" is ticked
 * (ticked by default while nothing is saved yet).
 */
export function Instructions({ canSave = false }: { canSave?: boolean }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const tiles = useWho((w) => w.tiles);
  const note = useWho((w) => w.note);
  const saved = useWho((w) => w.saved);
  const saveNote = useWho((w) => w.saveNote);
  const set = useWho((w) => w.set);
  const saveDefault = canSave ? saveNoteDefault(saved, { note, tiles }) : null;
  const saving = saveNote ?? saveDefault;
  const fromAddress = canSave && saveDefault === null && (!!saved.note || saved.tiles.length > 0);
  const [writing, setWriting] = useState(false);
  const toggle = (i: Instruction) => {
    selectionFeedback();
    set({ tiles: tiles.includes(i) ? tiles.filter((x) => x !== i) : [...tiles, i] });
  };
  const showNote = writing || !!note;
  return (
    <View style={s.box}>
      <View>
        <Typography variant="heading" weight="heavy" accessibilityRole="header">{word("common.deliveryInstructions")}</Typography>
        <Typography variant="caption" tone="muted">{word("cart.yourDeliveryPartnerSees")}</Typography>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {INSTRUCTIONS.map((i) => {
          const on = tiles.includes(i);
          return (
            <Pressable key={i} onPress={() => toggle(i)} style={[s.tile, on && s.on]} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={i}>
              <View style={[s.box18, on && s.boxOn]}>{on ? <Ionicons name="checkmark" size={13} color={c.onPrimary} /> : null}</View>
              <Typography variant="caption" weight="semibold">{i}</Typography>
            </Pressable>
          );
        })}
        <Pressable onPress={() => setWriting(true)} style={[s.tile, showNote && s.on]} accessibilityRole="button" accessibilityLabel={word("cart.addANoteFor")}>
          <Ionicons name="create-outline" size={20} color={c.primaryInk} />
          <Typography variant="caption" weight="semibold" tone="primary">{word("common.addANote")}</Typography>
        </Pressable>
      </ScrollView>
      {showNote ? (
        <TextField
          accessibilityLabel={word("common.noteForTheDelivery")}
          placeholder={word("cart.forExampleRingThe")}
          value={note}
          onChangeText={(v) => set({ note: v })}
          maxLength={200}
          autoFocus={writing && !note}
        />
      ) : null}
      {fromAddress ? <Typography variant="caption" tone="muted">{word("common.savedWithThisAddress")}</Typography> : null}
      {saveDefault !== null ? (
        <Pressable onPress={() => { selectionFeedback(); set({ saveNote: !saving }); }} style={s.saveRow} accessibilityRole="checkbox" accessibilityState={{ checked: !!saving }} accessibilityLabel={word("common.saveForNextTime")}>
          <Ionicons name={saving ? "checkbox" : "square-outline"} size={22} color={saving ? c.primaryInk : c.muted} />
          <Typography variant="caption" style={{ flex: 1 }}>{word("common.saveForNextTime")}</Typography>
        </Pressable>
      ) : null}
    </View>
  );
}
