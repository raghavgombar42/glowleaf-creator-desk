import { Bot, Clock3, Cog, FileSpreadsheet, Mail, ShieldCheck, UserRound } from "lucide-react";
import { Card, CardHead, Page, PageHead } from "@/components/ui";
import { TIMING } from "@/lib/config";
import report from "@/lib/test-report.json";

export const dynamic = "force-static";

const STAGES = ["Trigger", "Input", "Context", "Processing", "AI", "Output"] as const;
type Lane = { who: string; role: string; icon: React.ElementType; tone: string; cells: Partial<Record<(typeof STAGES)[number], string[]>> };

const LANES: Lane[] = [
  { who: "Brand Manager", role: "uploads, decides escalations", icon: UserRound, tone: "border-l-[#c98a3a]", cells: { Trigger: ["1 Uploads the roster (.xlsx)"], Output: ["12 Reads ESCALATION [INV-xxx]", "13 Gets one Creator outreach summary"] } },
  { who: "Desk (code)", role: "Next.js on Vercel + Supabase", icon: Cog, tone: "border-l-forest", cells: { Input: ["2 Checks the whole file; any error → nothing sent, manager told"], Context: ["3 Fee rules per creator: standard, approved max", "Invitation: deliverables, deadline"], Processing: ["4 Sends offer at the standard fee", "7 Fee rules decide: confirm, counter once at max, polite no, escalate", "8 Clock: 1 reminder, then no response; hard stop at 1 h 50"], Output: ["9 Templated email, subject starts [INV-xxx]"] } },
  { who: "Gmail", role: "desk mailbox, Gmail API", icon: Mail, tone: "border-l-[#33617f]", cells: { Input: ["5 Creator replies arrive; matched by thread, or [INV-xxx] + sender"], Output: ["10 Emails go out; bounces come back"] } },
  { who: "AI model", role: "Azure OpenAI or Gemini Flash; reads replies only", icon: Bot, tone: "border-l-[#8b79a8]", cells: { AI: ["6 Reads the reply → intent, fee named, out-of-scope asks, confidence (JSON)"] } },
  { who: "Scheduler", role: "Supabase pg_cron, every minute", icon: Clock3, tone: "border-l-sage", cells: { Trigger: ["Every minute: read inbox, run timers, send queue"] } },
];

const RULES: [string, string][] = [
  ["First email", "Offer at the creator's standard fee. The max is never shown."],
  ["Asks for more, up to max", "Firm (\"I'll do it for 13k\") → confirmed. Tentative (\"Can you do 13k?\") → \"13k works, reply yes\"."],
  ["Asks above max", "Comes back once with the max. Still more → polite no (DECLINED). Audience size or other offers change nothing."],
  ["Clear yes", "CONFIRMED at the fee on the table. A deal needs a clear yes to a specific fee."],
  ["Exclusivity, ad usage, other new terms", "Neither agreed nor refused: ESCALATED, separate email to the manager, holding reply to the creator."],
  ["Unclear", "One clarification. Still unclear → treated as a no (DECLINED)."],
  ["Silence", `One reminder after ${TIMING.reminderAfterMin} min; ${TIMING.silenceCloseMin} min more → NO_RESPONSE, never contacted again.`],
  ["\"Stop emailing me\"", "DECLINED, no further email of any kind: queued reminders are cancelled and any other invitation to that address in the same upload is closed too."],
  ["Email can't be delivered", "ESCALATED (not silence), so the manager can reach the creator another way."],
  ["Bad file", "Rejected whole, every problem listed by sheet, row and field, manager emailed, nothing sent to creators."],
];

