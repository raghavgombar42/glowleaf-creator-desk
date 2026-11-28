import { needsReview } from "@/lib/queries";
import { db, json } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const items = await needsReview(await db());
  return json({ ok: true, count: items.filter((i) => i.mode === "live").length, items });
}
