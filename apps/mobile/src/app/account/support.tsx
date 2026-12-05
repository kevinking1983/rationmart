import Ionicons from "@expo/vector-icons/Ionicons";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, View } from "react-native";

import { TicketRow } from "@/components/support/TicketRow";
import { Button, Screen, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { useCompany } from "@/lib/api/company";
import { playbookLabel, usePlaybooks, useSupportSettings, useSupportTickets } from "@/lib/api/support";
import { helpFaq } from "@ration/api";
import { openWithLogin } from "@/lib/login";
import { companyLineOf, formatSupportPhone, grievanceTextOf } from "@ration/shared";
import { useAuth } from "@/stores/auth";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";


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
  // customer build (r1): the questions follow the real rules (the report windows from Console > Settings > Support).
  const faq = helpFaq(useSupportSettings().data);
  // Agents reply while the customer is elsewhere; refresh the statuses whenever the screen shows.
  const refetchTickets = tickets.refetch;
  useFocusEffect(
    useCallback(() => {
      if (signedIn) void refetchTickets();
    }, [refetchTickets, signedIn]),
  );
  // No phone / mail app (common on emulators and some phones): say so instead of failing silently.
  const open = (url: string, app: string, fallback?: string) =>
    void Linking.openURL(url).catch(() => Alert.alert(word("account.couldNotOpen"), word("account.isNotAvailableOn", { app, value: fallback ? word("account.writeToUsAt", { fallback }) : "" })));

  return (
    <Screen scroll edges={["bottom"]}>
      <Stack.Screen options={{ title: word("common.talkToUs2") }} />
      <View style={styles.actions}>
        <Pressable onPress={() => openWithLogin("/help/new", "Log in to chat with us.")} style={styles.action} accessibilityRole="button" accessibilityLabel={word("common.chatWithUs")}>
          <Ionicons name="chatbubbles-outline" size={24} color={c.primaryInk} />
          <Typography variant="label" weight="semibold">{word("common.chatWithUs")}</Typography>
        </Pressable>
        {SUPPORT_PHONE ? (
          <Pressable onPress={() => open(`tel:${SUPPORT_PHONE}`, "the phone app")} style={styles.action} accessibilityRole="button" accessibilityLabel={word("account.callUsOn", { supportPhone: formatSupportPhone(company.supportPhone!) })}>
            <Ionicons name="call-outline" size={24} color={c.primaryInk} />
            <Typography variant="label" weight="semibold">{word("account.callUs")}</Typography>
          </Pressable>
        ) : null}
        <Pressable onPress={() => open(`mailto:${SUPPORT_EMAIL}`, "an email app", SUPPORT_EMAIL)} style={styles.action} accessibilityRole="button" accessibilityLabel={word("account.emailUs")}>
          <Ionicons name="mail-outline" size={24} color={c.primaryInk} />
          <Typography variant="label" weight="semibold">{word("account.email")}</Typography>
        </Pressable>
      </View>
      {SUPPORT_PHONE ? (
        <Pressable onPress={() => open(`tel:${SUPPORT_PHONE}`, "the phone app")} accessibilityRole="link" accessibilityLabel={word("account.callUsOn", { supportPhone: formatSupportPhone(company.supportPhone!) })} style={styles.phone}>
          <Typography variant="caption" tone="muted">{word("account.supportLine")}<Typography variant="caption" weight="semibold" style={{ color: c.primaryInk }}>{formatSupportPhone(company.supportPhone!)}</Typography></Typography>
        </Pressable>
      ) : null}

      {signedIn ? (
        <>
          <View style={styles.requestsHeader}>
            <Typography variant="heading" style={{ flex: 1 }}>{word("common.yourHelpRequests")}</Typography>
            <Button title={word("common.newHelpRequest")} size="sm" left={<Ionicons name="add" size={18} color={c.onPrimary} />} onPress={() => router.push("/help/new")} />
          </View>
          {tickets.isLoading ? (
            <ActivityIndicator color={c.primaryInk} style={{ marginVertical: spacing.md }} />
          ) : tickets.data?.length ? (
            tickets.data.map((t) => <TicketRow key={t.id} ticket={t} label={playbookLabel(playbooks.data, t.category)} />)
          ) : (
            <Typography variant="caption" tone="muted">
              {tickets.isError ? word("account.weCouldNotLoad") : word("account.noHelpRequestsYet")}
            </Typography>
          )}
        </>
      ) : null}

      <Typography variant="heading" style={{ marginTop: spacing.xl, marginBottom: spacing.sm }}>{word("account.commonQuestions")}</Typography>
      {faq.map((f) => (
        <View key={f.q} style={styles.faq}>
          <Typography variant="label" weight="semibold">{f.q}</Typography>
          <Typography variant="caption" tone="muted">{f.a}</Typography>
        </View>
      ))}

      {/* The grievance officer and the brand line (Consumer Protection (E-Commerce) Rules; brandlegal build). */}
      <View style={styles.faq}>
        <Typography variant="label" weight="semibold">{word("account.grievanceOfficer")}</Typography>
        <Typography variant="caption" tone="muted" selectable>{grievanceTextOf(company) ?? word("account.toBeAddedUntil", { SUPPORT_EMAIL })}{word("common.weAcknowledgeAComplaint")}</Typography>
      </View>
      <Pressable onPress={() => router.push("/account/about")} accessibilityRole="link" style={styles.phone}>
        <Typography variant="caption" tone="muted">{companyLineOf(company)}. <Typography variant="caption" weight="semibold" style={{ color: c.primaryInk }}>{word("common.companyDetails")}</Typography></Typography>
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
