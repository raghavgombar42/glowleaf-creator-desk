import { createHash, randomUUID } from "node:crypto";
import { LIMITS, TIMING, suppressionScope, type FinalStatus } from "./config";
import type { Db, Row } from "./db";
import { onDeliveryFailure, onHardStop, onReply, onTimer, summaryLine, type Decision, type EmailKind, type InvState } from "./engine";
import { deskEmail, emailOf, isAutoReply, isBounce, normEmail, type MailIn } from "./gmail";
import { cleanReply, readReply } from "./reader";
import { fileErrorBody, FILE_ERROR_SUBJECT, renderEmail, SUMMARY_SUBJECT, summaryBody } from "./templates";
import type { Issue, ValidationResult } from "./validate";

// The desk: everything that touches the database and the mailbox. The rules live in engine.ts.

export interface Transport {
  send(m: { to: string; subject: string; body: string; threadId?: string | null; inReplyTo?: string | null }): Promise<{ id: string; threadId: string; rfcId: string | null }>;
  listInbox(): Promise<{ id: string; threadId: string }[]>;
  getMessage(id: string): Promise<MailIn>;
  markRead(id: string): Promise<void>;
}

export type ReplyReader = typeof readReply;

export type Ctx = { db: Db; transport: Transport | null; now: () => Date; reader?: ReplyReader };

const MIN = 60_000;
export const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

let clockNow: () => Date = () => new Date();
/** Lets tests and simulations stamp events on the same clock as everything else. */
export const setClock = (f: () => Date) => { clockNow = f; };

async function log(db: Db, runId: string | null, invId: string | null, type: string, message: string, detail: Record<string, unknown> = {}) {
  await db.q(`insert into events (run_id, invitation_id, type, message, detail, at) values ($1,$2,$3,$4,$5::text::jsonb,$6)`, [runId, invId, type, message, JSON.stringify(detail), clockNow()]);
}

/** Virtual "now" for a run: real time, plus the fast-forward used only by simulation runs. */
const vnow = (run: Row, now: Date) => new Date(now.getTime() + (run.mode === "simulation" ? Number(run.sim_offset_min) * MIN : 0));

export function toState(r: Row): InvState {
  return {
    invite_id: r.invite_id,
    creator_name: r.creator_name,
    creator_email: r.creator_email,
    campaign: r.campaign,
    deliverables: r.deliverables,
    post_deadline: r.post_deadline,
    manager_email: r.manager_email,
    standard_fee: Number(r.standard_fee),
    max_fee: Number(r.max_fee),
    phase: r.phase,
    last_ask: r.last_ask,
    current_offer: Number(r.current_offer),
    max_offer_used: !!r.max_offer_used,
    clarification_used: !!r.clarification_used,
    reminder_sent: !!r.reminder_sent,
    questions_answered: Number(r.questions_answered),
    ever_replied: !!r.ever_replied,
    status: r.status,
    agreed_fee: r.agreed_fee === null ? null : Number(r.agreed_fee),
    closed_reason: r.closed_reason,
    escalation_reason: r.escalation_reason,
  };
}

// ------------------------------------------------------------------ upload

export type UploadOutcome =
  | { kind: "rejected"; errors: Issue[]; warnings: Issue[]; notified: string[] }
  | { kind: "duplicate"; runId: string }
  | { kind: "created"; runId: string; suppressed: string[] };

export async function rateLimited(db: Db, ipHash: string, now: Date): Promise<boolean> {
  const [r] = await db.q(`select count(*)::int as n from uploads where ip_hash = $1 and created_at > $2`, [ipHash, new Date(now.getTime() - 60 * MIN)]);
  return Number(r.n) >= LIMITS.uploadsPerIpPerHour;
}

export async function recordUpload(db: Db, u: { ipHash: string; fileName: string; fileHash: string | null; mode: string; outcome: string; errors?: Issue[]; runId?: string | null }) {
  await db.q(`insert into uploads (ip_hash, file_name, file_hash, mode, outcome, errors, run_id) values ($1,$2,$3,$4,$5,$6::text::jsonb,$7)`, [
    u.ipHash, u.fileName, u.fileHash, u.mode, u.outcome, JSON.stringify(u.errors ?? []), u.runId ?? null,
  ]);
}

/**
 * A rejected file: tell every valid manager in it (live mode), send nothing to creators.
 * Returns the managers whose report Gmail actually accepted, and those it could not reach.
 */
