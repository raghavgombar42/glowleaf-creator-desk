import { simulateAdvance } from "@/lib/desk";
import { ctx, json } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Simulation only: fast-forward that one run's clock. Live runs can't be touched.
export async function POST(req: Request) {
  try {
    const b = await req.json();
    await simulateAdvance(await ctx(), String(b?.run_id ?? ""), Number(b?.minutes ?? 30));
    return json({ ok: true });
  } catch (e) {
    return json({ ok: false, message: (e as Error).message.slice(0, 200) }, 400);
  }
}
