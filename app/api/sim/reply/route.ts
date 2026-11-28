import { simulateReply } from "@/lib/desk";
import { ctx, json } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Simulation only: type what a creator would reply. Never touches Gmail or live runs.
export async function POST(req: Request) {
  try {
    const b = await req.json();
    if (!b?.run_id || !b?.invite_id) return json({ ok: false, message: "run_id and invite_id are required." }, 400);
    const result = await simulateReply(await ctx(), String(b.run_id), String(b.invite_id), String(b.text ?? "").slice(0, 2000));
    return json({ ok: true, result });
  } catch (e) {
    return json({ ok: false, message: (e as Error).message.slice(0, 200) }, 400);
  }
}
