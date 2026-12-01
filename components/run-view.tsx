"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Check, ChevronRight, Copy, FastForward, Flag, Loader2, Mail, Send, ShieldCheck, X } from "lucide-react";
import { Card, CardHead, Empty, Legend, ModeBadge, OutcomeBar, Page, StatusBadge, ago, istTime, rupees, type Status } from "./ui";

type Inv = {
  invite_id: string; creator_id: string; creator_name: string; creator_email: string; niche: string; campaign: string; deliverables: string;
  post_deadline: string; manager_email: string; standard_fee: number; max_fee: number; current_offer: number; status: Status; stage: string;
  agreed_fee: number | null; reason: string | null; escalation_reason: string | null; reminder_sent: boolean; max_offer_used: boolean;
  clarification_used: boolean; last_sent_at: string | null; last_reply_at: string | null; closed_at: string | null;
};
type Msg = { id: string; invite_id: string | null; direction: "in" | "out"; kind: string; to: string; from: string; audience: string; subject: string; body: string; status: string; attempts: number; error: string | null; at: string | null };
type Reading = { intent: string; fee: number | null; commitment: string; out_of_scope: { kind: string; quote: string }[]; questions: string[]; confidence: number; source: "ai" | "rules"; note?: string };
type Ev = { at: string | null; type: string; message: string; invite_id: string | null; detail?: { reading?: Reading | null; status?: string | null; fee?: number | null; model?: string; ok?: boolean; ms?: number } | null };
type Detail = {
  run: { id: string; created_at: string; mode: "live" | "simulation"; file_name: string; status: "running" | "done"; hard_stop_at: string; finished_at: string | null; sim_offset_min: number; campaigns: string[]; total: number; counts: Record<string, number>; committed: number };
  warnings: { message: string }[];
  invitations: Inv[];
  messages: Msg[];
  events: Ev[];
  summary_lines: string[];
  summaries: { to: string; status: string; sent_at: string | null; body: string }[];
};
type Timing = { reminderAfterMin: number; silenceCloseMin: number; hardStopMin: number };

const TABS = ["Board", "Needs review", "Summary", "Emails", "Activity"] as const;
type Tab = (typeof TABS)[number];

