"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Scale the whole preview as one sheet; never shorten the document to fit. */
export function DashboardCvFit({ children }: { children: ReactNode }) {
  const paperRef = useRef<HTMLDivElement>(null);
  const limitRef = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState<{ scale: number; height: number; paperWidth: number }>();

  useLayoutEffect(() => {
    const paper = paperRef.current;
    const limit = limitRef.current;
    if (!paper || !limit) return;

    const frame = paper.parentElement;
    const column = paper.closest(".dash-side");
    const viewport = paper.closest(".lavorai-main");

    const measure = () => {
      // offsetHeight is the untransformed height, so measuring again is stable.
      const nativeLimit = limit.offsetHeight;
      let ceiling = nativeLimit;
      if (nativeLimit > 0 && frame && column && viewport) {
        const col = column.getBoundingClientRect();
        const main = viewport.getBoundingClientRect();
        const visibleHeight = Math.min(viewport.clientHeight, window.innerHeight - Math.max(0, main.top));
        // Reserve room for the rest of the sidebar and the page header/KPIs.
        const overhead = col.top - main.top + viewport.scrollTop + col.height - frame.getBoundingClientRect().height;
        ceiling = Math.min(nativeLimit, Math.max(150, Math.floor(visibleHeight - overhead - 16)));
      }
      const width = frame?.clientWidth ?? 0;
      // Measure at the card’s width first. For long profiles, lay out the
      // miniature on a wider sheet before scaling so it uses more of the card.
      paper.style.width = "";
      const natural = paper.offsetHeight;
      let next: typeof fit;
      if (width > 0 && ceiling > 0 && natural > ceiling) {
        const paperWidth = Math.round(width * Math.min(1.75, natural / ceiling));
        paper.style.width = `${paperWidth}px`;
        const height = paper.offsetHeight;
        const scale = Math.min(width / paperWidth, ceiling / height, 1);
        next = { scale, height: Math.ceil(height * scale), paperWidth };
      }
      setFit((old) =>
        old?.scale === next?.scale && old?.height === next?.height && old?.paperWidth === next?.paperWidth ? old : next,
      );
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    observer?.observe(paper, { box: "border-box" });
    observer?.observe(limit);
    if (column) observer?.observe(column);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, []);

  return (
    <div className="dash-cv-fit" data-fitted={fit ? "" : undefined} style={fit ? { height: fit.height } : undefined}>
      <span className="dash-cv-fit-limit" ref={limitRef} aria-hidden />
      <div className="dash-cv-fit-paper" ref={paperRef} style={fit ? { width: fit.paperWidth, transform: `translateX(-50%) scale(${fit.scale})` } : undefined}>
        {children}
      </div>
    </div>
  );
}
