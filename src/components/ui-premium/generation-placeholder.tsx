"use client";

import { useEffect, useState } from "react";

export type GenerationPhase = "queued" | "generating" | "refining";

export function GenerationPlaceholder({
  phase,
  prompt,
  resolution = "A4",
  labels,
  previewSrc,
  className,
}: {
  /** Real job phase — never invent progress beyond what the caller knows. */
  phase: GenerationPhase;
  prompt: string;
  resolution?: string;
  labels: {
    queued: string;
    generating: string;
    refining: string;
  };
  /** Optional blurred preview when a draft image/doc thumbnail exists. */
  previewSrc?: string | null;
  className?: string;
}) {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const status =
    phase === "queued" ? labels.queued
    : phase === "generating" ? labels.generating
    : labels.refining;

  return (
    <div
      className={`pm-gen ${reducedMotion ? "is-static" : ""} ${className ?? ""}`.trim()}
      role="status"
      aria-live="polite"
      aria-busy={phase !== "refining"}
      data-phase={phase}
    >
      <div className="pm-gen-stage">
        {previewSrc ? (
          // Decorative blur only — alt stays empty because status text carries meaning.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewSrc} alt="" className="pm-gen-blur" />
        ) : (
          <div className="pm-gen-atmosphere" aria-hidden />
        )}
        <div className="pm-gen-dots" aria-hidden />
        <div className="pm-gen-spark" aria-hidden />
        <span className="pm-gen-res">{resolution}</span>
      </div>
      <div className="pm-gen-meta">
        <span className="pm-gen-glyph" aria-hidden />
        <strong>{status}</strong>
        <p>“{prompt}”</p>
      </div>
    </div>
  );
}

/**
 * Map application/material state to a waiting phase.
 * Only returns a phase while materials are genuinely queued or in flight
 * (`queued` / `optimizing`). Failed, cancelled, ready, and missing-letter
 * idle states return null so callers keep their empty copy.
 */
export function documentGenerationPhase(input: {
  hasPdf?: boolean;
  hasDocx?: boolean;
  hasLetter?: boolean;
  status?: string | null;
}): GenerationPhase | null {
  const status = input.status ?? "";
  if (status === "queued") {
    if (input.hasPdf || input.hasDocx) return input.hasLetter ? null : "refining";
    return "queued";
  }
  if (status === "optimizing") {
    if (input.hasPdf || input.hasDocx) return input.hasLetter ? null : "refining";
    return "generating";
  }
  return null;
}
