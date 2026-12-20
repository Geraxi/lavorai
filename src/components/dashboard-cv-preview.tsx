"use client";

import { Eye, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";

/** A native modal keeps the overview short without shrinking or clipping the document. */
export function DashboardCvPreview({ children, summary, lang, plainText = false }: {
  children: ReactNode;
  summary: ReactNode;
  lang: "it" | "en";
  plainText?: boolean;
}) {
  const titleId = useId();
  const triggerLabelId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const en = lang === "en";
  const label = en ? "CV preview" : "Anteprima CV";

  return (
    <>
      <button type="button" ref={trigger} className="dash-cv-trigger" aria-labelledby={triggerLabelId} aria-haspopup="dialog" onClick={() => {
        if (!dialog.current || dialog.current.open) return;
        dialog.current.showModal();
        if (scroll.current) scroll.current.scrollTop = 0;
      }}>
        {summary}
        <span className="dash-cv-action" id={triggerLabelId}><Eye size={16} aria-hidden /> {label}</span>
      </button>
      <dialog ref={dialog} className="dash-cv-dialog" aria-labelledby={titleId}
        onClose={() => trigger.current?.focus({ preventScroll: true })}>
        <header className="dash-cv-dialog-head">
          <div>
            <h2 id={titleId}>{label}</h2>
            {plainText && <p>{en ? "Text extracted from the uploaded file" : "Testo estratto dal file caricato"}</p>}
          </div>
          <button type="button" className="dash-cv-close" aria-label={en ? "Close preview" : "Chiudi anteprima"}
            onClick={() => dialog.current?.close()}>
            <X size={20} aria-hidden />
          </button>
        </header>
        <div ref={scroll} className="dash-cv-dialog-body" tabIndex={0}
          role="region" aria-label={en ? "CV content" : "Contenuto del CV"}>
          {children}
        </div>
      </dialog>
    </>
  );
}
