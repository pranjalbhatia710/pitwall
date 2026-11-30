"use client";

import { useEffect, useRef } from "react";

function fmt(n: number, cents: boolean) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
}

/**
 * A money number that counts from the last value you saw to the new one. The server renders the final
 * string, so it's right without JS; first visit and reduced-motion don't animate.
 */
export function CountUp({ id, value, cents = false }: { id: string; value: number; cents?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const final = fmt(value, cents);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const key = `pw:n:${id}`;
    let from: number | null = null;
    try {
      const v = localStorage.getItem(key);
      from = v === null ? null : Number(v);
      localStorage.setItem(key, String(value));
    } catch {}
    if (from === null || !Number.isFinite(from) || from === value) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    const dur = 600;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(from! + (value - from!) * e, cents);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [id, value, cents]);
  return (
    <span ref={ref} className="num inline-block" style={{ minWidth: `${final.length}ch` }}>
      {final}
    </span>
  );
}
