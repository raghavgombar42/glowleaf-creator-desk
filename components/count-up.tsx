"use client";

import { animate, useInView, useMotionValue, useTransform, motion } from "motion/react";
import { useEffect, useRef } from "react";

/** A number that counts up once when it comes into view. */
export function CountUp({ to, duration = 0.9 }: { to: number; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const v = useMotionValue(0);
  const text = useTransform(v, (n) => Math.round(n).toLocaleString("en-IN"));
  useEffect(() => {
    if (!inView) return;
    const c = animate(v, to, { duration, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [inView, to, duration, v]);
  return <motion.span ref={ref}>{text}</motion.span>;
}