export function RunView({ initial, timing, openInvite }: { initial: Detail; timing: Timing; openInvite: string | null }) {
  const [d, setD] = useState<Detail>(initial);
  const [tab, setTab] = useState<Tab>("Board");
  const [open, setOpen] = useState<string | null>(openInvite);
  const [now, setNow] = useState(() => Date.now());
  const running = d.run.status === "running";
  const sim = d.run.mode === "simulation";

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`/api/runs/${d.run.id}`, { cache: "no-store" });
      if (r.ok) setD(await r.json());
    } catch {
      /* next poll */
    }
  }, [d.run.id]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [running, refresh]);

  // Simulation runs live on a fast-forwarded clock.
  const vnow = now + (sim ? d.run.sim_offset_min * 60_000 : 0);
  const started = new Date(d.run.created_at).getTime();
  const deadline = started + 120 * 60_000;
  const elapsedMin = Math.max(0, ((d.run.finished_at ? new Date(d.run.finished_at).getTime() : vnow) - started) / 60_000);
  const accounted = d.run.total - (d.run.counts.OPEN ?? 0);
  const escalated = d.invitations.filter((i) => i.status === "ESCALATED");
  const approvedMax = d.invitations.filter((i) => i.status === "CONFIRMED").reduce((a, i) => a + i.max_fee, 0);
  const current = d.invitations.find((i) => i.invite_id === open) ?? null;

  return (
    <Page>
      <Link href="/campaigns" className="inline-flex items-center gap-1 text-[12.5px] text-ink-3 hover:text-forest mb-4"><ArrowLeft size={14} />Campaigns</Link>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1.5">
            <ModeBadge mode={d.run.mode} />
            {running ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-live font-medium"><span className="size-1.5 rounded-full bg-live live-dot" />In progress</span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[12px] text-ok font-medium"><Check size={13} />All accounted for · summary sent</span>
            )}
          </div>
          <h1 className="font-display text-[32px] sm:text-[38px] leading-[1.05] tracking-[-0.01em]">{d.run.campaigns.join(" · ")}</h1>
          <p className="text-ink-3 text-[13px] mt-1">{d.run.file_name} · uploaded {istTime(d.run.created_at, true)} IST · {d.run.total} invitation{d.run.total === 1 ? "" : "s"}</p>
        </div>
        {sim && running && <SimClock runId={d.run.id} onDone={refresh} />}
      </div>

      {sim && (
        <div className="mb-5 rounded-xl border border-[#e2d9ee] bg-[#f6f2fa] px-4 py-2.5 text-[12.5px] text-[#5b4a7a]">
          Simulation: no email leaves the desk. Open an invitation to type the creator&apos;s reply; use fast-forward to see reminders and time-outs. Same rules and reader as live.
        </div>
      )}
      {!!d.warnings.length && (
        <div className="mb-5 rounded-xl border border-esc-bg bg-esc-bg/50 px-4 py-2.5 text-[12.5px] text-esc">
          {d.warnings.map((w, i) => <div key={i}>⚠ {w.message}</div>)}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Card className="p-4">
          <div className="flex items-baseline justify-between">
            <div className="text-[12px] text-ink-3">Accounted for</div>
            <div className="text-[12px] text-ink-3 tabular">{Math.round((accounted / Math.max(1, d.run.total)) * 100)}%</div>
          </div>
          <div className="mt-1 text-[28px] font-semibold tracking-[-0.02em] tabular">{accounted}<span className="text-ink-3 text-[18px] font-normal"> / {d.run.total}</span></div>
          <div className="mt-3"><OutcomeBar counts={d.run.counts} total={d.run.total} height={10} /></div>
          <div className="mt-3"><Legend counts={d.run.counts} /></div>
        </Card>
        <Card className="p-4">
          <div className="text-[12px] text-ink-3">{running ? "Time left in the window" : "Closed in"}</div>
          <div className="mt-1 text-[28px] font-semibold tracking-[-0.02em] tabular">
            {running ? fmtDur(Math.max(0, (new Date(d.run.hard_stop_at).getTime() - vnow) / 60_000)) : fmtDur(elapsedMin)}
          </div>
          <div className="mt-3 h-1.5 rounded-full bg-ivory overflow-hidden">
            <div className={`h-full rounded-full transition-[width] duration-1000 ${elapsedMin > 110 ? "bg-esc" : "bg-forest"}`} style={{ width: `${Math.min(100, (elapsedMin / 120) * 100)}%` }} />
          </div>
          <div className="mt-2 text-[12px] text-ink-3">
            {running ? <>Everything closes by {istTime(d.run.hard_stop_at)}{sim ? " (sim clock)" : " IST"}</> : <>{elapsedMin <= 120 ? "Inside" : "Past"} the 2-hour promise · deadline was {istTime(new Date(deadline).toISOString())}</>}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[12px] text-ink-3">Fees committed</div>
          <div className="mt-1 text-[28px] font-semibold tracking-[-0.02em] tabular">{rupees(d.run.committed)}</div>
          <div className="mt-3 flex items-center gap-1.5 text-[12px] text-ok"><ShieldCheck size={14} />Every deal within its approved max</div>
          <div className="mt-1 text-[12px] text-ink-3">Approved ceiling for these deals: {rupees(approvedMax)}</div>
        </Card>
      </div>

      <RunTrack started={started} vnow={running ? vnow : null} msgs={d.messages} timing={timing} />

      <div className="mt-6 border-b border-line flex gap-1 overflow-x-auto overflow-y-hidden" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`relative shrink-0 px-3 h-10 text-[13.5px] ${tab === t ? "text-ink font-medium" : "text-ink-3 hover:text-ink-2"}`}>
            {t}
            {t === "Needs review" && escalated.length > 0 && <span className="ml-1.5 tabular rounded-full bg-esc-bg text-esc text-[11px] font-semibold px-1.5">{escalated.length}</span>}
            {tab === t && <motion.span layoutId="tab-underline" className="absolute left-2 right-2 -bottom-px h-[2px] bg-forest rounded-full" />}
          </button>
        ))}
      </div>

      <div className="mt-4">
        {tab === "Board" && <Board invs={d.invitations} timing={timing} vnow={vnow} hardStop={new Date(d.run.hard_stop_at).getTime()} onOpen={setOpen} />}
        {tab === "Needs review" && <Review invs={escalated} msgs={d.messages} onOpen={setOpen} />}
        {tab === "Summary" && <Summary d={d} />}
        {tab === "Emails" && <Emails msgs={d.messages} />}
        {tab === "Activity" && <Timeline events={d.events} now={vnow} />}
      </div>

      <AnimatePresence>
        {current && <Drawer key={current.invite_id} inv={current} d={d} sim={sim && running} next={nextStep(current, timing, vnow, new Date(d.run.hard_stop_at).getTime())} onClose={() => setOpen(null)} onChange={refresh} />}
      </AnimatePresence>
    </Page>
  );
}

/**
 * The run's two hours on one line: every email and reply is a dot at the minute it happened,
 * with the reminder, silence and hard-stop marks, and a needle for "now" while the run is open.
 */
