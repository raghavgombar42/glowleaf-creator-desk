import Link from "next/link";
import { Card, Empty, ModeBadge, Page, PageHead, istTime } from "@/components/ui";
import { recentActivity } from "@/lib/queries";
import { db } from "@/lib/server";

export const dynamic = "force-dynamic";

const TONE: Record<string, string> = {
  closed: "bg-ok", run_done: "bg-ok", summary: "bg-ok", run_created: "bg-forest", decision: "bg-live", ai_call: "bg-sage",
  suppressed: "bg-quiet", send_retry: "bg-esc", send_failed: "bg-no", bounce: "bg-no", unmatched: "bg-esc", inbox_error: "bg-no", daily_cap: "bg-esc", sim_advance: "bg-[#8b79a8]",
};

export default async function ActivityPage() {
  const ev = await recentActivity(await db(), 150);
  return (
    <Page>
      <PageHead title="Activity" sub="Everything the desk has done, newest first: files accepted, emails sent, replies read, decisions and their reasons." />
      <Card className="p-5">
        {ev.length === 0 ? (
          <Empty title="No activity yet" />
        ) : (
          <ol className="relative border-l border-line ml-2 space-y-3.5">
            {ev.map((e, k) => (
              <li key={k} className="pl-5 relative">
                <span className={`absolute -left-[5px] top-1.5 size-2.5 rounded-full ring-4 ring-paper ${TONE[e.type] ?? "bg-live"}`} />
                <div className="text-[13px]">{e.message}</div>
                <div className="text-[11.5px] text-ink-3 mt-0.5 flex items-center gap-2">
                  {istTime(e.at, true)} IST
                  {e.mode && <ModeBadge mode={e.mode} />}
                  {e.run_id && <Link href={`/runs/${e.run_id}`} className="text-forest hover:underline">open run</Link>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </Page>
  );
}
