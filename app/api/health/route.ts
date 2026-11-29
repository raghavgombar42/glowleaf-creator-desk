import { aiConfigured, aiProvider } from "@/lib/reader";
import { TIMING } from "@/lib/config";
import { localDevOnly } from "@/lib/db";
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
    out.database = process.env.DATABASE_URL && !localDevOnly() ? "connected" : "local (embedded)";
    const [kv] = await d.q(`select at from kv where k = 'last_tick'`);
    const age = kv ? Math.round((Date.now() - new Date(kv.at).getTime()) / 1000) : null;
    out.clock = { last_tick_seconds_ago: age, healthy: age !== null && age < 180 };
    const [q] = await d.q(`select count(*) filter (where status in ('queued','sending'))::int as queued, count(*) filter (where status = 'failed')::int as failed from messages`);
    out.outbox = q;
    const [r] = await d.q(`select count(*) filter (where status = 'running')::int as running from runs`);
    out.runs_in_progress = r.running;
  } catch (e) {
    ok = false;
    out.database = "error";
    // A short reason, with anything that looks like a host, address or secret removed.
    out.database_error = String((e as Error)?.message ?? e)
      .replace(/postgres(ql)?:\/\/\S+/gi, "<url>")
      .replace(/[\w.-]+\.(supabase|pooler)\.[\w.]+/gi, "<host>")
      .replace(/[A-Za-z0-9_\-]{24,}/g, "…")
      .slice(0, 160);
  }
  const g = await gmailHealth();
  out.email = g.status;
  if (g.status !== "connected") ok = false;
  out.reply_reader = aiConfigured() ? `AI (${aiProvider()}) with rules fallback` : "rules only";
  out.timings_min = TIMING;
  return json({ ok, ...out }, ok ? 200 : 503);
}
