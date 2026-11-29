import { CheckCircle2, CircleDashed, CircleSlash, Clock3, Flag } from "lucide-react";

// Small shared pieces. Status colours are the same everywhere in the app.

export type Status = "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED" | null;

export const STATUS_META = {
  CONFIRMED: { label: "Confirmed", cls: "bg-ok-bg text-ok", bar: "bg-ok", icon: CheckCircle2 },
  DECLINED: { label: "Declined", cls: "bg-no-bg text-no", bar: "bg-no", icon: CircleSlash },
  NO_RESPONSE: { label: "No response", cls: "bg-quiet-bg text-quiet", bar: "bg-[#a3a8a2]", icon: Clock3 },
  ESCALATED: { label: "Escalated", cls: "bg-esc-bg text-esc", bar: "bg-esc", icon: Flag },
  OPEN: { label: "In progress", cls: "bg-live-bg text-live", bar: "bg-live/35", icon: CircleDashed },
} as const;

export function StatusBadge({ status, stage }: { status: Status; stage?: string }) {
  const m = STATUS_META[status ?? "OPEN"];
  const Icon = m.icon;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full pl-1.5 pr-2.5 h-6 text-[12px] font-medium whitespace-nowrap ${m.cls}`}>
      <Icon size={13} strokeWidth={2.2} />
      {status ? m.label : stage ?? m.label}
    </span>
  );
}

export function ModeBadge({ mode }: { mode: "live" | "simulation" | string }) {
  return mode === "simulation" ? (
    <span className="inline-flex items-center rounded-md h-5 px-1.5 text-[11px] font-semibold tracking-wide uppercase bg-[#efe9f6] text-[#5b4a7a] border border-[#e2d9ee]">Simulation</span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-md h-5 px-1.5 text-[11px] font-semibold tracking-wide uppercase bg-forest-50 text-forest border border-sage-100">
      <span className="size-1.5 rounded-full bg-ok" />
      Live email
    </span>
  );
}

export function Card({ children, className = "", style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return <section style={style} className={`rounded-[var(--radius-card)] border border-line bg-paper shadow-[var(--shadow-card)] ${className}`}>{children}</section>;
}

export function CardHead({ title, hint, right }: { title: string; hint?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-5 pt-4 pb-3">
      <div className="min-w-0">
        <h2 className="text-[14.5px] font-semibold tracking-[-0.005em]">{title}</h2>
        {hint && <p className="text-[12.5px] text-ink-3 mt-0.5">{hint}</p>}
      </div>
      {right && <div className="ml-auto shrink-0">{right}</div>}
    </div>
  );
}

export function PageHead({ title, sub, right, eyebrow }: { title: string; sub?: React.ReactNode; right?: React.ReactNode; eyebrow?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-6">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1.5">{eyebrow}</div>}
        <h1 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] leading-tight">{title}</h1>
        {sub && <p className="text-ink-2 mt-1 max-w-[70ch]">{sub}</p>}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
}

export function Page({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-10 py-6 lg:py-9">{children}</div>;
}

/** One bar split by outcome; the open part is hatched. */
export function OutcomeBar({ counts, total, height = 8 }: { counts: Record<string, number>; total: number; height?: number }) {
  const order = ["CONFIRMED", "ESCALATED", "DECLINED", "NO_RESPONSE", "OPEN"] as const;
  return (
    <div className="flex w-full overflow-hidden rounded-full bg-ivory" style={{ height }}>
      {order.map((k) => {
        const n = counts[k] ?? 0;
        if (!n || !total) return null;
        return <div key={k} className={`${STATUS_META[k].bar} transition-[width] duration-700 ease-out`} style={{ width: `${(n / total) * 100}%` }} title={`${STATUS_META[k].label}: ${n}`} />;
      })}
    </div>
  );
}

export function Legend({ counts }: { counts: Record<string, number> }) {
  const order = ["CONFIRMED", "ESCALATED", "DECLINED", "NO_RESPONSE", "OPEN"] as const;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-2">
      {order.map((k) => (
        <li key={k} className="flex items-center gap-1.5">
          <span className={`size-2 rounded-[3px] ${STATUS_META[k].bar}`} />
          {STATUS_META[k].label}
          <span className="tabular font-semibold text-ink">{counts[k] ?? 0}</span>
        </li>
      ))}
    </ul>
  );
}

export const rupees = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `₹${Math.round(n).toLocaleString("en-IN")}`);

export function istTime(iso: string | null | undefined, withDate = false) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", ...(withDate ? { day: "numeric", month: "short" } : {}) });
}

export function ago(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${m % 60} min ago`;
  return `${Math.floor(h / 24)} d ago`;
}

export function Empty({ title, children, icon }: { title: string; children?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center px-6 py-12">
      {icon && <div className="mb-3 text-sage">{icon}</div>}
      <div className="font-medium">{title}</div>
      {children && <div className="text-ink-3 text-[13px] mt-1 max-w-[46ch]">{children}</div>}
    </div>
  );
}
