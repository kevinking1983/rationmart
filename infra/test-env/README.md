# RATION test environment

The real platform running on your computer, used by real people on real devices before launch.
Nothing is simulated: customers order from the app or website, retailers confirm in the Partner
area, staff pack in the Business Console, riders deliver with the delivery app and real GPS.

| What | Address | Who |
|---|---|---|
| Website | https://test.zrainbowpride.com | Customers and business buyers on laptops (and iPhones) |
| Business Console | https://console-test.zrainbowpride.com | HQ, dark-store and godown staff, support, retailers (Partner area) |
| API | https://api-test.zrainbowpride.com | Used by the apps; nobody opens it directly |
| RATION Test app | Android APK (step 5) | Customers |
| RATION Delivery Test app | Android APK (step 5) | Riders and van drivers |

It is separate from production and from the developer stack: its own database, its own keys, test
data only. Online payments stay off (pay on delivery) until Razorpay test keys are added, and only
the people in your testers list can log in, each with a fixed code you give them.

## What you need on the computer (Windows)

- Docker Desktop (running), Node.js 22, Git, and this repository (`npm install` once).
- `cloudflared`: in PowerShell, `winget install --id Cloudflare.cloudflared`.
- The computer stays on, awake and online while people are testing (Settings > Power: never sleep
  when plugged in).

## Step 1. Move zrainbowpride.com's DNS to Cloudflare (once, email-safe)

Your email (MX, SPF, DMARC) depends on these records, so copy them before switching.

1. In DirectAdmin, open **DNS Management** for zrainbowpride.com and take a screenshot of every
   record (or export the zone).
2. Create a free Cloudflare account, **Add a site**: `zrainbowpride.com`, choose the **Free** plan.
   Cloudflare scans and imports the existing records.
3. Compare Cloudflare's list with your screenshot, record by record. Make sure these are present
   and identical: every **MX** record, the **SPF** TXT (`v=spf1 ...`), the **DMARC** TXT
   (`_dmarc`), and the A/CNAME records for `mail`, `webmail`, `ftp` and the website. Set **every
   imported record** to **DNS only** (grey cloud), so the website and email keep working exactly as
   before; only the test addresses from step 2 go through Cloudflare.
4. Cloudflare shows two nameservers. At your domain registrar (where you renew the domain), first
   check **DNSSEC**: if it is on, turn it off and wait an hour (otherwise the domain stops working
   when the nameservers change). Then replace the current nameservers with Cloudflare's two. It can
   take a few hours.
5. When Cloudflare says the site is **Active**, send a test email to and from tech@zrainbowpride.com.

## Step 2. Create the tunnel (once)

1. Cloudflare dashboard > **Zero Trust** > **Networks** > **Tunnels** > **Create a tunnel** >
   **Cloudflared**, name it `ration-test`.
2. On the install screen, copy the long **token** from the command shown (the part after
   `--token`). Put it in `infra/test-env/test-env.env` as `CLOUDFLARE_TUNNEL_TOKEN=...`
   (the file is created the first time you run the start command; it is private, never share it).
   You do not need to run Cloudflare's install command: the start command runs the tunnel for you.
3. Add three **Public hostnames** to the tunnel:

   | Subdomain | Domain | Service |
   |---|---|---|
   | `test` | zrainbowpride.com | `http://localhost:3100` |
   | `console-test` | zrainbowpride.com | `http://localhost:3200` |
   | `api-test` | zrainbowpride.com | `http://localhost:55321` |

## Step 3. List your testers

Copy `testers.example.csv` to `testers.csv` in this folder (private, never committed) and add one
line per person:

```
phone,name,role,otp
9800000001,Your name,admin,483920
9800000002,Ravi,rider,192837
9800000003,Anand Stores,partner,564738
```