export async function rejectFile(ctx: Ctx, v: ValidationResult, fileName: string, fileHash: string, mode: "live" | "simulation"): Promise<{ sent: string[]; failed: string[] }> {
  const { db } = ctx;
  const notified: string[] = [];
  const keys: string[] = [];
  // One report per file per manager per 2 minutes: absorbs a double-click or a retried request,
  // but a deliberate re-upload (e.g. re-running a test case) is reported again.
  const t = ctx.now();
  const bucket = `${t.toISOString().slice(0, 13)}:${Math.floor(t.getUTCMinutes() / 2)}`;
  for (const mgr of v.managerEmails.slice(0, 5)) {
    const idem = `fileerr:${fileHash}:${mgr}:${bucket}`;
    const rows = await db.q(
      `insert into messages (direction, kind, to_addr, subject, body, idem_key, status, sent_at, next_attempt_at) values ('out','file_error',$1,$2,$3,$4,$5,$6,$7) on conflict (idem_key) do nothing returning id`,
      [mgr, FILE_ERROR_SUBJECT, fileErrorBody(fileName, v.errors), idem, mode === "simulation" ? "simulated" : "queued", mode === "simulation" ? ctx.now() : null, ctx.now()],
    );
    if (rows.length) {
      notified.push(mgr);
      keys.push(idem);
    }
  }
  if (mode !== "live" || !keys.length) return { sent: mode === "live" ? [] : notified, failed: [] };
  await sendQueued(ctx, { fileErrorsOnly: true });
  const st = await db.q(`select to_addr, status from messages where idem_key = any($1::text[])`, [keys]);
  return {
    sent: st.filter((r) => r.status === "sent").map((r) => r.to_addr as string),
    failed: st.filter((r) => r.status !== "sent").map((r) => r.to_addr as string),
  };
}

export async function createRun(ctx: Ctx, v: ValidationResult, fileName: string, fileHash: string, mode: "live" | "simulation"): Promise<UploadOutcome> {
  const { db } = ctx;
  const now = ctx.now();
  const existing = await db.q(`select id from runs where file_hash = $1 and mode = $2 and status = 'running' limit 1`, [fileHash, mode]);
  if (existing.length) return { kind: "duplicate", runId: existing[0].id };

  let out: UploadOutcome;
  try {
    out = await db.tx(async (t) => {
      const [run] = await t.q(
        `insert into runs (mode, file_name, file_hash, hard_stop_at, warnings, created_at) values ($1,$2,$3,$4,$5::text::jsonb,$6) returning *`,
        [mode, fileName.slice(0, 200), fileHash, new Date(now.getTime() + TIMING.hardStopMin * MIN), JSON.stringify(v.warnings), now],
      );
      const byId = new Map(v.creators.map((c) => [c.creator_id, c]));
      const suppressedRows = suppressionScope() === "global" ? await t.q(`select distinct email_norm from suppressions`) : [];
      const suppressed = new Set(suppressedRows.map((r) => r.email_norm as string));
      const blocked: string[] = [];
      let seq = 0;
      for (const iv of v.invitations) {
        const c = byId.get(iv.creator_id)!;
        const isSuppressed = suppressed.has(c.email.toLowerCase());
        const [row] = await t.q(
          `insert into invitations (run_id, seq, invite_id, creator_id, creator_name, creator_email, creator_email_norm, niche, standard_fee, max_fee, campaign, deliverables, post_deadline, manager_email, phase, current_offer, status, closed_reason, closed_at, last_ask)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'offer') returning *`,
          [run.id, seq++, iv.invite_id, c.creator_id, c.name, c.email, normEmail(c.email), c.niche, c.standard_fee, c.max_fee, iv.campaign, iv.deliverables, iv.post_deadline, iv.manager_email,
            isSuppressed ? "closed" : "queued", c.standard_fee, isSuppressed ? "DECLINED" : null, isSuppressed ? "Creator had asked not to be emailed again (earlier campaign)" : null, isSuppressed ? now : null],
        );
        if (isSuppressed) {
          blocked.push(iv.invite_id);
          await log(t, run.id, row.id, "suppressed", `${iv.invite_id}: ${c.email} asked earlier not to be emailed. No email sent; marked declined.`);
        } else {
          await enqueue(t, run, row, "offer", "creator", {}, "first", now);
        }
      }
      await log(t, run.id, null, "run_created", `Roster "${fileName}" accepted: ${v.invitations.length} invitations (${mode}). ${blocked.length ? `${blocked.length} on the do-not-email list.` : ""}`.trim(), { warnings: v.warnings });
      return { kind: "created" as const, runId: run.id as string, suppressed: blocked };
    });
  } catch (e) {
    // Two identical uploads at the same instant: the unique index lets only one through.
    if (/runs_one_open_per_file|duplicate key/i.test((e as Error).message)) {
      const again = await db.q(`select id from runs where file_hash = $1 and mode = $2 and status = 'running' limit 1`, [fileHash, mode]);
      if (again.length) return { kind: "duplicate", runId: again[0].id };
    }
    throw e;
  }
  if (mode === "live") await sendQueued(ctx, { runId: out.runId });
  await settleRun(ctx, out.runId);
  return out;
}