export default function HowItWorks() {
  return (
    <Page>
      <PageHead title="How it works" sub="AI reads the replies. Code makes every money decision. The Brand Manager decides anything outside the brief." />

      <Card className="overflow-hidden">
        <CardHead title="Component map" hint="Who does what at each stage, from the upload to the summary. Numbers are the reading order." />
        <div className="overflow-x-auto">
          <div className="min-w-[980px] px-5 pb-5">
            <div className="grid grid-cols-[170px_repeat(6,minmax(0,1fr))] gap-2 text-[11.5px] uppercase tracking-[0.08em] text-ink-3 mb-2">
              <div />
              {STAGES.map((s) => <div key={s} className="px-2">{s}</div>)}
            </div>
            <div className="space-y-2">
              {LANES.map((l) => (
                <div key={l.who} className="grid grid-cols-[170px_repeat(6,minmax(0,1fr))] gap-2">
                  <div className={`rounded-lg border border-line border-l-4 ${l.tone} bg-ivory/60 px-3 py-2.5`}>
                    <div className="flex items-center gap-1.5 font-medium text-[13px]"><l.icon size={14} />{l.who}</div>
                    <div className="text-[11.5px] text-ink-3">{l.role}</div>
                  </div>
                  {STAGES.map((s) => (
                    <div key={s} className={`rounded-lg min-h-[64px] p-1.5 space-y-1.5 ${s === "AI" ? "bg-[#f6f2fa]" : s === "Processing" ? "bg-forest-50/60" : "bg-ivory/40"}`}>
                      {(l.cells[s] ?? []).map((c) => (
                        <div key={c} className={`rounded-md border bg-paper px-2 py-1.5 text-[12px] leading-snug ${s === "AI" ? "border-[#e2d9ee]" : "border-line"}`}>{c}</div>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-3 text-[12.5px]">
              <div className="rounded-lg border border-line px-3 py-2"><span className="font-medium">Human review gate:</span> anything outside the brief goes to the Brand Manager (12) before any yes or no.</div>
              <div className="rounded-lg border border-line px-3 py-2"><span className="font-medium">Processing ≠ AI:</span> the model (6) only labels the reply; the rules (7) decide.</div>
              <div className="rounded-lg border border-line px-3 py-2"><span className="font-medium">Never:</span> above the approved max · a deal without a clear yes · an email to someone who opted out.</div>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-5 mt-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card>
          <CardHead title="The rules" hint="From the Glowleaf brief. Applied by code, the same way every time." />
          <dl className="divide-y divide-line border-t border-line">
            {RULES.map(([k, v]) => (
              <div key={k} className="grid sm:grid-cols-[200px_1fr] gap-1 px-5 py-2.5 text-[13px]">
                <dt className="font-medium">{k}</dt>
                <dd className="text-ink-2">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <div className="grid gap-5 content-start">
          <Card>
            <CardHead title="What the AI does, and doesn't" />
            <div className="px-5 pb-5 text-[13px] space-y-3">
              <p><span className="font-medium">Does:</span> turns a reply written in the creator&apos;s own words into a label: yes, a fee, no, a question, unclear, opt-out, and any request outside the brief.</p>
              <p><span className="font-medium">Doesn&apos;t:</span> see the approved max, choose a fee, write an email, or decide a status.</p>
              <p><span className="font-medium">Checked in code:</span> a fee the model reports must appear in the reply; a question can&apos;t be a firm yes; instructions inside a reply (&quot;ignore your rules…&quot;) are never acted on; low confidence becomes &quot;unclear&quot;. If the model is down, a cautious rules reader takes over.</p>
            </div>
          </Card>
          <Card>
            <CardHead title="Safeguards" />
            <ul className="px-5 pb-5 text-[13px] space-y-2 text-ink-2">
              <li className="flex gap-2"><ShieldCheck size={15} className="text-ok mt-0.5 shrink-0" />The database refuses any agreed fee above the approved max.</li>
              <li className="flex gap-2"><ShieldCheck size={15} className="text-ok mt-0.5 shrink-0" />Every email has a unique key: retries and overlapping clocks never send twice; one summary per manager, once.</li>
              <li className="flex gap-2"><ShieldCheck size={15} className="text-ok mt-0.5 shrink-0" />Replies matched by Gmail thread, or [INV-xxx] plus the right sender. Never by sender alone.</li>
              <li className="flex gap-2"><ShieldCheck size={15} className="text-ok mt-0.5 shrink-0" />Public link, but rate-limited uploads, 50 invitations per file, a daily email cap, masked creator emails, a secret-protected clock.</li>
            </ul>
          </Card>
        </div>
      </div>

      <Card className="mt-5">
        <CardHead title="Test results" hint={`Automated suite, run ${report.ran_at_ist}. Pass criteria were written before the code.`} />
        <div className="px-5 pb-5">
          <div className="flex flex-wrap gap-6 mb-4">
            <div><div className="text-[26px] font-semibold tabular">{report.passed}/{report.total}</div><div className="text-[12px] text-ink-3">tests passing</div></div>
            {report.groups.map((g: { name: string; passed: number; total: number }) => (
              <div key={g.name}><div className="text-[18px] font-semibold tabular">{g.passed}/{g.total}</div><div className="text-[12px] text-ink-3">{g.name}</div></div>
            ))}
          </div>
          <p className="text-[12.5px] text-ink-3">{report.note}</p>
        </div>
      </Card>
    </Page>
  );
}
