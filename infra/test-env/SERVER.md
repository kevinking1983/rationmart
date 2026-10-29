# RATION on the spare PC (soft launch server)

For the soft launch, the spare PC runs the whole of RATION (database, apps' API, website, Business
Console, AI model) for friends and invited customers, reachable through the same public address as
the test environment. This page makes it dependable: it comes back by itself after a restart or a
power cut, never sleeps, backs up every night to a place outside the PC, and tells your phone when it
is down. Online payments (Razorpay) and SMS login (MSG91) are separate steps for later.

Already done on this PC: Docker Desktop, Node, Git, the project in `D:\r`, the public address
(Tailscale or Cloudflare, README step 1), the local AI model (RUNBOOK section 18).

## 1. The machine

- Keep it **plugged in**, ideally on a **UPS or inverter**, on a stable internet connection (cable
  if you can). A laptop can stay closed (step 4 sets "closing the lid does nothing"), but give it air.
- Use it only as the server: no browsing, games or development on it.
- 16 GB RAM works; **32 GB before regular customers**.

## 2. Docker Desktop

1. Docker Desktop > **Settings** > **General** > tick **Start Docker Desktop when you sign in** > **Apply**.
2. Leave room for Windows and the AI model: create the file `C:\Users\<you>\.wslconfig` in Notepad with

   ```
   [wsl2]
   memory=8GB
   swap=8GB
   ```

   then in PowerShell `wsl --shutdown` and start Docker Desktop again.

## 3. Sign in by itself after a restart

The scheduled tasks run in your Windows account, so Windows must sign in by itself after a restart or
power cut. Download **Autologon** from Microsoft (learn.microsoft.com/sysinternals/downloads/autologon),
run it, enter your Windows password once and click **Enable**. The password is stored encrypted by
Windows. RATION locks the screen right after it starts, so nobody at the PC can use the account.

## 4. Run the server setup (once)

PowerShell **as Administrator** (right-click > Run as administrator):

```
cd D:\r
git pull
powershell -ExecutionPolicy Bypass -File infra\test-env\server-setup.ps1
```

It sets:
- never sleep while plugged in (the screen may turn off), closing the lid does nothing;
- Windows Update restarts only between 23:00 and 07:00;
- scheduled tasks: **RATION start** (2 minutes after Windows signs in), **RATION watch** (every 10
  minutes it restarts any part that is down, unless you stopped it on purpose with `stop`), and
  **RATION backup** (every night at 03:30).

Check: Start > **Task Scheduler** > Task Scheduler Library shows the three RATION tasks.
Undo the tasks any time with `... server-setup.ps1 -Remove`.

## 5. Try a restart

Restart the PC. Without touching it: Windows signs in, the screen locks, and within about 5 minutes
the website and console work again (from your phone too). What happened is in
`D:\r\infra\test-env\.logs\server.log`.

## 6. Backups outside the PC

1. Install **Google Drive for desktop** (google.com/drive/download) and sign in with the company
   Google account (with 2-step verification on). It shows up as drive `G:`.
2. In Google Drive create a folder **RATION backups**. Never share it: backups hold customers' phone
   numbers and orders.
3. In `D:\r\infra\test-env\test-env.env` add

   ```
   BACKUP_COPY_DIR=G:\My Drive\RATION backups
   ```

4. Make one now: `npm run test-env -- backup`. The folder gets a `.dump` file (the database) and a
   `-files` folder (uploaded photos). The PC keeps the last 14 nightly backups, Drive the last 30.

## 7. Practise a restore (once, now)

A backup only counts once you have put one back. Right after step 6:

```
npm run test-env -- restore
```

lists the backups; then `npm run test-env -- restore <newest name>` and type RESTORE. It saves the
current data first, puts the backup back and restarts. Check the console: orders, stock and
testers' logins as before. If it reports errors, send me the last lines (no keys are in them).

To move to another PC later: copy `infra\test-env\test-env.env`, `testers.csv`, the whole
`.workdir\secrets.json` and a backup, then `start` and `restore` there (same Tailscale machine name,
so the apps keep working).

## 8. Alerts on your phone when it is down

1. Create a free account at **uptimerobot.com** and install the UptimeRobot app on your phone.
2. **Add New Monitor** > HTTP(s), every 5 minutes, three times:
   - Website: your website address + `/terms`
   - Business Console: your console address + `/login`
   - API: your API address + `/auth/v1/health`
   (the addresses are printed by `npm run test-env -- status`).
3. Alert contacts: the app (push) and your e-mail.

If an alert comes: look at `server.log` and `watch.log`; `npm run test-env -- status` shows what is
down; `npm run test-env -- start` starts everything.

## Every week

- Glance at the Drive folder: last night's backup is there.
- Updating RATION: at night, `git pull` then `npm run test-env -- start --build`.
- Windows updates install at night on their own; RATION comes back after the restart.

## When to move to the cloud

A spare PC is fine for an invite-only soft launch. Move (Supabase cloud plus a host for the website)
when online payments go live for real customers, B2B opens to the public, orders come in every day,
or the PC keeps going down.
