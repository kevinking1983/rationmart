import { SECTION_LABEL, SECTIONS } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { sectionsApi, useSections, type Section, type SectionStatus } from "@/lib/api/sections";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";

/** 10 min · 2 day · B2B pills under the delivery header. Switching keeps each section's own cart. */
export function SectionSwitcher() {
  const section = useLocation((s) => s.section);
  const setSection = useLocation((s) => s.setSection);
  const sections = useSections().data;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.switcher}>
      {SECTIONS.map((s) => {
        const st = sections?.find((x) => x.channel === s);
        const active = s === section;
        return (
          <Pressable key={s} onPress={() => setSection(s)} accessibilityRole="button" accessibilityState={{ selected: active }} style={[styles.pill, active && styles.pillActive]}>
            <Typography variant="label" weight="semibold" style={{ color: active ? colors.textOnAccent : colors.textOnDark }}>
              {st?.name ?? SECTION_LABEL[s]}
              {st && !st.is_enabled ? "  · soon" : ""}
            </Typography>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** "Notify me": the waitlist remembers the delivery location. */
export function WaitlistButton({ section, joined }: { section: Section; joined: boolean }) {
  const qc = useQueryClient();
  const signedIn = useAuth((s) => !!s.session);
  const location = useLocation((s) => s.location);
  const join = useMutation({
    mutationFn: () => sectionsApi.joinWaitlist(section, location ? { lat: location.lat, lng: location.lng, pincode: location.pincode } : undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["sections"] }),
  });
  if (joined || join.isSuccess) return <Typography tone="success" weight="semibold" center>You are on the list. We will message you when it opens.</Typography>;
  if (!signedIn) return <Button title="Log in to join the waitlist" variant="accent" onPress={() => router.push("/(auth)")} />;
  return <Button title="Notify me" variant="accent" loading={join.isPending} onPress={() => join.mutate()} />;
}

/** Shown instead of the catalogue when a section is switched off (or B2B, until its ordering opens). */
export function SectionClosed({ status }: { status: SectionStatus }) {
  return (
    <View style={styles.notice}>
      <Typography variant="heading" center>{status.name}: coming soon</Typography>
      <Typography tone="muted" center>{status.closed_message ?? "This section is not taking orders right now."}</Typography>
      <WaitlistButton section={status.channel} joined={status.on_waitlist} />
    </View>
  );
}

/** Invite-only: everyone can browse; only invited numbers can order. */
export function InviteOnlyNotice({ status }: { status: SectionStatus }) {
  return (
    <View style={styles.invite}>
      <Typography variant="label"><Typography variant="label" weight="bold">RATION is invite-only right now.</Typography> You can look around; ordering is open to invited phone numbers.</Typography>
      <WaitlistButton section={status.channel} joined={status.on_waitlist} />
    </View>
  );
}

const styles = StyleSheet.create({
  switcher: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  pill: { paddingHorizontal: spacing.lg, paddingVertical: spacing.xs + 2, borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.12)" },
  pillActive: { backgroundColor: colors.accent },
  notice: { marginTop: spacing.xxxl, alignItems: "center", gap: spacing.md, padding: spacing.lg },
  invite: { margin: spacing.lg, marginBottom: 0, padding: spacing.md, gap: spacing.sm, borderRadius: radius.lg, backgroundColor: colors.accentTint },
});
