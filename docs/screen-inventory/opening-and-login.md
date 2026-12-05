# Inventory, group e: the opening animation and every login screen

Read from the code of 28 Nov 2026 (`/home/user/sunproj`, commit 803fcbb). Sample numbers and names on the boards are
made up. The generator is `gen.py` (with `gen_lib.py`, `gen_open.py`, `gen_login.py`); `heights.json` holds the measured
heights.

**How controls are counted** (the grey footer line of each board matches these):
- *buttons*: every pressable that acts (Button, Pressable with role button, `<button>`), including "‹ Change number"
  and the close X. A button that changes its label by state (Resend code in 24s / Resend code / Send me a code /
  Sending…) counts once.
- *links*: real links (`<Link>`, `accessibilityRole="link"`). The terms lines of the customer app, the website and the
  Console are plain text today: the boards draw Terms of Service and Privacy Policy as links marked **LINKS NEW** and
  the footer says "2 links proposed"; they are not in the counts.
- *inputs*: text fields, the code field (one hidden input drawn as 6 boxes in the apps), the Cloudflare "are you
  human?" tick (Turnstile) when it is drawn.
- *tabs*: none on these screens. App tab bars and the website header/footer belong to the shell, not counted here.
- Messages, timers and conditional states are listed per screen and drawn on the board, or written in a grey
  "Shown when …" line.

---

## 1. The opening animation (new; nothing in the code yet)

Today both apps keep the phone's still start screen (`expo-splash-screen`, `#123C2D`, `assets/images/splash-icon.png`,
the gold "R" medallion; 200 wide in the customer app, 120 in the delivery app) until the app is ready
(`SplashScreen.hideAsync()` in `apps/mobile/src/app/_layout.tsx` once login, the update check and the theme are ready;
`apps/rider/src/app/_layout.tsx` once login and the update check are ready). No animation exists.

| Board | What it shows | Counts |
|---|---|---|
| `Open-Customer-Storyboard.dc.html` | 5 frames: 0, 300, 700, 1100, 1500 ms; timeline; the 6 rules; link to the live preview | 1 button (the whole screen: a tap skips) · 1 link (preview) · 0 · 0 |
| `Open-Rider-Storyboard.dc.html` | 4 frames: 0, 250, 500, 800 ms; the 6 rules; link to the live preview | 1 · 1 · 0 · 0 |
| `Open-PhoneStart.dc.html` | the still start screen of both apps, today and for the next store version (the seal on the same green) | 0 · 0 · 0 · 0 |
| `preview-customer.html`, `preview-rider.html` | plain HTML + CSS keyframes, 390×844 phone frame, loops (4.5 s / 3 s), **Replay**, **Reduce motion** box (plain fade), tap the screen to skip | not boards |

Rules written on both storyboards: ends as soon as the app is ready; a tap skips it; only on a fresh open (not when
coming back from another app); "reduce motion" gives a plain fade; no new packages (React Native's Animated, reaches
phones as a quick update); the still start screen changes only with the next Play Store version.

---

## 2. Customer app (`apps/mobile`)

Route group `src/app/(auth)/` (`_layout.tsx`: a stack, no header, deep green behind the slide). Login is asked only
when needed (`src/lib/login.ts`: `askLogin`, `openWithLogin`; the "reason" line and where to go after login).
Who: anyone (customers, visitors).

### Phone number · `/login` · `(auth)/login.tsx` · boards `Login-Customer-Phone`, `Login-Customer-PhoneError`
Sections: deep green hero (logo image, tagline "Groceries and daily essentials, delivered in minutes."), then the sheet.
- **✕ Not now, back to the shop** (button, top left) — shown only when the login can go back (`router.canGoBack()`):
  clears the reason and goes back.
- Title "Log in or sign up"; line "We will send a one-time password to your number." — with a reason it reads
  "<reason> We will send…" (e.g. "Log in to place your order. Your cart stays as it is."). The board gives the reason
  its own cream box.
- **Mobile number** (input: +91 prefix, 10 digits, digits only, number pad, autofocus, Enter submits).
- **Continue** (button, gold, large): checks the number, asks for an SMS code (with the human-check token when there is
  one: never today), opens the code step. Spinner while sending.
