import { Stack, useLocalSearchParams } from "expo-router";

import { Screen, Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { useCompany } from "@/lib/api/company";
import { useWalletOn } from "@/lib/api/wallet";
import { WALLET_STORE_CREDIT } from "@ration/api";

// wallet: a page's wallet part, shown only while Console > Settings > Wallet is On (0114).
const pages = (legalName: string): Record<string, { title: string; body: string[]; wallet?: string[] }> => ({
  terms: {
    title: "Terms of service",
    body: [
      `RATION is a quick-commerce grocery service operated by ${legalName} ("we", "us"). By placing an order you agree to these terms.`,
      "Orders are fulfilled from the dark store serving your address. Prices, availability and delivery times are shown at checkout and may change between sessions.",
      "You must be 18 or older to order. Age-restricted items, where offered, require ID at delivery.",
      "We may cancel an order if an item is unavailable, the address is unreachable, or we suspect misuse. Any payment made will be refunded.",
      `These terms are governed by the laws of India. Disputes are subject to the courts of the city where ${legalName} is registered.`,
    ],
  },
  privacy: {
    title: "Privacy policy",
    body: [
      "We collect your phone number to log you in, your addresses and location to deliver, and your order history to serve you better.",
      "To improve what we stock and how the app works, we record when you open the app or website, what you search for, the products you view, what you add to or remove from your cart, and whether checkout went through. We use this only for RATION's own service and keep it for up to 13 months.",
      "We use your past orders to suggest your usual items in the cart and in your monthly ration plan. You can turn this off in What RATION remembers.",
      "If you choose to use \"Shopping list to cart\" and RATION's AI is switched on, the list you type or photograph is read by an AI model on RATION's own computer or by our AI provider (Google Gemini; later possibly Anthropic), only to suggest matching items. Your name, phone number and address are not sent, the photo is not kept unless you send it to the store as a photo order, and you decide what goes in your cart. RATION's AI only suggests; people make every decision.",
      "Online payments are processed by Cashfree Payments (or Razorpay as a backup). We never see or store your card number, UPI PIN or bank credentials.",
      "We do not sell your personal data. We share it only with delivery partners, payment and SMS providers as needed to fulfil your order.",
      "You can ask us to delete your account and data from Help and support. We retain invoices as required by Indian tax law.",
    ],
  },
  refunds: {
    title: "Refund and cancellation policy",
    body: [
      "Once an order is placed it cannot be cancelled. If something is wrong with it (missing, damaged, wrong or late items), tell us from the order page or Help and our support team will put it right. An order whose online payment did not go through is not placed, and nothing is charged.",
      "Missing, damaged or incorrect items reported within 24 hours of delivery are refunded after a check.",
      "Every refund goes back to how you paid: the UPI, card or bank account, in 5 to 7 working days depending on your bank. An order paid in cash on delivery is refunded by bank or UPI transfer; support asks you for the details.",
      "Perishable items are not eligible for return once accepted at the door unless they are damaged or expired.",
    ],
    wallet: [
      `RATION wallet: a refund goes to your wallet only when you choose it: "Use my wallet by default" in Wallet and refunds (for automatic refunds such as an item missing at packing, a cancelled order or a failed delivery), or your answer when you ask for help. Money in the wallet is there at once. ${WALLET_STORE_CREDIT}`,
    ],
  },
});

export default function LegalScreen() {
  const { page } = useLocalSearchParams<{ page?: string }>();
  const all = pages(useCompany().legalName);
  const content = all[page ?? "terms"] ?? all.terms;
  const walletOn = useWalletOn();
  return (
    <Screen scroll edges={["bottom"]}>
      <Stack.Screen options={{ title: content.title }} />
      <Typography variant="caption" tone="muted" style={{ marginBottom: spacing.md }}>Last updated 16 October 2026.</Typography>
      {[...content.body, ...(walletOn ? content.wallet ?? [] : [])].map((p, i) => (
        <Typography key={i} style={{ marginBottom: spacing.md }}>{p}</Typography>
      ))}
    </Screen>
  );
}
