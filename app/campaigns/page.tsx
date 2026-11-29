import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Card, Empty, ModeBadge, OutcomeBar, Page, PageHead, ago, istTime, rupees } from "@/components/ui";
import { listRuns } from "@/lib/queries";
import { db, nudgeClock } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function Campaigns() {
  await nudgeClock();
  const runs = await listRuns(await db(), 60);
  return (
    <Page>
      <PageHead title="Campaigns" sub="Every roster uploaded, newest first. Open one to see each creator, the emails and the summary." right={<Link href="/" className="inline-flex items-center rounded-lg bg-forest text-white h-9 px-3.5 text-[13px] font-medium hover:bg-forest-600">New campaign</Link>} />
      <Card className="overflow-hidden">
        {runs.length === 0 ? (
          <Empty title="No campaigns yet">Upload a roster from the Overview page.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-ink-3 border-b border-line bg-ivory/50">
                  <th className="font-medium px-5 py-2.5">Campaign</th>
                  <th className="font-medium px-3 py-2.5">Started (IST)</th>
                  <th className="font-medium px-3 py-2.5 w-[28%]">Outcome</th>
                  <th className="font-medium px-3 py-2.5 text-right">Committed</th>
                  <th className="font-medium px-3 py-2.5">State</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0 hover:bg-ivory/70">
                    <td className="px-5 py-3">
                      <Link href={`/runs/${r.id}`} className="block">
                        <div className="flex items-center gap-2"><span className="font-medium">{r.campaigns.join(", ")}</span><ModeBadge mode={r.mode} /></div>
                        <div className="text-[12px] text-ink-3">{r.file_name} · {r.total} invitation{r.total === 1 ? "" : "s"}</div>
                      </Link>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap text-ink-2">{istTime(r.created_at, true)}<div className="text-[12px] text-ink-3">{ago(r.created_at)}</div></td>
                    <td className="px-3 py-3">
                      <OutcomeBar counts={r.counts} total={r.total} />
                      <div className="text-[12px] text-ink-3 mt-1 tabular">
                        {r.counts.CONFIRMED} confirmed · {r.counts.ESCALATED} escalated · {r.counts.DECLINED} declined · {r.counts.NO_RESPONSE} no response{r.counts.OPEN ? ` · ${r.counts.OPEN} open` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular">{rupees(r.committed)}</td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {r.status === "done" ? <span className="text-ok text-[12.5px] font-medium">Summary sent</span> : <span className="inline-flex items-center gap-1.5 text-live text-[12.5px] font-medium"><span className="size-1.5 rounded-full bg-live live-dot" />In progress</span>}
                    </td>
                    <td className="pr-3"><Link href={`/runs/${r.id}`} aria-label="Open"><ChevronRight size={16} className="text-ink-3" /></Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </Page>
  );
}
