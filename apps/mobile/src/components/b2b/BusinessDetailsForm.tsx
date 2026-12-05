import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button, Sheet, Tag, TextField, Typography } from "@/components/ui";
import {
  b2bOrdersApi,
  BUSINESS_TYPES,
  businessDetailsProblem,
  clockWords,
  DAY_SHORT,
  describeBusinessDetailsError,
  emptyBusinessDetails,
  GST_STATES,
  GSTIN_EXAMPLE,
  HALF_HOURS,
  stateName,
  tidyGstin,
  useBusinessProfile,
  type BusinessDetails,
  type BusinessProfile,
  type BusinessType,
} from "@/lib/api/b2b";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/**
 * b2border build (0151): the business form (the B2B-Business mockup). Business name and GSTIN (as
 * today, checked with its check character), the legal name, a must-fill type of business, the billing
 * address (or the delivery address), the state (it must match the GSTIN) and the receiving hours. The
 * same form opens from the Business gate (first time), the checkout's "Your business" card and
 * Account › Business details. Saved on the server only; nothing of it is kept on the phone.
 */
export function BusinessDetailsForm({ onSaved, submitLabel = "Save" }: { onSaved?: () => void; submitLabel?: string }) {
  const s = useStyles();
  const saved = useBusinessProfile();
  if (saved.isLoading) return null;
  if (saved.isError || !saved.isSuccess) {
    return (
      <View style={s.card}>
        <Typography tone="muted">{word("common.couldNotLoadYour")}</Typography>
        <Button title={word("common.tryAgain")} variant="secondary" size="sm" onPress={() => void saved.refetch()} />
      </View>
    );
  }
  return <Form initial={fromSaved(saved.data)} onSaved={onSaved} submitLabel={submitLabel} />;
}

/** The saved details as the form starts (a business saved before 0151 brings its name and GSTIN). */
const fromSaved = (x: BusinessProfile | null): BusinessDetails => {
  const base = emptyBusinessDetails();
  if (!x) return base;
  return {
    business_name: x.business_name ?? "",
    gstin: x.gstin ?? "",
    legal_name: x.legal_name ?? "",
    business_type: (x.business_type as BusinessType | null) ?? null,
    billing_same: x.billing_same ?? true,
    billing_line: x.billing_line ?? "",
    billing_city: x.billing_city ?? "",
    billing_pincode: x.billing_pincode ?? "",
    billing_state: x.billing_state ?? (x.gstin ? x.gstin.slice(0, 2) : null),
    receiving_days: x.receiving_days?.length ? x.receiving_days : base.receiving_days,
    receiving_times: x.receiving_times?.length ? x.receiving_times : base.receiving_times,
  };
};

