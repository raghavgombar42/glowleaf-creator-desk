import type { Db, Row } from "./db";
import { summaryLine } from "./engine";
import type { FinalStatus } from "./config";
import { mask, publicInvitation } from "./server";

// Read models for the dashboard and the status API. Creator emails are always masked.

/**
 * A jsonb value as a JS value. Rows written before 1 Dec on Supabase hold JSON *text* inside the
 * jsonb column (the driver encoded the string again), so unwrap up to twice.
 */
function json(v: unknown): unknown {
  let x = v;
  for (let i = 0; i < 2 && typeof x === "string"; i++) {
    try { x = JSON.parse(x); } catch { break; }
  }
  return x;
}
const asArray = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const asObject = (v: unknown): Record<string, any> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : null);

export type RunCard = {
  id: string;
  created_at: string;
  mode: "live" | "simulation";
  file_name: string;
  status: "running" | "done";
  hard_stop_at: string;
  finished_at: string | null;
  sim_offset_min: number;
  campaigns: string[];
  total: number;
  counts: Record<"CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED" | "OPEN", number>;
  committed: number;
};

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);

function card(r: Row, invs: Row[]): RunCard {
  const counts = { CONFIRMED: 0, DECLINED: 0, NO_RESPONSE: 0, ESCALATED: 0, OPEN: 0 };
  let committed = 0;
  for (const i of invs) {
    if (i.status) counts[i.status as FinalStatus]++;
    else counts.OPEN++;
    if (i.status === "CONFIRMED") committed += Number(i.agreed_fee);
  }
  return {
    id: r.id,
    created_at: iso(r.created_at)!,
    mode: r.mode,
    file_name: r.file_name,
    status: r.status,
    hard_stop_at: iso(r.hard_stop_at)!,
    finished_at: iso(r.finished_at),
    sim_offset_min: Number(r.sim_offset_min),
    campaigns: [...new Set(invs.map((i) => i.campaign as string))],
    total: invs.length,
    counts,
    committed,
  };
}

export async function listRuns(db: Db, limit = 30): Promise<RunCard[]> {
  const runs = await db.q(`select * from runs order by created_at desc limit $1`, [limit]);
  if (!runs.length) return [];
  const invs = await db.q(`select run_id, status, agreed_fee, campaign from invitations where run_id = any($1::uuid[])`, [runs.map((r) => r.id)]);
  return runs.map((r) => card(r, invs.filter((i) => i.run_id === r.id)));
}

export async function runDetail(db: Db, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [run] = await db.q(`select * from runs where id = $1`, [id]);
  if (!run) return null;
  const invs = await db.q(`select * from invitations where run_id = $1 order by seq`, [id]);
  const msgs = await db.q(`select * from messages where run_id = $1 order by coalesce(sent_at, created_at), created_at`, [id]);
  const events = await db.q(`select * from events where run_id = $1 order by at desc, id desc limit 300`, [id]);
  const lines = invs.map((i) => (i.status ? summaryLine(i.invite_id, i.status as FinalStatus, i.agreed_fee === null ? null : Number(i.agreed_fee)) : `${i.invite_id} | (in progress) | -`));
  const summaries = msgs.filter((m) => m.kind === "summary").map((m) => ({ to: mask(m.to_addr), status: m.status, sent_at: iso(m.sent_at), body: m.body as string }));
  const byInv = new Map<string, string>(invs.map((i) => [i.id, i.invite_id]));
  return {
    run: card(run, invs),
    warnings: asArray(json(run.warnings)),
    invitations: invs.map(publicInvitation),
    messages: msgs.map((m) => ({
      id: m.id,
      invite_id: m.invitation_id ? byInv.get(m.invitation_id) ?? null : null,
      direction: m.direction as "in" | "out",
      kind: m.kind as string,
      to: m.direction === "in" ? "Glowleaf Creator Desk" : mask(m.to_addr),
      from: m.direction === "in" ? mask(m.from_addr) : "Glowleaf Creator Desk",
      audience: m.direction === "in" ? "creator" : m.kind === "summary" || m.kind === "escalation" || m.kind === "file_error" ? "manager" : "creator",
      subject: m.subject as string,
      body: m.body as string,
      status: m.status as string,
      attempts: Number(m.attempts),
      error: (m.last_error as string | null) ?? null,
      at: iso(m.sent_at ?? m.created_at),
    })),
    events: events.map((e) => ({ at: iso(e.at), type: e.type as string, message: e.message as string, invite_id: e.invitation_id ? byInv.get(e.invitation_id) ?? null : null, detail: asObject(json(e.detail)) })),
    summary_lines: lines,
    summaries,
  };
}

export async function needsReview(db: Db, limit = 50) {
  const rows = await db.q(
    `select i.*, r.mode, r.file_name, r.created_at as run_created_at,
       (select body from messages m where m.invitation_id = i.id and m.direction = 'in' order by m.created_at desc limit 1) as last_reply
     from invitations i join runs r on r.id = i.run_id
     where i.status = 'ESCALATED' order by i.closed_at desc nulls last limit $1`,
    [limit],
  );
  return rows.map((r) => ({ ...publicInvitation(r), run_id: r.run_id as string, mode: r.mode as string, file_name: r.file_name as string, last_reply: (r.last_reply as string | null) ?? null }));
}

export async function recentActivity(db: Db, limit = 80) {
  const rows = await db.q(
    `select e.*, i.invite_id, r.mode from events e left join invitations i on i.id = e.invitation_id left join runs r on r.id = e.run_id order by e.at desc, e.id desc limit $1`,
    [limit],
  );
  return rows.map((e) => ({ at: iso(e.at), type: e.type as string, message: e.message as string, invite_id: (e.invite_id as string | null) ?? null, run_id: (e.run_id as string | null) ?? null, mode: (e.mode as string | null) ?? null }));
}

export async function deskStats(db: Db) {
  const [s] = await db.q(
    `select count(*)::int as invitations,
       count(*) filter (where i.status = 'CONFIRMED')::int as confirmed,
       count(*) filter (where i.status = 'ESCALATED')::int as escalated,
       count(*) filter (where i.status is null)::int as open,
       coalesce(sum(agreed_fee) filter (where i.status = 'CONFIRMED'), 0)::bigint as committed,
       count(*) filter (where i.status = 'CONFIRMED' and agreed_fee > max_fee)::int as above_max
     from invitations i join runs r on r.id = i.run_id where r.mode = 'live'`,
  );
  const [t] = await db.q(`select avg(extract(epoch from (finished_at - created_at)) / 60)::float as avg_min, count(*)::int as done from runs where status = 'done' and mode = 'live'`);
  return { invitations: Number(s.invitations), confirmed: Number(s.confirmed), escalated: Number(s.escalated), open: Number(s.open), above_max: Number(s.above_max), committed: Number(s.committed), avg_close_min: t.avg_min === null ? null : Number(t.avg_min), runs_done: Number(t.done) };
}
