import { SECTION_LABEL, SECTIONS, busyNotice, closedHint, closedNotice } from "@ration/api";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { askLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";
import { sectionsApi, useSections, type Section, type SectionStatus } from "@/lib/api/sections";
import { useAuth } from "@/stores/auth";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/** 10 min · 2 day · B2B tabs under the delivery header. Switching keeps each section's own cart. */
export function SectionSwitcher() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const section = useLocation((s) => s.section);
  const setSection = useLocation((s) => s.setSection);
  const sections = useSections().data;
  return (
    <View style={styles.switcher} accessibilityRole="tablist">
      {SECTIONS.map((s) => {
        const st = sections?.find((x) => x.channel === s);
        const active = s === section;
        const label = st?.name ?? SECTION_LABEL[s];
        const soon = !!st && !st.is_enabled;
        return (
          <Pressable
            key={s}
            onPress={() => setSection(s)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={soon ? word("sections.comingSoon3", { label }) : label}
            style={({ pressed }) => [styles.tab, active && styles.tabActive, pressed && !active && styles.tabPressed]}
          >
            <Typography variant="label" weight="semibold" numberOfLines={1} style={{ color: active ? c.onGold : c.onPrimary }}>
              {label}
            </Typography>
            {soon ? (
              <Typography variant="caption" numberOfLines={1} style={{ color: active ? c.onGold : c.onPrimary, opacity: 0.75 }}>
                {word("common.soon")}
              </Typography>
            ) : null}
          </Pressable>
        );
      })}
    </View>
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
  if (joined || join.isSuccess) return <Typography tone="success" weight="semibold" center>{word("sections.youAreOnThe")}</Typography>;
  if (!signedIn) return <Button title={word("sections.logInToJoin")} variant="accent" onPress={() => askLogin({ reason: word("sections.logInToJoinThe") })} />;
  return <Button title={word("sections.notifyMe")} variant="accent" loading={join.isPending} onPress={() => join.mutate()} />;
}

/** Shown instead of the catalogue when a section is switched off. */
export function SectionClosed({ status }: { status: SectionStatus }) {
  const styles = useStyles();
  return (
    <View style={styles.notice}>
      <Typography variant="heading" center>{status.name}{word("sections.comingSoon")}</Typography>
      <Typography tone="muted" center>{status.closed_message ?? word("sections.thisSectionIsNot")}</Typography>
      <WaitlistButton section={status.channel} joined={status.on_waitlist} />
    </View>
  );
}

/** Invite-only: everyone can browse; only invited numbers can order. */
export function InviteOnlyNotice({ status }: { status: SectionStatus }) {
  const styles = useStyles();
  return (
    <View style={styles.invite}>
      <Typography variant="label"><Typography variant="label" weight="bold">{word("sections.rationmartIsInviteOnly")}</Typography>{word("sections.youCanLookAround")}</Typography>
      <WaitlistButton section={status.channel} joined={status.on_waitlist} />
    </View>
  );
}

/**
 * A location that is not taking orders now: "Closed for now" or "Closed, opens at 7 am" (0066), a
 * shop's own pause with when it is back ("Paused · back at 3:30 pm", 0095), or new 10-minute orders
 * paused while riders are busy (0081), with the reason and when to try again. While paused it looks
 * again every minute, so ordering reopens on its own when it clears.
 */
export function StoreClosedNotice() {
  const styles = useStyles();
  const store = useLocation((s) => s.store);
  const refreshStore = useLocation((s) => s.refreshStore);
  const paused = !!busyNotice(store) || !!store?.reopens_at;
  useEffect(() => {
    if (!paused) return;
    const t = setInterval(() => void refreshStore(), 60_000);
    return () => clearInterval(t);
  }, [paused, refreshStore]);
  const notice = closedNotice(store);
  if (!notice) return null;
  return (
    <View style={styles.closed} accessibilityRole="alert">
      <Typography variant="label" weight="bold" tone="danger">{notice}</Typography>
      <Typography variant="caption" tone="muted">{closedHint(store)}</Typography>
    </View>
  );
}

// Built per look (light, dark, Easy mode): the colours follow the theme. The switcher sits on the
// green header in both looks, so its track and pressed state are white over green.
const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    // Three equal tabs in one rounded track (fixed height, so it never stretches down the screen).
    switcher: { flexDirection: "row", marginHorizontal: t.space.lg, marginBottom: t.space.md, padding: 4, gap: 4, borderRadius: t.radius.pill, backgroundColor: "rgba(255,255,255,0.12)" },
    tab: { flex: 1, minHeight: t.touch - 4, paddingHorizontal: t.space.sm, alignItems: "center", justifyContent: "center", borderRadius: t.radius.pill },
    tabActive: { backgroundColor: c.gold },
    tabPressed: { backgroundColor: "rgba(255,255,255,0.08)" },
    notice: { marginTop: t.space.xxxl, alignItems: "center", gap: t.space.md, padding: t.space.lg },
    closed: { margin: t.space.lg, marginBottom: 0, padding: t.space.md, gap: t.space.xs, borderRadius: t.radius.box, backgroundColor: c.dangerTint },
    invite: { margin: t.space.lg, marginBottom: 0, padding: t.space.md, gap: t.space.sm, borderRadius: t.radius.box, backgroundColor: c.cream },
  }),
);
