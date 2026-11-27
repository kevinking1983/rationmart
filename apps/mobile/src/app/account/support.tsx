import Ionicons from "@expo/vector-icons/Ionicons";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, View } from "react-native";

import { TicketRow } from "@/components/support/TicketRow";
import { Button, Screen, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { useCompany } from "@/lib/api/company";
import { playbookLabel, usePlaybooks, useSupportTickets } from "@/lib/api/support";
import { openWithLogin } from "@/lib/login";
import { companyLineOf, formatSupportPhone, grievanceTextOf } from "@ration/shared";
import { useAuth } from "@/stores/auth";
import { makeStyles, useTheme } from "@/lib/theme";

const FAQ = [
  { q: "Where is my order?", a: "Open the order from the Orders tab to see its live status. Most orders arrive within the promised time." },
  { q: "An item is missing or damaged", a: "Open the order and tap Get help within 24 hours of delivery. Choose the items, add a photo, and we refund you after a check." },
  { q: "How do refunds work?", a: "Refunds go back to how you paid: online payments to the UPI, card or bank in 5 to 7 working days; an order paid in cash by bank or UPI transfer." },
  { q: "Can I cancel an order?", a: "No. Once an order is placed it cannot be cancelled. If something is wrong with it, open the order and tap Get help: missing, damaged, wrong or late items are put right by our support team." },
];

export default function SupportScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  // The support number comes from the Company page (core.brands, 0075): tap to call, shown once it
  // is filled in. "Chat with us" opens our own help chat; chat stays inside RATION (no WhatsApp).
  const company = useCompany();
  const SUPPORT_PHONE = company.supportPhone ? `+${company.supportPhone}` : null;
  const SUPPORT_EMAIL = company.supportEmail;
  const signedIn = useAuth((s) => s.status === "signed_in");
  const tickets = useSupportTickets();
  const playbooks = usePlaybooks();
  // Agents reply while the customer is elsewhere; refresh the statuses whenever the screen shows.
  const refetchTickets = tickets.refetch;
  useFocusEffect(
    useCallback(() => {
      if (signedIn) void refetchTickets();
    }, [refetchTickets, signedIn]),
  );
  // No phone / mail app (common on emulators and some phones): say so instead of failing silently.
  const open = (url: string, app: string, fallback?: string) =>
    void Linking.openURL(url).catch(() => Alert.alert("Could not open", `${app} is not available on this phone.${fallback ? ` Write to us at ${fallback}.` : ""}`));

  return (
    <Screen scroll edges={["bottom"]}>
      <Stack.Screen options={{ title: "Talk to us" }} />
      <View style={styles.actions}>
        <Pressable onPress={() => openWithLogin("/help/new", "Log in to chat with us.")} style={styles.action} accessibilityRole="button" accessibilityLabel="Chat with us">
          <Ionicons name="chatbubbles-outline" size={24} color={c.primaryInk} />
          <Typography variant="label" weight="semibold">Chat with us</Typography>
        </Pressable>
        {SUPPORT_PHONE ? (
          <Pressable onPress={() => open(`tel:${SUPPORT_PHONE}`, "the phone app")} style={styles.action} accessibilityRole="button" accessibilityLabel={`Call us on ${formatSupportPhone(company.supportPhone!)}`}>
            <Ionicons name="call-outline" size={24} color={c.primaryInk} />
            <Typography variant="label" weight="semibold">Call us</Typography>
          </Pressable>
        ) : null}
        <Pressable onPress={() => open(`mailto:${SUPPORT_EMAIL}`, "an email app", SUPPORT_EMAIL)} style={styles.action} accessibilityRole="button" accessibilityLabel="Email us">
          <Ionicons name="mail-outline" size={24} color={c.primaryInk} />
          <Typography variant="label" weight="semibold">Email</Typography>
        </Pressable>
      </View>
      {SUPPORT_PHONE ? (
        <Pressable onPress={() => open(`tel:${SUPPORT_PHONE}`, "the phone app")} accessibilityRole="link" accessibilityLabel={`Call us on ${formatSupportPhone(company.supportPhone!)}`} style={styles.phone}>
          <Typography variant="caption" tone="muted">Support line: <Typography variant="caption" weight="semibold" style={{ color: c.primaryInk }}>{formatSupportPhone(company.supportPhone!)}</Typography></Typography>
        </Pressable>
      ) : null}

      {signedIn ? (
        <>
          <View style={styles.requestsHeader}>
            <Typography variant="heading" style={{ flex: 1 }}>Your help requests</Typography>
            <Button title="New help request" size="sm" left={<Ionicons name="add" size={18} color={c.onPrimary} />} onPress={() => router.push("/help/new")} />
          </View>
          {tickets.isLoading ? (
            <ActivityIndicator color={c.primaryInk} style={{ marginVertical: spacing.md }} />
          ) : tickets.data?.length ? (
            tickets.data.map((t) => <TicketRow key={t.id} ticket={t} label={playbookLabel(playbooks.data, t.category)} />)
          ) : (
            <Typography variant="caption" tone="muted">
              {tickets.isError ? "We could not load your help requests. Please try again." : "No help requests yet. For a problem with an order, open the order and tap Get help."}
            </Typography>
          )}
        </>
      ) : null}

      <Typography variant="heading" style={{ marginTop: spacing.xl, marginBottom: spacing.sm }}>Common questions</Typography>
      {FAQ.map((f) => (
        <View key={f.q} style={styles.faq}>
          <Typography variant="label" weight="semibold">{f.q}</Typography>
          <Typography variant="caption" tone="muted">{f.a}</Typography>
        </View>
      ))}

      {/* The grievance officer and the brand line (Consumer Protection (E-Commerce) Rules; brandlegal build). */}
      <View style={styles.faq}>
        <Typography variant="label" weight="semibold">Grievance officer</Typography>
        <Typography variant="caption" tone="muted" selectable>{grievanceTextOf(company) ?? `To be added. Until then, write to ${SUPPORT_EMAIL}.`} We acknowledge a complaint within 48 hours and resolve it within one month.</Typography>
      </View>
      <Pressable onPress={() => router.push("/account/about")} accessibilityRole="link" style={styles.phone}>
        <Typography variant="caption" tone="muted">{companyLineOf(company)}. <Typography variant="caption" weight="semibold" style={{ color: c.primaryInk }}>Company details</Typography></Typography>
      </Pressable>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    actions: { flexDirection: "row", gap: spacing.sm },
    requestsHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.xl, marginBottom: spacing.xs },
    action: { flex: 1, alignItems: "center", gap: spacing.xs, padding: spacing.md, backgroundColor: c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line },
    phone: { marginTop: spacing.sm, minHeight: 32, justifyContent: "center" },
    faq: { gap: spacing.xs, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.lineSoft },
  }),
);
