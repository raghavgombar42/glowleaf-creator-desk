import { listRuns } from "@/lib/queries";
import { db, json } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json({ ok: true, runs: await listRuns(await db()) });
}
