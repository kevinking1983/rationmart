import Ionicons from "@expo/vector-icons/Ionicons";
import type { OrderStatus } from "@ration/shared";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

import { STATUS_LABEL, STATUS_STEPS, stepIndex } from "./status";
import { word } from "@ration/shared/src/words";

const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    step: { flexDirection: "row", gap: 12, minHeight: t.fs(40) },
    rail: { alignItems: "center", width: 22 },
    dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.line, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
    done: { backgroundColor: c.primary, borderColor: c.primary },
    now: { borderColor: c.primaryInk },
    line: { flex: 1, width: 2, backgroundColor: c.line, marginVertical: 2 },
    lineDone: { backgroundColor: c.primary },
    text: { flex: 1, flexDirection: "row", justifyContent: "space-between", gap: 8, paddingTop: 1 },
  }),
);

/**
 * The order's progress, top to bottom: placed, packing, on the way, delivered, each with the time it
 * happened (the first event of that step). The step in progress is bold; steps to come are muted.
 */
export function Timeline({ status, events }: { status: OrderStatus; events: { status: string; at: string }[] }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const at = stepIndex(status);
  const timeOf = (i: number) => events.find((e) => stepIndex(e.status as OrderStatus) === i)?.at ?? null;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={word("orders.orderProgress", { STATUS_LABEL: STATUS_LABEL[status] })}>
      {STATUS_STEPS.map((step, i) => {
        const done = at >= i;
        const time = done ? timeOf(i) : null;
        const last = i === STATUS_STEPS.length - 1;
        return (
          <View key={step} style={s.step}>
            <View style={s.rail}>
              <View style={[s.dot, done && s.done, !done && at + 1 === i && s.now]}>
                {done ? <Ionicons name="checkmark" size={12} color={c.onPrimary} /> : null}
              </View>
              {last ? null : <View style={[s.line, at > i && s.lineDone]} />}
            </View>
            <View style={s.text}>
              <Typography variant="label" weight={at === i ? "heavy" : done ? "semibold" : "regular"} tone={done ? "default" : "muted"}>{STATUS_LABEL[step]}</Typography>
              {time ? <Typography variant="caption" tone="muted">{clock(time)}</Typography> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}
