"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Copy, Link2, Mail, Share2, X } from "lucide-react";

export type ShareChannel = "whatsapp" | "x" | "linkedin" | "email" | "copy";

export function SharePopover({
  link,
  labels,
  onShare,
  trigger,
}: {
  link: string;
  labels: {
    share: string;
    copy: string;
    copied: string;
    close: string;
    channels: Record<Exclude<ShareChannel, "copy">, string>;
  };
  onShare?: (channel: ShareChannel) => void;
  trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      onShare?.("copy");
    } catch {
      /* caller may toast separately */
    }
  };

  const openChannel = (channel: Exclude<ShareChannel, "copy">) => {
    const encoded = encodeURIComponent(link);
    const text = encodeURIComponent(labels.share);
    const href =
      channel === "whatsapp" ? `https://wa.me/?text=${encoded}`
      : channel === "x" ? `https://twitter.com/intent/tweet?url=${encoded}&text=${text}`
      : channel === "linkedin" ? `https://www.linkedin.com/sharing/share-offsite/?url=${encoded}`
      : `mailto:?subject=${text}&body=${encoded}`;
    onShare?.(channel);
    window.open(href, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="pm-share" ref={rootRef}>
      <button
        type="button"
        className="pm-share-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {trigger ?? (
          <>
            <Share2 size={14} strokeWidth={1.9} aria-hidden />
            {labels.share}
          </>
        )}
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            key="pm-share-scrim"
            className="pm-share-scrim"
            aria-hidden
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduced ? undefined : { opacity: 0 }}
            transition={{ duration: reduced ? 0 : 0.16 }}
            onClick={() => setOpen(false)}
          />
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {open ? (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="pm-share-popover"
            initial={reduced ? false : { opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: reduced ? 0 : 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <header className="pm-share-head">
              <h3 id={titleId}>{labels.share}</h3>
              <button type="button" className="pm-share-close" aria-label={labels.close} onClick={() => setOpen(false)}>
                <X size={15} aria-hidden />
              </button>
            </header>

            <div className="pm-share-channels" role="list">
              {(
                [
                  ["whatsapp", labels.channels.whatsapp, "pm-share-wa"],
                  ["x", labels.channels.x, "pm-share-x"],
                  ["linkedin", labels.channels.linkedin, "pm-share-li"],
                  ["email", labels.channels.email, "pm-share-mail"],
                ] as const
              ).map(([channel, label, className]) => (
                <button
                  key={channel}
                  type="button"
                  role="listitem"
                  className={`pm-share-channel ${className}`}
                  onClick={() => openChannel(channel)}
                >
                  <span className="pm-share-channel-icon" aria-hidden>
                    {channel === "email" ? <Mail size={16} /> : channel === "x" ? "𝕏" : channel === "linkedin" ? "in" : "W"}
                  </span>
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="pm-share-link">
              <Link2 size={14} aria-hidden />
              <input readOnly value={link} aria-label={labels.copy} onFocus={(event) => event.currentTarget.select()} />
              <button type="button" className="pm-share-copy" onClick={() => void copy()}>
                {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                {copied ? labels.copied : labels.copy}
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
