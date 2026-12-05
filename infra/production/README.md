# RATION production

The real business, running on this computer from this folder (`D:\r`, the main project). Real
customers order from the app and the website, shops and staff work in Console 1, riders deliver
with the delivery app. Production has its own database, its own keys, its own internet address
and its own backups; nothing is shared with any other system on this computer.

| What | Address | Who |
|---|---|---|
| Website | `https://ration-prod.<tailnet>.ts.net` | Customers and business buyers |
| Console 1 | the same address with `:8443` | Admins, store and godown staff, support, shops (Partner area) |
| API | the same address with `:10000` | Used by the apps; nobody opens it directly |

The start command prints the exact addresses. On this computer they are also at
http://localhost:3300 (website) and http://localhost:3400 (Console 1).

Until market launch the computer runs **one system at a time** (production, or another system
attached to this folder), because it has 16 GB of memory. Changing over is one command (see "Switching"), and it saves the
data first.

## What you need (once)

- Docker Desktop (running), Node.js 22, Git, and this folder on the **production** branch:
  `git status` says `On branch production`. Production only ever runs what is on that branch.
- `npm install` once in this folder.
- Tailscale on this computer, logged in. Production gets a Tailscale machine of its own,
  `ration-prod`, which runs inside Docker (step 1).

## Step 1. Production's internet address (once, about 5 minutes)

1. Open **login.tailscale.com** and sign in with the same account as this computer's Tailscale.
2. **Settings** > **Keys** > **Generate auth key**. Leave **Reusable** off, click **Generate** and
   copy the key (it starts with `tskey-auth-`). It is shown only once.
3. Copy `infra\production\production.example.env` to `infra\production\production.env` (the first
   start also does this), open `production.env` in Notepad, paste the key after `TS_AUTHKEY=` and
   save.
4. Start production (step 2). It logs the new machine `ration-prod` in with the key and opens the
   three addresses with Funnel. The key is used only this once; the login is then kept by Docker.
5. In login.tailscale.com > **Machines**, click the three dots next to `ration-prod` >
   **Disable key expiry**, so the address never stops working on its own.

If the start says the key was not accepted (used up, expired or mistyped), make a new one the same
way, replace it in `production.env` and start again. Until production has its address the first
time, everything works on this computer only. Once it has had its address, production keeps it:
if Tailscale is slow to connect later (no internet yet after a power cut), the website and apps
stay built for that address and work again by themselves when Tailscale connects.

### Or: the company domain through Cloudflare (rationmart.in)

Instead of the Tailscale address, production can answer on the company domain. The domain's DNS
must already be on Cloudflare (Active). Everything happens on this computer:

1. Install cloudflared once: `winget install --id Cloudflare.cloudflared`, then open a new window.
2. Run:
   ```
   npm run prod -- cloudflare-setup
   ```
   The first time a browser opens: log in to Cloudflare with the company Gmail and click
   **rationmart.in**. The command then makes the tunnel `rationmart-prod`, points `rationmart.in`,
   `www` and `api` at it, writes its config file and fills `production.env` (TUNNEL,
   CLOUDFLARE_TUNNEL_CONFIG, the three addresses and PROD_CONSOLE_ACCESS). Console 1 is **not** put
   on the internet: it stays on your private Tailscale network (below). Tailscale must be running
   and logged in on this computer when you run the command. The tunnel's key file stays in your
   `.cloudflared` folder (C:\Users\<you>\.cloudflared): never share or commit it. Running the
   command again is safe.
3. Start production (step 2). Until it runs, the addresses show a Cloudflare error page (1033).

If the command says Cloudflare wants its Zero Trust sign-up first: dash.cloudflare.com > **Zero
Trust**, a team name (e.g. `rationmart`), the **Free** plan (it may ask for a card; the Free plan
costs nothing), then run it again. If it says an address already has a DNS record: delete that
record in **DNS** > **Records**, or run it again with `--replace-dns`.

The other way, from the Zero Trust pages: a tunnel there, its token typed into `production.env` as
`CLOUDFLARE_TUNNEL_TOKEN` with `TUNNEL=cloudflare` and the three `PROD_*_URL` addresses, and four
public hostnames to `127.0.0.1:3300` (domain and www), `127.0.0.1:3400` (console) and
`127.0.0.1:56321` (api).

Console 2 is never put on the internet. Build the production apps only after this is set: they
remember the API address.

### Console 1 on your private Tailscale network

Console 1 (prices, stock, orders, settings) answers only to devices on your own Tailscale network,
at `https://<this PC's Tailscale name>:9443` (cloudflare-setup prints it; for example
`https://ration-pc.tail1234.ts.net:9443`). Nobody on the internet can even see its login page. The
start puts it there (Tailscale Serve, port 9443), the stop takes it away; the test system's own
Funnel ports (443, 8443, 10000) are not touched.

