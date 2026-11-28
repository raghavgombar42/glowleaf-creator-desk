import Link from "next/link";
import { ArrowUpRight, Flag, Inbox, ShieldCheck, Timer } from "lucide-react";
import { Upload } from "@/components/upload";
import { Card, CardHead, Empty, Legend, ModeBadge, OutcomeBar, Page, PageHead, ago, rupees } from "@/components/ui";
import { CountUp } from "@/components/count-up";
import { gmailConfigured } from "@/lib/gmail";
import { deskStats, listRuns, needsReview } from "@/lib/queries";
import { db } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function Overview() {
  const d = await db();
  const [runs, stats, review] = await Promise.all([listRuns(d, 8), deskStats(d), needsReview(d, 5)]);
  const active = runs.filter((r) => r.status === "running");
  const liveReview = review.filter((r) => r.mode === "live");
  const activeTotal = active.reduce((a, r) => a + r.total, 0);
  const activeDone = active.reduce((a, r) => a + (r.total - r.counts.OPEN), 0);

  return (
    <Page>
      <PageHead
        title="Overview"
        sub="Upload a campaign roster. Every creator gets their offer by email, replies are handled within the approved fees, and you hear back once, within two hours."
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card>
          <CardHead title="Start a campaign" hint="The whole file is checked first. If anything is wrong, nothing goes out." />
          <div className="px-5 pb-5">
            <Upload liveReady={gmailConfigured()} />
          </div>
        </Card>

        <div className="grid gap-5 content-start">
          <div className="grid grid-cols-2 gap-3">
            <Stat icon={<Timer size={15} />} label="Accounted for, active runs" value={activeTotal ? `${activeDone}/${activeTotal}` : "—"} foot={active.length ? `${active.length} run${active.length > 1 ? "s" : ""} in progress` : "No run in progress"} />
            <Stat icon={<Flag size={15} />} label="Need your decision" value={<CountUp to={liveReview.length} />} foot={liveReview.length ? "Escalated invitations" : "Nothing waiting"} tone={liveReview.length ? "esc" : undefined} href="/review" />
            <Stat icon={<ShieldCheck size={15} />} label="Deals above approved max" value={<CountUp to={stats.above_max} />} foot={`${stats.confirmed} confirmed (live)`} tone="ok" />
            <Stat icon={<Inbox size={15} />} label="Avg time to close a run" value={stats.avg_close_min === null ? "—" : `${Math.round(stats.avg_close_min)} min`} foot="Brief: under 2 hours (was ~9 days)" />
          </div>

          <Card>
            <CardHead title="Needs your decision" hint="Requests the desk won't agree to or refuse on its own." right={<Link href="/review" className="text-[12.5px] text-forest hover:underline">View all</Link>} />
            <div className="px-2 pb-2">
              {liveReview.length === 0 ? (
                <Empty title="Nothing needs you right now">Exclusivity, ad-usage rights, payment terms and undeliverable emails land here.</Empty>
              ) : (
                <ul>
                  {liveReview.map((r) => (
                    <li key={`${r.run_id}-${r.invite_id}`}>
                      <Link href={`/runs/${r.run_id}?i=${r.invite_id}`} className="flex items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-ivory">
                        <span className="font-mono text-[12px] text-ink-3 w-16 shrink-0">{r.invite_id}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{r.creator_name || r.creator_id}</span>
                          <span className="block truncate text-[12.5px] text-ink-3">{r.escalation_reason}</span>
                        </span>
                        <ArrowUpRight size={15} className="text-ink-3 shrink-0" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      </div>

      <Card className="mt-5">
        <CardHead title="Recent campaigns" right={<Link href="/campaigns" className="text-[12.5px] text-forest hover:underline">All campaigns</Link>} />
        {runs.length === 0 ? (
          <Empty title="No campaigns yet">Upload a roster above. Use Simulation to try it without sending any email.</Empty>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {runs.map((r) => (
              <li key={r.id}>
                <Link href={`/runs/${r.id}`} className="grid gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_120px] items-center px-5 py-3.5 hover:bg-ivory/70">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium truncate">{r.campaigns.join(", ") || r.file_name}</span>
                      <ModeBadge mode={r.mode} />
                    </div>
                    <div className="text-[12.5px] text-ink-3 truncate">{r.file_name} · started {ago(r.created_at)}</div>
                  </div>
                  <div className="space-y-1.5">
                    <OutcomeBar counts={r.counts} total={r.total} />
                    <div className="text-[12px] text-ink-3 tabular">{r.total - r.counts.OPEN}/{r.total} accounted for · {rupees(r.committed)} committed</div>
                  </div>
                  <div className="sm:text-right">
                    {r.status === "done" ? (
                      <span className="text-[12.5px] text-ok font-medium">Summary sent</span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] text-live font-medium"><span className="size-1.5 rounded-full bg-live live-dot" />In progress</span>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {runs.length > 0 && (
          <div className="px-5 py-3 border-t border-line">
            <Legend counts={runs.reduce((acc, r) => { for (const k of Object.keys(r.counts)) acc[k] = (acc[k] ?? 0) + r.counts[k as keyof typeof r.counts]; return acc; }, {} as Record<string, number>)} />
          </div>
        )}
      </Card>
    </Page>
  );
}

function Stat({ icon, label, value, foot, tone, href }: { icon: React.ReactNode; label: string; value: React.ReactNode; foot: string; tone?: "ok" | "esc"; href?: string }) {
  const body = (
    <Card className={`p-4 h-full ${href ? "hover:border-line-2 transition-colors" : ""}`}>
      <div className="flex items-center gap-1.5 text-[12px] text-ink-3">
        <span className={tone === "esc" ? "text-esc" : tone === "ok" ? "text-ok" : "text-ink-3"}>{icon}</span>
        {label}
      </div>
      <div className={`mt-2 text-[26px] font-semibold tracking-[-0.02em] tabular ${tone === "esc" ? "text-esc" : "text-ink"}`}>{value}</div>
      <div className="text-[12px] text-ink-3 mt-0.5">{foot}</div>
    </Card>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}
