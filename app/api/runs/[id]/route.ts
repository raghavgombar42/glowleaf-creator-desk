import { runDetail } from "@/lib/queries";
import { db, json, nudgeClock } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await nudgeClock();
  const d = await runDetail(await db(), id);
  if (!d) return json({ ok: false, message: "No campaign run with that ID." }, 404);
  return json({ ok: true, done: d.run.status === "done", ...d });
}
