import { brandMark } from "@ration/shared";
import { Image } from "expo-image";
import { router, type Href } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useCompany } from "@/lib/api/company";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const COIN = require("../../../assets/images/logo.png");

/** Terms, Privacy, Refunds and Contact: the same pages the Account tab opens (open to visitors). */
const LINKS: { label: string; href: Href }[] = [
  { label: word("common.terms"), href: { pathname: "/account/legal", params: { page: "terms" } } },
  { label: word("auth.privacy"), href: { pathname: "/account/legal", params: { page: "privacy" } } },
  { label: word("common.refunds"), href: { pathname: "/account/legal", params: { page: "refunds" } } },
  { label: word("auth.contact"), href: "/account/support" },
];

/**
 * Under the login: "By continuing you agree to the Terms and Privacy Policy" with both as real
 * links, the four policy links, and the brand line with the trademark coin (the image itself, never
 * altered, at least 32 px, with a quarter of its width clear around it). For Google Play's and
 * Cashfree's reviews (login build).
 */
export function LoginFooter() {
  const s = useStyles();
  const company = useCompany();
  const open = (href: Href) => router.push(href);
  return (
    <View style={s.wrap}>
      <Text style={s.agree}>
        {word("auth.byContinuingYouAgree")}{" "}
        <Text style={s.link} accessibilityRole="link" onPress={() => open(LINKS[0].href)}>{word("common.terms")}</Text>
        {" "}{word("auth.and")}{" "}
        <Text style={s.link} accessibilityRole="link" onPress={() => open(LINKS[1].href)}>{word("common.privacyPolicy")}</Text>.
      </Text>
      <View style={s.links}>
        {LINKS.map((l, i) => (
          <View key={l.label} style={s.linkCell}>
            {i > 0 ? <Text style={s.dot}>·</Text> : null}
            <Pressable onPress={() => open(l.href)} accessibilityRole="link" style={s.linkHit} hitSlop={4}>
              <Text style={[s.small, s.link]}>{l.label}</Text>
            </Pressable>
          </View>
        ))}
      </View>
      <View style={s.brand}>
        {/* The coin as it is: no frame, nothing on top; its clear space is the padding around it. */}
        <View style={s.coinSpace}>
          <Image source={COIN} style={s.coin} contentFit="contain" accessibilityLabel={company.brand} />
        </View>
        <Text style={s.brandLine}>
          {brandMark(company)}{word("common.aBrandOf")}{company.legalName}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    wrap: { marginTop: 20, gap: 10, alignItems: "center" },
    agree: { color: c.muted, fontSize: t.fs(12), lineHeight: t.fs(18), textAlign: "center" },
    link: { color: c.primaryInk, fontWeight: "700", textDecorationLine: "underline" },
    links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center" },
    linkCell: { flexDirection: "row", alignItems: "center" },
    // A comfortable target for a thumb, though the words are small.
    linkHit: { minHeight: t.touch, justifyContent: "center", paddingHorizontal: 8 },
    small: { fontSize: t.fs(12) },
    dot: { color: c.muted, fontSize: t.fs(12) },
    brand: { flexDirection: "row", alignItems: "center", justifyContent: "center", maxWidth: "100%" },
    // 32 px coin, 8 px (a quarter) clear on every side.
    coinSpace: { padding: 8 },
    coin: { width: 32, height: 32 },
    brandLine: { flexShrink: 1, color: c.muted, fontSize: t.fs(11), lineHeight: t.fs(16) },
  }),
);
