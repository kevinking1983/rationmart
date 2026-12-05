import Ionicons from "@expo/vector-icons/Ionicons";
import { MAX_TIP, formatInr } from "@ration/shared";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { TextField, Typography } from "@/components/ui";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles, useTheme } from "@/lib/theme";

import { TIP_CHOICES } from "./checkoutRules";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, marginTop: 12, gap: 12 },
    head: { flexDirection: "row", gap: 10 },
    icon: { width: t.fs(44), height: t.fs(44), borderRadius: t.fs(22), backgroundColor: c.cream, alignItems: "center", justifyContent: "center" },
    row: { flexDirection: "row", gap: 8 },
    opt: { flex: 1, minHeight: t.touch, borderWidth: 1.5, borderColor: c.line, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: c.card },
    on: { borderColor: c.primaryInk, backgroundColor: c.mint },
  }),
);

/**
 * "Thank your delivery partner" (the Cart mockup): ₹10, ₹20, ₹30 or another amount (up to the
 * app's limit). The whole tip goes to the rider (true since 0060). Tapping the chosen one again
 * takes it off.
 */
export function Tip({ tip, onChange }: { tip: number; onChange: (paise: number) => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const preset = (TIP_CHOICES as readonly number[]).includes(tip);
  const [other, setOther] = useState(tip > 0 && !preset);
  const [typed, setTyped] = useState(tip > 0 && !preset ? String(tip / 100) : "");
  const choose = (paise: number) => {
    selectionFeedback();
    setOther(false);
    onChange(tip === paise ? 0 : paise);
  };
  const max = MAX_TIP / 100;
  return (
    <View style={s.box}>
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Typography variant="heading" weight="heavy" accessibilityRole="header">{word("common.thankYourDeliveryPartner")}</Typography>
          <Typography variant="caption" tone="muted">{word("common.yourWholeTipGoes")}</Typography>
        </View>
        <View style={s.icon}><Ionicons name="bicycle" size={22} color={c.goldInk} /></View>
      </View>
      <View style={s.row} accessibilityRole="radiogroup" accessibilityLabel={word("common.tip")}>
        {TIP_CHOICES.map((p) => {
          const on = tip === p && !other;
          return (
            <Pressable key={p} onPress={() => choose(p)} style={[s.opt, on && s.on]} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={word("cart.tip", { p: formatInr(p) })}>
              <Typography variant="label" weight="heavy">{formatInr(p)}</Typography>
            </Pressable>
          );
        })}
        <Pressable
          onPress={() => {
            selectionFeedback();
            if (other) {
              setOther(false);
              setTyped("");
              onChange(0);
            } else setOther(true);
          }}
          style={[s.opt, other && s.on]}
          accessibilityRole="radio"
          accessibilityState={{ checked: other }}
          accessibilityLabel={word("cart.anotherAmount")}
        >
          <Typography variant="label" weight="heavy">{word("common.other")}</Typography>
        </Pressable>
      </View>
      {other ? (
        <TextField
          accessibilityLabel={word("cart.tipAmountInRupees")}
          placeholder={word("cart.anyAmountUpTo", { max })}
          keyboardType="number-pad"
          prefix={<Typography tone="muted">₹</Typography>}
          value={typed}
          maxLength={3}
          onChangeText={(v) => {
            const digits = v.replace(/\D/g, "");
            const rupees = Math.min(Number(digits || 0), max);
            setTyped(digits ? String(rupees) : "");
            onChange(rupees * 100);
          }}
        />
      ) : null}
    </View>
  );
}
