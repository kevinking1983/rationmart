// needs build (point 209): what the server checks for the Console's "Built, waiting for you" card. Kept in
// one place: setup-status.test.ts fails when a function folder or a setting the functions read is missing here.

/** A server key: shown only as Present or Missing, never its value. */
export interface KeyDef {
  name: string;
  label: string;
  does: string;
  /** Optional: never listed as waiting (a second route, the demo store). */
  optional?: boolean;
  /** Not waiting when any of these is present instead (the other payment gateway). */
  orWith?: string[];
}

export const KEYS: KeyDef[] = [
  { name: "MSG91_AUTH_KEY", label: "SMS (MSG91)", does: "Sends login codes and order texts by SMS." },
  { name: "SEND_SMS_HOOK_SECRET", label: "Login SMS hook", does: "Lets the login service hand its codes to our SMS sender." },
  { name: "EXPO_ACCESS_TOKEN", label: "App notifications (Expo)", does: "Sends notifications to the customer and delivery apps." },
  { name: "CASHFREE_APP_ID", label: "Online payments: Cashfree app id", does: "Takes online payments (UPI, cards, net banking).", orWith: ["RAZORPAY_KEY_ID"] },
  { name: "CASHFREE_SECRET_KEY", label: "Online payments: Cashfree secret", does: "Takes online payments and checks Cashfree's messages.", orWith: ["RAZORPAY_KEY_SECRET"] },
  { name: "RAZORPAY_KEY_ID", label: "Razorpay key id", does: "The other payment gateway.", optional: true },
  { name: "RAZORPAY_KEY_SECRET", label: "Razorpay secret", does: "The other payment gateway.", optional: true },
  { name: "RAZORPAY_WEBHOOK_SECRET", label: "Razorpay webhook secret", does: "Checks Razorpay's messages.", optional: true },
  { name: "CASHFREE_TEST_APP_ID", label: "Cashfree test app id", does: "The demo store's test payments.", optional: true },
  { name: "CASHFREE_TEST_SECRET_KEY", label: "Cashfree test secret", does: "The demo store's test payments.", optional: true },
  { name: "DATA_GOV_IN_API_KEY", label: "Government mandi prices (data.gov.in)", does: "Reads Agmarknet mandi prices for Market prices and the automatic B2B prices." },
  { name: "CLOUDFLARE_API_TOKEN", label: "Cloudflare page refresh", does: "Refreshes a catalogue page at once when its description changes (without it, after 5 minutes)." },
  { name: "TURNSTILE_SECRET_KEY", label: "Are you human? (website login)", does: "Checks the website's login-code requests come from a person." },
  { name: "OSRM_URL", label: "Road map address", does: "Plans the 2-day and morning delivery routes on real roads." },
  { name: "GEMINI_API_KEY", label: "Cloud AI (Gemini)", does: "The second cloud AI route.", optional: true },
  { name: "ANTHROPIC_API_KEY", label: "Cloud AI (Anthropic)", does: "A cloud AI route.", optional: true },
  { name: "VISION_URL", label: "Photo reading service", does: "Reads photos and Lens searches on our own server.", optional: true },
];

/** Settings the functions read that are not keys: the platform's own, addresses and on/off words. */
export const NOT_KEYS = [
  "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "CASHFREE_BASE_URL", "CASHFREE_ENV", "CASHFREE_NOTIFY_URL", "CASHFREE_TEST_BASE_URL", "RAZORPAY_BASE_URL", "PAYMENT_PROVIDER",
  "CLOUDFLARE_PURGE_SITE", "CLOUDFLARE_ZONE_ID", "SITE_URL",
  "MSG91_SMS_URL", "SMS_SENDING", "TESTER_CODES", "REVIEWER_LOGINS", "PUSH_PROVIDER", "NTFY_URL",
  "GEMINI_MODEL", "GEMINI_PRICES", "OLLAMA_URL", "OLLAMA_MODEL", "OLLAMA_IMAGES",
  // ai-assist's evaluation script (eval.ts): its command-line choices.
  "FEATURE", "INTENT", "ONLY",
];

/** Every Edge Function folder, with what it does. */
export const FUNCTIONS: { name: string; does: string }[] = [
  { name: "add-person", does: "Adds a person with a role (People)." },
  { name: "ai-assist", does: "Every AI feature's suggestions (labelled AI)." },
  { name: "assign-riders", does: "Gives orders to the nearest free rider." },
  { name: "b2b-prices", does: "Reads government prices for the automatic B2B prices." },
  { name: "cancel-order", does: "Cancels an order and refunds it." },
  { name: "cashfree-webhook", does: "Hears Cashfree's payment and refund messages." },
  { name: "cloudflare-purge", does: "Refreshes changed catalogue pages at Cloudflare." },
  { name: "delivery-eta", does: "The time on the live map and share links." },
  { name: "login-code", does: "The website's login-code request with the human check." },
  { name: "morning-pay", does: "Pays for morning deliveries." },
  { name: "morning-route", does: "The morning doors' road order." },
  { name: "notify-order", does: "Order notifications and texts to customers." },
  { name: "pay-dues", does: "Customers pay their dues online." },
  { name: "pay-order", does: "Opens the payment page for an order." },
  { name: "payment-options", does: "The payment choices at checkout." },
  { name: "payments-worker", does: "Pays the queued refunds." },
  { name: "place-order", does: "Places customers' orders." },
  { name: "plan-two-day", does: "Plans the 2-day delivery routes." },
  { name: "razorpay-webhook", does: "Hears Razorpay's payment messages." },
  { name: "remove-person", does: "Removes a person's role (People)." },
  { name: "reviewer-login", does: "The app stores' reviewer logins." },
  { name: "send-sms", does: "Sends login codes by SMS." },
  { name: "setup-status", does: "This check: keys and functions for the Console." },
  { name: "tax-invoice", does: "Tax invoices for B2B orders." },
  { name: "verify-payment", does: "Checks a payment with the gateway." },
  { name: "waitlist-join", does: "The waitlist without a login." },
  { name: "what-if", does: "The What-if estimates (labelled AI)." },
];