// ------------------------------------------------------------------ outbox

async function enqueue(db: Db, run: Row, inv: Row, kind: EmailKind | "summary", to: "creator" | "manager", data: Record<string, unknown>, idemSuffix: string, now: Date, inReplyTo?: string | null) {
  const s = toState(inv);
  const { subject, body } = renderEmail(kind as EmailKind, s, data);
  const toAddr = to === "creator" ? inv.creator_email : inv.manager_email;
  const idem = kind === "escalation" ? `esc:${inv.id}` : `${inv.id}:${kind}:${idemSuffix}`;
  const sim = run.mode === "simulation";
  const at = vnow(run, now);
  const rows = await db.q(
    `insert into messages (run_id, invitation_id, direction, kind, to_addr, subject, body, idem_key, status, sent_at, in_reply_to, next_attempt_at)
     values ($1,$2,'out',$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (idem_key) do nothing returning id`,
    [run.id, inv.id, kind, toAddr, subject, body, idem, sim ? "simulated" : "queued", sim ? at : null, inReplyTo ?? null, now],
  );
  if (rows.length && sim && to === "creator")
    await db.q(`update invitations set last_sent_at = $2, phase = case when phase = 'queued' then 'waiting' else phase end where id = $1`, [inv.id, at]);
}

type SendOpts = { runId?: string; fileErrorsOnly?: boolean };

/** Send queued live emails. Each message is claimed atomically, so overlapping calls never send twice. */
export async function sendQueued(ctx: Ctx, opts: SendOpts = {}): Promise<{ sent: number; failed: number }> {
  const { db, transport } = ctx;
  let sent = 0, failed = 0;
  if (!transport) return { sent, failed };
  const now = ctx.now();
  // A claim older than 10 minutes means a crashed sender: put it back in the queue.
  await db.q(`update messages set status = 'queued' where status = 'sending' and next_attempt_at < $1`, [new Date(now.getTime() - 10 * MIN)]).catch(() => {});

  const where = opts.fileErrorsOnly ? `m.kind = 'file_error'` : opts.runId ? `m.run_id = $2` : `true`;
  const params: unknown[] = [now];
  if (opts.runId && !opts.fileErrorsOnly) params.push(opts.runId);
  const queue = await db.q(
    `select m.*, r.mode from messages m left join runs r on r.id = m.run_id
     where m.status = 'queued' and m.next_attempt_at <= $1 and (r.mode is null or r.mode = 'live') and ${where}
     order by m.created_at limit 60`,
    params,
  );
  for (const m of queue) {
    const [{ n }] = await db.q(`select count(*)::int as n from messages where status = 'sent' and sent_at > $1`, [new Date(now.getTime() - 24 * 60 * MIN)]);
    if (Number(n) >= LIMITS.emailsPerDay) {
      await log(db, m.run_id, m.invitation_id, "daily_cap", `Daily email cap (${LIMITS.emailsPerDay}) reached; email held in the queue.`);
      break;
    }
    const claimed = await db.q(`update messages set status = 'sending', attempts = attempts + 1, next_attempt_at = $2 where id = $1 and status = 'queued' returning *`, [m.id, now]);
    if (!claimed.length) continue;
    const msg = claimed[0];
    const inv = msg.invitation_id ? (await db.q(`select * from invitations where id = $1`, [msg.invitation_id]))[0] : null;
    const toCreator = !!inv && msg.to_addr === inv.creator_email && msg.kind !== "escalation";
    if (toCreator) {
      const sup = await db.q(`select 1 from suppressions where email_norm = $1 and ($2 or scope = $3) limit 1`, [String(inv.creator_email).toLowerCase(), suppressionScope() === "global", String(inv.run_id)]);
      if (sup.length) {
        await db.q(`update messages set status = 'failed', last_error = 'creator opted out; not sent' where id = $1`, [msg.id]);
        continue;
      }
    }
    try {
      const r = await transport.send({
        to: msg.to_addr,
        subject: msg.subject,
        body: msg.body,
        threadId: toCreator ? inv!.gmail_thread_id : null,
        inReplyTo: toCreator ? msg.in_reply_to ?? inv!.last_rfc_id : null,
      });
      await db.q(`update messages set status = 'sent', sent_at = $2, gmail_message_id = $3, gmail_thread_id = $4, rfc_message_id = $5, last_error = null where id = $1`, [msg.id, ctx.now(), r.id, r.threadId, r.rfcId]);
      if (toCreator)
        await db.q(
          `update invitations set last_sent_at = $2, gmail_thread_id = coalesce(gmail_thread_id, $3), last_rfc_id = coalesce($4, last_rfc_id),
             phase = case when phase = 'queued' then 'waiting' else phase end where id = $1`,
          [inv!.id, ctx.now(), r.threadId, r.rfcId],
        );
      sent++;
    } catch (e) {
      const err = (e as Error).message.slice(0, 300);
      const status = (e as { status?: number }).status;
      const permanent = status === 400 || Number(msg.attempts) >= LIMITS.sendAttempts;
      failed++;
      if (!permanent) {
        await db.q(`update messages set status = 'queued', last_error = $2, next_attempt_at = $3 where id = $1`, [msg.id, err, new Date(now.getTime() + Number(msg.attempts) * MIN)]);
        await log(db, msg.run_id, msg.invitation_id, "send_retry", `Sending "${msg.subject}" failed (attempt ${msg.attempts}); will retry. ${err}`);
        continue;
      }
      await db.q(`update messages set status = 'failed', last_error = $2 where id = $1`, [msg.id, err]);
      await log(db, msg.run_id, msg.invitation_id, "send_failed", `Could not send "${msg.subject}" to ${msg.to_addr}: ${err}`);
      if (toCreator && inv) {
        const run = (await db.q(`select * from runs where id = $1`, [inv.run_id]))[0];
        const d = onDeliveryFailure(toState(inv), "the mail server refused it");
        if (d) await apply(ctx, run, inv, d, `deliveryfail:${msg.id}`, {});
        await db.q(`update invitations set undelivered = true where id = $1`, [inv.id]);
        await sendQueued(ctx, { runId: inv.run_id }); // the escalation itself
      }
    }
  }
  return { sent, failed };
}