function RunTrack({ started, vnow, msgs, timing }: { started: number; vnow: number | null; msgs: Msg[]; timing: Timing }) {
  const span = 120;
  const pos = (min: number) => `${Math.min(100, Math.max(0, (min / span) * 100))}%`;
  const dots = msgs
    .filter((m) => m.at && m.status !== "failed")
    .map((m) => ({ m, min: (new Date(m.at!).getTime() - started) / 60_000 }))
    .filter((x) => x.min >= -1 && x.min <= span + 5)
    .map((x, _i, all) => {
      // Emails within ~1.5 minutes of each other stack upwards instead of hiding each other.
      const before = all.filter((y) => y !== x && Math.abs(y.min - x.min) < 1.5 && all.indexOf(y) < all.indexOf(x)).length;
      return { ...x, stack: before };
    });
  const marks = [
    { at: timing.reminderAfterMin, label: "Reminder" },
    { at: timing.reminderAfterMin + timing.silenceCloseMin, label: "No response" },
    { at: timing.hardStopMin, label: "Hard stop" },
  ];
  const tone = (m: Msg) => (m.direction === "in" ? "bg-live" : m.audience === "manager" ? "bg-esc" : m.kind === "confirmation" ? "bg-ok" : "bg-forest");
  const nowMin = vnow === null ? null : (vnow - started) / 60_000;
  return (
    <Card className="mt-3 px-5 pt-4 pb-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-[12px] text-ink-3">Run timeline · minutes after upload</div>
        <ul className="flex flex-wrap gap-x-3.5 gap-y-1 text-[11.5px] text-ink-3">
          <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-forest" />To creator</li>
          <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-live" />Creator reply</li>
          <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-ok" />Confirmation</li>
          <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-esc" />To Brand Manager</li>
        </ul>
      </div>
      <div className="relative mt-12 mb-6 h-[3px] rounded-full bg-ivory">
        {nowMin !== null && <motion.div className="absolute inset-y-0 left-0 rounded-full bg-sage" initial={false} animate={{ width: pos(nowMin) }} transition={{ duration: 0.8, ease: "easeOut" }} />}
        {marks.map((k) => (
          <div key={k.label} className="absolute -top-5 -translate-x-1/2 text-[10.5px] text-ink-3 whitespace-nowrap" style={{ left: pos(k.at) }}>
            {k.label}
            <span className="absolute left-1/2 top-[18px] h-[11px] w-px bg-line-2" />
          </div>
        ))}
        {dots.map(({ m, min, stack }, i) => (
          <motion.span
            key={m.id}
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ delay: Math.min(i * 0.025, 0.5), type: "spring", stiffness: 500, damping: 26 }}
            title={`${m.invite_id ?? ""} ${KIND_LABEL[m.kind] ?? m.kind} · ${Math.max(0, Math.round(min))} min`}
            className={`absolute top-1/2 -mt-[5px] -ml-[5px] size-[10px] rounded-full ring-2 ring-paper ${tone(m)}`}
            style={{ left: pos(min), marginTop: -5 - Math.min(stack, 4) * 11 }}
          />
        ))}
        {nowMin !== null && (
          <div className="absolute -translate-x-1/2 top-[10px] text-[10.5px] font-medium text-forest whitespace-nowrap" style={{ left: pos(nowMin) }}>
            <span className="absolute left-1/2 -top-[16px] h-[12px] w-[1.5px] bg-forest" />
            now
          </div>
        )}
        <div className="absolute right-0 top-[10px] text-[10.5px] text-ink-3">2 h</div>
        <div className="absolute left-0 top-[10px] text-[10.5px] text-ink-3">0</div>
      </div>
    </Card>
  );
}

