import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { isOpenTicket, TICKET_STATUS_CUSTOMER, type Ticket } from "@/lib/api/support";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/** One help request in a list: number, issue, customer-facing status. */
export function TicketRow({ ticket, label }: { ticket: Ticket; label: string }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const open = isOpenTicket(ticket);
  const replied = ticket.status === "waiting_customer";
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/help/[id]", params: { id: ticket.id } })}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={word("support.request", { label, ticket_number: ticket.ticket_number, TICKET_STATUS_CUSTOMER: TICKET_STATUS_CUSTOMER[ticket.status] })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Typography variant="label" weight="semibold" numberOfLines={1}>{label}</Typography>
        <Typography variant="caption" tone="muted">
          #{ticket.ticket_number} · {new Date(ticket.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}
        </Typography>
      </View>
      <View style={[styles.status, replied ? styles.replied : open ? styles.open : styles.done]}>
        <Typography variant="caption" weight="semibold" style={{ color: replied ? c.goldInk : open ? c.primaryInk : c.muted }}>
          {TICKET_STATUS_CUSTOMER[ticket.status]}
        </Typography>
      </View>
      <Ionicons name="chevron-forward" size={16} color={c.muted} />
    </Pressable>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.lineSoft },
    status: { borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2, maxWidth: 150 },
    open: { backgroundColor: c.mint },
    replied: { backgroundColor: c.cream },
    done: { backgroundColor: c.sunken },
  }),
);