// ------------------------------------------------------------------ applying a decision

/** Write a decision atomically: new state, queued emails, suppression, audit line. */
async function apply(ctx: Ctx, run: Row, invRow: Row, d: Decision, idem: string, extra: { reply?: string; inReplyTo?: string | null; reading?: unknown }): Promise<boolean> {
  const now = ctx.now();
  return ctx.db.tx(async (t) => {
    const n = d.next;
    const closing = n.phase === "closed" && invRow.phase !== "closed";
    const upd = await t.q(
      `update invitations set phase=$3, last_ask=$4, current_offer=$5, max_offer_used=$6, clarification_used=$7, reminder_sent=$8, questions_answered=$9,
         ever_replied=$10, status=$11, agreed_fee=$12, closed_reason=$13, escalation_reason=$14, closed_at = case when $15 then $16::timestamptz else closed_at end,
         version = version + 1
       where id = $1 and version = $2 returning *`,
      [invRow.id, invRow.version, n.phase, n.last_ask, n.current_offer, n.max_offer_used, n.clarification_used, n.reminder_sent, n.questions_answered,
        n.ever_replied, n.status, n.agreed_fee, n.closed_reason, n.escalation_reason, closing, vnow(run, now)],
    );
    if (!upd.length) return false; // someone else moved this invitation first
    const inv = upd[0];
    for (const e of d.effects) {
      if (e.type === "email") {
        const data = e.kind === "escalation" ? { ...(e.data ?? {}), reply: extra.reply } : e.data ?? {};
        await enqueue(t, run, inv, e.kind, e.to, data, idem, now, e.to === "creator" ? extra.inReplyTo : null);
      } else if (e.type === "suppress") {
        const email = String(inv.creator_email).toLowerCase();
        const global = suppressionScope() === "global";
        await t.q(`insert into suppressions (email_norm, scope, invitation_id, note) values ($1,$2,$3,$4) on conflict do nothing`, [email, String(run.id), inv.id, `Opted out in reply to ${inv.invite_id}`]);
        // The same person may have other open invitations: stop those too.
        const others = await t.q(
          `update invitations set phase='closed', status='DECLINED', closed_reason=$2, closed_at=$3, version=version+1
           where lower(creator_email) = $1 and phase <> 'closed' and id <> $4 and ($5 or run_id = $6) returning id, run_id, invite_id`,
          [email, `Creator asked not to be emailed again (in ${inv.invite_id})`, now, inv.id, global, run.id],
        );
        await t.q(`update messages set status='failed', last_error='creator opted out; not sent' where lower(to_addr) = $1 and status = 'queued' and ($2 or run_id = $3)`, [email, global, run.id]);
        for (const o of others) await log(t, o.run_id, o.id, "suppressed", `${o.invite_id}: closed as declined because the creator opted out in ${inv.invite_id}.`);
      }
    }
    await log(t, run.id, inv.id, closing ? "closed" : "decision", `${inv.invite_id}: ${d.why}`, { status: n.status, fee: n.agreed_fee, reading: extra.reading ?? null });
    return true;
  });
}

