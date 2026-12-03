import Ionicons from "@expo/vector-icons/Ionicons";
import { FLOORS, floorName, floorOption } from "@ration/api";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Chip, Sheet, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

/**
 * Heavy items to the door (heavy build, mockup Address-App): the floor (a list: Ground, 1st ... 30th)
 * and, above the ground floor, "Lift in the building?" Yes / No. The delivery partner sees them
 * before setting out. The form checks them on Save (floorFormError).
 */
export function FloorLift({ floor, lift, onFloor, onLift }: {
  floor: number | null;
  lift: boolean | null;
  onFloor: (floor: number) => void;
  onLift: (lift: boolean) => void;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View style={s.wrap}>
      <View style={s.field}>
        <Text style={s.label}>Floor</Text>
        <Pressable
          onPress={() => setOpen(true)}
          style={({ pressed }) => [s.box, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
          accessibilityLabel={floor == null ? "Floor, not chosen. Choose the floor" : `Floor, ${floorName(floor)}. Change`}
        >
          <Text style={[s.value, floor == null && s.placeholder]}>{floor == null ? "Choose the floor" : floorName(floor)}</Text>
          <Ionicons name="chevron-down" size={18} color={c.muted} />
        </Pressable>
      </View>
      {floor != null && floor > 0 ? (
        <View style={s.field}>
          <Text style={s.label}>Lift in the building?</Text>
          <View style={s.chips}>
            <Chip label="Yes" selected={lift === true} onPress={() => onLift(true)} accessibilityLabel="Lift in the building: yes" />
            <Chip label="No" selected={lift === false} onPress={() => onLift(false)} accessibilityLabel="Lift in the building: no" />
          </View>
        </View>
      ) : null}
      <Typography variant="caption" tone="muted">The delivery partner sees it before setting out with heavy bags.</Typography>

      <Sheet visible={open} onClose={() => setOpen(false)} title="Floor" subtitle="Ground if it is a house">
        {FLOORS.map((n) => {
          const on = n === floor;
          return (
            <Pressable
              key={n}
              onPress={() => {
                onFloor(n);
                setOpen(false);
              }}
              style={s.row}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={floorName(n)}
            >
              <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={22} color={c.primaryInk} />
              <Text style={s.rowText}>{floorOption(n)}</Text>
            </Pressable>
          );
        })}
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    wrap: { gap: t.space.md },
    field: { gap: 4 },
    label: { color: c.ink, fontSize: t.fs(13), fontWeight: "600" },
    box: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: c.card, borderRadius: t.radius.button + 2, borderWidth: 1, borderColor: c.line, minHeight: t.fs(50), paddingHorizontal: 12 },
    value: { color: c.ink, fontSize: t.fs(15) },
    placeholder: { color: c.muted },
    chips: { flexDirection: "row", gap: t.space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: t.touch + 4 },
    rowText: { color: c.ink, fontSize: t.fs(15) },
  }),
);