- **I already have a code** (button, ghost): checks the number, opens the code step without sending (`given=1`).
- **Have an event code?** (button, ghost): opens the event screen.
- Terms line (plain text): "By continuing you agree to the RationMart Terms of Service and Privacy Policy."
- Errors under the field: "Enter a valid 10-digit Indian mobile number"; `loginCodeError`: "Please update the app to
  log in: this version cannot do the check that you are human." (check on, no web view) or the login service's own
  message (e.g. too soon, SMS provider failed).
- Counts: **4 buttons · 0 links · 1 input · 0 tabs** (+2 links proposed).

### Code · `(auth)/otp.tsx` · boards `Login-Customer-Code` (timer), `Login-Customer-CodeWrong`
- **‹ Change number** (button): back to the phone screen.
- Title "Enter the code"; "Sent to +91 98765 43210" (or "For …" when the person already had a code).
- **Code** (input: one hidden field over 6 boxes; number pad; SMS autofill `sms-otp`; paste works). The 6th digit
  verifies by itself. Error turns the boxes red; typing clears the error.
- **Verify** (button, gold, large): off until 6 digits; spinner while checking.
- **Resend** (button): "Resend code in Ns" (30 s countdown, off) → "Resend code" → "Sending…"; when the code was given:
  no countdown and the label is "Send me a code".
- Messages: "That code did not match. Check it and try again." (code cleared, focus back); "Could not check the code.
  Check your internet connection and try again."; after resend "A new code is on its way." (green); resend errors:
  `loginCodeError` or "Could not send a code. Try again in a moment."
- A reviewer login (Console › Settings, production only) is tried when the code is not an SMS code (no screen of its own).
- Counts: **3 buttons · 0 links · 1 input · 0 tabs**.

### Event code · `(auth)/event.tsx` · board `Login-Customer-Event`
- **‹ Log in with your phone number** (button): back.
- Title "Join with an event code"; "No phone number needed. You can add it later in your profile."
- **Your name** (input, max 80, autofocus), **Event code** (input, capitals, max 40, Enter submits).
- **Join** (button, gold, large, spinner).
- Terms line (plain text).
- Errors under the code: "Enter your name"; "Enter the event code"; "That event code is not right. Check it and try
  again."; "This event is full."; "Event sign-up is not open right now."; "Too many people are signing up from this
  network right now. Wait a minute and try again."; "Could not sign up. Check your internet connection and try again.";
  "Please finish the check that you are human, then try again."; "Could not sign up. Try again in a moment."
- Counts: **2 buttons · 0 links · 2 inputs · 0 tabs** (+2 links proposed).