// ------------------------------------------------------------------ replies

/** Read new mail in the desk inbox and act on each reply. */
export async function pollInbox(ctx: Ctx): Promise<{ processed: number; unmatched: number }> {
  const { db, transport } = ctx;
  let processed = 0, unmatched = 0;
  if (!transport) return { processed, unmatched };
  const list = await transport.listInbox();
  if (!list.length) return { processed, unmatched };
  // A message counts as handled once its row is no longer 'processing'. A row stuck in
  // 'processing' for 5+ minutes (the function died mid-way) is picked up again.
  const known = new Set(
    (await db.q(
      `select gmail_message_id from inbound where gmail_message_id = any($1::text[]) and not (note = 'processing' and received_at < now() - interval '5 minutes')`,
      [list.map((l) => l.id)],
    )).map((r) => r.gmail_message_id),
  );
  const fresh: MailIn[] = [];
  for (const l of list) if (!known.has(l.id)) fresh.push(await transport.getMessage(l.id));
  fresh.sort((a, b) => a.date - b.date);
  const started = Date.now();
  for (const m of fresh) {
    if (Date.now() - started > 150_000) break; // leave the rest to the next beat, well inside the function limit
    try {
      const r = await handleInbound(ctx, m, "live");
      if (r === "unmatched") unmatched++;
      else processed++;
      await transport.markRead(m.id);
    } catch (e) {
      // Release the claim so the next beat retries this reply; carry on with the others.
      await db.q(`delete from inbound where gmail_message_id = $1 and note = 'processing'`, [m.id]).catch(() => {});
      await log(db, null, null, "inbox_error", `Could not process an email from ${m.fromEmail}: ${(e as Error).message}. Will retry.`);
    }
  }
  return { processed, unmatched };
}

/** Find the invitation a reply belongs to. Thread first; then [INV-xxx] in the subject AND the right sender. Never sender alone. */
async function matchInvitation(db: Db, m: MailIn, mode: "live" | "simulation"): Promise<{ inv: Row; by: string } | { inv: null; by: string }> {
  const sender = normEmail(m.fromEmail);
  if (m.threadId) {
    const rows = await db.q(`select i.* from invitations i join runs r on r.id = i.run_id where i.gmail_thread_id = $1 and r.mode = $2 limit 1`, [m.threadId, mode]);
    if (rows.length) {
      if (rows[0].creator_email_norm === sender) return { inv: rows[0], by: "thread" };
      return { inv: null, by: `thread matched ${rows[0].invite_id} but sender ${m.fromEmail} is not that creator` };
    }
  }
  if (m.refs?.length) {
    // In-Reply-To / References naming one of our emails: as reliable as the thread.
    const rows = await db.q(
      `select i.* from messages ms join invitations i on i.id = ms.invitation_id join runs r on r.id = i.run_id
       where ms.direction = 'out' and ms.rfc_message_id = any($1::text[]) and r.mode = $2 limit 1`,
      [m.refs, mode],
    );
    if (rows.length) {
      if (rows[0].creator_email_norm === sender) return { inv: rows[0], by: "in-reply-to" };
      return { inv: null, by: `reply references ${rows[0].invite_id} but sender ${m.fromEmail} is not that creator` };
    }
  }
  const ids = [...m.subject.matchAll(/\[([A-Za-z0-9][A-Za-z0-9._-]{0,39})\]/g)].map((x) => x[1].toUpperCase());
  for (const id of ids) {
    const rows = await db.q(
      `select i.* from invitations i join runs r on r.id = i.run_id where i.invite_id = $1 and i.creator_email_norm = $2 and r.mode = $3
       order by (i.phase <> 'closed') desc, r.created_at desc limit 5`,
      [id, sender, mode],
    );
    const open = rows.filter((r) => r.phase !== "closed");
    // The same creator with the same invite ID open in two campaigns, and the reply is outside our
    // threads: we can't tell which deal it's about, so neither campaign is touched.
    if (open.length > 1) return { inv: null, by: `ambiguous: ${id} from ${m.fromEmail} is open in ${open.length} campaigns and the reply is outside their email threads` };
    if (rows.length) return { inv: rows[0], by: "subject+sender" };
  }
  return { inv: null, by: ids.length ? `subject ${ids.join(",")} but no invitation for sender ${m.fromEmail}` : "no thread or invite ID" };
}

