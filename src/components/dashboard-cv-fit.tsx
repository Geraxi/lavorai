"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Scale the full sheet as one unit. The preview never slices or hides text. */
export function DashboardCvFit({ children }: { children: ReactNode }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const limitRef = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<{ scale: number; height: number; paperWidth: number }>();

  useLayoutEffect(() => {
    const frame = frameRef.current, paper = paperRef.current, limit = limitRef.current;
    if (!frame || !paper || !limit) return;
    let pending = 0;
    const measure = () => {
      pending = 0;
      const width = frame.clientWidth;
      const ceiling = limit.offsetHeight;
      if (!width || !ceiling) {
        paper.style.removeProperty("width");
        setFit(undefined);
        return;
      }
      // A stable logical sheet width makes line wrapping predictable and avoids
      // bounce when the transformed height changes the dimensions of the card.
      const paperWidth = Math.max(width, 480);
      paper.style.width = `${paperWidth}px`;
      const natural = paper.offsetHeight;
      if (natural === 0) return;
      const scale = Math.min(1, width / paperWidth, ceiling / natural);
      const height = Math.ceil(natural * scale);
      setFit(old => old?.scale === scale && old.height === height && old.paperWidth === paperWidth
        ? old : { scale, height, paperWidth });
    };
    const schedule = () => { if (!pending) pending = window.requestAnimationFrame(measure); };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    observer?.observe(frame);
    observer?.observe(paper);
    observer?.observe(limit);
    window.addEventListener("resize", schedule);
    return () => {
      if (pending) window.cancelAnimationFrame(pending);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <div className="dash-cv-fit" ref={frameRef} data-fitted={fit ? "" : undefined} style={fit ? { height: fit.height } : undefined}>
      <span className="dash-cv-fit-limit" ref={limitRef} aria-hidden />
      <div className="dash-cv-fit-paper" ref={paperRef} style={fit ? { width: fit.paperWidth, transform: `translateX(-50%) scale(${fit.scale})` } : undefined}>
        {children}
      </div>
    </div>
  );
}
