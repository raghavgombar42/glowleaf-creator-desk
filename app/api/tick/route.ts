import { tick } from "@/lib/desk";
import { authorisedCron, ctx, json } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// The clock. Called every minute by Supabase pg_cron, every 5 min by a GitHub Action as backup.
async function handle(req: Request) {
  if (!authorisedCron(req)) return json({ ok: false, message: "Not authorised." }, 401);
  try {
    const report = await tick(await ctx());
    return json({ ok: true, ...report });
  } catch (e) {
    console.error("tick failed", e);
    return json({ ok: false, message: (e as Error).message.slice(0, 200) }, 500);
  }
}
export const GET = handle;
export const POST = handle;