function fmtDur(min: number) {
  const m = Math.floor(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

function nextStep(i: Inv, t: Timing, vnow: number, hardStop: number): string {
  if (i.status) return "—";
  if (!i.last_sent_at) return "Sending…";
  const sent = new Date(i.last_sent_at).getTime();
  const at = (min: number) => Math.min(sent + min * 60_000, hardStop);
  const left = (ts: number) => Math.max(0, Math.round((ts - vnow) / 60_000));
  if (i.stage === "Offer sent" && !i.reminder_sent) return `Reminder in ${left(at(t.reminderAfterMin))} min`;
  return `Closes in ${left(at(t.silenceCloseMin))} min if silent`;
}

function Board({ invs, timing, vnow, hardStop, onOpen }: { invs: Inv[]; timing: Timing; vnow: number; hardStop: number; onOpen: (id: string) => void }) {
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto overflow-y-hidden">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11.5px] uppercase tracking-[0.06em] text-ink-3 border-b border-line bg-ivory/50">
              <th className="font-medium px-4 py-2.5">Invite</th>
              <th className="font-medium px-3 py-2.5">Creator</th>
              <th className="font-medium px-3 py-2.5">Status</th>
              <th className="font-medium px-3 py-2.5 text-right">Fee</th>
              <th className="font-medium px-3 py-2.5">Last activity</th>
              <th className="font-medium px-3 py-2.5">Next</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {invs.map((i, k) => (
              <motion.tr
                key={i.invite_id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(k * 0.03, 0.3) }}
                onClick={() => onOpen(i.invite_id)}
                className="border-b border-line last:border-0 hover:bg-ivory/70 cursor-pointer"
                data-testid={`row-${i.invite_id}`}
              >
                <td className="px-4 py-3 font-mono text-[12.5px] text-ink-2 whitespace-nowrap">{i.invite_id}</td>
                <td className="px-3 py-3 min-w-[180px]">
                  <div className="font-medium">{i.creator_name || i.creator_id}</div>
                  <div className="text-[12px] text-ink-3">{[i.niche, i.deliverables].filter(Boolean).join(" · ")}</div>
                </td>
                <td className="px-3 py-3" title={i.reason ?? undefined}>
                  <StatusBadge status={i.status} stage={i.stage} />
                  {i.reason && <div className="text-[11.5px] text-ink-3 mt-1 max-w-[260px] truncate">{i.reason}</div>}
                </td>
                <td className="px-3 py-3 text-right tabular whitespace-nowrap">
                  {i.status === "CONFIRMED" ? (
                    <span className="font-semibold text-ok">{rupees(i.agreed_fee)}</span>
                  ) : i.status ? (
                    <span className="text-ink-3">—</span>
                  ) : (
                    <span>{rupees(i.current_offer)} <span className="text-ink-3 text-[11.5px]">offered</span></span>
                  )}
                  <div className="text-[11px] text-ink-3">std {rupees(i.standard_fee)} · max {rupees(i.max_fee)}</div>
                </td>
                <td className="px-3 py-3 text-ink-2 whitespace-nowrap">{i.last_reply_at && (!i.last_sent_at || i.last_reply_at > i.last_sent_at) ? <>Replied {ago(i.last_reply_at, vnow)}</> : i.last_sent_at ? <>Emailed {ago(i.last_sent_at, vnow)}</> : "—"}</td>
                <td className="px-3 py-3 text-ink-2 whitespace-nowrap">{nextStep(i, timing, vnow, hardStop)}</td>
                <td className="pr-3 text-ink-3"><ChevronRight size={16} /></td>
              </motion.tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Review({ invs, msgs, onOpen }: { invs: Inv[]; msgs: Msg[]; onOpen: (id: string) => void }) {
  if (!invs.length) return <Card><Empty icon={<Flag size={22} />} title="Nothing to decide in this campaign">If a creator asks for exclusivity, ad-usage rights or other terms outside the brief, it shows up here and in your inbox as ESCALATION [INV-xxx].</Empty></Card>;
  return (
    <div className="grid gap-3">
      {invs.map((i) => {
        const reply = [...msgs].reverse().find((m) => m.invite_id === i.invite_id && m.direction === "in");
        return (
          <Card key={i.invite_id} className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[12.5px] text-ink-3">{i.invite_id}</span>
              <span className="font-medium">{i.creator_name}</span>
              <StatusBadge status={i.status} />
              <button onClick={() => onOpen(i.invite_id)} className="ml-auto text-[12.5px] text-forest hover:underline">Open conversation</button>
            </div>
            <div className="mt-2 text-[13.5px]"><span className="text-ink-3">Why: </span>{i.escalation_reason}</div>
            {reply && <blockquote className="mt-2 border-l-2 border-sage pl-3 text-[13px] text-ink-2 whitespace-pre-wrap">{reply.body}</blockquote>}
            <div className="mt-3 text-[12px] text-ink-3">Fee on the table {rupees(i.current_offer)} · approved max {rupees(i.max_fee)} · the creator was told you will reply in the [{i.invite_id}] thread.</div>
          </Card>
        );
      })}
    </div>
  );
}

function Summary({ d }: { d: Detail }) {
  const [copied, setCopied] = useState(false);
  const done = d.run.status === "done";
  const text = d.summary_lines.join("\n");
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card>
        <CardHead
          title={done ? "Creator outreach summary" : "Summary (in progress)"}
          hint={done ? "Exactly what the Brand Manager received." : "Sent automatically once every invitation is accounted for."}
          right={
            <button onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="inline-flex items-center gap-1.5 text-[12.5px] text-ink-2 hover:text-forest">
              {copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy"}
            </button>
          }
        />
        <pre className="mx-5 mb-5 rounded-lg bg-ink text-[#e8ece6] font-mono text-[13px] leading-[1.75] p-4 overflow-x-auto" data-testid="summary-lines">
          {d.summary_lines.map((l) => (
            <div key={l} className={l.includes("(in progress)") ? "text-[#8f988f]" : ""}>{l}</div>
          ))}
        </pre>
      </Card>
      <Card>
        <CardHead title="Sent to" hint="Accepted by Gmail for sending." />
        <ul className="px-5 pb-5 space-y-3">
          {d.summaries.length === 0 && <li className="text-ink-3 text-[13px]">Not sent yet.</li>}
          {d.summaries.map((s, k) => (
            <li key={k} className="text-[13px]">
              <div className="flex items-center gap-1.5"><Mail size={14} className="text-ink-3" />{s.to}</div>
              <div className="text-[12px] text-ink-3 mt-0.5">Subject: Creator outreach summary · {s.status === "sent" ? `sent ${istTime(s.sent_at, true)} IST` : s.status === "simulated" ? "simulated (not emailed)" : s.status}</div>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  offer: "Offer", reminder: "Reminder", clarification: "Clarification", max_offer: "Max-fee offer", confirm_request: "Confirm request", confirmation: "Confirmation",
  polite_no: "Polite no", answer: "Answer", holding: "Holding reply", escalation: "Escalation", summary: "Summary", reply: "Creator reply", file_error: "File rejected",
};

function Emails({ msgs }: { msgs: Msg[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (!msgs.length) return <Card><Empty title="No emails yet" /></Card>;
  return (
    <Card className="divide-y divide-line">
      {msgs.map((m) => (
        <div key={m.id}>
          <button onClick={() => setOpenId(openId === m.id ? null : m.id)} className="w-full text-left grid grid-cols-[22px_minmax(0,1fr)_auto] gap-3 items-center px-4 py-2.5 hover:bg-ivory/70">
            {m.direction === "in" ? <ArrowDownLeft size={15} className="text-live" /> : <ArrowUpRight size={15} className={m.audience === "manager" ? "text-esc" : "text-forest"} />}
            <span className="min-w-0">
              <span className="block truncate text-[13px]"><span className="text-ink-3 font-mono text-[12px] mr-2">{m.invite_id ?? "—"}</span>{m.subject}</span>
              <span className="block truncate text-[12px] text-ink-3">{KIND_LABEL[m.kind] ?? m.kind} · {m.direction === "in" ? `from ${m.from}` : `to ${m.to}`}{m.error ? ` · ${m.error}` : ""}</span>
            </span>
            <span className="text-[12px] text-ink-3 whitespace-nowrap">{m.status === "queued" ? "queued" : m.status === "failed" ? <span className="text-no">failed</span> : istTime(m.at)}</span>
          </button>
          {openId === m.id && <pre className="px-12 pb-4 text-[12.5px] text-ink-2 whitespace-pre-wrap font-sans">{m.body}</pre>}
        </div>
      ))}
    </Card>
  );
}

function Timeline({ events, now }: { events: Ev[]; now: number }) {
  if (!events.length) return <Card><Empty title="Nothing yet" /></Card>;
  return (
    <Card className="p-5">
      <ol className="relative border-l border-line ml-2 space-y-4">
        <AnimatePresence initial={false}>
          {events.map((e) => (
            <motion.li
              key={`${e.at}-${e.type}-${e.message}`}
              layout
              initial={{ opacity: 0, x: -8, filter: "blur(4px)" }}
              animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
              transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
              className="pl-5 relative"
            >
              <span className={`absolute -left-[5px] top-1.5 size-2.5 rounded-full ring-4 ring-paper ${dot(e.type)}`} />
              <div className="text-[13px]">{e.message}</div>
              <div className="text-[11.5px] text-ink-3 mt-0.5">{istTime(e.at, true)} · {ago(e.at, now)}</div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </Card>
  );
}
const dot = (t: string) =>
  t === "closed" ? "bg-ok" : t.includes("fail") || t === "bounce" || t === "unmatched" || t === "inbox_error" ? "bg-no" : t === "ai_call" ? "bg-sage" : t === "suppressed" ? "bg-quiet" : "bg-live";

function Drawer({ inv, d, sim, next, onClose, onChange }: { inv: Inv; d: Detail; sim: boolean; next: string; onClose: () => void; onChange: () => void }) {
  const msgs = d.messages.filter((m) => m.invite_id === inv.invite_id);
  const evs = d.events.filter((e) => e.invite_id === inv.invite_id && e.type !== "ai_call");
  // Pair each creator reply with what was recorded about it: the k-th reply ↔ the k-th decision that
  // carries a reading, and the k-th AI call. All from the event log; nothing is inferred.
  const chron = [...d.events].filter((e) => e.invite_id === inv.invite_id).reverse();
  const readings = chron.filter((e) => (e.type === "decision" || e.type === "closed") && e.detail?.reading);
  const aiCalls = chron.filter((e) => e.type === "ai_call");
  // Clock-driven closes (no response, hard stop, undeliverable) come last; reminders already show as emails.
  const timerSteps = chron.filter((e) => e.type === "closed" && !e.detail?.reading);
  let k = 0;
  const trace = msgs.map((m) => {
    if (m.direction !== "in") return { m };
    const i = k++;
    return { m, decision: readings[i] ?? null, ai: aiCalls.length === readings.length ? aiCalls[i] ?? null : null };
  });
  // The highest fee the creator named: the far end of the negotiation.
  const named = readings.map((e) => e.detail?.reading?.fee).filter((f): f is number => typeof f === "number");
  const asked = named.length ? Math.max(...named) : null;
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-ink/20" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.aside
        className="fixed right-0 top-0 z-50 h-dvh w-full max-w-[560px] bg-paper shadow-[var(--shadow-pop)] flex flex-col"
        initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 36 }}
        role="dialog" aria-label={`${inv.invite_id} details`}
      >
        <div className="flex items-start gap-3 px-5 py-4 border-b border-line">
          <div className="min-w-0">
            <div className="font-mono text-[12px] text-ink-3">{inv.invite_id}</div>
            <div className="text-[17px] font-semibold">{inv.creator_name || inv.creator_id}</div>
            <div className="text-[12.5px] text-ink-3">{inv.creator_email} · {inv.niche || "—"}</div>
          </div>
          <button onClick={onClose} className="ml-auto rounded-md p-1.5 hover:bg-ivory" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={inv.status} stage={inv.stage} />
            {inv.reason && <span className="text-[12.5px] text-ink-2">{inv.reason}</span>}
          </div>

          <FeeRange std={inv.standard_fee} max={inv.max_fee} offer={inv.status ? null : inv.current_offer} agreed={inv.status === "CONFIRMED" ? inv.agreed_fee : null} asked={asked} />

          <dl className="grid grid-cols-3 gap-2 text-[12.5px]">
            <Fact k="Deliverables" v={inv.deliverables} wide />
            <Fact k="Post by" v={inv.post_deadline} />
          </dl>

          <section>
            <div className="flex items-baseline justify-between mb-2">
              <h3 className="text-[12px] uppercase tracking-[0.08em] text-ink-3">Negotiation trace</h3>
              <span className="text-[11px] text-ink-3">AI reads · code decides</span>
            </div>
            {trace.length === 0 && <div className="text-ink-3 text-[13px]">No emails yet.</div>}
            <ol className="relative space-y-3 before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-px before:bg-line">
              {trace.map(({ m, decision, ai }) => (
                <li key={m.id} className="relative pl-8">
                  <span className={`absolute left-[6px] top-3 size-[11px] rounded-full ring-4 ring-paper ${m.direction === "in" ? "bg-live" : m.audience === "manager" ? "bg-esc" : m.kind === "confirmation" ? "bg-ok" : "bg-forest"}`} />
                  <div className={`rounded-xl border p-3 ${m.direction === "in" ? "bg-live-bg/40 border-[#d6e3ec]" : m.audience === "manager" ? "bg-esc-bg/40 border-[#f0dcc0]" : "bg-paper border-line"}`}>
                    <div className="flex items-center gap-2 text-[11.5px] text-ink-3 mb-1">
                      <span className="font-medium text-ink-2">{m.direction === "in" ? "Creator replied" : m.audience === "manager" ? "To Brand Manager" : `Desk · ${KIND_LABEL[m.kind] ?? m.kind}`}</span>
                      <span className="ml-auto tabular">{m.status === "queued" ? "sending…" : m.status === "failed" ? "not sent" : istTime(m.at)}</span>
                    </div>
                    {m.direction === "in" ? (
                      <div className="text-[13px] whitespace-pre-wrap text-ink">{m.body}</div>
                    ) : (
                      <details className="group">
                        <summary className="cursor-pointer list-none text-[13px] text-ink">
                          {keyLine(m.body)} <span className="text-[11.5px] text-ink-3 group-open:hidden">· show email</span>
                        </summary>
                        <div className="mt-2 text-[12.5px] whitespace-pre-wrap text-ink-2 border-t border-line pt-2">{m.body.replace(/\n—\nIf you'd prefer[\s\S]*$/, "")}</div>
                      </details>
                    )}
                  </div>
                  {decision?.detail?.reading && <ReadingCard r={decision.detail.reading} why={decision.message.replace(`${inv.invite_id}: `, "")} model={ai?.detail?.ok ? ai.detail.model ?? null : null} max={inv.max_fee} />}
                </li>
              ))}
              {timerSteps.map((e, k) => (
                <li key={`t${k}`} className="relative pl-8">
                  <span className="absolute left-[7px] top-1.5 size-[9px] rounded-full ring-4 ring-paper bg-quiet" />
                  <div className="text-[12.5px] text-ink-2"><span className="text-ink-3 tabular mr-1.5">{istTime(e.at)}</span>Clock: {e.message.replace(`${inv.invite_id}: `, "")}</div>
                </li>
              ))}
            </ol>
          </section>

          <div className={`rounded-xl border px-4 py-3 text-[13px] ${inv.status ? "border-line bg-ivory/60" : "border-sage-100 bg-forest-50/60"}`}>
            {inv.status ? (
              <><span className="text-ink-3">Final status: </span><span className="font-medium">{inv.status}</span>{inv.status === "CONFIRMED" && <> at <span className="font-medium tabular">{rupees(inv.agreed_fee)}</span></>}{inv.reason && <span className="text-ink-2"> · {inv.reason}</span>}</>
            ) : (
              <><span className="text-ink-3">Next scheduled step: </span><span className="font-medium">{next}</span></>
            )}
          </div>

          {sim && !inv.status && <Composer runId={d.run.id} inviteId={inv.invite_id} onSent={onChange} />}

          {evs.length > 0 && (
            <details className="text-[12.5px] text-ink-2">
              <summary className="cursor-pointer text-ink-3 hover:text-ink-2">Full event log ({evs.length})</summary>
              <ul className="mt-2 space-y-1.5">
                {[...evs].reverse().map((e, k) => (
                  <li key={k} className="flex gap-2"><span className="text-ink-3 tabular w-14 shrink-0">{istTime(e.at)}</span><span>{e.message.replace(`${inv.invite_id}: `, "")}</span></li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </motion.aside>
    </>
  );
}

/** The line of one of our emails that carries its point: the fee if there is one, else the first sentence. */
function keyLine(body: string): string {
  const lines = body.split("\n").map((l) => l.trim()).filter((l) => l && !/^(hi|hello|dear)\b/i.test(l));
  const money = lines.find((l) => /₹/.test(l) && !/^(warm regards|glowleaf)/i.test(l));
  return (money ?? lines[0] ?? "").slice(0, 140);
}

const INTENT_LABEL: Record<string, string> = {
  accept: "Yes to the fee on the table",
  counter: "Asked for a different fee",
  decline: "No",
  question: "Asked a question",
  unclear: "Unclear",
  opt_out: "Asked not to be emailed",
};
const OOS_TEXT: Record<string, string> = {
  exclusivity: "exclusivity", usage_rights: "ad-usage rights", advance_payment: "advance payment",
  deadline_change: "deadline change", deliverables_change: "deliverables change", other_terms: "other terms",
};

/** What the reader recorded about one reply, and what the rules then did with it. */
function ReadingCard({ r, why, model, max }: { r: Reading; why: string; model: string | null; max: number }) {
  const chips: string[] = [INTENT_LABEL[r.intent] ?? r.intent];
  if (r.fee) chips.push(`fee named ${rupees(r.fee)}`);
  if (r.fee && r.commitment !== "none") chips.push(r.commitment === "firm" ? "committed" : "not committed yet");
  for (const o of r.out_of_scope) chips.push(`asks for ${OOS_TEXT[o.kind] ?? o.kind}`);
  if (r.questions.length && r.intent !== "question") chips.push(`also asks: ${r.questions.join(", ")}`);
  return (
    <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2 text-[12px]">
      <div className="rounded-lg border border-line bg-paper px-3 py-2">
        <div className="text-[10.5px] uppercase tracking-[0.08em] text-ink-3 mb-1">
          {r.source === "ai" ? `AI read it${model ? ` · ${model.replace(/\s*\(after.*\)$/, "")}` : ""}` : "Rules backup read it"}
        </div>
        <div className="flex flex-wrap gap-1">
          {chips.map((c) => <span key={c} className="rounded-md bg-ivory px-1.5 py-0.5 text-ink-2">{c}</span>)}
        </div>
        {r.source === "ai" && <div className="mt-1 text-[11px] text-ink-3 tabular">Model confidence {Math.round(r.confidence * 100)}%{r.confidence < 0.6 ? " · below 60%, so not acted on as a yes or a fee" : ""}</div>}
        {r.note && <div className="mt-1 text-[11px] text-ink-3">{r.note}</div>}
      </div>
      <div className="rounded-lg border border-sage-100 bg-forest-50/50 px-3 py-2">
        <div className="text-[10.5px] uppercase tracking-[0.08em] text-forest mb-1">Rules decided</div>
        {r.fee !== null && (
          <div className={`mb-1 tabular ${r.fee <= max ? "text-ok" : "text-esc"}`}>
            {r.fee <= max ? "✓" : "✕"} {rupees(r.fee)} {r.fee <= max ? "is within" : "is above"} the approved max ({rupees(max)})
          </div>
        )}
        <div className="text-ink-2">{why}</div>
      </div>
    </div>
  );
}

/** Where the money sits: standard → approved max, with the offer, any agreed fee and the creator's latest ask. */
function FeeRange({ std, max, offer, agreed, asked }: { std: number; max: number; offer: number | null; agreed: number | null; asked: number | null }) {
  const hi = Math.max(max, asked ?? 0) * 1.06;
  const lo = std * 0.94;
  const x = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))}%`;
  const pins = [
    offer !== null && { v: offer, label: `Offer ${rupees(offer)}`, cls: "bg-forest" },
    agreed !== null && { v: agreed, label: `Agreed ${rupees(agreed)}`, cls: "bg-ok" },
    asked !== null && asked !== agreed && asked !== offer && { v: asked, label: `Asked ${rupees(asked)}`, cls: asked > max ? "bg-esc" : "bg-live" },
  ].filter(Boolean) as { v: number; label: string; cls: string }[];
  return (
    <div className="rounded-xl border border-line bg-ivory/50 px-4 pt-3 pb-4">
      <div className="flex items-baseline justify-between text-[11.5px] text-ink-3">
        <span>Fee range</span>
        <span>approved max is for the Brand Manager only; never sent to the creator</span>
      </div>
      <div className="relative mt-7 h-2 rounded-full bg-line/70">
        <div className="absolute inset-y-0 rounded-full bg-sage/60" style={{ left: x(std), width: `calc(${x(max)} - ${x(std)})` }} />
        {pins.map((p, i) => (
          <div key={p.label} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ left: x(p.v) }}>
            <span className={`block size-3 rounded-full ring-2 ring-paper ${p.cls}`} />
            <span className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-medium text-ink ${i % 2 ? "top-4" : "-top-5"}`}>{p.label}</span>
          </div>
        ))}
      </div>
      <div className="relative mt-2 h-4 text-[11px] text-ink-3 tabular">
        <span className="absolute -translate-x-1/2" style={{ left: x(std) }}>std {rupees(std)}</span>
        <span className="absolute -translate-x-1/2" style={{ left: x(max) }}>max {rupees(max)}</span>
      </div>
    </div>
  );
}

function Fact({ k, v, note, strong, wide }: { k: string; v: string; note?: string; strong?: boolean; wide?: boolean }) {
  return (
    <div className={`rounded-lg bg-ivory/70 border border-line px-3 py-2 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-ink-3 text-[11.5px]">{k}</dt>
      <dd className={`tabular ${strong ? "font-semibold text-ink" : "text-ink"}`}>{v}</dd>
      {note && <dd className="text-[10.5px] text-ink-3">{note}</dd>}
    </div>
  );
}

const QUICK = ["Yes, happy to do it!", "I'll do it for 12k.", "Could you do 13,000?", "My rate is ₹20,000. I have 200k followers.", "Yes, but this can't be exclusive.", "When is the posting deadline?", "Hmm, not sure yet.", "Please stop emailing me."];

function Composer({ runId, inviteId, onSent }: { runId: string; inviteId: string; onSent: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/sim/reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run_id: runId, invite_id: inviteId, text }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!j.ok) return setErr(j.message ?? "Couldn't send.");
    setText("");
    onSent();
  }
  return (
    <section className="rounded-xl border border-[#e2d9ee] bg-[#f8f5fb] p-3">
      <div className="text-[12px] font-medium text-[#5b4a7a] mb-2">Simulate the creator&apos;s reply</div>
      <div className="flex flex-wrap gap-1.5 mb-2">
        {QUICK.map((q) => (
          <button key={q} onClick={() => setText(q)} className="rounded-full border border-[#e2d9ee] bg-paper px-2.5 h-7 text-[12px] text-ink-2 hover:border-[#c9b8de]">{q}</button>
        ))}
      </div>
      <div className="flex gap-2">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Type a reply in the creator's own words…" className="flex-1 resize-none rounded-lg border border-line bg-paper px-3 py-2 text-[13px] outline-none focus:border-sage" />
        <button onClick={send} disabled={busy || !text.trim()} className="self-end inline-flex items-center gap-1.5 rounded-lg bg-forest text-white h-9 px-3 text-[13px] disabled:opacity-50">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}Reply
        </button>
      </div>
      {err && <div className="text-no text-[12px] mt-1.5">{err}</div>}
    </section>
  );
}

function SimClock({ runId, onDone }: { runId: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const go = useMemo(() => async (minutes: number) => {
    setBusy(true);
    await fetch("/api/sim/advance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run_id: runId, minutes }) }).catch(() => {});
    setBusy(false);
    onDone();
  }, [runId, onDone]);
  return (
    <div className="flex items-center gap-2">
      {[30, 60].map((m) => (
        <button key={m} onClick={() => go(m)} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-[#e2d9ee] bg-[#f8f5fb] text-[#5b4a7a] h-9 px-3 text-[13px] hover:border-[#c9b8de] disabled:opacity-50">
          <FastForward size={14} />+{m} min
        </button>
      ))}
    </div>
  );
}
