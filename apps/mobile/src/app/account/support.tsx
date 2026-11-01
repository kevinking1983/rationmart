import Ionicons from "@expo/vector-icons/Ionicons";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, View } from "react-native";

import { TicketRow } from "@/components/support/TicketRow";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { useCompany } from "@/lib/api/company";
import { playbookLabel, usePlaybooks, useSupportTickets } from "@/lib/api/support";

const FAQ = [
  { q: "Where is my order?", a: "Open the order from the Orders tab to see its live status. Most orders arrive within the promised time." },
  { q: "An item is missing or damaged", a: "Open the order and tap Get help within 24 hours of delivery. Choose the items, add a photo, and pick where the refund should go: your RATION wallet (instant) or the original payment method." },
  { q: "How do refunds work?", a: "Online payments are refunded to the original method in 5 to 7 working days. Wallet payments are refunded instantly." },
  { q: "Can I cancel an order?", a: "No. Once an order is placed it cannot be cancelled. If something is wrong with it, open the order and tap Get help: missing, damaged, wrong or late items are put right by our support team." },
];

export default function SupportScreen() {
  // The support number comes from core.brands (see docs/RUNBOOK.md); call and WhatsApp hide until it is set.
  const company = useCompany();
  const SUPPORT_PHONE = company.supportPhone ? `+${company.supportPhone}` : null;
  const SUPPORT_EMAIL = company.supportEmail;
  const SUPPORT_WHATSAPP = company.supportPhone;
  const tickets = useSupportTickets();
  const playbooks = usePlaybooks();
  // Agents reply while the customer is elsewhere; refresh the statuses whenever the screen shows.
  const refetchTickets = tickets.refetch;
  useFocusEffect(
    useCallback(() => {
      void refetchTickets();
    }, [refetchTickets]),
  );
  // No WhatsApp / mail app (common on emulators and some phones): say so instead of failing silently.
  const open = (url: string, app: string, fallback?: string) =>
    void Linking.openURL(url).catch(() => Alert.alert("Could not open", `${app} is not available on this phone.${fallback ? ` Write to us at ${fallback}.` : ""}`));

  return (
    <Screen scroll edges={["bottom"]}>
      <Stack.Screen options={{ title: "Help and support" }} />
      <View style={styles.actions}>
        {SUPPORT_WHATSAPP ? (
          <Pressable onPress={() => open(`https://wa.me/${SUPPORT_WHATSAPP}`, "WhatsApp")} style={styles.action} accessibilityRole="button" accessibilityLabel="Chat with us on WhatsApp">
            <Ionicons name="logo-whatsapp" size={24} color={colors.primary} />
            <Typography variant="label" weight="semibold">WhatsApp</Typography>
          </Pressable>
        ) : null}
        {SUPPORT_PHONE ? (
          <Pressable onPress={() => open(`tel:${SUPPORT_PHONE}`, "the phone app")} style={styles.action} accessibilityRole="button" accessibilityLabel="Call us">
            <Ionicons name="call-outline" size={24} color={colors.primary} />
            <Typography variant="label" weight="semibold">Call us</Typography>
          </Pressable>
        ) : null}
        <Pressable onPress={() => open(`mailto:${SUPPORT_EMAIL}`, "an email app", SUPPORT_EMAIL)} style={styles.action} accessibilityRole="button" accessibilityLabel="Email us">
          <Ionicons name="mail-outline" size={24} color={colors.primary} />
          <Typography variant="label" weight="semibold">Email</Typography>
        </Pressable>
      </View>

      <View style={styles.requestsHeader}>
        <Typography variant="heading" style={{ flex: 1 }}>Your help requests</Typography>
        <Button title="New help request" size="sm" left={<Ionicons name="add" size={18} color={colors.textOnPrimary} />} onPress={() => router.push("/help/new")} />
      </View>
      {tickets.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.md }} />
      ) : tickets.data?.length ? (
        tickets.data.map((t) => <TicketRow key={t.id} ticket={t} label={playbookLabel(playbooks.data, t.category)} />)
      ) : (
        <Typography variant="caption" tone="muted">
          {tickets.isError ? "We could not load your help requests. Please try again." : "No help requests yet. For a problem with an order, open the order and tap Get help."}
        </Typography>
      )}

      <Typography variant="heading" style={{ marginTop: spacing.xl, marginBottom: spacing.sm }}>Common questions</Typography>
      {FAQ.map((f) => (
        <View key={f.q} style={styles.faq}>
          <Typography variant="label" weight="semibold">{f.q}</Typography>
          <Typography variant="caption" tone="muted">{f.a}</Typography>
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", gap: spacing.sm },
  requestsHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.xl, marginBottom: spacing.xs },
  action: { flex: 1, alignItems: "center", gap: spacing.xs, padding: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border },
  faq: { gap: spacing.xs, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
});