type InboundResult = "processed" | "late" | "unmatched" | "duplicate";

export async function handleInbound(ctx: Ctx, m: MailIn, mode: "live" | "simulation"): Promise<InboundResult> {
  const { db } = ctx;
  // Claim the message as 'processing'. A claim left 'processing' for 5+ minutes (the function died
  // mid-way) can be taken over, so a reply is never lost. Message effects are idempotent (keys).
  const claimed = await db.q(
    `insert into inbound (gmail_message_id, from_addr, subject, note) values ($1,$2,$3,'processing')
     on conflict (gmail_message_id) do update set received_at = now()
       where inbound.note = 'processing' and inbound.received_at < now() - interval '5 minutes'
     returning gmail_message_id`,
    [m.id, m.fromEmail, m.subject.slice(0, 300)],
  );
  if (!claimed.length) return "duplicate";
  const r = await handleClaimed(ctx, m, mode);
  // Done: release the 'processing' marker (paths that set their own note have already replaced it).
  await db.q(`update inbound set note = null where gmail_message_id = $1 and note = 'processing'`, [m.id]);
  return r;
}

async function handleClaimed(ctx: Ctx, m: MailIn, mode: "live" | "simulation"): Promise<InboundResult> {
  const { db } = ctx;
  // Our own sent email showing up in the inbox (e.g. sent to an alias of the desk): never a reply.
  if (mode === "live" && m.fromEmail === deskEmail()) {
    await db.q(`update inbound set note='desk''s own message' where gmail_message_id=$1`, [m.id]);
    return "duplicate";
  }

  if (isBounce(m)) {
    const rows = m.threadId ? await db.q(`select * from invitations where gmail_thread_id = $1 limit 1`, [m.threadId]) : [];
    if (rows.length) {
      const inv = rows[0];
      const run = (await db.q(`select * from runs where id = $1`, [inv.run_id]))[0];
      await db.q(`update inbound set run_id=$2, invitation_id=$3, matched_by='bounce' where gmail_message_id=$1`, [m.id, run.id, inv.id]);
      await db.q(`update invitations set undelivered = true where id = $1`, [inv.id]);
      const d = onDeliveryFailure(toState(inv), "it bounced");
      if (d) await apply(ctx, run, inv, d, `bounce:${m.id}`, {});
      await log(db, run.id, inv.id, "bounce", `${inv.invite_id}: email to ${inv.creator_email} bounced.`);
      return "processed";
    }
    await db.q(`update inbound set note='bounce with no matching invitation' where gmail_message_id=$1`, [m.id]);
    return "unmatched";
  }

  const found = await matchInvitation(db, m, mode);
  if (!found.inv) {
    await db.q(`update inbound set note=$2 where gmail_message_id=$1`, [m.id, found.by]);
    await log(db, null, null, "unmatched", `Email from ${m.fromEmail} ("${m.subject.slice(0, 80)}") not matched: ${found.by}. Nothing done.`);
    return "unmatched";
  }
  const inv = found.inv;
  const run = (await db.q(`select * from runs where id = $1`, [inv.run_id]))[0];
  if (isAutoReply(m)) {
    // Out-of-office and similar: not an answer. Keep waiting; the normal reminder and time-outs apply.
    await db.q(`update inbound set run_id=$2, invitation_id=$3, matched_by=$4, note='automatic reply ignored' where gmail_message_id=$1`, [m.id, run.id, inv.id, found.by]);
    await log(db, run.id, inv.id, "auto_reply", `${inv.invite_id}: automatic reply ("${m.subject.slice(0, 60)}") ignored; still waiting for the creator.`);
    return "processed";
  }
  const text = cleanReply(m.text);
  const late = inv.phase === "closed";
  await db.q(`update inbound set run_id=$2, invitation_id=$3, matched_by=$4, late=$5 where gmail_message_id=$1`, [m.id, run.id, inv.id, found.by, late]);
  await db.q(
    `insert into messages (run_id, invitation_id, direction, kind, to_addr, from_addr, subject, body, idem_key, status, sent_at, gmail_message_id, gmail_thread_id, rfc_message_id)
     values ($1,$2,'in','reply',$3,$4,$5,$6,$7,'received',$8,$9,$10,$11) on conflict (idem_key) do nothing`,
    [run.id, inv.id, "desk", m.fromEmail, m.subject.slice(0, 300), text || "(empty reply)", `in:${m.id}`, vnow(run, ctx.now()), m.id, m.threadId, m.rfcId],
  );
  await db.q(`update invitations set last_reply_at = $2 where id = $1`, [inv.id, vnow(run, ctx.now())]);

  const lastOut = await db.q(`select body from messages where invitation_id = $1 and direction = 'out' and to_addr = $2 order by created_at desc limit 1`, [inv.id, inv.creator_email]);
  const reader = ctx.reader ?? readReply;
  const { reading, ai } = await reader(text, toState(inv), lastOut[0]?.body ?? "");
  if (ai) await log(db, run.id, inv.id, "ai_call", `${inv.invite_id}: reply read by ${ai.model} in ${ai.ms} ms${ai.ok ? "" : ` (failed: ${ai.error})`}.`, { ok: ai.ok, ms: ai.ms, costUsd: ai.costUsd, model: ai.model });

  // Fresh row: the AI call took time.
  // A clock beat may have changed the invitation meanwhile (version check). Then re-read and decide
  // again on the fresh state, so the reply is never silently dropped.
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = (await db.q(`select * from invitations where id = $1`, [inv.id]))[0];
    const d = onReply(toState(current), reading);
    if (await apply(ctx, run, current, d, `in:${m.id}`, { reply: text, inReplyTo: m.rfcId, reading })) break;
  }
  if (mode === "live") await sendQueued(ctx, { runId: run.id });
  await settleRun(ctx, run.id);
  return late ? "late" : "processed";
}

