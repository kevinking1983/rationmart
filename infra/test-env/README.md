# RATION test environment

The real platform running on your computer, used by real people on real devices before launch.
Nothing is simulated: customers order from the app or website, retailers confirm in the Partner
area, staff pack in the Business Console, riders deliver with the delivery app and real GPS.

| What | Address | Who |
|---|---|---|
| Website | `https://<computer>.<tailnet>.ts.net` | Customers and business buyers on laptops (and iPhones) |
| Business Console | the same address with `:8443` | HQ, dark-store and godown staff, support, retailers (Partner area) |
| API | the same address with `:10000` | Used by the apps; nobody opens it directly |
| RATION Test app | Android APK (step 5) | Customers |
| RATION Delivery Test app | Android APK (step 5) | Riders and van drivers |

The start command prints the exact addresses. They come from Tailscale Funnel: free, no credit
card, no change to zrainbowpride.com or its email.

It is separate from production and from the developer stack: its own database, its own keys, test
data only. Online payments stay off (pay on delivery) until Razorpay test keys are added, and only
the people in your testers list can log in, each with a fixed code you give them.

## What you need on the computer (Windows)

- Docker Desktop (running), Node.js 22, Git, and this repository (`npm install` once).
- Tailscale (step 1).
- The computer stays on, awake and online while people are testing (Settings > Power: never sleep
  when plugged in).

## Step 1. Tailscale (once, about 10 minutes, free)

Tailscale Funnel gives this computer a public https address so testers' phones and laptops reach
it over the internet. Testers install nothing; they just open the links.

1. Download Tailscale for Windows from tailscale.com/download and install it.
2. Click the Tailscale icon near the clock > **Log in**, and sign in with Google using
   **zrainbowpride.tech@gmail.com**. Choose the free **Personal** plan if asked; no card is needed.
3. Rename the computer so the address is readable: open login.tailscale.com > **Machines** > the
   three dots next to this computer > **Edit machine name** > `ration-pc`.
4. Optional, nicer address: login.tailscale.com > **DNS** > **Tailnet name** > **Rename tailnet**
   and pick one of the suggested names (for example `fluffy-lemur`). Do this now, before building
   the apps: the apps remember the address.
5. Open a **new** PowerShell window and run `tailscale status`. It should list `ration-pc`.

Your address is then `https://ration-pc.<tailnet name>.ts.net`.

The first time you run the start command (step 4), Tailscale prints a link to switch on HTTPS
and Funnel for your account. Open it, click **Enable**, and the start command carries on by itself.
The first visit to each address can take up to a minute while Tailscale gets its certificate.

## Step 2. (Nothing to do)

Step 2 used to be setting up a Cloudflare Tunnel; Tailscale replaces it. If you ever move the
domain's DNS to Cloudflare and want `test.zrainbowpride.com` style addresses instead, set
`TUNNEL=cloudflare`, the three `TEST_*_URL` addresses and `CLOUDFLARE_TUNNEL_TOKEN` in
`test-env.env`, and install `cloudflared`. Then rebuild the apps (step 5).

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

You can also add and remove people in the Business Console: **People** > **Add person** (number,
name, role, and the shop for retailer staff) or **Remove** on their row. The console never shows
login codes: a person added there gets a random code, which the next `npm run test-env -- start`
(or `stop`) writes into this file; it works from that start on. Removed people are taken out of the
file the same way. Someone already in the file keeps their code.

## Step 4. Start

```
npm run test-env -- start
```

The first run downloads the database images and builds the website and console (10 to 20
minutes). Later starts take a minute or two. It ends with the addresses and a summary. Check
everything, including what testers reach through Tailscale: `npm run test-env -- status`.

Then, logged in to the Business Console as admin:

1. **Stores**: add your real dark store (type Dark store), godown (Godown, with delivery slot
   windows) and each retailer (Retailer: who delivers, minimum order, confirm time), with their
   exact addresses, location (right-click the place in Google Maps, copy the numbers and paste
   them into "Location from Google Maps") and delivery radius.
2. **Stores > Staff** on each location: add your `staff` testers to the dark store or godown they
   work at (they see only that location), and each retailer's `partner` tester to their shop.
3. **Stock register**: record the opening stock (intake) at the dark store and godown (or set it
   on **Inventory**). Every location starts with the whole catalogue; products without stock
   show to customers as out of stock, in black and white.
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

If `eas init` says it cannot write to `app.config.js`, that is expected: note the project ID it
shows for each app and send it to me (it is not secret); I add it to the repository.

`app-keys` prints three commands (the API address, the public app key, the build); run them in
`apps\mobile` and again in `apps\rider`. Each build
takes about 15 minutes in Expo's cloud and gives a download link and QR code. Put each app on the
website's download page with its `.apk` link (the build page's **Install** / download link):

```
npm run test-env -- publish-app customer <link to the RATION Test .apk>
npm run test-env -- publish-app delivery <link to the RATION Delivery Test .apk>
```

Then share one address with everybody: your website address + `/download` (both apps, with QR
codes for people on a computer). Android asks to allow installing
from the browser the first time. Rebuild only when the apps change (I will tell you when).

Do step 6 before the first build so the apps get push notifications.

## Try the apps on this computer (Android emulator)

While the apps are still changing, run them on your computer instead of waiting for builds: a
change reaches the emulator in seconds. Build APKs for testers' phones (step 5) when things settle.

Once per computer:

1. Install **Android Studio** (developer.android.com/studio) with the default options.
2. Android Studio > **Device Manager** > **Create virtual device** > a Pixel phone > the newest
   Android system image (x86_64) > Finish. Start it with the play button.
