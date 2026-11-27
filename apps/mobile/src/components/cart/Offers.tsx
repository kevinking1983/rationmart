import Ionicons from "@expo/vector-icons/Ionicons";
import { formatInr } from "@ration/shared";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Button, Sheet, TextField, Typography } from "@/components/ui";
import type { Coupon } from "@ration/api";
import { makeStyles, useTheme } from "@/lib/theme";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, marginTop: 12, minHeight: t.touch + 16 },
    entry: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
    coupon: { borderWidth: 1.5, borderColor: c.line, borderRadius: t.radius.card, padding: 12, gap: 4, marginTop: 8 },
    on: { borderColor: c.primaryInk, backgroundColor: c.mint },
    code: { alignSelf: "flex-start", borderWidth: 1, borderStyle: "dashed", borderColor: c.primaryInk, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
    head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  }),
);

/**
 * "Offers and coupons" (the Cart mockup): one row saying what fits this cart; it opens a sheet with
 * the coupons offered here (0087) and a box for a code. Coupons that need a bigger cart say how much
 * more. Not for B2B (the cart leaves this out there).
 */
export function Offers({ coupons, applied, saving, subtotal, error, onApply, onRemove }: {
  coupons: Coupon[];
  /** The coupon code on the cart now (valid or not). */
  applied: string | null;
  /** What the applied coupon takes off the bill (0 when it does not apply yet). */
  saving: number;
  subtotal: number;
  /** Why the applied code does not work (the bill's coupon_error, or a code not found). */
  error: string | null;
  /** Resolves to an error sentence, or null once applied. */
  onApply: (code: string) => Promise<string | null>;
  onRemove: () => void;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [typedError, setTypedError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fit = coupons.filter((x) => x.min_order_amount <= subtotal).length;
  const line = applied
    ? saving > 0 ? `${applied} applied · you save ${formatInr(saving)}` : error ?? `${applied} applied`
    : fit ? `${fit} ${fit === 1 ? "coupon fits" : "coupons fit"} this cart`
    : coupons.length ? `${coupons.length} ${coupons.length === 1 ? "offer" : "offers"} for you`
    : "Have a code? Add it here";
  const apply = async (value: string) => {
    if (!value.trim()) return;
    setBusy(true);
    const problem = await onApply(value.trim().toUpperCase());
    setBusy(false);
    setTypedError(problem);
    if (!problem) {
      setCode("");
      setOpen(false);
    }
  };
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={s.row} accessibilityRole="button" accessibilityLabel={`Offers and coupons. ${line}`}>
        <Ionicons name="pricetag-outline" size={20} color={c.primaryInk} />
        <View style={{ flex: 1 }}>
          <Typography variant="body" weight="heavy">Offers and coupons</Typography>
          <Typography variant="caption" tone={applied && error && !saving ? "danger" : applied ? "mint" : "muted"}>{line}</Typography>
        </View>
        <Typography variant="label" weight="heavy" tone="primary">{applied ? "Change ›" : "See all ›"}</Typography>
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title="Offers and coupons" subtitle="Pick one, or type a code you have.">
        <View style={s.entry}>
          <View style={{ flex: 1 }}>
            <TextField
              accessibilityLabel="Coupon code"
              placeholder="Enter coupon code"
              autoCapitalize="characters"
              autoCorrect={false}
              value={code}
              onChangeText={(v) => {
                setCode(v);
                setTypedError(null);
              }}
              onSubmitEditing={() => void apply(code)}
              returnKeyType="done"
              error={typedError}
            />
          </View>
          <Button title="Apply" variant="secondary" loading={busy} onPress={() => void apply(code)} />
        </View>
        {applied ? (
          <Button title={`Remove ${applied}`} variant="ghost" onPress={() => { onRemove(); setOpen(false); }} style={{ alignSelf: "flex-start" }} />
        ) : null}
        {coupons.map((x) => {
          const on = applied?.toUpperCase() === x.code.toUpperCase();
          const short = x.min_order_amount - subtotal;
          return (
            <Pressable
              key={x.id}
              onPress={() => (on ? undefined : void apply(x.code))}
              style={[s.coupon, on && s.on]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Coupon ${x.code}, ${x.title}${short > 0 ? `, add ${formatInr(short)} more to use it` : ""}`}
            >
              <View style={s.head}>
                <View style={s.code}><Typography variant="small" weight="heavy" tone="primary">{x.code}</Typography></View>
                <Typography variant="caption" weight="heavy" tone={on ? "mint" : "primary"}>{on ? "Applied" : "Apply"}</Typography>
              </View>
              <Typography variant="label" weight="bold">{x.title}</Typography>
              {x.description ? <Typography variant="caption" tone="muted">{x.description}</Typography> : null}
              {short > 0 ? <Typography variant="caption" tone="gold">Add {formatInr(short)} more to use it</Typography> : null}
            </Pressable>
          );
        })}
      </Sheet>
    </>
  );
}