function Form({ initial, onSaved, submitLabel }: { initial: BusinessDetails; onSaved?: () => void; submitLabel: string }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const [d, setD] = useState<BusinessDetails>(initial);
  const [statePick, setStatePick] = useState(false);
  const [timePick, setTimePick] = useState<{ i: number; end: "from" | "to" } | null>(null);
  const [done, setDone] = useState(false);
  const set = (patch: Partial<BusinessDetails>) => {
    setDone(false);
    setD((v) => ({ ...v, ...patch }));
  };

  const save = useMutation({
    mutationFn: async () => {
      const problem = businessDetailsProblem({ ...d, gstin: tidyGstin(d.gstin ?? "") });
      if (problem) throw new Error(problem);
      try {
        await b2bOrdersApi.saveBusinessDetails(d);
      } catch (e) {
        throw new Error(describeBusinessDetailsError(e));
      }
    },
    onSuccess: async () => {
      setDone(true);
      await qc.invalidateQueries({ queryKey: queryKeys.business(userId) });
      // The wholesale shops open with the saved GSTIN and type; the delivery times follow the hours.
      await qc.invalidateQueries({ queryKey: ["retailers"] });
      await qc.invalidateQueries({ queryKey: ["b2b-times"] });
      onSaved?.();
    },
  });

  const toggleDay = (day: number) => set({ receiving_days: d.receiving_days.includes(day) ? d.receiving_days.filter((x) => x !== day) : [...d.receiving_days, day].sort() });
  const setTime = (i: number, end: "from" | "to", v: string) => set({ receiving_times: d.receiving_times.map((t, n) => (n === i ? { ...t, [end]: v } : t)) });

  return (
    <View style={s.card}>
      <Typography variant="cardTitle" accessibilityRole="header">{word("common.yourBusiness")}</Typography>
      <Typography variant="caption" tone="muted">{word("b2b.savedOnceEveryBusiness")}</Typography>

      <TextField label={word("b2b.businessName")} value={d.business_name} onChangeText={(t) => set({ business_name: t })} maxLength={120} />
      <TextField
        label={word("b2b.gstin")}
        placeholder={word("b2b.forExample", { GSTIN_EXAMPLE })}
        autoCapitalize="characters"
        autoCorrect={false}
        value={d.gstin ?? ""}
        onChangeText={(t) => {
          const g = t.toUpperCase();
          // The state follows a GSTIN typed in full, until the business chooses another.
          const code = tidyGstin(g).slice(0, 2);
          set({ gstin: g, ...(tidyGstin(g).length === 15 && !d.billing_state && /^\d{2}$/.test(code) ? { billing_state: code } : {}) });
        }}
        maxLength={20}
      />
      <Typography variant="caption" tone="muted">{word("b2b.b2bOrdersAreBilled")}</Typography>
      <TextField label={word("b2b.legalNameAsOn")} value={d.legal_name ?? ""} onChangeText={(t) => set({ legal_name: t })} maxLength={160} />

      <View style={s.head}>
        <Typography variant="label" weight="heavy">{word("b2b.typeOfBusiness")}</Typography>
        <Tag label={word("b2b.mustFill")} tone="gold" />
      </View>
      <View style={s.wrap} accessibilityRole="radiogroup" accessibilityLabel={word("b2b.typeOfBusiness")}>
        {BUSINESS_TYPES.map((t) => {
          const on = d.business_type === t.value;
          return (
            <Pressable key={t.value} onPress={() => set({ business_type: t.value })} style={[s.choice, on && s.choiceOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
              <Typography variant="label" weight={on ? "heavy" : "medium"} tone={on ? "primary" : "default"}>{t.label}</Typography>
            </Pressable>
          );
        })}
      </View>

      <Typography variant="label" weight="heavy">{word("b2b.billingAddress")}</Typography>
      <Typography variant="caption" tone="muted">{word("b2b.printedOnEveryTax")}</Typography>
      <Pressable onPress={() => set({ billing_same: !d.billing_same })} style={s.tick} accessibilityRole="checkbox" accessibilityState={{ checked: d.billing_same }}>
        <Ionicons name={d.billing_same ? "checkbox" : "square-outline"} size={24} color={d.billing_same ? c.primaryInk : c.muted} />
        <Typography variant="label">{word("b2b.sameAsTheDelivery")}</Typography>
      </Pressable>
      {d.billing_same ? null : (
        <>
          <TextField label={word("b2b.shopBuildingAndStreet")} value={d.billing_line ?? ""} onChangeText={(t) => set({ billing_line: t })} maxLength={200} />
          <View style={s.row}>
            <View style={{ flex: 1 }}><TextField label={word("common.city")} value={d.billing_city ?? ""} onChangeText={(t) => set({ billing_city: t })} maxLength={80} /></View>
            <View style={{ flex: 1 }}><TextField label={word("b2b.pinCode")} keyboardType="number-pad" value={d.billing_pincode ?? ""} onChangeText={(t) => set({ billing_pincode: t.replace(/\D/g, "") })} maxLength={6} /></View>
          </View>
        </>
      )}
      <Typography variant="label" weight="heavy">{word("b2b.state")}</Typography>
      <Pressable onPress={() => setStatePick(true)} style={s.select} accessibilityRole="button" accessibilityLabel={word("b2b.state2", { value: stateName(d.billing_state) || word("b2b.choose") })}>
        <Typography variant="body">{stateName(d.billing_state) || word("b2b.chooseYourState")}</Typography>
        <Ionicons name="chevron-down" size={18} color={c.muted} />
      </Pressable>
      {d.billing_state && tidyGstin(d.gstin ?? "").slice(0, 2) === d.billing_state ? (
        <Typography variant="caption" tone="muted">{word("b2b.matchesYourGstin")}{d.billing_state}{word("b2b.is")}{stateName(d.billing_state)}{word("b2b.theInvoiceSPlace")}</Typography>
      ) : null}

      <Typography variant="label" weight="heavy">{word("b2b.receivingHours")}</Typography>
      <Typography variant="caption" tone="muted">{word("b2b.weDeliverOnlyInside")}</Typography>
      <View style={s.days} accessibilityLabel={word("b2b.days")}>
        {DAY_SHORT.map((label, i) => {
          const on = d.receiving_days.includes(i + 1);
          return (
            <Pressable key={label} onPress={() => toggleDay(i + 1)} style={[s.day, on && s.choiceOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}>
              <Typography variant="label" weight={on ? "heavy" : "medium"} tone={on ? "primary" : "default"}>{label}</Typography>
            </Pressable>
          );
        })}
      </View>
      {d.receiving_times.map((t, i) => (
        <View key={i} style={s.row}>
          <Pressable onPress={() => setTimePick({ i, end: "from" })} style={[s.select, { flex: 1 }]} accessibilityRole="button" accessibilityLabel={word("b2b.from", { from: clockWords(t.from) })}>
            <Typography variant="body">{clockWords(t.from)}</Typography>
            <Ionicons name="chevron-down" size={16} color={c.muted} />
          </Pressable>
          <Typography variant="label">{word("b2b.to2")}</Typography>
          <Pressable onPress={() => setTimePick({ i, end: "to" })} style={[s.select, { flex: 1 }]} accessibilityRole="button" accessibilityLabel={word("b2b.to", { to: clockWords(t.to) })}>
            <Typography variant="body">{clockWords(t.to)}</Typography>
            <Ionicons name="chevron-down" size={16} color={c.muted} />
          </Pressable>
          {d.receiving_times.length > 1 ? (
            <Pressable onPress={() => set({ receiving_times: d.receiving_times.filter((_, n) => n !== i) })} hitSlop={8} accessibilityRole="button" accessibilityLabel={word("b2b.removeThisTime")}>
              <Ionicons name="close-circle-outline" size={22} color={c.muted} />
            </Pressable>
          ) : null}
        </View>
      ))}
      {d.receiving_times.length < 3 ? (
        <Button title={word("b2b.addAnotherTime")} variant="ghost" size="sm" onPress={() => set({ receiving_times: [...d.receiving_times, { from: "14:00", to: "17:00" }] })} />
      ) : null}

      {save.error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{save.error instanceof Error ? save.error.message : word("common.couldNotSave")}</Typography> : null}
      {done ? <Typography variant="caption" tone="mint" accessibilityLiveRegion="polite">{word("b2b.savedEveryBusinessOrder")}</Typography> : null}
      <Button title={submitLabel} fullWidth loading={save.isPending} onPress={() => save.mutate()} />

      <Sheet visible={statePick} onClose={() => setStatePick(false)} title={word("b2b.state")}>
        <ScrollView style={{ maxHeight: 420 }}>
          {GST_STATES.map((st) => (
            <Pressable key={st.code} onPress={() => { set({ billing_state: st.code }); setStatePick(false); }} style={s.option} accessibilityRole="radio" accessibilityState={{ checked: d.billing_state === st.code }}>
              <Typography variant="body" weight={d.billing_state === st.code ? "heavy" : "regular"}>{st.name}</Typography>
              <Typography variant="caption" tone="muted">{st.code}</Typography>
            </Pressable>
          ))}
        </ScrollView>
      </Sheet>
      <Sheet visible={!!timePick} onClose={() => setTimePick(null)} title={timePick?.end === "to" ? word("b2b.until") : word("common.from")}>
        <ScrollView style={{ maxHeight: 420 }}>
          {HALF_HOURS.map((h) => {
            const cur = timePick ? d.receiving_times[timePick.i]?.[timePick.end] : null;
            return (
              <Pressable key={h} onPress={() => { if (timePick) setTime(timePick.i, timePick.end, h); setTimePick(null); }} style={s.option} accessibilityRole="radio" accessibilityState={{ checked: cur === h }}>
                <Typography variant="body" weight={cur === h ? "heavy" : "regular"}>{clockWords(h)}</Typography>
              </Pressable>
            );
          })}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 10 },
    head: { flexDirection: "row", alignItems: "center", gap: 8 },
    wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    choice: { borderWidth: 1, borderColor: c.line, borderRadius: t.radius.pill, paddingHorizontal: 12, minHeight: t.touch - 4, justifyContent: "center" },
    choiceOn: { borderColor: c.primaryInk, backgroundColor: c.mint },
    tick: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: t.touch },
    row: { flexDirection: "row", alignItems: "center", gap: 8 },
    select: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: c.line, borderRadius: t.radius.button, paddingHorizontal: 12, minHeight: t.touch, backgroundColor: c.card },
    days: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    day: { borderWidth: 1, borderColor: c.line, borderRadius: t.radius.button, minWidth: t.fs(42), minHeight: t.touch - 4, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
    option: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: t.touch, borderBottomWidth: 1, borderBottomColor: c.lineSoft, paddingHorizontal: 4 },
  }),
);
