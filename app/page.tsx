import Link from "next/link";
import { ArrowUpRight, Flag, Inbox, ShieldCheck, Timer } from "lucide-react";
import { Upload } from "@/components/upload";
import { Card, CardHead, Empty, Legend, ModeBadge, OutcomeBar, Page, ago, rupees } from "@/components/ui";
import { CountUp } from "@/components/count-up";
import { BlurText, PromiseTimeline, Reveal, Spotlight } from "@/components/motion-kit";
import { gmailConfigured } from "@/lib/gmail";
import { aiConfigured } from "@/lib/reader";
import { deskStats, listRuns, needsReview } from "@/lib/queries";
import { db, nudgeClock } from "@/lib/server";

export const dynamic = "force-dynamic";

export default async function Overview() {
  await nudgeClock();
  const d = await db();
  const [runs, stats, review, tick] = await Promise.all([
    listRuns(d, 8),
    deskStats(d),
    needsReview(d, 5),
    d.q(`select at from kv where k = 'last_tick'`).catch(() => []),
  ]);
  const active = runs.filter((r) => r.status === "running");
  const liveReview = review.filter((r) => r.mode === "live");
  const activeTotal = active.reduce((a, r) => a + r.total, 0);
  const activeDone = active.reduce((a, r) => a + (r.total - r.counts.OPEN), 0);
  const clockOk = !!tick[0] && Date.now() - new Date(tick[0].at).getTime() < 3 * 60_000;
  const system = [
    { label: "Email", ok: gmailConfigured() },
    { label: "Clock", ok: clockOk },
    { label: "AI reader", ok: aiConfigured() },
  ];

  // While campaigns are running, progress comes first and the explanation shrinks to one line.
  const compact = active.length > 0;
  const recent = (
    <Card data-reveal>
      <CardHead
        title={compact ? "Campaigns" : "Recent campaigns"}
        hint={compact ? `${active.length} running now · progress updates every few seconds on each campaign page` : undefined}
        right={<Link href="/campaigns" className="text-[12.5px] text-forest hover:underline">All campaigns</Link>}
      />
      {runs.length === 0 ? (
        <Empty title="No campaigns yet">Upload a roster above. Use Simulation to try it without sending any email.</Empty>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {runs.map((r) => (
            <li key={r.id}>
              <Link href={`/runs/${r.id}`} className="grid gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_120px] items-center px-5 py-3.5 hover:bg-ivory/70 transition-colors">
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
  );

  return (
    <Page>
      <Reveal className="space-y-5">
        {compact ? (
          <section className="hero relative overflow-hidden rounded-[16px] text-ivory" data-reveal>
            <div className="hero-grain" />
            <div className="relative flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3.5 sm:px-6">
              <span className="font-display text-[22px] leading-none">Every creator, accounted for within two hours.</span>
              <span className="flex flex-wrap items-center gap-2 text-[11.5px] sm:ml-auto">
                {system.map((s) => (
                  <span key={s.label} className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-2.5 h-6 text-white/80">
                    <span className={`size-1.5 rounded-full ${s.ok ? "bg-[#8fd1a8] live-dot" : "bg-[#e9b36a]"}`} />
                    {s.label}
                  </span>
                ))}
                <Link href="/how-it-works" className="inline-flex items-center h-6 px-2.5 rounded-full border border-white/15 text-white/80 hover:text-ivory">How it works</Link>
              </span>
            </div>
          </section>
        ) : (
        <section className="hero relative overflow-hidden rounded-[20px] text-ivory" data-reveal>
          <div className="hero-glow -top-40 right-[-120px]" />
          <div className="hero-grain" />
          <div className="relative grid gap-8 px-6 py-7 sm:px-9 sm:py-9 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-end">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                <span className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 h-6 inline-flex items-center uppercase tracking-[0.14em] text-sage">Creator Desk</span>
                {system.map((s) => (
                  <span key={s.label} className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 h-6 text-white/75">
                    <span className={`size-1.5 rounded-full ${s.ok ? "bg-[#8fd1a8] live-dot" : "bg-[#e9b36a]"}`} />
                    {s.label}
                  </span>
                ))}
              </div>
              <BlurText
                text="Every creator, accounted for within two hours."
                className="mt-4 font-display text-[36px] sm:text-[46px] leading-[1.02] tracking-[-0.01em] text-ivory max-w-[16ch]"
                delay={0.15}
              />
              <p className="mt-4 max-w-[52ch] text-[14px] leading-relaxed text-white/70">
                Upload the roster. Offers go out at the standard fee, every reply is read and answered inside the approved
                maximum, and the Brand Manager hears back once.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur-[2px]">
              <div className="flex items-baseline justify-between">
                <div className="text-[12px] uppercase tracking-[0.12em] text-sage">The two-hour promise</div>
                <div className="text-[11.5px] text-white/50">minutes after upload</div>
              </div>
              <div className="mt-5"><PromiseTimeline /></div>
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/10 pt-4 text-[12.5px]">
                <div>
                  <div className="text-white/45">Before</div>
                  <div className="text-white/80">~9 days per campaign · 1 deal in 4 above the approved rate</div>
                </div>
                <div>
                  <div className="text-sage">With the desk</div>
                  <div className="text-ivory">Under 2 hours · never above the approved max</div>
                </div>
              </div>
            </div>
          </div>
        </section>
        )}

        {compact && recent}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]" data-reveal>
          <Spotlight className="rounded-[var(--radius-card)]">
            <Card className="h-full">
              <CardHead title="Start a campaign" hint="The whole file is checked first. If anything is wrong, nothing goes out." />
              <div className="px-5 pb-5">
                <Upload liveReady={gmailConfigured()} />
              </div>
            </Card>
          </Spotlight>

          <div className="grid gap-5 content-start">
            <div className="grid grid-cols-2 gap-3">
              <Stat icon={<Timer size={15} />} label="Accounted for" value={activeTotal ? `${activeDone}/${activeTotal}` : "—"} foot={active.length ? `Across ${active.length} active run${active.length > 1 ? "s" : ""}` : "No run in progress"} />
              <Stat icon={<Flag size={15} />} label="Need your decision" value={<CountUp to={liveReview.length} />} foot={liveReview.length ? "Escalated invitations" : "Nothing waiting"} tone={liveReview.length ? "esc" : undefined} href="/review" />
              <Stat icon={<ShieldCheck size={15} />} label="Deals above max" value={<CountUp to={stats.above_max} />} foot={`Of ${stats.confirmed} confirmed (live)`} tone="ok" />
              <Stat icon={<Inbox size={15} />} label="Avg time to close" value={stats.avg_close_min === null ? "—" : `${Math.round(stats.avg_close_min)} min`} foot="Target: under 2 h (was ~9 days)" />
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

        {!compact && recent}
      </Reveal>
    </Page>
  );
}

function Stat({ icon, label, value, foot, tone, href }: { icon: React.ReactNode; label: string; value: React.ReactNode; foot: string; tone?: "ok" | "esc"; href?: string }) {
  const body = (
    <Spotlight className="rounded-[var(--radius-card)] h-full">
      <Card className={`p-4 h-full ${href ? "hover:border-line-2 transition-colors" : ""}`}>
        <div className="flex items-center gap-1.5 text-[12px] text-ink-3">
          <span className={tone === "esc" ? "text-esc" : tone === "ok" ? "text-ok" : "text-ink-3"}>{icon}</span>
          {label}
        </div>
        <div className={`mt-2 text-[28px] font-semibold tracking-[-0.02em] tabular ${tone === "esc" ? "text-esc" : "text-ink"}`}>{value}</div>
        <div className="text-[12px] text-ink-3 mt-0.5">{foot}</div>
      </Card>
    </Spotlight>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}
