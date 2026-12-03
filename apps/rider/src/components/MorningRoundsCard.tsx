import { morningClockText, describeMorningError, morningDate, type MorningRound } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Alert, StyleSheet, View } from "react-native";

import { Button, Card, Typography } from "@/components/ui";
import { morningApi } from "@/lib/api";
import { queryKeys } from "@/lib/query";
import { makeStyles } from "@/lib/theme";

/**
 * Morning rounds (0144, morning build) on the Deliveries tab: today's and tomorrow's rounds at the
 * stores the rider works for. Take a round (its doors become yours), start it on its morning, then
 * open it for the doors. Pay as for other drops. Hidden when there are none.
 */
export function MorningRoundsCard() {
  const s = useStyles();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.mornings, queryFn: morningApi.rider.rounds, refetchInterval: 60_000 });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.mornings });
    void qc.invalidateQueries({ queryKey: queryKeys.active });
  };
  const fail = (e: unknown) => Alert.alert("Could not do that", describeMorningError(e) ?? "Please try again.");
  const take = useMutation({ mutationFn: (r: MorningRound) => morningApi.rider.take(r.store_id, r.day, r.round), onSuccess: refresh, onError: fail });
  const start = useMutation({
    mutationFn: (r: MorningRound) => morningApi.rider.start(r.store_id, r.day, r.round),
    onSuccess: (_n, r) => { refresh(); open(r); },
    onError: fail,
  });
  const open = (r: MorningRound) => router.push({ pathname: "/morning", params: { store: r.store_id, day: r.day, round: String(r.round) } });
  const d = q.data;
  if (!d?.rounds.length) return null;
  return (
    <Card eyebrow={`Morning rounds · ${morningClockText(d.window_from)} to ${morningClockText(d.window_to)}`}>
      {d.rounds.map((r, i) => {
        const today = r.day === d.today;
        const mine = r.mine > 0;
        return (
          <View key={`${r.store_id}|${r.day}|${r.round}`} style={[s.row, i > 0 && s.line]}>
            <Typography variant="label" weight="heavy">Round {r.round} · {today ? "today" : morningDate(r.day)} · {r.store}</Typography>
            <Typography variant="caption" tone="muted">
              {r.doors} {r.doors === 1 ? "door" : "doors"}{r.done ? ` · ${r.done} done` : ""}{mine ? " · yours" : r.free ? "" : r.taken_by ? ` · taken by ${r.taken_by}` : ""}
            </Typography>
            {r.free > 0 && !mine ? (
              <Button title="Take this round" size="sm" loading={take.isPending && take.variables === r} style={s.button}
                onPress={() => Alert.alert(`Take round ${r.round}?`, `${r.free} ${r.free === 1 ? "door" : "doors"} at ${r.store}${today ? " this morning" : ` on ${morningDate(r.day)}`}, from ${morningClockText(d.window_from)}. Pay as for other drops.`, [
                  { text: "Not now", style: "cancel" },
                  { text: "Take it", onPress: () => take.mutate(r) },
                ])} />
            ) : mine && today && !r.started ? (
              <Button title="Start the round" size="sm" variant="accent" loading={start.isPending && start.variables === r} style={s.button} onPress={() => start.mutate(r)} />
            ) : mine && r.started ? (
              <Button title="Open the round" size="sm" style={s.button} onPress={() => open(r)} />
            ) : mine ? (
              <Typography variant="caption" tone="muted">Start it on its morning, at the store.</Typography>
            ) : null}
          </View>
        );
      })}
    </Card>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { paddingVertical: t.space.sm, gap: 2 },
    line: { borderTopWidth: 1, borderTopColor: c.lineSoft },
    button: { alignSelf: "flex-start", marginTop: t.space.xs },
  }),
);
