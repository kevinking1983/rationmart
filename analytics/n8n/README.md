# Morning summary: n8n on top of the warehouse API

A low-code workflow beside the custom code: every morning at 8 (India time) **n8n** checks the
warehouse API, reads the latest day's sales from the Snowflake marts and emails a summary. If the API
does not answer, or answers as the wrong role, it emails an alert instead. The workflow only reads and
reports; it changes nothing (CLAUDE.md: information is fine, decisions stay with people).

```
 Every morning at 8 ─┐
 Run now ────────────┴─> Check the warehouse API (/health) ─> Healthy, as the read-only role?
                                     yes ─> Get the latest day (/summary/latest) ─> Write the summary ─> Email the summary
                                     no  ─> Write the alert ─> Email the alert
```

The data is the simulated store, so "the latest day" is the newest day in the warehouse, not yesterday.

## What runs where

| Part | What it is |
| --- | --- |
| `warehouse-api` | `analytics/app` in a container, logged in as `SVC_APP` with its key pair, role `RATION_APP_READER` (reads `MARTS` only) |
| `n8n` | n8n 2.50.14, self-hosted; the workflow is `workflows/morning-summary.json` |

Both listen on this computer only (`127.0.0.1`). The private key is mounted read-only from its own
file; the email password is typed into n8n and kept encrypted there. Nothing secret is in this folder.

## Run it (Windows, Docker Desktop)

1. In `analytics/n8n`: `copy .env.example .env` and fill it in: the Snowflake account, the full path to
   `SVC_APP`'s private key, and the two email addresses.
2. `docker compose up -d --build`, then check the API: open http://localhost:8000/health. It should say
   `"role": "RATION_APP_READER"`.
3. Open http://localhost:5678 and create the n8n owner account (local only).
4. Import the workflow: `docker compose exec n8n n8n import:workflow --input=/workflows/morning-summary.json`
   (or in n8n: Workflows > Import from file).
5. Email: for Gmail, turn on two-step verification and create an **App password**
   (myaccount.google.com/apppasswords). In n8n open **Email the summary**, Credential > Create new
   (SMTP): host `smtp.gmail.com`, port `465`, SSL/TLS on, user = your Gmail, password = the app
   password. Choose the same credential in **Email the alert**. Save.
6. Click **Execute workflow** (the **Run now** trigger): the summary arrives by email.
7. Test the alert: `docker compose stop warehouse-api`, execute again: the alert arrives. Then
   `docker compose start warehouse-api`.
8. Switch the workflow to **Active** so it runs every morning while the computer is on.

## Change it

The email's wording and table are in the **Write the summary** node (a few lines of JavaScript); the
time is in **Every morning at 8**. A new number in the email comes from a new API endpoint over the
marts, with its unit test (see `.claude/skills/dbt-model`).

## If something goes wrong

| What you see | Why, and the fix |
| --- | --- |
| `docker compose up` fails with `httpReadSeeker ... EOF` while pulling | The internet provider cuts downloads from Docker Hub's servers (seen on Jio). Docker Desktop > Settings > Docker Engine: add `"registry-mirrors": ["https://mirror.gcr.io"],` and `"max-concurrent-downloads": 1,`, Apply & restart, then run it again. |
| `/health` gives Internal Server Error; the log says `Insecure file permissions` | An old image. Windows shares files as writable by everyone and the Snowflake connector refuses such a key; the current image copies it to an owner-only file at start. `git pull`, then `docker compose up -d --build`. |
| n8n: `No recipients defined` | `SUMMARY_TO` (or `SUMMARY_FROM`) in `.env` is still the placeholder. Fix it, `docker compose up -d`, and check with `docker compose exec n8n printenv SUMMARY_TO`. |
| Google: "The setting you are looking for is not available" on the app passwords page | Two-step verification is off. Turn it on, then create the app password. |
