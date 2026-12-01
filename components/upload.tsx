"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, ArrowRight, CheckCircle2, Download, FileSpreadsheet, FlaskConical, Loader2, Mail, UploadCloud, XCircle } from "lucide-react";

type Issue = { sheet?: string; row?: number; field?: string; message: string };
type Result =
  | { ok: true; status: "accepted" | "duplicate"; run_id: string; message: string; invitations?: { invite_id: string; creator: string; status: string }[]; warnings?: Issue[]; dashboard_url: string }
  | { ok: false; status: string; message: string; errors?: Issue[]; warnings?: Issue[]; manager_notified?: string[]; manager_notify_failed?: string[] };

export function Upload({ liveReady }: { liveReady: boolean }) {
  const [mode, setMode] = useState<"live" | "simulation">(liveReady ? "live" : "simulation");
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const inFlight = useRef<string | null>(null);

  // Choosing a file starts the run straight away (the whole file is checked first, and the
  // same file twice is recognised as a duplicate), so a person or a test script needs one step.
  async function start(f: File | null) {
    if (!f) return input.current?.click();
    const key = `${f.name}:${f.size}:${f.lastModified}:${mode}`;
    if (inFlight.current === key) return;
    inFlight.current = key;
    setBusy(true);
    setRes(null);
    const fd = new FormData();
    fd.append("file", f);
    fd.append("mode", mode);
    try {
      const r = await fetch("/api/upload", { method: "POST", body: fd });
      const j = (await r.json()) as Result;
      setRes(j);
    } catch {
      setRes({ ok: false, status: "error", message: "Couldn't reach the desk. Check your connection and try again. Nothing was sent." });
    } finally {
      setBusy(false);
      inFlight.current = null;
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(file);
  }

  const pick = (f: File | undefined | null) => {
    if (f) {
      setFile(f);
      setRes(null);
      start(f);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" aria-label="Upload a campaign roster">
      <div className="inline-flex rounded-lg bg-ivory p-0.5 border border-line" role="radiogroup" aria-label="Mode">
        {(["live", "simulation"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            disabled={m === "live" && !liveReady}
            onClick={() => setMode(m)}
            className={`flex items-center gap-1.5 rounded-md px-3 h-8 text-[13px] transition-all disabled:opacity-40 ${mode === m ? "bg-paper shadow-sm text-ink font-medium" : "text-ink-2 hover:text-ink"}`}
          >
            {m === "live" ? <Mail size={14} /> : <FlaskConical size={14} />}
            {m === "live" ? "Live email" : "Simulation"}
          </button>
        ))}
      </div>
      <p
        className={`-mt-1 flex items-start gap-2 rounded-lg border px-3 py-2 text-[12.5px] ${mode === "live" ? "border-sage-100 bg-forest-50 text-forest" : "border-[#e2d9ee] bg-[#f6f2fa] text-[#5b4a7a]"}`}
        data-testid="mode-note"
      >
        {mode === "live" ? <Mail size={14} className="mt-0.5 shrink-0" /> : <FlaskConical size={14} className="mt-0.5 shrink-0" />}
        {mode === "live"
          ? "Live: real emails go to every creator address in the file. Replies are read automatically and the Brand Manager hears back once."
          : "Simulation: nothing is emailed. You type the creators' replies and can fast-forward the clock. Kept separate from live campaigns."}
      </p>

      <label
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
        className={`group relative flex flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border-[1.5px] px-6 py-9 text-center cursor-pointer transition-colors ${
          drag ? "dropzone-active border-transparent bg-forest-50" : file ? "border-dashed border-sage bg-forest-50/40" : "border-dashed border-line-2 bg-ivory/60 hover:border-sage hover:bg-forest-50/40"
        }`}
      >
        {busy && (
          <span className="absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-sage-100" aria-hidden>
            <span className="shimmer block h-full w-2/5 bg-gradient-to-r from-transparent via-forest to-transparent" />
          </span>
        )}
        <input ref={input} type="file" name="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} data-testid="roster-file" />
        {file ? (
          <>
            <FileSpreadsheet className="text-forest" size={28} strokeWidth={1.6} />
            <div className="font-medium">{file.name}</div>
            <div className="text-[12px] text-ink-3">{(file.size / 1024).toFixed(1)} KB · click to choose a different file</div>
          </>
        ) : (
          <>
            <span className="grid place-items-center size-12 rounded-full bg-paper border border-line shadow-[var(--shadow-card)] transition-transform duration-300 group-hover:-translate-y-0.5">
              <UploadCloud className="text-ink-3 group-hover:text-forest transition-colors" size={22} strokeWidth={1.7} />
            </span>
            <div className="font-medium">Drop the roster here, or click to choose</div>
            <div className="text-[12px] text-ink-3">Outreach starts as soon as the file passes its checks</div>
            <div className="text-[12px] text-ink-3">Excel .xlsx with two sheets: Creators and Invitations</div>
          </>
        )}
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-forest text-white h-10 px-4 font-medium hover:bg-forest-600 active:translate-y-px transition disabled:opacity-60"
          data-testid="start-outreach"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
          {busy ? "Checking the file…" : mode === "live" ? "Upload & start outreach" : "Upload & start simulation"}
        </button>
        <a href="/glowleaf-input-template.xlsx" download className="inline-flex items-center gap-1.5 text-[13px] text-ink-2 hover:text-forest">
          <Download size={14} /> Input template
        </a>
      </div>

      <AnimatePresence mode="wait">
        {res && (
          <motion.div key={res.status} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
            {res.ok ? <Accepted r={res} /> : <Rejected r={res} />}
          </motion.div>
        )}
      </AnimatePresence>
    </form>
  );
}

function Accepted({ r }: { r: Extract<Result, { ok: true }> }) {
  return (
    <div className="rounded-xl border border-sage-100 bg-ok-bg/60 p-4" role="status" data-testid="upload-result" data-status={r.status}>
      <div className="flex items-start gap-2.5">
        <CheckCircle2 className="text-ok mt-0.5 shrink-0" size={18} />
        <div>
          <div className="font-medium text-ink">{r.status === "duplicate" ? "Already running" : "File accepted"}</div>
          <div className="text-ink-2 text-[13px]">{r.message}</div>
        </div>
        <Link href={r.dashboard_url} className="ml-auto shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-forest text-white h-8 px-3 text-[12.5px] font-medium hover:bg-forest-600" data-testid="open-campaign">
          Open campaign <ArrowRight size={14} />
        </Link>
      </div>
      {!!r.invitations?.length && (
        <ul className="mt-3 grid gap-1 text-[12.5px] text-ink-2 sm:grid-cols-2">
          {r.invitations.map((i) => (
            <li key={i.invite_id} className="flex items-center gap-2">
              <span className="font-mono text-[11.5px] text-ink-3">{i.invite_id}</span>
              <span className="truncate">{i.creator}</span>
              <span className="ml-auto text-[11.5px] text-ink-3">{i.status === "OFFER_SENT" ? "offer sent" : i.status === "SENDING" ? "sending" : i.status.toLowerCase()}</span>
            </li>
          ))}
        </ul>
      )}
      {!!r.warnings?.length && (
        <ul className="mt-3 space-y-1 text-[12.5px] text-esc">
          {r.warnings.map((w, i) => (
            <li key={i} className="flex gap-1.5"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{w.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Rejected({ r }: { r: Extract<Result, { ok: false }> }) {
  return (
    <div className="rounded-xl border border-[#ecd3cd] bg-no-bg/50 overflow-hidden" role="alert" data-testid="upload-result" data-status={r.status}>
      <div className="flex items-start gap-2.5 p-4">
        <XCircle className="text-no mt-0.5 shrink-0" size={18} />
        <div>
          <div className="font-medium text-ink">{r.status === "rejected" ? "File not accepted. Nothing was sent to creators." : "Couldn't start"}</div>
          <div className="text-ink-2 text-[13px]">{r.message}</div>
          {!!r.manager_notified?.length && <div className="text-ink-3 text-[12.5px] mt-1">The problem list was also sent to the Brand Manager ({r.manager_notified.length} address{r.manager_notified.length === 1 ? "" : "es"}).</div>}
          {!!r.manager_notify_failed?.length && <div className="text-no text-[12.5px] mt-1">The problem list could not be emailed to {r.manager_notify_failed.length} manager address{r.manager_notify_failed.length === 1 ? "" : "es"}; the list below is the record.</div>}
        </div>
      </div>
      {!!r.errors?.length && (
        <div className="border-t border-[#ecd3cd] bg-paper/70 overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead className="text-ink-3 text-left">
              <tr>
                <th className="font-medium px-4 py-2 w-28">Sheet</th>
                <th className="font-medium px-2 py-2 w-14">Row</th>
                <th className="font-medium px-2 py-2 w-32">Field</th>
                <th className="font-medium px-2 py-2">What to fix</th>
              </tr>
            </thead>
            <tbody>
              {r.errors.map((e, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-4 py-2 text-ink-2">{e.sheet ?? "File"}</td>
                  <td className="px-2 py-2 tabular text-ink-2">{e.row ?? "—"}</td>
                  <td className="px-2 py-2 font-mono text-[12px] text-ink-2">{e.field ?? "—"}</td>
                  <td className="px-2 py-2 text-ink">{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
