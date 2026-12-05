import { Stack } from "expo-router";
import { ScrollView, StyleSheet } from "react-native";

import { BusinessDetailsForm } from "@/components/b2b/BusinessDetailsForm";
import { Screen } from "@/components/ui";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/** Account › Business details (b2border build, 0151): the business form, as the Business gate and the checkout open it. */
export default function BusinessDetailsScreen() {
  const s = useStyles();
  return (
    <Screen padded={false} edges={["bottom"]} keyboard>
      <Stack.Screen options={{ title: word("account.businessDetails") }} />
      <ScrollView contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
        <BusinessDetailsForm />
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles(() => StyleSheet.create({ list: { padding: 12, paddingBottom: 48 } }));
