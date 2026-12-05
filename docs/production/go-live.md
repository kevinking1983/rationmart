# Go-live checklist and incident playbooks

Plain steps for the day RationMart goes live, and what to do when something breaks afterwards. The
order to switch things on is in [docs/TODO.md, section Q (soft launch day)](../TODO.md#q-soft-launch-day-the-order-to-switch-things-on);
this page is the checklist around it and the playbooks for the four things most likely to go wrong:
the site is down, payments fail, login codes (SMS) do not arrive, and the PC dies.

Commands are run in PowerShell in `D:\r` on the server PC. Production's logs are in
`infra\production\.logs\` (`server.log` for the scheduled tasks, `web.log`, `console.log`,
`functions.log` for the website, Console 1 and the edge functions).

**Today and after the move (checked 5 Dec 2026).** Production runs on the Windows PC today, so these
playbooks are written for it. After the planned move to the Hostinger server (Ubuntu, see
`infra/production/README.md`), the same `npm run prod -- ...` commands are run over SSH (through
Tailscale) in the project folder on the server; the logs are in `infra/production/.logs/` there; systemd
timers do the work of the Windows tasks, so a restart of the server brings production back by itself; and
"the PC is dead" becomes "the server is down": the backups the PC pulled every hour are the ones to restore
from. The 10-minute check restarts only the part that is down (the whole system only when the database or
the API is down) and starts a stopped Cloudflare tunnel again.

## 1. Before the day (each must be true)

- [ ] **rationmart.in is production's again (the preview is off).** `npm run prod -- preview status`
      says `rationmart.in: production`. While it says `rationmart.in: preview (test shop)`, launch waits:
      run `npm run prod -- preview off` (TODO, prime to-do), then production's Console > Settings > App
      download on the website: the production app's link, and open rationmart.in from a phone: it shows
      production's shop and offers the real app; `curl.exe -sI https://rationmart.in/terms` shows no
      `x-robots-tag` line. The test system's `go-live` command refuses while the preview is on.
- [ ] **The release was tried first.** The commit on the `production` branch was run on the test system
      (tester guide, every P0 row passing, TODO A13) and CI was green for it on GitHub (Actions tab:
      "Apps and packages", "Expo apps", "Edge functions", "Migrations" and "End-to-end" all green).
- [ ] **Backups leave the PC.** `BACKUP_COPY_DIR` set in `infra\production\production.env`, and
      `npm run prod -- backup` puts a copy in Google Drive (TODO A5, A6).
- [ ] **A restore has worked once** (the restore drill, TODO A6), so you know the steps in section 6 work.
- [ ] **A private copy of `infra\production\.workdir\secrets.json` and `production.env`** on a USB stick
      kept somewhere safe (without them a backup cannot bring production back).
- [ ] **UptimeRobot** sends phone alerts for `https://rationmart.in/terms` and
      `https://api.rationmart.in/auth/v1/health` (TODO A5).
- [ ] **Payments:** Cashfree's live keys in `production.env`, its webhook set to
      `https://api.rationmart.in/functions/v1/cashfree-webhook`, and one real ₹1 order paid and refunded
      (TODO C). Razorpay's keys kept ready as the backup (section 4).
- [ ] **SMS:** MSG91 key and the approved DLT template in `production.env`; a login code arrives on two
      different networks (Jio, Airtel) within a minute (TODO B). `FIXED_LOGIN_CODES` emptied once SMS works.
- [ ] **Admins:** every admin has set up two-step login (authenticator app) in Console 1.
- [ ] **The site's protections answer:** in PowerShell, `curl.exe -sI https://rationmart.in/terms` shows
      `strict-transport-security`, `x-frame-options: DENY` and `content-security-policy` lines.
- [ ] **Contacts written down** (paper and phone): Cashfree support, MSG91 support, your internet
      provider, Cloudflare login, and who can open the PC if you are away.

## 2. On the day

Follow [section Q](../TODO.md#q-soft-launch-day-the-order-to-switch-things-on) in its order. Around it:

1. Morning: `npm run prod -- backup`, then `npm run prod -- status` (everything ticked; its first line
   must say `rationmart.in: production`, otherwise stop and run `npm run prod -- preview off` first).
2. Place one real order yourself on the website and one in the app (cash on delivery), take it through
   Console 1's order board, deliver it with the delivery app (Arrived, then Delivered with the code).
3. Watch for the first two hours: Console 1's dashboard and order board, Console > Stores (open, not
   busy), the UptimeRobot app. Keep the PC plugged in and on the wired cable.
4. Evening: `npm run prod -- backup` again, and check the copy is in Google Drive.

## 3. Playbook: the site is down

**You notice:** UptimeRobot alerts, or customers say the website or app does not open.

1. **Which part?** The UptimeRobot alert names it: `rationmart.in/terms` is the website,
   `api.rationmart.in/auth/v1/health` is the API (the apps and the website both need it).
2. **On the PC:** `npm run prod -- status`. It checks every service on the PC and through the internet
   address.
   - Something on the PC shows ✗: `npm run prod -- start` (it starts only what is down; data is kept).
     Wait two minutes and run `status` again.
   - Docker is not running (status says so, or `start` cannot reach it): open Docker Desktop, wait until
     it says running, then `npm run prod -- start`.
   - Everything on the PC is ✓ but the internet address is ✗: the internet or the tunnel. Open any website
     on the PC. No internet: switch to the backup connection (4G/5G dongle), then `npm run prod -- start`
     (it restarts the tunnel). Internet works: `npm run prod -- start` restarts the tunnel too.
3. **Still down after 10 minutes:** read the end of `infra\production\.logs\server.log` and the log of the
   part that is ✗ (`web.log`, `console.log`, `functions.log`). Restart the PC once; the RATION start task
   brings production back two minutes after Windows signs in.
4. **Tell people:** if it will take more than 15 minutes, post a short note where customers follow you
   (WhatsApp, Instagram): "Ordering is paused for a short while. Orders already placed will be
   delivered." Riders keep delivering orders already on their phones; Console 1 shows them once back.
5. **Afterwards:** `npm run prod -- status` all ✓, one test order, then note what happened and when in
   your log book.

## 4. Playbook: payments failing

**You notice:** customers say payment failed or money was taken but the order is not placed; orders sit
in "Awaiting payment"; Cashfree's dashboard shows failures.

1. **Is it everyone?** Try a ₹1 payment yourself. If yours works, it is one customer's bank or UPI app:
   ask them to try another UPI app or pay on delivery.
2. **Is it Cashfree?** Look at Cashfree's dashboard and status page. If Cashfree is down or failing:
   - **Switch to Razorpay** (when its live keys are in `production.env`): set `PAYMENT_PROVIDER=razorpay`,
     then `npm run prod -- start`. Checkout uses Razorpay within a minute; no app update is needed.
     Switch back by emptying `PAYMENT_PROVIDER` and running `start` again.
   - **Or pay on delivery only:** put `#` in front of `CASHFREE_APP_ID` and `CASHFREE_SECRET_KEY` (and
     `PAYMENT_PROVIDER` if set), then `npm run prod -- start`. Checkout then offers only pay on delivery.
3. **Paid but not placed:** never ask the customer to pay again. Cashfree's webhook and the payments
   worker confirm late payments by themselves (every 5 minutes); the order page then shows it paid.
   An unpaid order closes by itself. If a payment stays unconfirmed for an hour, check it in Cashfree's
   dashboard and, if money was taken, refund it there and tell the customer.
4. **Refunds stuck:** RUNBOOK section 3, step 5 lists refunds that failed six times and how to retry them.
5. **Webhooks:** if Cashfree's dashboard shows webhook failures, check the address is
   `https://api.rationmart.in/functions/v1/cashfree-webhook` and `functions.log` for `INVALID_SIGNATURE`
   (the secret key in `production.env` must be the live one).

## 5. Playbook: SMS (login codes) failing

**You notice:** people say the login code never arrives; new sign-ups stop.

People already logged in stay logged in and keep ordering, so this mostly hurts new customers and anyone who logged out.

1. **Try your own number** on the website. Error on screen "too many" or similar: the hourly limit for
   everyone was reached; raise `SMS_PER_HOUR` in `production.env` (default 300) and `npm run prod -- start`.
2. **MSG91's dashboard:** balance used up (top up), the DLT template rejected or the sender ID blocked
   (contact MSG91 support), or their status page shows an outage.
3. **`functions.log`:** lines from `send-sms` show what MSG91 answered (a wrong key after a change in
   `production.env`; fix it and `npm run prod -- start`).
4. **"Are you human?" check:** if codes stopped after Turnstile was switched on, older apps cannot pass
   it (RUNBOOK section 29). Empty `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` and run `start`.
5. **Staff who must log in now:** add their number and a code to `FIXED_LOGIN_CODES` (for example
   `919876543210:483920`) and run `start`; remove it again once SMS works.
6. **Tell people:** "Login codes are delayed; please try again in an hour."

## 6. Playbook: the PC is dead

**You notice:** both UptimeRobot monitors alert and the PC does not answer (no power, no picture, or it
will not start).

1. **Power and cable first:** power socket, UPS, charger, the wired network cable. If it starts, the RATION
   start task brings production back; check with `npm run prod -- status`.
2. **It will not start:** production moves to another computer from a backup. You need: the newest backup
   (Google Drive, `RATION backups\production`), `production.env` and `.workdir\secrets.json` (your USB stick).
   On the other computer (Windows, Docker Desktop, Node 22, Git, cloudflared, and Tailscale logged in
   with the owner's account, which Console 1 needs):
   1. `git clone` the repository into `D:\r` and `git checkout production`; `npm ci`.
   2. Copy `production.env` to `infra\production\` and `secrets.json` to `infra\production\.workdir\`.
   3. Copy the newest backup (`.dump` file and its `-files` folder) into `infra\production\backups\`.
   4. `npm run prod -- start`, then `npm run prod -- restore <backup name>` (type RESTORE).
   5. The Cloudflare tunnel: the old tunnel's key file was on the dead PC, so make a new tunnel with a
      name not used before and move the addresses to it:
      `npm run prod -- cloudflare-setup --name rationmart-prod-2 --replace-dns` (a browser opens for the
      Cloudflare login; if that name was used before, take `rationmart-prod-3` and so on). It points
      rationmart.in, www and api to this computer. Once all works, remove the old tunnel:
      `cloudflared tunnel delete rationmart-prod`.
   6. `npm run prod -- status`, one test order, then
      `powershell -ExecutionPolicy Bypass -File infra\production\server-setup.ps1` as Administrator.
3. **What is lost:** orders and changes since the last backup (backups run every night at 03:30, and
   whenever you run `backup`). Check the order board against what riders and stores have, and re-enter
   stock counts that changed.
4. **Tell people** as in section 3, and expect everyone to log in again after a restore.

## 7. Tests that guard each release (what CI checks)

- **Apps and packages:** typecheck, lint, the Node tests, and production builds of the website and
  Console 1.
- **Expo apps:** `expo-doctor` on the customer and delivery apps (package versions match the Expo SDK,
  config, duplicate native modules).
- **Migrations:** every migration and every SQL test on Postgres 17 with PostGIS, as production runs.
- **End-to-end** (the whole open-source stack): the website in a browser (order, pay, track, 2-day, B2B,
  photo list, help), Console 1 in a browser (log in with two-step login, the order board: new orders,
  moving an order on, assigning a rider, cancelling; the stock register: goods in and a count), and the
  two apps' key journeys (browse, cart and checkout; take an order, Arrived, Delivered with the code).
  Then a timing pass on a slowed phone (CPU 4 times slower, 4G): Home, search, a product page and the
  checkout, kept as the "speed-timings" artifact; it never fails the build (speed build, 0152).
  The apps' journeys run through the same shared calls their screens make, not their screens: the native
  apps need an Android emulator, and their web build cannot show the native maps and payment sheet.
- **Dependencies:** Dependabot proposes updates once a month as pull requests that CI tests; safe ones
  are grouped together, major ones separately for review (`.github/dependabot.yml`).
- **Catalogue photos:** the photo workflows propose their changes as pull requests that CI tests,
  never straight into `main`.
