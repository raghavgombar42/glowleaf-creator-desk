# Glowleaf — Creator Desk

Glowleaf's Brand Manager uploads a campaign roster (.xlsx). The desk emails every creator their offer, reads the replies, negotiates within the approved fees, escalates anything outside the brief, and sends **one** summary when every invitation is accounted for, within two hours.

- **Problem (from the brief):** ~4 campaigns a month × 12–15 creators. Locking a campaign takes ~9 days, and 1 deal in 4 closes above the approved rate.
- **What changes:** the upload is the only manual step. Every deal stays within its approved maximum (the database itself refuses anything above it). Every creator ends up `CONFIRMED`, `DECLINED`, `NO_RESPONSE` or `ESCALATED`.
- **Where the human sits:** the Brand Manager decides exclusivity, ad-usage rights, payment terms and other terms outside the brief, plus any email that can't be delivered. The desk never agrees to these or refuses them on its own.

## How it works

| Stage | What happens | Code |
|---|---|---|
| Trigger | Upload on the web page or `POST /api/upload` | `app/api/upload/route.ts` |
| Input | Whole workbook checked first; any error → nothing sent, Brand Manager emailed the problem list | `lib/validate.ts` |
| Context | Per creator: standard fee, approved max; per invitation: deliverables, deadline, manager | `lib/db.ts` (tables) |
| Processing | Offer at standard fee → fee rules → reminders, time-outs, hard stop → summary | `lib/engine.ts` (rules, pure), `lib/desk.ts` (database + mailbox) |
| AI | Gemini Flash **only labels a reply**: intent, the fee named, out-of-scope asks, confidence. Checked in code; rules-only fallback | `lib/reader.ts` |
| Output | Templated emails, subjects start `[INV-xxx]`; `ESCALATION [INV-xxx]`; `Creator outreach summary` | `lib/templates.ts`, `lib/gmail.ts` |

**The clock:** Supabase `pg_cron` calls `/api/tick` every minute: read the inbox, act on replies, send the queue, run timers, send summaries. A GitHub Action every 5 minutes and a daily Vercel cron are backups. A lease stops two ticks overlapping; every email has a unique key, so nothing is ever sent twice.

### The rules (from the brief)
| Situation | What the desk does |
|---|---|
| First email | Offer at the standard fee. The max is never revealed. |
| Yes | `CONFIRMED` at the fee on the table, confirmation email. |
| Firm counter ≤ max ("I'll do it for 13k") | `CONFIRMED` at that fee. |
| Tentative counter ≤ max ("Can you do 13k?", "my rate is 13k") | "13k works, please reply yes". A deal needs a clear yes. |
| Counter > max | One email offering the max. Still more → polite no → `DECLINED`. Audience size and other offers change nothing. |
| Exclusivity, ad usage, advance payment, new deadline, changed deliverables, payment-terms questions | `ESCALATED`: separate `ESCALATION [INV-xxx]` email to the manager, neutral holding reply to the creator. Even if the fee was accepted. |
| Plain question (deadline, deliverables, campaign) | Answered from the invitation, offer restated (max 2 answers). |
| Unclear | One clarification; still unclear → `DECLINED`. |
| Silence | One reminder at 30 min; 30 min more → `NO_RESPONSE`, never contacted again. Silence after any later email → `NO_RESPONSE` after 30 min. |
| "Stop emailing me" | `DECLINED`, no email of any kind, address on a permanent do-not-email list (also closes their other open invitations). |
| Email can't be delivered (bounce / refused after 3 tries) | `ESCALATED`, never counted as silence. |
| Hard stop (1 h 50 min) | Anything still open is closed by its real state; then summaries go. |
| Reply after closing | Logged; nothing reopens, nothing sent (a late opt-out still updates the list). |

Summary body, exactly one line per invitation in file order, one email per manager with only their invitations:
```
INV-001 | CONFIRMED | 12000
INV-002 | DECLINED | -
INV-003 | NO_RESPONSE | -
INV-004 | ESCALATED | -
```

