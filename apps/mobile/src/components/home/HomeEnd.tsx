import Ionicons from "@expo/vector-icons/Ionicons";
import { BUSINESS_PROMISES, openingSoonLine, promiseLabel } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { Button, Sheet, TextField } from "@/components/ui";
import { useCompany } from "@/lib/api/company";
import { discoverApi } from "@/lib/api/discover";
import { askLogin, isSignedIn } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    topWrap: { alignItems: "center", marginTop: 22 },
    top: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.pill, paddingHorizontal: 14, minHeight: t.fs(38) },
    topText: { fontSize: t.fs(13), fontWeight: "700", color: c.ink },
    request: { marginHorizontal: 16, marginTop: 20, padding: 16, backgroundColor: c.primary, borderRadius: t.radius.tile, flexDirection: "row", gap: 12, alignItems: "center" },
    reqTitle: { fontSize: t.fs(15), fontWeight: "800", color: c.onPrimary },
    reqBody: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.onPrimaryMuted },
    promises: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 14 },
    promise: { flex: 1, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.card, padding: 10, gap: 2 },
    promiseTitle: { fontSize: t.fs(12), fontWeight: "800", color: c.ink },
    promiseBody: { fontSize: t.fs(11), lineHeight: t.fs(15), color: c.muted },
    thanks: { fontSize: t.fs(13), lineHeight: t.fs(18), fontWeight: "700", color: c.mintInk },
    error: { fontSize: t.fs(12), color: c.dangerInk },
    // The closing ration slip.
    slipBand: { marginTop: 28, backgroundColor: c.primaryDark, paddingTop: 34, paddingHorizontal: 18, overflow: "hidden" },
    rings: { position: "absolute", right: -60, top: -50, opacity: 0.1 },
    slip: {
      backgroundColor: c.page, borderTopLeftRadius: 6, borderTopRightRadius: 6, borderBottomLeftRadius: 18, borderBottomRightRadius: 18,
      paddingHorizontal: 18, paddingTop: 22, paddingBottom: 18, transform: [{ rotate: "-1.2deg" }],
      borderTopWidth: 3, borderStyle: "dashed", borderTopColor: c.gold,
      shadowColor: c.shadow, shadowOpacity: 0.25, shadowRadius: 15, shadowOffset: { width: 0, height: 14 }, elevation: 8,
    },
    slipEyebrow: { fontSize: t.fs(10), fontWeight: "800", letterSpacing: 2.2, color: c.goldInk },
    brandGreen: { fontSize: t.fs(40), lineHeight: t.fs(42), fontWeight: "900", letterSpacing: -1.2, color: c.primaryInk },
    brandGold: { fontSize: t.fs(40), lineHeight: t.fs(42), fontWeight: "900", letterSpacing: -1.2, color: c.goldInk },
    // React Native has no outlined text: the second line is italic and lighter instead.
    brandSecond: { fontStyle: "italic", fontWeight: "300", letterSpacing: -0.8 },
    slipFoot: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: 16, marginTop: 16 },
    // The trademark coin: the exact logo file, upright on the page (the slip leans -1.2deg, so it turns
    // back by the same), never under 32 px, with clear space around it.
    coin: { width: 74, height: 74, transform: [{ rotate: "1.2deg" }] },
    legal: { flex: 1, fontSize: t.fs(11), lineHeight: t.fs(16), color: c.muted },
    legalName: { fontSize: t.fs(14), fontWeight: "800", color: c.primaryInk },
  }),
);

