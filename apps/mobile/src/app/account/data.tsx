import { useQuery } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { ScrollView, StyleSheet } from "react-native";

import { Group, SettingRow } from "@/components/account/SettingsList";
import { Screen, Typography } from "@/components/ui";
import { accountApi } from "@/lib/api/account";
import { addressesApi } from "@/lib/api/addresses";
import { familyCartApi } from "@/lib/api/myAccount";
import { useWalletOn } from "@/lib/api/wallet";
import { formatIndianMobile } from "@/lib/phone";
import { queryKeys } from "@/lib/query";
import { makeStyles } from "@/lib/theme";
import { useAuth } from "@/stores/auth";

const useStyles = makeStyles(() =>
  StyleSheet.create({
    scroll: { paddingBottom: 32 },
    intro: { marginHorizontal: 16, marginTop: 8 },
    note: { marginHorizontal: 16, marginTop: 14 },
  }),
);

/**
 * Account > Your data (DPDP Act): what RationMart keeps about you, where to see or change each part,
 * and deleting the account. Each row opens the screen that holds that part.
 */
export default function YourDataScreen() {
  const s = useStyles();
  const userId = useAuth((st) => st.session?.user.id ?? "");
  const profile = useAuth((st) => st.profile);
  const walletOn = useWalletOn();
  const addresses = useQuery({ queryKey: queryKeys.addresses(userId), queryFn: addressesApi.list, enabled: !!userId });
  const family = useQuery({ queryKey: ["family-cart-data", userId], queryFn: familyCartApi.myData, enabled: !!userId });
  const deletion = useQuery({ queryKey: ["account-deletion", userId], queryFn: accountApi.mine, enabled: !!userId });
  const n = addresses.data?.length ?? 0;
  const fam = family.data;

  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: "Your data" }} />
      <ScrollView contentContainerStyle={s.scroll}>
        <Typography variant="caption" tone="muted" style={s.intro}>
          This is everything RationMart keeps about you. Tap a part to see it, change it or delete it.
        </Typography>
        <Group label="About you">
          <SettingRow
            title="Your profile"
            subtitle={[profile?.full_name, profile?.phone ? formatIndianMobile(profile.phone) : null, profile?.email].filter(Boolean).join(" · ") || "Your name, phone and email"}
            onPress={() => router.push("/account/profile")}
          />
          <SettingRow title="Your addresses" subtitle={n ? `${n} saved` : "None saved"} onPress={() => router.push("/account/addresses")} />
          <SettingRow title="What RationMart remembers" subtitle="Choices for out-of-stock items, searches and views" onPress={() => router.push("/account/memory")} />
          {fam?.household || fam?.lines_added.length ? (
            <SettingRow
              title="Family cart"
              subtitle={fam.household ? `You're ${fam.household.role === "payer" ? "the one who pays" : "a member"}; ${fam.lines_added.length} ${fam.lines_added.length === 1 ? "item" : "items"} you added` : `${fam.lines_added.length} items you added`}
              onPress={() => router.push("/family")}
            />
          ) : null}
        </Group>
        <Group label="Kept as the law requires">
          <SettingRow title="Orders and bills" subtitle="Kept for tax records, even after you delete your account" onPress={() => router.navigate("/(tabs)/orders")} />
          <SettingRow title={walletOn ? "Wallet and refunds" : "Refunds"} subtitle="Every rupee in and out" onPress={() => router.push("/account/wallet")} />
          <SettingRow title="Help requests" subtitle="Your chats with us" onPress={() => router.push("/account/support")} />
        </Group>
        {deletion.data?.can_delete ? (
          <Group label="Delete">
            <SettingRow
              title={deletion.data.waiting ? "Your account is being deleted" : "Delete my account"}
              subtitle={deletion.data.waiting ? "Changed your mind? Keep it from here" : "Your personal data goes; bills stay as the law requires"}
              danger={!deletion.data.waiting}
              onPress={() => router.push("/account/delete")}
            />
          </Group>
        ) : null}
        <Typography variant="small" tone="muted" style={s.note}>
          Questions about your data? Write to our grievance officer from Terms, privacy and grievance officer.
        </Typography>
      </ScrollView>
    </Screen>
  );
}
