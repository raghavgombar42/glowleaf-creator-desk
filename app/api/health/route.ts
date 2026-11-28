import { aiConfigured } from "@/lib/reader";
import { TIMING } from "@/lib/config";
import { db, gmailHealth, json } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A 10-second check before any demo or viva. No secrets, no addresses.
export async function GET() {
  const out: Record<string, unknown> = { app: "Glowleaf Creator Desk", time: new Date().toISOString() };
  let ok = true;
  try {
    const d = await db();
    await d.q("select 1");
    out.database = process.env.DATABASE_URL ? "connected" : "local (no DATABASE_URL)";
    const [kv] = await d.q(`select at from kv where k = 'last_tick'`);
    const age = kv ? Math.round((Date.now() - new Date(kv.at).getTime()) / 1000) : null;
    out.clock = { last_tick_seconds_ago: age, healthy: age !== null && age < 180 };
    const [q] = await d.q(`select count(*) filter (where status in ('queued','sending'))::int as queued, count(*) filter (where status = 'failed')::int as failed from messages`);
    out.outbox = q;
    const [r] = await d.q(`select count(*) filter (where status = 'running')::int as running from runs`);
    out.runs_in_progress = r.running;
  } catch {
    ok = false;
    out.database = "error";
  }
  const g = await gmailHealth();
  out.email = g.status;
  if (g.status !== "connected") ok = false;
  out.reply_reader = aiConfigured() ? (process.env.GEMINI_API_KEY ? "AI (Gemini, direct)" : "AI (Gemini via OpenRouter)") + " with rules fallback" : "rules only";
  out.timings_min = TIMING;
  return json({ ok, ...out }, ok ? 200 : 503);
}
