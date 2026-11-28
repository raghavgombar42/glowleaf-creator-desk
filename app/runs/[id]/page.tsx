import { notFound } from "next/navigation";
import { RunView } from "@/components/run-view";
import { TIMING } from "@/lib/config";
import { runDetail } from "@/lib/queries";
import { db } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ i?: string }> }) {
  const { id } = await params;
  const { i } = await searchParams;
  const d = await runDetail(await db(), id);
  if (!d) notFound();
  return <RunView initial={JSON.parse(JSON.stringify(d))} timing={TIMING} openInvite={i ?? null} />;
}