// ------------------------------------------------------------------ clock

/** Reminders, silences and the hard stop for every running run. */
export async function runTimers(ctx: Ctx, onlyRunId?: string, opts: { inboxRead?: boolean } = {}) {
  // If this beat couldn't read the inbox, a reply may be sitting there unread: don't close anyone
  // for silence (or remind them) now. The hard stop still applies, so the 2-hour promise holds.
  const silenceOk = opts.inboxRead !== false;
  const { db } = ctx;
  const runs = await db.q(`select * from runs where status = 'running' ${onlyRunId ? "and id = $1" : ""}`, onlyRunId ? [onlyRunId] : []);
  for (const run of runs) {
    const now = vnow(run, ctx.now());
    const invs = await db.q(`select * from invitations where run_id = $1 and phase <> 'closed' order by seq`, [run.id]);
    const hardStop = now >= new Date(run.hard_stop_at);
    for (const inv of invs) {
      const pending = await db.q(`select 1 from messages where invitation_id = $1 and status in ('queued','sending') and to_addr = $2 limit 1`, [inv.id, inv.creator_email]);
      if (hardStop) {
        const d = onHardStop(toState(inv), !!inv.undelivered || (inv.phase === "waiting" && pending.length > 0 && !inv.last_sent_at));
        if (d) {
          await db.q(`update messages set status='failed', last_error='hard stop reached before sending' where invitation_id = $1 and status = 'queued' and to_addr = $2`, [inv.id, inv.creator_email]);
          await apply(ctx, run, inv, d, "hardstop", {});
        }
        continue;
      }
      if (pending.length || !inv.last_sent_at) continue; // our email hasn't gone yet: silence can't start
      if (!silenceOk && run.mode === "live") continue;
      const since = (now.getTime() - new Date(inv.last_sent_at).getTime()) / MIN;
      const d = onTimer(toState(inv), since);
      if (d) await apply(ctx, run, inv, d, `timer:${inv.last_ask}`, { inReplyTo: inv.last_rfc_id });
    }
    if (run.mode === "live") await sendQueued(ctx, { runId: run.id });
    await settleRun(ctx, run.id);
  }
}

