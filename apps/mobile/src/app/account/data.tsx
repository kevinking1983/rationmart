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
import { word } from "@ration/shared/src/words";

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
      <Stack.Screen options={{ title: word("account.yourData") }} />
      <ScrollView contentContainerStyle={s.scroll}>
        <Typography variant="caption" tone="muted" style={s.intro}>
          {word("account.thisIsEverythingRationmart")}
        </Typography>
        <Group label={word("account.aboutYou")}>
          <SettingRow
            title={word("account.yourProfile")}
            subtitle={[profile?.full_name, profile?.phone ? formatIndianMobile(profile.phone) : null, profile?.email].filter(Boolean).join(" · ") || word("account.yourNamePhoneAnd")}
            onPress={() => router.push("/account/profile")}
          />
          <SettingRow title={word("common.yourAddresses")} subtitle={n ? word("account.saved2", { n }) : word("account.noneSaved")} onPress={() => router.push("/account/addresses")} />
          <SettingRow title={word("common.whatRationmartRemembers")} subtitle={word("account.yourChoicesSearchesAnd")} onPress={() => router.push("/account/memory")} />
          {fam?.household || fam?.lines_added.length ? (
            <SettingRow
              title={word("common.familyCart")}
              subtitle={fam.household ? word("account.youReYouAdded", { value: fam.household.role === "payer" ? word("account.theOneWhoPays") : word("account.aMember"), lines_added: fam.lines_added.length, value2: fam.lines_added.length === 1 ? word("common.item3") : word("common.items2") }) : word("account.itemsYouAdded", { lines_added: fam.lines_added.length })}
              onPress={() => router.push("/family")}
            />
          ) : null}
        </Group>
        <Group label={word("account.keptAsTheLaw")}>
          <SettingRow title={word("account.ordersAndBills")} subtitle={word("account.keptForTaxRecords")} onPress={() => router.navigate("/(tabs)/orders")} />
          <SettingRow title={walletOn ? word("account.walletAndRefunds") : word("common.refunds")} subtitle={word("account.everyRupeeInAnd")} onPress={() => router.push("/account/wallet")} />
          <SettingRow title={word("account.helpRequests")} subtitle={word("account.yourChatsWithUs")} onPress={() => router.push("/account/support")} />
        </Group>
        {deletion.data?.can_delete ? (
          <Group label={word("common.delete")}>
            <SettingRow
              title={deletion.data.waiting ? word("account.yourAccountIsBeing") : word("account.deleteMyAccount")}
              subtitle={deletion.data.waiting ? word("account.changedYourMindKeepIt") : word("account.yourPersonalDataGoes")}
              danger={!deletion.data.waiting}
              onPress={() => router.push("/account/delete")}
            />
          </Group>
        ) : null}
        <Typography variant="small" tone="muted" style={s.note}>
          {word("account.questionsAboutYourData")}
        </Typography>
      </ScrollView>
    </Screen>
  );
}