/** Back to top: the long page's way home. */
export function BackToTop({ onPress }: { onPress: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.topWrap}>
      <Pressable onPress={onPress} style={({ pressed }) => [s.top, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel={word("home.backToTop")}>
        <Ionicons name="chevron-up" size={14} color={c.ink} />
        <Text style={s.topText}>{word("home.backToTop")}</Text>
      </Pressable>
    </View>
  );
}

/**
 * "Couldn't find something? Request it": a small sheet for the customer's words (request_product,
 * 0118). The team sees it in Console > Products > Requests and tells them when it's in.
 */
export function RequestProduct() {
  const s = useStyles();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");
  const store = useLocation((st) => st.store?.id ?? null);
  const send = useMutation({ mutationFn: () => discoverApi.requestProduct(words.trim(), store) });
  const start = () => {
    if (!isSignedIn()) {
      askLogin({ reason: word("home.logInSoWe") });
      return;
    }
    send.reset();
    setWords("");
    setOpen(true);
  };
  return (
    <>
      <View style={s.request}>
        <View style={{ flex: 1 }}>
          <Text style={s.reqTitle}>{word("common.couldnTFindSomething")}</Text>
          <Text style={s.reqBody}>{word("home.tellUsWeTell")}</Text>
        </View>
        <Button title={word("common.requestIt")} variant="accent" size="sm" onPress={start} />
      </View>
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={word("home.whatWereYouLooking")}
        subtitle={word("home.aProductABrand")}
        footer={
          send.isSuccess ? (
            <Button title={word("common.done")} onPress={() => setOpen(false)} fullWidth />
          ) : (
            <Button title={word("common.send")} loading={send.isPending} disabled={words.trim().length < 2} onPress={() => send.mutate()} fullWidth />
          )
        }
      >
        {send.isSuccess ? (
          <Text style={s.thanks} accessibilityLiveRegion="polite">{word("home.thankYouWeVe")}{words.trim()}{word("home.youLlHearFromUs")}</Text>
        ) : (
          <View style={{ gap: 8 }}>
            <TextField value={words} onChangeText={setWords} placeholder={word("common.forExampleAashirvaadMultigrain")} maxLength={200} autoFocus returnKeyType="send" onSubmitEditing={() => words.trim().length >= 2 && send.mutate()} accessibilityLabel={word("home.whatWereYouLooking")} />
            {send.isError ? <Text style={s.error}>{word("home.couldnTSendThat")}</Text> : null}
          </View>
        )}
      </Sheet>
    </>
  );
}

/** The three promises, true for the section being shopped. */
export function Promises() {
  const s = useStyles();
  const section = useLocation((st) => st.section);
  const store = useLocation((st) => st.store);
  // Honest while Opening soon (waitlist build): no delivery time before a store opens.
  const soon = useLocation((st) => st.openingSoon);
  const first =
    soon?.on && section !== "b2b"
      ? { h: word("common.openingSoon"), b: word("home.in", { city: soon.city }) }
      : section === "two_day"
      ? { h: word("home.inTwoDays"), b: word("home.inTheSlotYou") }
      : section === "b2b"
        ? { h: word("home.businessPrices"), b: word("home.withAGstBill") }
        : { h: store ? word("home.in2", { store: promiseLabel(store) }) : word("home.inMinutes"), b: word("home.fromTheStoreNear") };
  // b2bhome build (0154): Business promises the GST tax invoice, its receiving hours and its ways to pay.
  const list = section === "b2b" ? [...BUSINESS_PROMISES] : [first, { h: word("home.easyRefunds"), b: word("home.backToHowYou") }, { h: word("home.freshPromise"), b: word("home.reportWithin24Hours") }];
  return (
    <View style={s.promises}>
      {list.map((p) => (
        <View key={p.h} style={s.promise} accessible accessibilityLabel={`${p.h}. ${p.b}`}>
          <Text style={s.promiseTitle} numberOfLines={2}>{p.h}</Text>
          <Text style={s.promiseBody}>{p.b}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * The closing ration slip (the mockup's brand line): "Daily needs in minutes. Monthly ration in two
 * days." on a slip of the page colour over deep green, with our trademark coin (the exact logo file:
 * never redrawn, recoloured, cropped or written around), the brand and its company.
 * Its bottom padding clears the View cart pill and the tab bar, so the page ends on green.
 */
export function BrandSlip({ bottom }: { bottom: number }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const company = useCompany();
  // While Opening soon (waitlist build) the eyebrow says so, so the brand line reads as the promise to come.
  const soon = useLocation((st) => st.openingSoon);
  return (
    <View style={[s.slipBand, { paddingBottom: bottom }]}>
      <Svg width={220} height={220} viewBox="0 0 220 220" style={s.rings} accessible={false}>
        <Circle cx={110} cy={110} r={100} fill="none" stroke={c.gold} strokeWidth={2} />
        <Circle cx={110} cy={110} r={78} fill="none" stroke={c.gold} strokeWidth={1} />
      </Svg>
      <View style={s.slip} accessible accessibilityLabel={word("common.rationmartDailyNeedsIn")}>
        <Text style={s.slipEyebrow}>{soon?.on ? openingSoonLine(soon).toUpperCase() : word("home.yourNeighbourhoodRationReimagined")}</Text>
        <View style={{ marginTop: 10 }}>
          <Text style={s.brandGreen}>{word("common.dailyNeeds")}</Text>
          <Text style={[s.brandGreen, s.brandSecond]}>{word("common.inMinutes")}</Text>
          <Svg width={190} height={12} viewBox="0 0 190 12" style={{ marginTop: 2, marginBottom: 8, marginLeft: 4 }}>
            <Path d="M2 8 C40 2, 80 12, 120 5 S170 3, 188 7" fill="none" stroke={c.gold} strokeWidth={3.5} strokeLinecap="round" />
          </Svg>
          <Text style={s.brandGold}>{word("common.monthlyRation")}</Text>
          <Text style={[s.brandGold, s.brandSecond]}>{word("common.inTwoDays")}</Text>
        </View>
        <View style={s.slipFoot}>
          <Text style={s.legal}>
            <Text style={s.legalName}>{word("home.rationmarttm")}</Text>
            {"\n"}{word("home.aBrandOf")}{company.legalName}
            {"\n"}{word("common.madeWithCareIn")}
          </Text>
          <Image source={require("../../../assets/images/logo.png")} style={s.coin} contentFit="contain" accessibilityLabel={word("common.rationmart")} />
        </View>
      </View>
    </View>
  );
}