### Where login is asked · `components/LoginPrompt.tsx` and the visitor cards · board `Login-Customer-Prompt`
- `LoginPrompt` (icon, title, body, **Log in or sign up** button → `askLogin({next, reason})`), used on:
  Order again tab ("Your orders live here", reason "Log in to see your orders."), `/track/[token]` ("Someone sent you a
  delivery", "Log in to follow the delivery."), `/where/[token]` ("Someone wants to send you something", "Log in to
  share where it should go.").
- Account tab, visitor: card "Your RationMart account" with **Log in or sign up** ("use your wallet" only while the
  wallet is on); settings, Talk to us and Terms stay open below.
- Other buttons that open login (counted on their own screens) and their reason line: cart Place order, Home card Log
  in, Order your way Snap your list, Search Request it, Notify me, B2B gate Log in, family cart join/share,
  Talk to us (assistant), Fill from a list, Chat with us.
  (waitlist build, 0139: the area waitlist no longer asks a visitor to log in: "Join the list" opens the waitlist
  without a login, Your name, Mobile number, Your area (planned areas as chips/select, Another area with a field), the
  tick, the privacy line with **Privacy notice**, the human check on the website, **Join the list**; then "You're on the
  list for <area>..." or "You're already on the list for <area>." with **Add another number**. It is also in the Opening
  soon notice before a place is set: home, explore pages and checkout.)
  (waitlist build, 0175: in the app the list needs a spot on the map: before a place is set it says so with **Choose
  your spot** (the app's location picker); the join sends the spot and, if allowed, the notification token. The
  website's form is unchanged in its fields (the spot optional) and says it sends nothing: "We're now open" goes to app
  sign-ups only.)
- Counts on the board: **4 buttons** (LoginPrompt's button in its 3 places + the Account card) · 0 · 0 · 0.

### Human check in the app · `src/lib/humanCheck.ts` (stub) · board `Login-Customer-HumanCheck`
Not built: `getCaptchaToken()` always answers null (no `react-native-webview`). Planned: a web view showing the website's
`/human-check` page after Continue / Resend / Join, which posts the token back. Board draws that sheet.
Counts: **0 buttons · 0 links · 1 input (the tick) · 0 tabs**.

---

## 3. Delivery app (`apps/rider`)

Who: delivery partners (riders); numbers are created by the store (`shouldCreateUser: false`).

### Partner number · `(auth)/index.tsx` · boards `Login-Rider-Phone`, `Login-Rider-PhoneError`
- Hero: eyebrow "FOR DELIVERY PARTNERS", "RationMart Delivery", "Deliver orders, earn per delivery and per km, plus
  tips. Log in with your registered partner number."
- Title "Partner login"; "We will send a one-time password to your number."
- **Mobile number** (input, +91, 10 digits, autofocus).
- **Continue** (button, green, extra large, spinner).
- **I already have a code** (button, ghost).
- Terms line with two links: **terms of use** (→ `/legal?page=terms`), **privacy notice for delivery partners**
  (→ `/legal?page=privacy`).
- Errors: "Enter a valid 10-digit Indian mobile number"; "This number is not registered as a delivery partner. Contact
  your store."; `loginCodeError` (update the app / service words); "Could not send the code. Check your internet
  connection and try again."
- Counts: **2 buttons · 2 links · 1 input · 0 tabs**.

### Code · `(auth)/otp.tsx` · boards `Login-Rider-Code`, `Login-Rider-CodeWrong`
- **‹ Change number** (button), title, "Sent to / For …", **Code** (one input, 6 boxes, autofill), **Verify** (button,
  off until 6, spinner), **Resend** (button: "Resend code in Ns" 30 s / "Resend code" / "Sending…"; no wait when the
  code was given).
- Messages: "That code did not match. Try again."; "Could not check the code. Check your internet connection and try
  again."; "A new code is on its way."; resend: not registered / update the app / service words / "Could not send a new
  code. Check your internet connection and try again."
- Counts: **3 buttons · 0 links · 1 input · 0 tabs**.

### Not a partner account yet · `not-partner.tsx` · board `Login-Rider-NotPartner`
- State A: "Not a partner account yet" — "<number> is registered as a customer. Ask your store manager to enable delivery
  partner access, then tap Check again."; after a check that found nothing: "Partner access is not on yet." (red).
- State B (profile failed to load): "Could not load your account" — "Check your internet connection, then try again."
- **Check again** / **Try again** (button, spinner), **Log out** (button, ghost).
- Counts: **2 buttons · 0 links · 0 inputs · 0 tabs** (drawn in both states).

### Location notice · `location-notice.tsx` · board `Login-Rider-LocationNotice`
Shown before the first time going online (Google Play's prominent disclosure).
- Title, the sentence, cream warning "Location is used even when the app is closed.", the 4 points, the line about the
  phone's permission prompt.
- **Agree and continue** (button: records the consent here and on the server, goes back, goes online), **Not now**
  (button, secondary, off while busy), **Read the privacy notice** (button → `/legal?page=privacy`), footer line.
- Counts: **3 buttons · 0 links · 0 inputs · 0 tabs**.

---

## 4. Website (`apps/web`)

### Login · `/login` · `src/app/login/page.tsx` · boards `Login-Web-Phone`, `Login-Web-Code`, `Login-Web-CodeWrong`, `Login-Web-Event`
One page, three steps in place (no login dialog anywhere on the site; every "Log in" is a link to `/login?next=…`).
`next` is only a path on this site; a logged-in visitor is sent on at once.
- Phone step: title "Log in or sign up"; **Mobile number** (input, +91); **human check** (Turnstile, input; only when
  the site key is set; runs again after each request); **Continue** (button, gold; off until the tick);
  **I already have a code** (button); **Have an event code?** (button); terms line (plain text).
  Errors: "Enter a valid 10-digit Indian mobile number"; "Please finish the check that you are human first.";
  "Please finish the check that you are human, then try again."; the service's words.
  Counts: **3 buttons · 0 links · 2 inputs · 0 tabs** (+2 links proposed).
- Code step: title "Enter the code", "For +91 …"; **6-digit code** (input, one-time-code autofill); **Verify** (button,
  off until 6); **Change number** (button: back, clears code and error); **Resend** (button: "Resend in Ns" 30 s /
  "Resend code"; off while the check is not ticked); **human check** (input, shown when the timer is done and the check
  is on). Error: "That code did not match. Try again." Counts: **3 buttons · 0 links · 2 inputs · 0 tabs**.
- Event step: "Join with an event code"; **Your name**, **Event code**, **human check** (inputs); **Join** (button);
  **Log in with your phone number instead** (button); terms line. Errors as the app, plus "Please finish the check that
  you are human first." Counts: **2 buttons · 0 links · 3 inputs · 0 tabs**.

### Human check page · `/human-check` · `src/app/human-check/page.tsx` · board `Login-Web-HumanCheck`
For the apps' web view: "One quick check" + "This keeps login codes for real people." + the tick; then "Done. Going back
to the app…"; without a key "No check is needed right now." Counts: **0 buttons · 0 links · 1 input · 0 tabs**.

---

## 5. Console (`apps/admin`; Console 2 is the same screens)

Who: store staff and managers, support agents, shop partners (retailer staff), admins, the owner (an admin; Console 2
adds the Owner menu after login), the accountant. Customers and riders end on a gate.

### Login · `/login` · `src/app/login/page.tsx` (+ `components/human-check.tsx`) · boards `Login-Console-Phone`, `Login-Console-Code`
- Phone step: logo, "RationMart Business Console", "Staff, support and partner login"; **Mobile number** (input; test
  numbers 5… allowed when `NEXT_PUBLIC_TEST_NUMBERS` is on); **human check** (input, when the key is set);
  **Send OTP** (button, off until the tick); **I already have a code** (button → the code step without sending).
  Errors: "Enter a valid 10-digit mobile number"; "Please finish the check that you are human first."; "This number has
  no RationMart account. Retailer staff: log in to the RationMart app or website once, then ask RationMart to add you to
  your shop."; `loginCodeError`. Counts: **2 buttons · 0 links · 2 inputs · 0 tabs**.
- Code step: "Enter the code"; **6-digit OTP** (input); **Verify** (button); **Change number** (button). Error: "That
  code did not match." No resend. Counts: **2 buttons · 0 links · 1 input · 0 tabs**.
- After login: staff and admins → Dashboard `/`, support → `/support`, partners → `/partner/dashboard`.

### Two-step login (admins, the owner, the accountant) · `components/two-step.tsx` (shown by `components/shell.tsx`) · boards `Login-Console-AuthSetup`, `Login-Console-AuthCode`
- Set-up (no authenticator yet): eyebrow "RATION Business Console · admin login", "Set up two-step login", the why line,
  3 steps, **QR code** (image), **Key** (selectable text), **6-digit code** (input), **Turn on two-step login** (button),
  "There are no backup codes…", **Log out (<number>)** (button). States: spinner while it starts; "Could not start the
  setup. Refresh to try again." / "Two-step login is not switched on for this system yet. Ask the company owner." in
  place of the QR. Errors: "Enter the 6-digit code your authenticator app shows."; "That code did not match. Enter the
  6 digits your authenticator app shows now."; "That took too long. Enter the code your app shows now."
  Counts: **2 buttons · 0 links · 1 input · 0 tabs**.
- Code: "Enter your authenticator code", the line, **6-digit code** (input), **Verify** (button), "Lost your phone?…",
  **Log out (<number>)** (button). Errors: "Enter the 6-digit code from your authenticator app."; "That code did not
  match…"; "That took too long…"; "No authenticator found. Log out and log in again."; the "not switched on" one.
  Counts: **2 buttons · 0 links · 1 input · 0 tabs**.

### Gates after login · `components/shell.tsx` (`Centered`) · board `Login-Console-Gates`
- "Business accounts only" (**Log out**); "No location assigned yet" (or "Could not load your locations. Refresh to try
  again.", **Log out**); "No shop linked yet" (or "Could not load your shops…", **Log out**); "No B2B shops yet" (admin
  viewing as a shop: **Back to Admin**); "The Books are in Console 2" (accountant in Console 1; or "The Books are not
  answering right now. This page tries again shortly.", **Log out**). Spinners while loading.
- Counts: **5 buttons · 0 links · 0 inputs · 0 tabs**.

### Who logs in how · board `Login-Console-Roles`
A map (no controls): each role's steps, second step, landing page and gate, Console 1 and Console 2.
Counts: 0 · 0 · 0 · 0.

---

## Totals (boards)
27 boards: 3 opening + 7 customer app + 6 delivery app + 5 website + 6 Console; plus the 2 live previews.
Controls drawn: 61 buttons · 6 links · 26 inputs · 0 tabs (sum of the footers; the same control appears on more than one
state board).
