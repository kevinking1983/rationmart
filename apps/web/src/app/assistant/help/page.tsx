import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "How the shopping assistant works" };

/** Customer help: the shopping assistant in plain words. */
export default function AssistantHelpPage() {
  return (
    <article className="max-w-2xl space-y-4 py-8 text-[15px] leading-relaxed">
      <h1 className="text-2xl font-bold">How the shopping assistant works</h1>
      <p>Tell RATION what you need, by voice or by typing, in English, Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Odia or Urdu, or a mix: “1 kg tomatoes and 2 packets of milk”, “ek kilo tamatar aur do aloo”.</p>
      <h2 className="text-lg font-semibold">What happens</h2>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Your phone or browser turns your speech into text.</li>
        <li>RATION&apos;s AI reads the items and amounts. It is marked <b>AI</b> on screen.</li>
        <li>RATION finds them at your store, with today&apos;s prices and stock. The AI never sets a price or invents a product.</li>
        <li>If several items fit (“Which aloo?”), the assistant asks you, with the store&apos;s real options and prices.</li>
        <li>You check what it understood. Say “yes” or press <b>Add to cart</b>, change any line with <b>Edit</b>, or press <b>Reject</b>. Nothing goes in your cart before that.</li>
        <li>You pay at checkout as usual.</li>
      </ol>
      <h2 className="text-lg font-semibold">Ask it anything about your shopping</h2>
      <p>Besides adding items, you can ask: the price of something, whether it is in stock or vegetarian, a cheaper option, the brands and sizes; “order the same as last time” or your monthly list; the ingredients for a dish; a basket for a budget; where your order is, your past orders, rating an order; a missing, damaged, wrong or late item; your wallet, refunds and offers; delivery charges, the minimum order and the store&apos;s hours; what to do when an item runs out, “tell me when it is back”; how to pay; changing the language; opening checkout.</p>
      <p>The AI only works out what you are asking. Every answer comes from RATION: your own orders, wallet and requests are read with your login and are never sent to the AI. Anything that changes something (your cart, a coupon, an address, a setting, a rating, a help request) is shown first with <b>Accept</b>, <b>Edit</b> and <b>Reject</b>; nothing happens until you accept. You always pay yourself at checkout.</p>
      <p>Placed orders cannot be cancelled. If something is wrong with an order, ask the assistant to report it: it prepares a help request with the order and the items, and you check it and press Send. Refunds follow RATION&apos;s usual checks.</p>
      <h2 className="text-lg font-semibold">Photos</h2>
      <p>Take a photo of a written shopping list, in any of these languages, or of a product or its pack, and the assistant finds the items at your store. Photos are read by AI and not kept.</p>
      <h2 className="text-lg font-semibold">Search</h2>
      <p>In search, “Ask RATION AI” turns a request like “breakfast things under 100” or “something for dal tadka” into searches of your store. The normal search keeps working as before.</p>
      <h2 className="text-lg font-semibold">“Hey RATION”</h2>
      <p>Off unless you switch it on in <Link href="/account/assistant" className="text-primary underline">Account &gt; Shopping assistant</Link> (in the app: Account &gt; Shopping assistant). It listens only while RATION is open on your screen and stops when you leave it. It uses the microphone and more battery while it waits.</p>
      <h2 className="text-lg font-semibold">Suggestions you choose</h2>
      <p>After adding items, the assistant may offer something that goes with them, and ask whether to suggest it every time. If you say yes, it is saved as your own choice; see or remove it in <Link href="/account/memory" className="text-primary underline">What RATION remembers</Link>.</p>
      <h2 className="text-lg font-semibold">Your privacy</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Your device turns speech into text: on the phone itself where it can, otherwise through the phone&apos;s or browser&apos;s own speech service (Google, Apple or Microsoft).</li>
        <li>Only your words go to RATION&apos;s AI, with phone numbers, e-mail addresses and PIN codes removed. Please do not say your address or phone number.</li>
        <li>The conversation stays on your device. RATION keeps a record of each AI suggestion and whether you used it, to check the AI is helpful; the text of suggestions you did not use is deleted after 30 days.</li>
        <li>You can use RATION without the assistant: search and the cart work as before.</li>
      </ul>
    </article>
  );
}
