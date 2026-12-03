import { OPENING_SOON_JOIN, openingSoonTitle } from "@ration/api";
import { View } from "react-native";

import { AreaWaitlist } from "@/components/location/AreaWaitlist";
import { OpenWaitlistForm } from "@/components/location/OpenWaitlist";
import { Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";

/** "Opening soon" is on (Console > Settings, 0116): read with the delivery location. */
export const useOpeningSoonOn = (): boolean => useLocation((s) => !!s.openingSoon?.on);

/**
 * Where a location or checkout meets "opening soon": "We're opening soon in Hyderabad. Join the list
 * and we'll tell you", with the area waitlist for the place when there is one.
 */
export function OpeningSoonNotice({ at, boxed = true }: { at?: { lat: number; lng: number; label?: string; pincode?: string } | null; boxed?: boolean }) {
  const { colors: c } = useTheme();
  const city = useLocation((s) => s.openingSoon?.city ?? "Hyderabad");
  return (
    <View style={boxed ? { gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: c.mint } : { gap: spacing.xs }} accessibilityLiveRegion="polite">
      <Typography variant="label" weight="semibold" style={{ color: c.primaryInk }}>{openingSoonTitle({ city })}</Typography>
      <Typography variant="caption">{OPENING_SOON_JOIN}</Typography>
      {/* waitlist build: with no place chosen yet, the waitlist without a login (name, phone and area). */}
      {at ? <AreaWaitlist at={at} /> : <OpenWaitlistForm />}
    </View>
  );
}
