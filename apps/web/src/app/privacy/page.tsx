import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy policy" };

export default function Page() {
  return (
    <article className="max-w-3xl space-y-4 py-10 leading-7">
      <h1 className="text-3xl font-bold">Privacy policy</h1>
      <p className="text-sm text-muted">Last updated 16 October 2026. Draft for review by the RATION legal advisor before launch.</p>
      <p>We collect your phone number to log you in, your addresses and location to deliver, and your order history to serve you better.</p>
      <p>To improve what we stock and how the app works, we record when you open the app or website, what you search for, the products you view, what you add to or remove from your cart, and whether checkout went through. We use this only for RATION&apos;s own service and keep it for up to 13 months.</p>
      <p>We use your past orders to suggest your usual items in the cart and in your monthly ration plan. You can turn this off on the What RATION remembers page.</p>
      <p>If you choose to use &quot;Shopping list to cart&quot;, and RATION&apos;s AI is switched on, the list you type or photograph is read by an AI model on RATION&apos;s own computer or by our AI provider (Google Gemini; later possibly Anthropic), only to suggest matching items. Your name, phone number and address are not sent, the photo is not kept unless you send it to the store as a photo order, and you decide what goes in your cart. RATION&apos;s AI only suggests; people make every decision.</p>
      <p>Online payments are processed by Cashfree Payments (or Razorpay as a backup). We never see or store your card number, UPI PIN or bank credentials.</p>
      <p>We do not sell your personal data. We share it only with delivery partners, payment and SMS providers as needed to fulfil your order.</p>
      <p>You can delete your account in the app (Account) or at <Link href="/account/delete" className="text-primary underline">rationmart.in/account/delete</Link>. Your personal data is deleted after a short wait to change your mind; orders, bills, payments, refunds and wallet records are kept as required by Indian tax law, without your name, phone number or street address.</p>
    </article>
  );
}