/** When every invitation is closed: one summary per manager, once. Then the run is done. */
export async function settleRun(ctx: Ctx, runId: string) {
  const { db } = ctx;
  const run = (await db.q(`select * from runs where id = $1`, [runId]))[0];
  if (!run || run.status !== "running") return;
  const invs = await db.q(`select * from invitations where run_id = $1 order by seq`, [runId]);
  if (invs.some((i) => i.phase !== "closed")) return;
  const managers = [...new Set(invs.map((i) => i.manager_email as string))];
  const now = ctx.now();
  for (const mgr of managers) {
    const lines = invs.filter((i) => i.manager_email === mgr).map((i) => summaryLine(i.invite_id, i.status as FinalStatus, i.agreed_fee === null ? null : Number(i.agreed_fee)));
    const sim = run.mode === "simulation";
    const rows = await db.q(
      `insert into messages (run_id, direction, kind, to_addr, subject, body, idem_key, status, sent_at, next_attempt_at) values ($1,'out','summary',$2,$3,$4,$5,$6,$7,$8)
       on conflict (idem_key) do nothing returning id`,
      [runId, mgr, SUMMARY_SUBJECT, summaryBody(lines), `summary:${runId}:${mgr}`, sim ? "simulated" : "queued", sim ? vnow(run, now) : null, now],
    );
    if (rows.length) await log(db, runId, null, "summary", `Summary queued for ${mgr} (${lines.length} lines).`);
  }
  if (run.mode === "live") await sendQueued(ctx, { runId });
  const left = await db.q(`select count(*)::int as n from messages where run_id = $1 and kind = 'summary' and status in ('queued','sending')`, [runId]);
  if (Number(left[0].n) === 0) {
    const done = await db.q(`update runs set status = 'done', finished_at = $2 where id = $1 and status = 'running' returning id`, [runId, vnow(run, now)]);
    if (done.length) await log(db, runId, null, "run_done", `All ${invs.length} invitations accounted for. Summary sent.`);
  }
}

// ------------------------------------------------------------------ the tick

/** One beat of the clock. A lease stops two ticks running at once. */
export async function tick(ctx: Ctx): Promise<Record<string, unknown>> {
  const { db } = ctx;
  const holder = randomUUID();
  const now = ctx.now();
  await db.q(`insert into leases (name, holder, until) values ('tick', null, $1) on conflict do nothing`, [new Date(now.getTime() - 1000)]);
  const got = await db.q(`update leases set holder = $1, until = $2 where name = 'tick' and until < $3 returning holder`, [holder, new Date(now.getTime() + 2 * MIN), now]);
  if (!got.length) return { skipped: "another tick is running" };
  const report: Record<string, unknown> = {};
  try {
    try {
      report.inbox = await pollInbox(ctx);
    } catch (e) {
      report.inboxError = (e as Error).message;
      await log(db, null, null, "inbox_error", `Could not read the desk inbox: ${(e as Error).message}`);
    }
    report.sent = await sendQueued(ctx);
    await runTimers(ctx, undefined, { inboxRead: !report.inboxError });
    const open = await db.q(`select id from runs where status = 'running'`);
    for (const r of open) await settleRun(ctx, r.id);
    await db.q(`insert into kv (k, v, at) values ('last_tick', $1::text::jsonb, $2) on conflict (k) do update set v = excluded.v, at = excluded.at`, [JSON.stringify(report), ctx.now()]);
  } finally {
    await db.q(`update leases set until = $2 where name = 'tick' and holder = $1`, [holder, new Date(ctx.now().getTime() - 1000)]);
  }
  return report;
}

// ------------------------------------------------------------------ simulation

/** A typed creator reply, for simulation runs only. Same matching rules, same engine. */
export async function simulateReply(ctx: Ctx, runId: string, inviteId: string, text: string): Promise<string> {
  const { db } = ctx;
  const run = (await db.q(`select * from runs where id = $1`, [runId]))[0];
  if (!run || run.mode !== "simulation") throw new Error("Simulated replies only work on simulation runs.");
  const inv = (await db.q(`select * from invitations where run_id = $1 and invite_id = $2`, [runId, inviteId.toUpperCase()]))[0];
  if (!inv) throw new Error(`No invitation ${inviteId} in this run.`);
  const id = `sim-${randomUUID()}`;
  await db.q(`update invitations set gmail_thread_id = coalesce(gmail_thread_id, $2) where id = $1`, [inv.id, `simthread-${inv.id}`]);
  return handleInbound(
    ctx,
    { id, threadId: `simthread-${inv.id}`, from: inv.creator_email, fromEmail: inv.creator_email, subject: `Re: [${inv.invite_id}]`, rfcId: null, date: Date.now(), text: text.slice(0, LIMITS.replyChars) },
    "simulation",
  );
}

export async function simulateAdvance(ctx: Ctx, runId: string, minutes: number) {
  const { db } = ctx;
  const m = Math.max(1, Math.min(120, Math.round(minutes)));
  const upd = await db.q(`update runs set sim_offset_min = sim_offset_min + $2 where id = $1 and mode = 'simulation' and status = 'running' returning id`, [runId, m]);
  if (!upd.length) throw new Error("Only a running simulation can be fast-forwarded.");
  await log(db, runId, null, "sim_advance", `Simulation clock moved forward ${m} min.`);
  await runTimers(ctx, runId);
}

export { emailOf };