3. In PowerShell (then close and reopen PowerShell):

   ```
   [Environment]::SetEnvironmentVariable("ANDROID_HOME", "$env:LOCALAPPDATA\Android\Sdk", "User")
   [Environment]::SetEnvironmentVariable("JAVA_HOME", "C:\Program Files\Android\Android Studio\jbr", "User")
   [Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";$env:LOCALAPPDATA\Android\Sdk\platform-tools", "User")
   ```
4. Keep the project in a **short folder** such as `D:\r`: the Android build repeats the folder
   path inside its own file paths, and with a long folder name it fails with
   `ninja: error: mkdir(...): No such file or directory`.
5. Allow long file paths (PowerShell **as Administrator**, once), or the Android build can fail on Windows:

   ```
   New-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem" -Name LongPathsEnabled -Value 1 -PropertyType DWORD -Force
   ```

6. Replace the Android build's `ninja.exe` with version 1.12 or newer (the bundled 1.10 cannot
   handle long paths, so the build stops with `ninja: error: mkdir(...)`):

   ```
   $cm = "$env:LOCALAPPDATA\Android\Sdk\cmake\3.22.1\bin"
   Copy-Item "$cm\ninja.exe" "$cm\ninja-old.exe"
   Invoke-WebRequest https://github.com/ninja-build/ninja/releases/download/v1.12.1/ninja-win.zip -OutFile "$env:TEMP\ninja.zip"
   Expand-Archive "$env:TEMP\ninja.zip" -DestinationPath "$env:TEMP\ninja" -Force
   Copy-Item "$env:TEMP\ninja\ninja.exe" "$cm\ninja.exe" -Force
   ```

If the build says JAVA_HOME or the SDK location is invalid: Android Studio may be installed in
another folder (for example `Android Studio1`); point JAVA_HOME at its `jbr` folder, open a new
PowerShell, and run `.\gradlew.bat --stop` in `apps\mobile\android` before building again.

Each time (test environment running, emulator open):

```
npm run test-env -- app-env
cd apps\mobile
npx expo run:android
```

`app-env` writes the test address and app key into `apps\mobile\.env` and `apps\rider\.env` (not
committed). The first `run:android` compiles the app (10 to 20 minutes); later runs take a minute
or two. Keep that window open: after `git pull`, press `r` in it and the app reloads with the new
code. Run `npx expo run:android` again only when told the native parts changed. For the delivery
app, in a second window: `cd apps\rider` then `npx expo run:android --port 8082`.

The emulator has no GPS and never uses the computer's location: it reports California until told
otherwise. Set it to your test area with the **...** button beside the emulator > **Location** >
**Set location**, or in PowerShell (longitude first): `adb emu geo fix 78.4867 17.3850`.

**On your own phone (real GPS).** Turn on Developer options and USB debugging on the phone, connect
it by USB, accept "Allow USB debugging?", check `adb devices` lists it, close the emulator, then
run `npx expo run:android --device` in `apps\mobile` (the first build for a phone takes 10 to 15
minutes). The phone uses the same Metro window: press `r` there to reload.

Push notifications need Firebase, which builds made on this computer leave out (the app just skips
push). To include it, set the path to your google-services.json before building:
`$env:GOOGLE_SERVICES_JSON = "C:\path\to\google-services.json"`, then `npx expo run:android`.

**Ride simulations.** `start` also opens a "RATION test - ride simulator" window. In the Business
Console (as admin), **Admin > Create or simulate > Simulate** plays a whole order (store, shop,
rider on real roads) with realistic times; see docs/RUNBOOK.md, section 11. Simulated orders are
real orders; remove them together from **Admin > Simulations**.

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

## Running it as the soft-launch server

To make this computer the always-on server for the soft launch (back by itself after restarts, nightly
backups outside the PC, alerts on your phone), follow [SERVER.md](SERVER.md).

## Every day

| Do | Command |
|---|---|
| Start testing | `npm run test-env -- start` |
| Is everything up? | `npm run test-env -- status` |
| Save the test data | `npm run test-env -- backup` (database and photos; also done automatically before a reset) |
| Put a backup back | `npm run test-env -- restore <name>` (lists them without a name; saves the current data first) |
| Stop for the day | `npm run test-env -- stop` (all data is kept) |
| Start over with empty data | `npm run test-env -- reset` (asks you to type RESET) |
| Add or change testers | edit `testers.csv`, then `npm run test-env -- start` |
| Apps on this computer | `npm run test-env -- app-env`, then `npx expo run:android` in `apps\mobile` or `apps\rider` |

On Windows each part runs in its own window titled "RATION test - ..."; leave them open (Alt+Tab
finds them). Everything they print is also saved in `infra/test-env/.logs/` (`web.log`,
`console.log`, `functions.log`).

## Keep it safe

- `test-env.env`, `testers.csv` and `.workdir/` hold keys and phone numbers. They are git-ignored;
  never send them to anyone or paste them in chat.
- The environment generates its own secret keys on first start (`.workdir/secrets.json`). Do not
  delete that file, or every login and app build stops working until you rebuild the apps.
- Only the three addresses above are public (Funnel opens only them, and `stop` closes them). The
  database admin tool (Studio) is off.
  Use the computer on a trusted network (home or office Wi-Fi, not public Wi-Fi), and stop the
  environment when nobody is testing.
- Use test data only: no real customer payments. When you add Razorpay keys here, use test-mode
  keys (`rzp_test_...`), never live keys.
