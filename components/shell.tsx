"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { Activity, BookOpen, Inbox, LayoutGrid, Megaphone } from "lucide-react";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutGrid },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/review", label: "Needs review", icon: Inbox, badge: true },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/how-it-works", label: "How it works", icon: BookOpen },
];

type Health = { ok: boolean; email?: string; clock?: { healthy: boolean }; reply_reader?: string };

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [health, setHealth] = useState<Health | null>(null);
  const [review, setReview] = useState<number>(0);

  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch("/api/health").then((r) => r.json()).then((h) => alive && setHealth(h)).catch(() => {});
      fetch("/api/review").then((r) => r.json()).then((j) => alive && setReview(j?.count ?? 0)).catch(() => {});
    };
    load();
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, [path]);

  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href) || (href === "/campaigns" && path.startsWith("/runs")));

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[232px_1fr]">
      <aside className="hidden lg:flex flex-col border-r border-line bg-paper/60 sticky top-0 h-dvh">
        <Link href="/" className="flex items-center gap-2.5 px-5 h-16 border-b border-line">
          <Mark />
          <span className="leading-tight">
            <span className="block font-display text-[23px] tracking-tight text-forest">Glowleaf</span>
            <span className="block text-[11px] uppercase tracking-[0.14em] text-ink-3 -mt-0.5">Creator Desk</span>
          </span>
        </Link>
        <nav className="flex-1 px-3 py-4 space-y-0.5">
          {NAV.map(({ href, label, icon: Icon, badge }) => (
            <Link
              key={href}
              href={href}
              className={`group relative flex items-center gap-2.5 rounded-lg px-3 h-9 text-[13.5px] transition-colors ${
                active(href) ? "text-forest font-medium" : "text-ink-2 hover:bg-ivory hover:text-ink"
              }`}
            >
              {active(href) && (
                <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-lg bg-forest-50 ring-1 ring-sage-100" transition={{ type: "spring", stiffness: 420, damping: 34 }}>
                  <span className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-full bg-forest" />
                </motion.span>
              )}
              <Icon size={16} strokeWidth={1.8} className={`relative ${active(href) ? "text-forest" : "text-ink-3 group-hover:text-ink-2"}`} />
              <span className="relative flex-1">{label}</span>
              {badge && review > 0 && (
                <span className="relative tabular min-w-5 h-5 px-1.5 rounded-full bg-esc-bg text-esc text-[11px] font-semibold grid place-items-center">{review}</span>
              )}
            </Link>
          ))}
        </nav>
        <SystemStatus health={health} />
      </aside>

      <header className="lg:hidden sticky top-0 z-30 bg-paper/90 backdrop-blur border-b border-line">
        <div className="flex items-center gap-2 px-4 h-14">
          <Mark />
          <span className="font-display text-[19px] text-forest">Glowleaf</span>
          <span className="text-[11px] uppercase tracking-[0.14em] text-ink-3">Creator Desk</span>
          <span className="ml-auto"><Dot ok={!!health?.ok} /></span>
        </div>
        <nav className="flex gap-1 px-3 pb-2 overflow-x-auto">
          {NAV.map(({ href, label, badge }) => (
            <Link key={href} href={href} className={`shrink-0 rounded-full px-3 h-8 grid place-items-center text-[13px] ${active(href) ? "bg-forest text-white" : "bg-ivory text-ink-2"}`}>
              <span>{label}{badge && review > 0 ? ` · ${review}` : ""}</span>
            </Link>
          ))}
        </nav>
      </header>

      <main className="min-w-0">{children}</main>
    </div>
  );
}

function Mark() {
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
      <rect width="26" height="26" rx="7" fill="#24483B" />
      <path d="M7.5 17.5c0-6 4.5-9.5 11-10-0.4 6.6-4 10.8-10 10.8" fill="none" stroke="#A9BBA5" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M8.2 18.2 14.5 11.5" stroke="#F7F7F2" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function Dot({ ok }: { ok: boolean }) {
  return <span className={`inline-block size-2 rounded-full ${ok ? "bg-ok live-dot" : "bg-esc"}`} />;
}

function SystemStatus({ health }: { health: Health | null }) {
  const rows = [
    { label: "Email", ok: health?.email === "connected", text: health ? (health.email === "connected" ? "Connected" : health.email === "not_configured" ? "Not connected" : "Needs attention") : "…" },
    { label: "Clock", ok: !!health?.clock?.healthy, text: health ? (health.clock?.healthy ? "Running" : "Waiting") : "…" },
    { label: "Reader", ok: !!health?.reply_reader?.startsWith("AI"), text: health ? (health.reply_reader?.startsWith("AI") ? "AI + rules" : "Rules only") : "…" },
  ];
  return (
    <div className="m-3 rounded-xl border border-line bg-paper p-3">
      <div className="text-[11px] uppercase tracking-[0.12em] text-ink-3 mb-2">System</div>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between text-[12.5px]">
            <span className="text-ink-2">{r.label}</span>
            <span className="flex items-center gap-1.5 text-ink">
              <span className={`size-1.5 rounded-full ${r.ok ? "bg-ok" : "bg-esc"}`} />
              {r.text}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