## Input format
The provided template: sheet **Creators** (`creator_id, name, email, niche, standard_fee, max_fee`) and sheet **Invitations** (`invite_id, creator_id, campaign, deliverables, post_deadline, manager_email`). Download it from the app (`/glowleaf-input-template.xlsx`).

Rejected (nothing sent, every problem listed with sheet / row / field): missing sheet or column, empty sheet, missing or duplicate IDs, invitation for a creator not on the list, creator with no or invalid email, invitation with no or invalid manager email, fee not a positive number, max below standard, missing campaign / deliverables / deadline, unreadable date, not an .xlsx, over 2 MB or 50 invitations. Warnings only: deadline in the past, missing name, a creator invited twice.

## API
```
POST /api/upload            multipart/form-data, field "file" = the .xlsx, optional "mode" = live | simulation
  201 { ok: true,  status: "accepted",  run_id, invitations: [...], status_url }
  200 { ok: true,  status: "duplicate", run_id }       same file already running: no new emails
  422 { ok: false, status: "rejected",  errors: [{ sheet, row, field, message }] }   nothing sent
  400 no file · 413 too large · 429 rate limited · 503 live email not connected
GET  /api/runs/:id          live status, invitations, emails, summary lines
GET  /api/health            database, email, clock, reader (no secrets)
POST /api/tick              the clock (needs Authorization: Bearer $CRON_SECRET)
POST /api/sim/reply         simulation runs only: { run_id, invite_id, text }
POST /api/sim/advance       simulation runs only: { run_id, minutes }
```
```bash
curl -F "file=@fixtures/official-template.xlsx" https://<app>.vercel.app/api/upload
```

## Simulation mode
Choose **Simulation** when uploading: nothing is emailed, you type the creators' replies in the app and fast-forward that run's clock. Same rules, same reader. Labelled everywhere and kept apart from live runs.

## Run it
```bash
npm install
cp .env.example .env.local   # fill in (see below); with nothing set it runs locally in simulation mode
npm run check-keys           # checks every key works, prints none of them
npm run dev
npm test                     # 98 tests: file checks, fee rules, reader, end-to-end runs
```
| Variable | Where from |
|---|---|
| `DATABASE_URL` | Supabase → Connect → Session pooler (port 5432) |
| `DESK_EMAIL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` | The desk's Gmail; Google Cloud OAuth client (consent screen **In production**), refresh token for scope `gmail.modify` |
| `GEMINI_API_KEY` (or `OPENROUTER_API_KEY`) | aistudio.google.com. Without it, the rules-only reader runs |
| `CRON_SECRET`, `IP_SALT` | Any long random strings |

Deploy: import the repo in Vercel, paste the same variables, deploy, then `npm run setup-db -- https://<app>.vercel.app` (creates the tables and schedules the every-minute clock). Optional backup clock: add `APP_URL` and `CRON_SECRET` as GitHub repository secrets.

## Tests
- `npm test`: validator (every bad-file case), engine (every rule, plus 1,000 random replies that never produce a fee above max), reader, and 27 end-to-end runs with a real Postgres, a fake mailbox and a fake clock (reminders, time-outs, hard stop, duplicate uploads, concurrent ticks, thread matching, spoofed senders, opt-out across campaigns, bounces, retries, AI down, prompt injection, exact summaries).
- `npm run eval`: the reply reader against the real model on 27 replies with expected actions fixed in advance (`docs/eval-reader.md`).
- Live tests with real inboxes: `docs/LIVE-TESTS.md`.

## What it never does
- Agrees a fee above the approved max, or shows the max to a creator.
- Counts a deal without a clear yes to a specific fee.
- Agrees to or refuses exclusivity, usage rights or other terms outside the brief.
- Emails someone who asked not to be emailed.
- Lets the model write an email or choose a number.
- Sends anything to creators from a file that failed its checks.

## Limits (honest)
- One desk mailbox; Gmail allows ~500 emails a day (the desk caps itself at 400).
- A reply that quotes nothing and comes from a different address than the creator's is not matched (logged as unmatched), by design.
- Timings are fixed by the brief (2 hours). They can be shortened by env var for an agreed accelerated test; the public page can't change them.