- **role**: `admin` (HQ), `staff` (dark store / godown), `rider` (delivery and van drivers),
  `partner` (a retailer's owner or staff), `support` (customer service), `customer`, `business`.
- **otp**: a 6-digit code for that person only. Give it to them privately (call or in person).
  They log in with their phone number and this code; no SMS is sent.

Changes to the list: run `npm run test-env -- start` again (it restarts in about a minute and keeps
all data).

## Step 4. Start

```
npm run test-env -- start
```

The first run downloads the database images and builds the website and console (10 to 20
minutes). Later starts take a minute or two. It ends with the addresses and a summary. Check
everything, including the tunnel: `npm run test-env -- status`.

Then, logged in to the Business Console as admin:

1. **Stores**: add your real dark store (type Dark store), godown (Godown, with delivery slot
   windows) and each retailer (Retailer: who delivers, minimum order, confirm time), with their
   exact addresses and delivery radius.
2. **Stores > Retailer staff**: link each retailer's partner tester to their shop.
3. **Stock register**: record the opening stock (intake) at the dark store and godown. Products
   only show to customers where there is stock.
4. **Sections**: all three sections are on and invite-only; every tester is already invited.

## Step 5. Test apps for Android

Once per computer: create a free Expo account (expo.dev), install Expo's build tool with
`npm install -g eas-cli`, then in PowerShell:

```
cd apps\mobile
eas login
eas init
cd ..\rider
eas init
cd ..\..
npm run test-env -- app-keys
```

`app-keys` prints two commands; run them in `apps\mobile` and again in `apps\rider`. Each build
takes about 15 minutes in Expo's cloud and gives a download link and QR code: share the RATION Test
link with customers and the RATION Delivery Test link with riders. Android asks to allow installing
from the browser the first time. Rebuild only when the apps change (I will tell you when).

Do step 6 before the first build so the apps get push notifications.

## Step 6. Push notifications (once, before building the apps)

Riders get "new delivery" alerts, customers get order updates, "please review your order" and
support replies, even with the app closed. Shops get new orders in the Partner area, which rings
while it is open on their phone or laptop.

1. **Firebase**: console.firebase.google.com > **Add project** > name it `RATION` (Google Analytics
   not needed). In the project, **Add app** > **Android**, four times, with these package names:
   `com.zrainbowpride.ration.test`, `com.zrainbowpride.ration.delivery.test`,
   `com.zrainbowpride.ration` and `com.zrainbowpride.ration.delivery` (the last two are for the real
   apps later). Then download **google-services.json** (one file covers all four apps) and save it
   outside the repository, for example in `Documents\ration-keys\`.
2. **Firebase service account** (lets Expo send through Firebase): Firebase > Project settings >
   **Service accounts** > **Generate new private key**. Keep that JSON file private, next to the
   other one.
3. **Give both to Expo**, in PowerShell, once in `apps\mobile` and once in `apps\rider`:

   ```
   eas env:create --environment preview --name GOOGLE_SERVICES_JSON --type file --value C:\path\to\google-services.json --visibility secret --force
   eas credentials
   ```

   In `eas credentials` choose Android > the **test** build profile > **Google Service Account** >
   **Manage your Google Service Account Key for Push Notifications (FCM V1)** > upload the service
   account JSON from step 2.
4. Build the apps (step 5). On first open each app asks to allow notifications: testers must allow.

Never commit or share google-services.json or the service account key.

## Every day

| Do | Command |
|---|---|
| Start testing | `npm run test-env -- start` |
| Is everything up? | `npm run test-env -- status` |
| Save the test data | `npm run test-env -- backup` (also done automatically before a reset) |
| Stop for the day | `npm run test-env -- stop` (all data is kept) |
| Start over with empty data | `npm run test-env -- reset` (asks you to type RESET) |
| Add or change testers | edit `testers.csv`, then `npm run test-env -- start` |

On Windows each part runs in its own window titled "RATION test - ..."; leave them open. Logs are
in `infra/test-env/.logs/` on macOS and Linux.

## Keep it safe

- `test-env.env`, `testers.csv` and `.workdir/` hold keys and phone numbers. They are git-ignored;
  never send them to anyone or paste them in chat.
- The environment generates its own secret keys on first start (`.workdir/secrets.json`). Do not
  delete that file, or every login and app build stops working until you rebuild the apps.
- Only the three addresses above go through the tunnel. The database admin tool (Studio) is off.
  Use the computer on a trusted network (home or office Wi-Fi, not public Wi-Fi), and stop the
  environment when nobody is testing.
- Use test data only: no real customer payments. When you add Razorpay keys here, use test-mode
  keys (`rzp_test_...`), never live keys.
