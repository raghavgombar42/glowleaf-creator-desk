import { createHash, timingSafeEqual } from "node:crypto";
import { ensureSchema, getDb, type Db, type Row } from "./db";
import { tick, type Ctx, type Transport } from "./desk";
import { accessToken, getMessage, gmailConfigured, gmailSend, listInbox, markRead } from "./gmail";

// Server-side glue for the API routes and pages.

let ready: Promise<Db> | null = null;
export function db(): Promise<Db> {
  if (!ready)
    ready = (async () => {
      const d = await getDb();
      await ensureSchema(d);
      return d;
    })().catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}

export const gmailTransport: Transport = {
  send: (m) => gmailSend(m),
  listInbox: () => listInbox(),
  getMessage: (id) => getMessage(id),
  markRead: (id) => markRead(id),
};

export async function ctx(): Promise<Ctx> {
  return { db: await db(), transport: gmailConfigured() ? gmailTransport : null, now: () => new Date() };
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

export function ipHash(req: Request): string {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  return createHash("sha256").update(`${ip}:${process.env.IP_SALT ?? "glowleaf"}`).digest("hex").slice(0, 24);
}

/** The clock endpoint is not public: pg_cron and the GitHub Action send the secret. */
export function authorisedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const url = new URL(req.url);
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "") || url.searchParams.get("key") || "";
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** "riya.kapoor@example.com" → "ri••••@example.com". The public board never shows full creator emails. */
export function mask(email: string | null | undefined): string {
  if (!email) return "";
  const [l, d] = String(email).split("@");
  if (!d) return "••••";
  return `${l.slice(0, 2)}••••@${d}`;
}

/** Run the clock now if it looks stalled (belt and braces for the external scheduler). */
export async function nudgeClock(): Promise<void> {
  try {
    const c = await ctx();
    const [kv] = await c.db.q(`select at from kv where k = 'last_tick'`);
    const age = kv ? Date.now() - new Date(kv.at).getTime() : Infinity;
    if (age > 2 * 60_000) await tick(c);
  } catch {
    /* the scheduled clock will catch up */
  }
}

let tokenCheck: { at: number; ok: boolean; error?: string } | null = null;
export async function gmailHealth(): Promise<{ status: "connected" | "not_configured" | "error"; error?: string }> {
  if (!gmailConfigured()) return { status: "not_configured" };
  if (!tokenCheck || Date.now() - tokenCheck.at > 5 * 60_000) {
    try {
      await accessToken();
      tokenCheck = { at: Date.now(), ok: true };
    } catch (e) {
      tokenCheck = { at: Date.now(), ok: false, error: (e as Error).message.replace(/[A-Za-z0-9_\-]{30,}/g, "…") };
    }
  }
  return tokenCheck.ok ? { status: "connected" } : { status: "error", error: tokenCheck.error };
}

export type PublicInvitation = ReturnType<typeof publicInvitation>;
export function publicInvitation(i: Row) {
  return {
    invite_id: i.invite_id as string,
    creator_id: i.creator_id as string,
    creator_name: i.creator_name as string,
    creator_email: mask(i.creator_email),
    niche: i.niche as string,
    campaign: i.campaign as string,
    deliverables: i.deliverables as string,
    post_deadline: i.post_deadline as string,
    manager_email: mask(i.manager_email),
    standard_fee: Number(i.standard_fee),
    max_fee: Number(i.max_fee),
    current_offer: Number(i.current_offer),
    status: (i.status as string | null) ?? null,
    stage: stage(i),
    agreed_fee: i.agreed_fee === null ? null : Number(i.agreed_fee),
    reason: (i.closed_reason as string | null) ?? null,
    escalation_reason: (i.escalation_reason as string | null) ?? null,
    reminder_sent: !!i.reminder_sent,
    max_offer_used: !!i.max_offer_used,
    clarification_used: !!i.clarification_used,
    last_sent_at: i.last_sent_at,
    last_reply_at: i.last_reply_at,
    closed_at: i.closed_at,
  };
}

/** Where an open invitation is, in plain words. */
function stage(i: Row): string {
  if (i.phase === "closed") return "Closed";
  if (i.phase === "queued") return "Sending offer";
  switch (i.last_ask) {
    case "offer": return "Offer sent";
    case "reminder": return "Reminder sent";
    case "clarification": return "Asked to clarify";
    case "max_offer": return "Max fee offered";
    case "confirm_request": return "Awaiting confirmation";
    case "answer": return "Question answered";
    default: return "Waiting";
  }
}
