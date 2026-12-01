"use client";

import { gsap } from "gsap";
import { useEffect, useLayoutEffect, useRef } from "react";

// Small motion kit. Patterns borrowed from GSAP timelines and ReactBits (BlurText, SpotlightCard),
// kept restrained: every effect runs once, eases out, and is skipped for reduced-motion users.

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
/** Skip motion for reduced-motion users, and when the tab is hidden (a paused animation must never leave content invisible). */
const reduced = () =>
  typeof window !== "undefined" && (window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.visibilityState !== "visible");

/**
 * Run an entrance animation without ever risking hidden content:
 *  - nothing is hidden until the browser has actually painted a frame (a background tab or a
 *    headless capture that never delivers frames simply shows the content as is);
 *  - after `failsafeMs`, every element is forced visible at the DOM level, whatever state the
 *    animation library is in.
 */
function safeEntrance(els: Element[], run: () => void, failsafeMs = 1500): () => void {
  if (!els.length || reduced()) return () => {};
  const ctx = gsap.context(() => {});
  const raf = requestAnimationFrame(() => ctx.add(run));
  const show = () => {
    gsap.killTweensOf(els);
    for (const el of els as HTMLElement[]) {
      for (const p of ["opacity", "transform", "filter", "translate", "rotate", "scale"]) el.style.removeProperty(p);
    }
  };
  const t = setTimeout(show, failsafeMs);
  return () => {
    clearTimeout(t);
    cancelAnimationFrame(raf);
    ctx.revert();
    show();
  };
}

/** Headline whose words rise out of a soft blur, one after another (ReactBits BlurText). */
export function BlurText({ text, className = "", delay = 0, as: Tag = "h1" }: { text: string; className?: string; delay?: number; as?: "h1" | "h2" | "p" }) {
  const ref = useRef<HTMLElement>(null);
  useIso(() => {
    if (!ref.current) return;
    const words = [...ref.current.querySelectorAll("[data-w]")];
    return safeEntrance(words, () => {
      gsap.fromTo(words, { opacity: 0, filter: "blur(10px)", y: 14 }, { opacity: 1, filter: "blur(0px)", y: 0, duration: 0.8, ease: "expo.out", stagger: 0.05, delay, clearProps: "all" });
    }, 1700);
  }, [text, delay]);
  return (
    <Tag ref={ref as never} className={className} aria-label={text}>
      {text.split(" ").map((w, i) => (
        <span key={i} aria-hidden className="inline-block whitespace-pre" data-w>
          {w}{i < text.split(" ").length - 1 ? " " : ""}
        </span>
      ))}
    </Tag>
  );
}

/** Children marked data-reveal fade up in sequence on mount (GSAP stagger). */
export function Reveal({ children, className = "", delay = 0.1, stagger = 0.07 }: { children: React.ReactNode; className?: string; delay?: number; stagger?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useIso(() => {
    if (!ref.current) return;
    const items = [...ref.current.querySelectorAll(":scope [data-reveal]")];
    return safeEntrance(items, () => {
      // Sections never start invisible: a gentle lift from 60% opacity.
      gsap.fromTo(items, { opacity: 0.6, y: 10 }, { opacity: 1, y: 0, duration: 0.55, ease: "power3.out", stagger, delay, clearProps: "all" });
    });
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}

/** A card with a soft sage light that follows the cursor (ReactBits SpotlightCard). */
export function Spotlight({ children, className = "", color = "rgba(169,187,165,0.22)" }: { children: React.ReactNode; className?: string; color?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
      onMouseMove={(e) => {
        const r = ref.current!.getBoundingClientRect();
        ref.current!.style.setProperty("--mx", `${e.clientX - r.left}px`);
        ref.current!.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
      className={`spotlight relative ${className}`}
      style={{ "--spot": color } as React.CSSProperties}
    >
      {children}
    </div>
  );
}

const MARKS = [
  { at: 0, label: "Offers out", mobile: true },
  { at: 30, label: "Reminder", mobile: false },
  { at: 60, label: "No reply", mobile: false },
  { at: 110, label: "Summary", mobile: true },
];

/**
 * The two-hour promise as a moving timeline: a marker travels from upload to summary and each
 * milestone lights as it passes (a GSAP timeline, repeated slowly). Static for reduced motion.
 */
export function PromiseTimeline() {
  const root = useRef<HTMLDivElement>(null);
  useIso(() => {
    const el = root.current;
    if (!el) return;
    const fill = el.querySelector("[data-fill]");
    const head = el.querySelector("[data-head]");
    const marks = el.querySelectorAll("[data-mark]");
    if (reduced()) {
      gsap.set(fill, { scaleX: 1 });
      gsap.set(head, { left: "100%" });
      gsap.set(marks, { opacity: 1 });
      return;
    }
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 2.4, delay: 0.6 });
      tl.set(fill, { scaleX: 0 }).set(head, { left: "0%" }).set(marks, { opacity: 0.45 }).set(marks, { "--lit": 0 });
      MARKS.forEach((m, i) => {
        const p = m.at / 120;
        const prev = i ? MARKS[i - 1].at / 120 : 0;
        const d = Math.max(0.35, (p - prev) * 4.2);
        tl.to(fill, { scaleX: p, duration: d, ease: "power2.inOut" }, i ? ">" : 0)
          .to(head, { left: `${p * 100}%`, duration: d, ease: "power2.inOut" }, "<")
          .to(marks[i], { opacity: 1, "--lit": 1, duration: 0.25, ease: "power1.out" }, ">-0.05");
      });
      tl.to({}, { duration: 1.6 });
    }, el);
    return () => ctx.revert();
  }, []);

  return (
    <div ref={root} className="relative pt-2" aria-label="Within two hours: offers out, one reminder at 30 minutes, no response at 60, everything closed by 110, then one summary.">
      <div className="relative h-[3px] rounded-full bg-white/15 mx-1.5">
        <div data-fill className="absolute inset-y-0 left-0 right-0 origin-left rounded-full bg-gradient-to-r from-sage to-ivory" style={{ transform: "scaleX(0)" }} />
        <div data-head className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 size-3 rounded-full bg-ivory shadow-[0_0_0_5px_rgba(247,247,242,0.18)]" style={{ left: "0%" }} />
        {MARKS.map((m) => (
          <span key={m.at} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 size-1.5 rounded-full bg-white/50" style={{ left: `${(m.at / 120) * 100}%` }} />
        ))}
      </div>
      <ol className="relative mt-4 h-[34px]">
        {MARKS.map((m, i) => (
          <li
            key={m.at}
            data-mark
            className={`absolute top-0 text-[12px] leading-tight ${m.mobile ? "" : "hidden sm:block"} ${i === 0 ? "" : "-translate-x-1/2 text-center"}`}
            style={{ left: `${(m.at / 120) * 100}%`, opacity: 0.45 }}
          >
            <div className="font-mono text-[10.5px] text-sage">{m.at}′</div>
            <div className="font-medium text-ivory whitespace-nowrap">{m.label}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}