- **Your phone or another laptop:** install Tailscale, log in with the same account as this PC,
  open the address above.
- **A staff member:** in login.tailscale.com > **Users** > **Invite**, add their email; they install
  Tailscale on their device, accept, and open the address. Remove them there when they leave.
- If an earlier cloudflare-setup made `console.rationmart.in`, delete that record in
  dash.cloudflare.com > rationmart.in > **DNS** > **Records** (the tunnel no longer answers on it).
- Later, to open Console 1 on the internet with a second lock instead (Cloudflare Access): see the
  TODO, "Think about it later". It needs `cloudflare-setup --public-console` and the Access rule.

### Console 2 on your private Tailscale network (optional: for you and your CA)

Console 2 (the owner's Console, with the Books) is never on the internet. By default it answers on
this computer only (`http://127.0.0.1:3500`). To reach it from your own laptop or phone, or to let
your CA (chartered accountant) read and download the Books:

1. In `production.env` set `PROD_CONSOLE2_ACCESS=tailscale`, then `npm run prod -- start`. The start
   puts Console 2 on this PC's Tailscale name with Tailscale Serve (not Funnel), port 9444:
   `https://<this PC's Tailscale name>:9444` (the start's summary prints it); the stop takes it away.
   This computer's own Tailscale must be installed and logged in.
2. **Your CA:** in login.tailscale.com > **Users** > **Invite**, add the CA's email; they install
   Tailscale on their laptop and accept. (To limit them to Console 2 only, add an access rule in
   login.tailscale.com > **Access controls** allowing their account only `<this PC>:9444`.)
3. In Console 2 > People (owner only), add the CA's phone number with the role **Accountant (CA)**.
   At their first login they set up an authenticator app (two-step login, like admins); after that
   they see only the Books (read and download, nothing else).
4. Until then, download the month's **CA pack** in Console 2 > Books and send it to your CA.

Remove the CA's device in login.tailscale.com and their role in People when they stop working for you.

### Cloudflare settings (once, in dash.cloudflare.com > rationmart.in; free, no card)

1. **www to the plain address:** **Rules** > **Redirect Rules** > **Create rule** > template
   **Redirect from WWW to root** > **Deploy**.
2. **Always the padlock:** **SSL/TLS** > **Edge Certificates**: **Always Use HTTPS** on, **Minimum
   TLS Version** 1.2.
3. **Login codes not hammered:** **Security** > **WAF** > **Rate limiting rules** > **Create rule**:
   name `Login codes`; click **Edit expression** and paste
   `(http.host eq "api.rationmart.in" and http.request.uri.path in {"/auth/v1/otp" "/auth/v1/verify"})`;
   counted per **IP**; **5** requests per **10 seconds**; action **Block** for 10 seconds; **Deploy**.
   It covers asking for a code and trying one (so nobody can guess a fixed login code quickly). The
   free plan has one such rule; the SMS hook also limits each number.
4. **Photos kept at Cloudflare:** **Caching** > **Cache Rules** > **Create rule**: name `Photos`;
   when **Hostname** equals `api.rationmart.in` and **URI Path** starts with
   `/storage/v1/object/public/`; **Eligible for cache**; **Edge TTL**: ignore the origin, 1 month;
   **Browser TTL**: 1 day; **Deploy**. Website files (`/_next/static/`) are kept by Cloudflare
   without a rule.
5. Leave **Bot Fight Mode** off: it can block the Android apps and Cashfree's payment confirmations,
   which do not look like browsers. The rate limit and the login checks cover the login codes.
6. Console 1 is not on Cloudflare (it is on your Tailscale network, above), so there is nothing to
   set for it here.
7. **Catalogue pages kept at Cloudflare (speed build; price and stock always live):** **Caching** >
   **Cache Rules** > **Create rule**: name `Catalogue pages`; click **Edit expression** and paste
   `(http.host eq "rationmart.in" and (starts_with(http.request.uri.path, "/product/") or starts_with(http.request.uri.path, "/category/")) and not http.request.uri.query contains "_rsc")`;
   **Eligible for cache**; **Edge TTL**: **Use cache-control header if present**; **Browser TTL**:
   **Respect origin**; **Deploy**. The website itself says how long: 5 minutes, then the saved copy is
   shown for up to a minute more while the new one is fetched. Only the description is in these pages
   (photo, description, layout, category); the price, MRP, offers, stock, the most a customer may buy,
   pack size and weight, the veg mark and the delivery time are fetched live on every view, and the
   cart, checkout and the order always use the server's own record.
8. **Changed pages forgotten at once (optional):** without this, a changed description or photo shows
   within about 6 minutes (the saved copy expires). With it, within a minute or two: **My Profile** (top
   right) > **API Tokens** > **Create Token** > **Create Custom Token**: name `RationMart purge`;
   permissions **Zone** > **Cache Purge** > **Purge**, and **Zone** > **Zone** > **Read**; **Zone
   Resources**: Include > Specific zone > `rationmart.in`; **Continue to summary** > **Create Token**.
   Copy the token once into `production.env` as `CLOUDFLARE_API_TOKEN=` (type it yourself, never in
   a chat), then `npm run prod -- start`. If a purge still has not gone through after 5 minutes, the
   Console shows an alert (Reports > Speed has the details).
9. **Compression:** **Speed** > **Optimization** > **Content Optimization**: **Brotli** on (in newer
   dashboards: **Rules** > **Compression Rules** > **Create rule**, **All incoming requests**,
   compression **Default**; if Brotli has no switch it is already on). Check: a page of
   rationmart.in in the browser's developer tools (Network) shows `content-encoding: br` (or `zstd`).
10. **The newest web protocol:** **Speed** > **Optimization** > **Protocol Optimization**: **HTTP/3
   (with QUIC)** on (in newer dashboards: **Network** > **HTTP/3 (with QUIC)**). About 2 minutes for
   both switches, no keys; phones on 4G load pages faster with both.

## Step 2. Start

```
npm run prod -- start
```

The first run downloads the database images and builds the website and Console 1 (10 to 20
minutes). Later starts take a minute or two. It ends with the addresses and a summary. Check
everything, including what customers reach over the internet: `npm run prod -- status`. It also
opens a category page and a product photo through the website as a visitor would, with a red ✗ and the
reason when either fails ("-" while there is nothing to open yet, before the first push).

Every start checks that production uses only its own keys (made once, in `.workdir\secrets.json`)
and none of the keys every copy of the database tools shares. If that check ever fails, production
is stopped again before anything is reachable: ask the developer.

Production starts **empty** (no catalogue, stores or accounts): it is filled by the first push
(push #0), which comes with a later update.

**Logging in.** Real SMS needs `MSG91_AUTH_KEY` in `production.env`, and in Console > Settings > SMS
messages the sender ID and each message's DLT template ID (see `docs/TODO.md`, MSG91 and DLT). Until then, give fixed login codes to named people only, for example
yourself: `FIXED_LOGIN_CODES=919876543210:483920` (number:code pairs, comma-separated) in
`production.env`, then start again. Each code works only for its own number; choose codes nobody can
guess and remove them once SMS works.

On Windows each part runs in its own window titled "RATION production - ..." (website, business
console, edge functions); leave them open. Everything they print is also saved in
`infra\production\.logs\`.

## Step 3. Record the company owner

Once your account is in production (it comes with push #0, or log in once when real SMS works):

```
npm run prod -- owner 9876543210
```

It runs as the database owner on this computer, so nothing in Console 1 can change who the owner
is, and only the owner changes people's global roles (shops keep managing their own teams). Every
system attached to this folder has the same command (its own run script with `owner <phone>`).

## Switching systems

```
npm run switch                   production and the systems attached to this folder, and which is on
npm run switch -- <name>         save the running system's data, stop it, start the system <name>
npm run switch -- production     save the running system's data, stop it, start production
node scripts\systems.mjs active  which system is on now
```

The switch backs up the system it stops (into its own backups folder), keeps all its data, and
remembers which system is active. The scheduled tasks then start, check and back up only that one.
If the backup cannot be made, nothing is switched.

**From market launch production stays on:** run `npm run switch -- production --keep` once. From
then on switching to another system starts it beside production instead of stopping production
(`--no-keep` goes back to one system at a time).

Starting production by hand (`npm run prod -- start`) while another system is the active one is
refused, so two systems never run by mistake: use the switch. While a switch, a start, an update or
a restore is still working, the 10-minute check leaves the system alone, and a second command on
the same system says what is still running.

Other systems plug into this folder as parts, each from its own private repository with its own
guide in its folder; `npm run switch` lists them. A part can also be a **Console extension**: then
every system starts and stops it with itself. Production builds it as a Console of its own that
opens on this computer only (the start prints its address, `status` checks it and its service, and
the tunnel never serves it); backups leave out the functions its service puts in the database while
it runs. A part's own attach and detach (in its guide) add it to this folder or take every trace of it
out again; they run `npm run prod -- refresh-extension` themselves, which builds and starts (or
removes) only the Console that changes, while production keeps running.

## Preview: the test shop on rationmart.in before launch

Until launch, rationmart.in can show the **test system's** website (with its "Get the app" popup),
while you set production up privately (stock, prices, settings). One command each way:

```
npm run prod -- preview on        rationmart.in and www show the test shop; production goes private
npm run prod -- preview off       rationmart.in, www and api are production's again (before launch)
npm run prod -- preview status    which mode is on, and what each address shows
```

What **on** does:

- `rationmart.in` and `www` show the test system's website. While the test system is stopped (or
  production is the active system on this 16 GB PC), visitors see a small **"Opening soon"** page with
  the RationMart logo instead of an error, and the app download button when the test system's
  Console > Settings > **App download on the website** is on (the page remembers the link while the
  test system is stopped).
- `console.rationmart.in` and `api.rationmart.in` answer "This address is not available right now".
- Search engines are told not to list any of it (every answer carries `X-Robots-Tag: noindex, nofollow`).
- Production, whenever it runs, is **private**: its website, Console 1 and API answer only to devices
  on your Tailscale network (Tailscale Serve, never Funnel), at
  `https://<this PC's Tailscale name>:9445` (website), `:9443` (Console 1, as always) and `:9446` (API).
  `npm run prod -- status` and `preview status` print them. If production runs when you switch, it
  starts again by itself, privately (a few minutes: it is built for these addresses).
- The test system itself is unchanged: its own Tailscale Funnel addresses stay as they are for testers
  and the test apps.

How it works: the switch rewrites production's Cloudflare tunnel config file (the one
`cloudflare-setup` made; cloudflared checks the new file before it is used, and production's own file
is kept beside it as `.workdir\cloudflared.production.yml`), and runs a small gate on this computer
(`127.0.0.1:3900`) and the tunnel itself, whichever system is active. The mode is remembered in
`infra\production\.workdir\preview.json`, so a restart, the RATION start task and the 10-minute check
keep it (the check starts the gate or the tunnel again when one is down). Their logs are
`infra\production\.logs\preview-gate.log` and `preview-tunnel.log`; on Windows their windows are titled
"RATION production - preview gate" and "... - preview tunnel".

The switch refuses, and changes nothing, when something is missing: cloudflared not installed, the
tunnel not made by `cloudflare-setup` yet (run it first, above), or the test system not attached here
(or its tools too old to say which port its website uses: `node test-system/run.mjs update`). While
the preview is on, `cloudflare-setup` and the test system's `go-live` are refused too.

Your steps (TODO A5, "the app preview on rationmart.in"):

1. Production's tunnel is set up (`npm run prod -- cloudflare-setup`, above) and the test system runs.
2. Test Console > Settings > **App download on the website**: on, with the test app's `/download` address.
3. `npm run prod -- preview on`, then `npm run prod -- preview status`: everything ticked.
4. Open rationmart.in on an Android phone (download), an iPhone ("coming soon") and a computer (QR code).

**Before launch (prime to-do, must not be forgotten):** `npm run prod -- preview off`. rationmart.in,
www and api go back to production (it starts again by itself when it runs; otherwise
`npm run switch -- production`); Console 1 stays private on Tailscale. Then production's Console >
Settings > App download on the website: the production app's link, and check rationmart.in from a
phone. If a phone still shows a page of the test shop, Cloudflare kept a copy: dash.cloudflare.com >
rationmart.in > **Caching** > **Configuration** > **Purge Everything**.

## Updates

```
npm run prod -- update
```

takes the newest release (the `production` branch on GitHub). It saves production's data first,
updates the code, installs packages, rebuilds the website and Console 1 and restarts (a few minutes
of downtime). It refuses if this folder is not on the `production` branch or if code files were
changed by hand. If nothing new was released it says so and changes nothing.

A release is the developer moving the `production` branch to a version that has already been
tried out. Update at a quiet time, for example at night.

## Backups

- **Automatic:** every night at 03:30 (scheduled task, see "Running it as the server").
- **By hand:** `npm run prod -- backup`.

Each backup is a `ration-prod-<date and time>.dump` file (the database) and a `-files` folder
(uploaded photos and bills) in `infra\production\backups\`. The computer keeps the newest 14.
Set `BACKUP_COPY_DIR` in `production.env` (for example `G:\My Drive\RATION backups`, Google Drive
for desktop with the company account) and every backup is also copied to its **production**
subfolder, which keeps the newest 30. Backups hold customers' phone numbers and orders: never
share that folder, and set `BACKUP_COPY_PASSWORD` too (at least 8 characters, kept in your password
manager): the copies are then encrypted as the PC's copies are (`key.json`, `backups\`, `photos\`
in that folder; plain copies left from before go once they are 30 days old). To open one for a
restore: `$env:RATION_BACKUP_PASSWORD = "<the password>"; node scripts/backup-pull.mjs open <name> --folder "G:\My Drive\RATION backups\production"`.

A backup made just before an update's new migrations (`ration-prod-before-<number>-...`) is kept 30
days on the computer (the newest always) and for good in the cloud copies. Photos that did not
change since the previous backup are stored once (hard links). Console 2's records go with each
backup (its `-book` folder) to the PC and the cloud copies.

On the cloud server (below) the same backup runs every night at 03:30 India time; the server keeps
the newest 14 and **your PC copies each one** ("Backups on your PC"). More copies, switched on later
with one line each in `production.env` (empty: off):

| Where | Line in production.env |
|---|---|
| An external disk on the server | `BACKUP_COPY_DIR=/mnt/backup-disk` |
| Google Drive | `BACKUP_GOOGLE_DRIVE=gdrive-crypt:RATION backups` |
| Other cloud storage, in India (an S3-compatible one in Mumbai) | `BACKUP_CLOUD_INDIA=india-crypt:ration-backups` |

The two cloud lines use rclone (the server's setup installs it). Make the remote once on the server
as the `ration` user with `rclone config`: first the provider (Google Drive, or S3 with the
provider's Mumbai endpoint), then a **crypt** remote on top of it with a password of its own, so the
provider only ever stores encrypted files. Each keeps 30 days.

## Restore

```
npm run prod -- restore            lists the backups (newest first)
npm run prod -- restore <name>     puts one back
```

It asks you to type RESTORE, stops the website, Console 1 and edge functions, saves the current
data, puts the backup back (database and photos) and restarts. Everyone has to log in again
afterwards. The database is replaced in one go: if anything fails, nothing changes and production
starts again with the data as it was.

Practise a restore once, right after the first backup, so you know it works.

**Keep a private copy of `infra\production\.workdir\secrets.json`** (for example on a USB stick in
a safe place). Production's keys come from it: with a backup but without that file, logins and
the installed apps stop working. To move production to another computer: copy `production.env`,
`.workdir\secrets.json` and a backup, start there, then restore.

## Running it as the server

Once, in PowerShell **as Administrator**, in this folder:

```
powershell -ExecutionPolicy Bypass -File infra\production\server-setup.ps1
```

It keeps the computer awake while plugged in, lets Windows Update restart only at night, blocks
other devices from the database, API and Console ports (`firewall.ps1`; the tunnel and this
computer's browser are not affected; on its own: `... -File infra\production\firewall.ps1`, undo
with `-Remove`), and creates three scheduled tasks: **RATION start** (2 minutes after Windows signs in), **RATION
watch** (every 10 minutes: restarts what is down, unless it was stopped on purpose with `stop`)
and **RATION backup** (every night at 03:30). They act on the active system (production, or the
system chosen with `npm run switch -- <name>`), and on production as well once it stays on. While
the preview is on (above), RATION start also starts its gate and tunnel, and RATION watch starts
them again when one is down. They replace the older tasks of the same names. Undo them with `... server-setup.ps1 -Remove`.

Also, once:

1. Docker Desktop > **Settings** > **General** > tick **Start Docker Desktop when you sign in**.
2. Windows signs in by itself after a restart: Microsoft's **Autologon**
   (learn.microsoft.com/sysinternals/downloads/autologon). RATION locks the screen right after it
   starts.
3. `BACKUP_COPY_DIR` in `production.env` (see "Backups").
4. Alerts on your phone when it is down: a free **uptimerobot.com** account with two HTTP(s)
   monitors every 5 minutes: the website address + `/terms` and the API address + `/auth/v1/health`.
   Console 1 is on your private Tailscale network, which UptimeRobot cannot reach (it would always
   show it as down); the RATION watch task checks and restarts it instead.

5. Memory: Docker's Linux machine should not hold on to memory Windows needs. In Notepad, create
   `C:\Users\<you>\.wslconfig` with:
   ```
   [wsl2]
   memory=8GB

   [experimental]
   autoMemoryReclaim=gradual
   ```
   then in PowerShell `wsl --shutdown` and start Docker Desktop again. (The load test used about
   3 GB inside Docker at 800 people at once; the rest of the 16 GB is for Windows, the website and
   Console 1.)
6. Check from your phone on the same Wi-Fi that `http://<this computer's IP>:3300` and `:56321` do
   **not** open (`ipconfig` shows the IP). Through rationmart.in they do.

The database gets memory settings for this computer at every start (work memory, index builds, file
cache, SSD reads; `DB_SETTINGS` in scripts/system/stack.mjs), and the Supabase tools are pinned to
one exact version (package.json), so an install never brings other database components by surprise.

What the tasks did is in `infra\production\.logs\server.log` (and each system's `watch.log`).
An attached system's own output goes to its own log in its folder; `server.log` only notes
"<name> <task>: exit <code>".

## Moving production to the cloud server

Production moves from this laptop to an always-on cloud server (decided 26 Nov 2026; Hostinger
**KVM 8** (32 GB) in **Mumbai**, with **Ubuntu 24.04**; not KVM 4: memory was the limit when the 16 GB PC
served 800 people at once). The server runs exactly what the laptop
runs; what changes is the setup around it (systemd instead of scheduled tasks). Turn the preview off
first (`npm run prod -- preview off`): the preview shows the test system, which stays on the laptop.
Every step is one command; nothing secret is ever pasted in a chat.

**1. Buy the server.** hostinger.in > VPS > KVM 8 > data centre **India (Mumbai)** >
operating system **Ubuntu 24.04** (plain, no panel). Choose a root password and keep it with your
secrets. Hostinger shows the server's IP address.

**2. Copy the setup script to it** (on the laptop, in this folder; type the root password when asked):

```
scp infra\production\linux\server-setup.sh root@<server's IP>:
```

**3. Run it** (the repository's address is on github.com > the repository > **Code** > **SSH**):

```
ssh -t root@<server's IP> "bash server-setup.sh --repo git@github.com:<account>/<repository>.git"
```

`-t` gives the script a window to wait in: without it the script cannot wait for the deploy key below,
and it prints the key and stops instead ("run this command again").

It installs everything (Docker, Node.js 22, Cloudflare's tunnel, Tailscale, the firewall, security
updates, swap), then stops twice for you:

- **GitHub:** it prints a deploy key. On github.com > the repository > **Settings** > **Deploy keys** >
  **Add deploy key**: title `ration-server`, paste the line, leave **Allow write access** off, **Add
  key**, then press Enter on the server. (`npm run prod -- update` uses it for every release.)
- **Tailscale:** it prints a link. Open it on your phone and log in with the same account as this
  laptop. The server is then `ration-server` on your Tailscale network.

From then on SSH works only over Tailscale: `ssh root@ration-server` (from this laptop, with
Tailscale on). If the setup says SSH is still open from the internet, run step 3 again over Tailscale
(`ssh -t root@ration-server "bash server-setup.sh --repo ..."`); it closes it.

**4. Bring production's keys and data** (on the laptop; production keeps running here meanwhile):

```
npm run prod -- backup
ssh root@ration-server "mkdir -p /home/ration/ration/infra/production/.workdir /home/ration/ration/infra/production/backups"
scp infra\production\production.env root@ration-server:/home/ration/ration/infra/production/
scp infra\production\.workdir\secrets.json root@ration-server:/home/ration/ration/infra/production/.workdir/
scp -r infra\production\backups\<the newest backup>.dump infra\production\backups\<the newest backup>-files root@ration-server:/home/ration/ration/infra/production/backups/
ssh root@ration-server "chown -R ration:ration /home/ration/ration/infra/production"
```

**5. The company domain on the server** (Cloudflare's login: it prints a link to open on your phone):

```
ssh root@ration-server
su - ration
cd ration
npm run prod -- cloudflare-setup --name rationmart-server --replace-dns
```

`--name` makes the server its own tunnel; `--replace-dns` moves rationmart.in, www and api to it.
From that moment visitors reach the server (an error page until step 6 finishes, a few minutes).

**6. Start production on the server and put the data back** (as `ration`, in `~/ration`):

```
npm run prod -- start
npm run prod -- restore <the newest backup>
npm run prod -- status
```

Then on the laptop `npm run prod -- stop` (the laptop is no longer production; its data stays as
it was). The server starts production by itself after every restart.

**7. The AI on your laptop** (laptop, PowerShell **as Administrator**): see "AI through your laptop".

**8. The backups on your PC** (laptop, ordinary PowerShell): see "Backups on your PC".

**9. Check everything:** `npm run prod -- review-check` on the server.

Console 2 (your Console, the `ration-owner` part) is attached on the server the same way as on the
laptop (its own guide); it stays on the server and your Tailscale network only.

### What the server does by itself

| Unit | When | What |
|---|---|---|
| `ration-start` | at every boot | starts production (and the active system) |
| `ration-watch` | every 10 minutes | restarts what is down, unless stopped on purpose |
| `ration-backup` | every night at 03:30 India time | the database and photos; the newest 14 kept |
| `ration-ai-check` | every 3 minutes | hides the customers' AI buttons while your laptop's AI does not answer |
| security updates | every day | installed by themselves; a restart at 04:30 when one needs it |

Logs: `infra/production/.logs/server.log` (and `ai-check.log`), or `journalctl -u ration-watch`.
`systemctl list-timers 'ration-*'` shows when each runs next. The firewall lets in only web traffic
(80, 443) and Tailscale; the database, the API and the Consoles answer on the server itself, reached
through the Cloudflare tunnel (website, API) and Tailscale (Console 1, Console 2). Docker's ports are
closed to the internet twice (Docker listens on the server only, and `ration-docker-guard`).

### Backups on your PC

Whenever your PC is on, an hourly task copies the server's newest backups over Tailscale into a
folder you choose (default `D:\ration-backups`), **encrypted with your password**, keeping 30 days.
Photos are copied only when new or changed (each photo is kept once for all the backups). The
Business Console warns every admin when your PC has not copied a backup for 3 days (Console >
Settings > **Cloud server** sets the days).

1. On the PC, in ordinary PowerShell, in this folder:
   ```
   powershell -ExecutionPolicy Bypass -File infra\production\pc-backup.ps1 setup
   ```
   It asks for the folder, the server's Tailscale name (`ration-server`) and a **password** for the
   backups, typed twice there (never in a chat). Windows keeps it for the hourly task in its own
   protected store. **Write the password down and keep it with your copy of secrets.json**: without it
   the copies cannot be opened.
2. It prints one command for the server (it lets this PC's key fetch backups and nothing else). Run it
   as printed: `ssh root@ration-server "bash /home/ration/ration/infra/production/linux/server-setup.sh --pc-key '...'"`.
3. Copy once now: `powershell -ExecutionPolicy Bypass -File infra\production\pc-backup.ps1 run`.

`pc-backup.ps1 status` lists the copies. To restore from one (for example a new server):
`pc-backup.ps1 open <name>` asks the password and writes `<name>.dump` and `<name>-files` into
`D:\ration-backups\opened`; copy both into the server's `infra/production/backups/`, then
`npm run prod -- restore <name>`, and delete the opened copy. `pc-backup.ps1 remove` takes the task
away (the copies stay).

### AI through your laptop

The AI runs on your laptop's Ollama; the server reaches it over Tailscale.

1. On the laptop, PowerShell **as Administrator**:
   ```
   powershell -ExecutionPolicy Bypass -File infra\production\laptop-ai.ps1
   ```
   Ollama then listens for your Tailscale network only (the Wi-Fi and the internet are blocked). Quit
   Ollama and open it again. It prints a line like `OLLAMA_URL=http://100.101.102.103:11434`.
2. Put that line in the server's `infra/production/production.env`, then `npm run prod -- start` and
   `npm run prod -- ai-check` (it says whether the laptop's AI answers).

A fixed rule (not AI) checks every 3 minutes. While the laptop is off or asleep it hides the
customers' AI buttons (voice ordering, shopping list to cart, AI search, find a product from a photo)
after two checks in a row without an answer, and shows them again at the first answer. Console >
Settings > **Cloud server** shows whether the laptop answers, switches the rule and chooses which
buttons it hides. A feature that also has a paid provider on the server (a Gemini key later) keeps
working.

### What is not tried yet

The setup was rehearsed here only as far as this computer allows: the scripts' syntax, a full dry
run (`bash server-setup.sh --dry-run` prints every command and writes the files into a scratch
folder), the systemd units checked by `systemd-analyze`, and the backup copy, the laptop rule and the
review check with their tests. Not yet run on a real fresh Ubuntu server: the package installs, the
firewall and Docker's port guard, Tailscale and Cloudflare's logins, production started from zero
there, the PC's copy through a real SSH login, and Ollama reached from a container over Tailscale
(use the laptop's Tailscale IP, not its name). Do the first move at a quiet time and keep the laptop's
production until `review-check` is all ticked on the server.

## Ready for review

```
npm run prod -- review-check
```

Before each application (DLT, Cashfree, Google Play) and after big updates. One line per check, ✓ or
✗ with what to fix; it changes nothing. It opens rationmart.in from outside (valid HTTPS, the real
shop, not the preview), the Terms, Privacy, Refunds, Shipping, About and Contact pages (no "draft" or
"to be added"; Z Rainbow Pride Private Limited with address, CIN, GSTIN and FSSAI; support phone,
e-mail and the grievance officer), checks RationMart in the site title, the apps' names and the SMS
texts, the Hyderabad store (or, before the stores open, the catalogue, the waitlist and the demo
store), no product without a photo, no banned goods, the Wallet switch Off, the production app build
and no test numbers, a reviewer login, account deletion (web page and apps), and last night's backup
made and copied to your PC. A line for a part that comes with a later update says "not available
yet" (–) and does not count as a fail.

### Reviewer logins (Play Console "App access", Cashfree)

Console 1 > **Settings** > **Reviewer logins and the demo store**: add one number for the customer
app and website and one for the delivery app, each with a 6-digit code that is not easy to guess, and
tick **Reviewer logins on**. Give the number and the code to Google (Play Console > App content > App
access: "Enter the phone number, tap Continue, then enter the code") and to Cashfree. They log in
without an SMS on production only, only while switched on; five wrong codes lock a number for 15
minutes and every try is listed on the card. Use numbers nobody works with: a staff, partner, admin or
owner number is refused (a fixed code must never open those accounts). The delivery reviewer's
account is made when it is added (the delivery app only sends codes to numbers it knows); a login
added before 29 Nov 2026 gets it the next time its row is saved (Save, or Switch off then Switch on).

## Android apps

The apps for customers and riders are built in Expo's cloud with production's address:

```
npm run prod -- app-keys
```

stores production's settings for the apps in Expo by itself, in the EAS **production**
environment of `apps\mobile` and `apps\rider` (Expo's `eas env:set`): the API address, the public app
key from `infra\production\.workdir\secrets.json`, the website and its host for app links, the maps
provider (and the Ola Maps key from `production.env` when Ola Maps is on). Nobody copies a key by hand:
it refuses a value with anything but plain printable characters, and shows each setting it stored, a key
only by its first 8 characters. Once per computer first: `npm install -g eas-cli`, then `eas login`.
Then build (profile `production-apk`: a signed APK for the download page;
`eas build --profile play` makes the Play Store build, an `.aab`) in `apps\mobile` and again in
`apps\rider`. Before uploading the Play Store build: `node scripts\system\apk.mjs 16kb <the .aab file>`
(Google's 16 KB page rule; docs/RUNBOOK.md, Apps). GitHub > Actions > **Android apps** starts the same builds on Expo without uploading
anything from this computer.

Screen and text fixes reach installed apps over the air, with no new download: GitHub > Actions >
**App update** > Run workflow, channel `production` (the code of the `production` branch, Expo's
production environment), and again with channel `play` for the Play Store's apps. Once downloaded,
the apps show "An update is ready" with Restart now. The one-time setup (the `EXPO_TOKEN` secret on
GitHub, `gh auth login` on this PC) is in docs/RUNBOOK.md, Apps. It is packed on GitHub's Linux computers because Expo's packing step crashes
on the Windows PC (Hermes's compiler, code 3221226505). Only apps built from the same `version` in
`app.json` get it; changes to native parts need a new build. The test apps: `node test-system/run.mjs
app-update` (the test system's guide). To run the apps in the Android emulator against production: `npm run prod -- app-env`,
then `npx expo run:android` in `apps\mobile` or `apps\rider`.

Put a built app on the website's download page with
`npm run prod -- publish-app customer <link or .apk file>` (and `delivery` for the delivery app).
It saves them as `ration.apk` and `ration-delivery.apk` in `infra\production\apps\` (the download
page offers those files once the production apps update is in), with the
app's version code beside each (`ration.apk.json`): installed apps with an older build then show "A
new version is available" with Update, which downloads the new APK and installs it over the old app
(the login stays). It refuses a file that is not an APK or is the other app, notes a version code
that is not higher than before, and runs the 16 KB page check.

### Please update

Console 1 > **Settings** > **Owner settings** (only the owner sees it) holds each app's lowest
version that may be used, its latest version, the update link (for example
`https://<website>/download`) and an optional message. The apps check it when they open: below the
lowest version they show "Please update" and cannot be used; below the latest version they show a
notice people can close. Raise the latest version when a new APK is on the download page; raise
the lowest version only when old copies must stop working.

## Before launch: ordering closed

Everyone browses everything; while ordering is closed nobody but you can order.

1. Close ordering: Console 1 > **Settings** > **Owner settings** > untick **Customers can order**.
   Every store then shows offline to everyone but you, and only you can order.
2. Set the app versions (above) so people get the newest app.
3. At launch, tick **Customers can order** again: stores show online and everyone can order.

The event code (guests signing up with one shared code, without a phone number) was removed on 28 Nov
2026 (migration 0132): everyone logs in with their phone number, and an old app that tries the event
code is refused ("Could not sign up. Try again in a moment."). To show the shop to people before
launch, use the preview of rationmart.in on the test system.

## When something breaks

The go-live checklist and the playbooks (site down, payments failing, SMS failing, PC dead) are in
[docs/production/go-live.md](../../docs/production/go-live.md).

## Every day

| Do | Command |
|---|---|
| Is everything up? | `npm run prod -- status` |
| Start (or restart) | `npm run prod -- start` |
| Stop (data is kept) | `npm run prod -- stop` |
| Save the data now | `npm run prod -- backup` |
| Put a backup back | `npm run prod -- restore <name>` |
| Newest release | `npm run prod -- update` |
| Change over to another system | `npm run switch -- <name>` |
| Which system is on | `node scripts\systems.mjs active` |
| What rationmart.in shows (test shop or production) | `npm run prod -- preview status` |
| Ready for a reviewer? | `npm run prod -- review-check` |
| Does the laptop's AI answer? (cloud server) | `npm run prod -- ai-check` |

If PowerShell ever ignores a word after `--`, run the script directly, for example
`node scripts\prod.mjs start --build`.

## Keep it safe

- `production.env` and `.workdir\` hold keys; backups hold customers' data. They are git-ignored:
  never send them to anyone or paste them in a chat.
- Do not delete `.workdir\secrets.json` (see "Restore").
- Only the three addresses above are public. The database admin tool (Studio) is off.
- Never put test keys or test data into production: everything here is real.
