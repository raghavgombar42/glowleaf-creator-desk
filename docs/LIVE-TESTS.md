# Live tests on the production deployment (real Gmail, real clock, real AI)

Deployment: https://glowleaf-creator-desk-silk.vercel.app · Date: 1 Dec 2026 · Reader: Gemini (direct), rules fallback.

**How:** `scripts/live-selftest.ts` uploads a workbook to the live site in **Live** mode. The creators are
`+aliases` of the desk's own Gmail address, so offers land back in the desk inbox and nobody else is
emailed. Creator replies are placed into the desk inbox with the Gmail API (`messages.insert`),
threaded to our email with `In-Reply-To`/`References`, as a mail client would send them. Everything
else is the real system: the Supabase `pg_cron` clock (every minute), the Gemini reader, the rules
engine and Gmail sending. Statuses are read back from `/api/runs/<id>`; manager emails from the desk
inbox (`to:+manager`).

## Run 1: "Live self-test" (5 creators, all paths including silence)

Uploaded 17:45 IST; finished 18:46 IST (about 61 min, inside the 2-hour window).

| Invite | Creator's reply | What the live system did | Final |
|---|---|---|---|
| INV-T1 | "Yes, happy to do it! Count me in." | Confirmation email | CONFIRMED 10000 |
| INV-T2 | "I charge 25k… 300k followers…" (max 16,000) | Max offered once (₹16,000) | then ↓ |
| INV-T2 | "Okay, that works. Let's do it." | Confirmation email | CONFIRMED 16000 |
| INV-T3 | "Sounds good, but non-exclusive and you can't use my reel in paid ads." | `ESCALATION [INV-T3]` to the manager; holding reply to the creator | ESCALATED |
| INV-T4 | "Please stop emailing me. Not interested." | No email of any kind afterwards | DECLINED |
| INV-T5 | *(no reply)* | One reminder at ~30 min; nothing after | NO_RESPONSE at ~61 min |

Manager inbox received exactly one `Creator outreach summary`:
```
INV-T1 | CONFIRMED | 10000
INV-T2 | CONFIRMED | 16000
INV-T3 | ESCALATED | -
INV-T4 | DECLINED | -
INV-T5 | NO_RESPONSE | -
```

## Run 2: "Glow Serum Launch" (5 creators, every creator replies)

Uploaded 18:30 IST; all accounted for and summary sent at 18:35 IST (4 minutes).

| Invite | Creator's replies | Final |
|---|---|---|
| INV-001 | "Yes, happy to do it! Count me in." | CONFIRMED 10000 |
| INV-002 | "I charge 25k…" → max ₹16,000 offered → "Okay, 16k works. Let's do it." | CONFIRMED 16000 |
| INV-003 | "Sounds good, but this needs to be non-exclusive, and you can't use my reel in paid ads." | ESCALATED (`ESCALATION [INV-003]` sent) |
| INV-004 | "Please stop emailing me." | DECLINED (no further email) |
| INV-005 | "Could you do 17,500?" → "₹17,500 works, please confirm" → "Yes, 17.5k works for me. Confirmed." | CONFIRMED 17500 |

Summary to the manager: `INV-001 | CONFIRMED | 10000`, `INV-002 | CONFIRMED | 16000`, `INV-003 | ESCALATED | -`, `INV-004 | DECLINED | -`, `INV-005 | CONFIRMED | 17500`.

## Bad file, live

`bad-file-unknown-creator.xlsx` (an invitation for creator C999, who isn't on the Creators sheet): rejected
on screen and by the API (HTTP 422) with sheet, row and field; nothing sent to any creator; the
manager address in the file received `Creator outreach: file rejected, nothing was sent`.

## What these runs found (and fixed)
- Live campaign pages returned HTTP 500: on Supabase, JSON columns came back as text. Fixed (explicit `::jsonb` cast on write, tolerant read). The automated tests use an embedded database, which hid it.
- Every check in the table above passed after that fix.
