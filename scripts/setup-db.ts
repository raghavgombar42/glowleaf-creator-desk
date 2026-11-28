import postgres from "postgres";
import { SCHEMA } from "../lib/db";

// One-time database setup on Supabase: tables, then the every-minute clock (pg_cron + pg_net)
// that calls /api/tick on the live app, plus a nightly clean-up of idle connections.
// Run: npx tsx --env-file=.env.local scripts/setup-db.ts https://<your-app>.vercel.app

async function main() {
  const appUrl = (process.argv[2] ?? process.env.APP_URL ?? "").replace(/\/+$/, "");
  const url = process.env.DATABASE_URL?.trim();
  const secret = process.env.CRON_SECRET?.trim();
  if (!url) throw new Error("DATABASE_URL is empty");
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });

  await sql.unsafe(SCHEMA);
  console.log("✅ tables ready");

  if (!appUrl || !secret) {
    console.log("ℹ No app URL (or CRON_SECRET) given: clock not scheduled. Re-run with the Vercel URL after the first deploy.");
    await sql.end();
    return;
  }
  await sql.unsafe(`create extension if not exists pg_cron`);
  await sql.unsafe(`create extension if not exists pg_net`);
  // Replace any earlier version of the jobs.
  await sql.unsafe(`select cron.unschedule(jobid) from cron.job where jobname in ('glowleaf-tick','glowleaf-idle-reaper')`);
  const cmd = `select net.http_post(url := '${appUrl}/api/tick', headers := jsonb_build_object('Authorization', 'Bearer ${secret.replace(/'/g, "")}', 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 55000)`;
  await sql.unsafe(`select cron.schedule('glowleaf-tick', '* * * * *', $cron$${cmd}$cron$)`);
  await sql.unsafe(
    `select cron.schedule('glowleaf-idle-reaper', '*/5 * * * *', $cron$select pg_terminate_backend(pid) from pg_stat_activity where state = 'idle' and usename <> 'supabase_admin' and state_change < now() - interval '5 minutes' and pid <> pg_backend_pid()$cron$)`,
  );
  const jobs = await sql`select jobname, schedule, active from cron.job where jobname like 'glowleaf-%'`;
  console.log("✅ clock scheduled:", jobs.map((j) => `${j.jobname} (${j.schedule})`).join(", "));
  console.log(`   It calls ${appUrl}/api/tick every minute. Check: ${appUrl}/api/health → clock.healthy`);
  await sql.end();
}
main().catch((e) => {
  console.error("❌", (e as Error).message);
  process.exit(1);
});
