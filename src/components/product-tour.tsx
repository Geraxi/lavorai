"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { Icon, type IconName } from "@/components/design/icon";
import "./product-tour.css";

/**
 * First-run product tour.
 *
 * An interactive spotlight/tooltip walkthrough shown ONCE to a new user on
 * their first dashboard visit. It anchors to real elements already in the DOM
 * (the KPI strip, the "New search" button, the sidebar nav) so the user learns
 * where things actually are. Dismissible, remembered per-user in localStorage,
 * and re-triggerable with `?tour=1` (used by a "Replay tour" affordance later).
 *
 * Design: reuses the app's premium tokens (--bg-elev / --border-ds /
 * --primary-ds / ds-btn*). Motion is transform/opacity only and fully disabled
 * under prefers-reduced-motion (see product-tour.css).
 *
 * Persistence note: localStorage keeps this zero-migration. To make "seen"
 * cross-device later, promote the flag to a user field (e.g. reuse the existing
 * /api/onboarding/welcome-seen endpoint) and pass it in as `seen`.
 */

type Copy = { it: string; en: string };

interface Step {
  /** CSS selector(s) of the element to highlight; the first *visible* match wins
   *  (desktop selector first, mobile fallback second). null = centered, no spotlight. */
  selector: string | string[] | null;
  /** Preferred placement for the card relative to an anchored target. */
  side?: "right" | "bottom";
  eyebrow: Copy;
  title: Copy;
  body: Copy;
  icon: IconName;
}

const STEPS: Step[] = [
  {
    selector: null,
    icon: "sparkles",
    eyebrow: { it: "Tour rapido", en: "Quick tour" },
    title: { it: "Benvenuto in LavorAI", en: "Welcome to LavorAI" },
    body: {
      it: "Trenta secondi per vedere dove trovi tutto. Puoi saltare quando vuoi.",
      en: "Thirty seconds to see where everything lives. Skip anytime.",
    },
  },
  {
    selector: ".dash-kpis",
    side: "bottom",
    icon: "chart",
    eyebrow: { it: "I tuoi numeri", en: "Your numbers" },
    title: { it: "Risultati a colpo d'occhio", en: "Results at a glance" },
    body: {
      it: "Invii confermati, risposte dei recruiter, colloqui e offerte — aggiornati in automatico.",
      en: "Confirmed sends, recruiter replies, interviews and offers — tracked automatically.",
    },
  },
  {
    selector: '[data-tour="new-search"]',
    side: "bottom",
    icon: "search",
    eyebrow: { it: "Parti da qui", en: "Start here" },
    title: { it: "Nuova ricerca", en: "New search" },
    body: {
      it: "Avvia una ricerca su misura per il tuo CV e lascia che LavorAI prepari le candidature.",
      en: "Launch a search matched to your CV and let LavorAI prepare the applications.",
    },
  },
  {
    selector: ['.pm-sidebar a[href="/discover"]', '.lavorai-mobile-bottom-nav a[href="/discover"]'],
    side: "right",
    icon: "sparkles",
    eyebrow: { it: "Scopri", en: "Discover" },
    title: { it: "Scegli i ruoli", en: "Pick your roles" },
    body: {
      it: "Sfoglia le offerte compatibili e decidi tu a quali candidarti.",
      en: "Browse matched openings and decide which ones to apply to.",
    },
  },
  {
    selector: ['.pm-sidebar a[href="/applications"]', '.lavorai-mobile-bottom-nav a[href="/applications"]'],
    side: "right",
    icon: "briefcase",
    eyebrow: { it: "Candidature", en: "Applications" },
    title: { it: "Tieni tutto sotto controllo", en: "Track everything" },
    body: {
      it: "Ogni candidatura e il suo stato, dalla bozza alla risposta.",
      en: "Every application and its live status, from draft to reply.",
    },
  },
  {
    selector: ['.pm-sidebar a[href="/inbox"]', '.lavorai-mobile-bottom-nav a[href="/inbox"]'],
    side: "right",
    icon: "inbox",
    eyebrow: { it: "Inbox", en: "Inbox" },
    title: { it: "Le risposte arrivano qui", en: "Replies land here" },
    body: {
      it: "Le risposte dei recruiter finiscono nell'Inbox, pronte da gestire.",
      en: "Recruiter replies collect in your Inbox, ready to act on.",
    },
  },
  {
    selector: null,
    icon: "zap",
    eyebrow: { it: "Tutto pronto", en: "All set" },
    title: { it: "Inizia la tua ricerca", en: "Start your search" },
    body: {
      it: "Il primo passo è scegliere qualche ruolo. Ci pensiamo noi al resto.",
      en: "First step is picking a few roles. We'll handle the rest.",
    },
  },
];

const CARD_W = 344;
const GAP = 14;
const MARGIN = 16;

export function ProductTour({
  userKey,
  seen = false,
}: {
  userKey?: string;
  /** Cross-device "seen" flag from the server (user.productTourSeenAt). */
  seen?: boolean;
}) {
  const en = useLocale() === "en";
  const router = useRouter();

  const storageKey = `lavorai.tour.v1${userKey ? `.${userKey}` : ""}`;

  const [mounted, setMounted] = useState(false);
  const [active, setActive] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [forced, setForced] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  // Portal target is only available on the client.
  useEffect(() => setMounted(true), []);

  // Decide whether to auto-start. Runs once on mount.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const isForced =
      new URLSearchParams(window.location.search).get("tour") === "1";
    setForced(isForced);
    // Server flag is the cross-device source of truth; localStorage is a local
    // fail-safe in case a previous POST failed.
    let locallySeen = false;
    try {
      locallySeen = window.localStorage.getItem(storageKey) === "1";
    } catch {
      /* storage blocked — rely on the server flag */
    }
    if (isForced || (!seen && !locallySeen)) {
      // Let the dashboard settle (charts/skeletons) before anchoring.
      const t = window.setTimeout(() => setActive(true), 500);
      return () => window.clearTimeout(t);
    }
  }, [storageKey, seen]);

  const step = STEPS[i];
  const isLast = i === STEPS.length - 1;

  // Measure the current target (null when centered or not visible, e.g. the
  // sidebar on mobile where it is display:none).
  const measure = useCallback(() => {
    if (!step?.selector) {
      setRect(null);
      return;
    }
    // First visible match wins (desktop selector, then mobile fallback).
    const selectors = Array.isArray(step.selector) ? step.selector : [step.selector];
    let el: HTMLElement | null = null;
    for (const sel of selectors) {
      const candidate = document.querySelector<HTMLElement>(sel);
      if (candidate && candidate.offsetParent !== null) {
        el = candidate;
        break;
      }
    }
    if (!el) {
      setRect(null);
      return;
    }
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    setRect(el.getBoundingClientRect());
  }, [step]);

  useLayoutEffect(() => {
    if (!active) return;
    measure();
    const onReflow = () => measure();
    window.addEventListener("resize", onReflow);
    window.addEventListener("scroll", onReflow, true);
    return () => {
      window.removeEventListener("resize", onReflow);
      window.removeEventListener("scroll", onReflow, true);
    };
  }, [active, measure]);

  // Position the card from the measured rect + its own size.
  useLayoutEffect(() => {
    if (!active) return;
    if (!step?.selector || !rect) {
      setPos(null); // centered
      return;
    }
    const card = cardRef.current;
    const cw = card?.offsetWidth ?? CARD_W;
    const ch = card?.offsetHeight ?? 220;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let top: number;
    let left: number;
    // A target low in the viewport is the mobile bottom-nav: place the card
    // above it rather than off the bottom edge.
    const atBottom = rect.top > vh * 0.65;
    const preferRight = !atBottom && (step.side === "right" || rect.left < 300);

    if (atBottom) {
      top = rect.top - ch - GAP;
      left = rect.left + rect.width / 2 - cw / 2;
    } else if (preferRight && rect.right + GAP + cw + MARGIN <= vw) {
      left = rect.right + GAP;
      top = rect.top;
    } else {
      // Below the target, else above if it would overflow.
      top = rect.bottom + GAP;
      left = rect.left + rect.width / 2 - cw / 2;
      if (top + ch + MARGIN > vh) top = rect.top - ch - GAP;
    }

    left = Math.min(Math.max(MARGIN, left), vw - cw - MARGIN);
    top = Math.min(Math.max(MARGIN, top), vh - ch - MARGIN);
    setPos({ top, left });
  }, [active, rect, step, i]);

  const finish = useCallback(
    (goDiscover = false) => {
      try {
        window.localStorage.setItem(storageKey, "1");
      } catch {
        /* ignore */
      }
      // Persist cross-device (best-effort; localStorage above is the local
      // fail-safe if this request fails).
      fetch("/api/onboarding/tour-seen", { method: "POST" }).catch(() => null);
      setActive(false);
      // Drop ?tour=1 so a refresh doesn't relaunch it.
      if (forced && typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("tour");
        router.replace(url.pathname + url.search);
      }
      if (goDiscover) router.push("/discover");
    },
    [storageKey, forced, router],
  );

  const next = useCallback(
    () => (isLast ? finish(true) : setI((v) => v + 1)),
    [isLast, finish],
  );
  const prev = useCallback(() => setI((v) => Math.max(0, v - 1)), []);

  // Keyboard: Esc skips, arrows navigate.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
      else if (e.key === "ArrowRight" || e.key === "Enter") next();
      else if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, finish, next, prev]);

  if (!mounted || !active || !step) return null;

  const anchored = !!(step.selector && rect);
  // Hide the card for one frame while an anchored step is still being measured,
  // so it doesn't flash at the top-left before `pos` is known.
  const waiting = anchored && !pos;

  return createPortal(
    <div
      className="tour-root"
      role="dialog"
      aria-modal="true"
      aria-label={en ? "Product tour" : "Tour del prodotto"}
    >
      {/* Scrim. For anchored steps the spotlight cuts the hole; for centered
          steps we dim the whole screen. */}
      {anchored ? (
        <div
          className="tour-spotlight"
          style={{
            top: rect!.top - 8,
            left: rect!.left - 8,
            width: rect!.width + 16,
            height: rect!.height + 16,
          }}
          aria-hidden
        />
      ) : (
        <div className="tour-scrim" aria-hidden />
      )}

      <div
        ref={cardRef}
        className={`tour-card${anchored ? "" : " tour-card--center"}`}
        style={
          anchored
            ? { top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: waiting ? "hidden" : "visible" }
            : undefined
        }
      >
        <div className="tour-card-head">
          <span className="tour-icon" aria-hidden>
            <Icon name={step.icon} size={16} />
          </span>
          <span className="tour-eyebrow">{en ? step.eyebrow.en : step.eyebrow.it}</span>
          <button
            type="button"
            className="tour-close"
            onClick={() => finish()}
            aria-label={en ? "Close tour" : "Chiudi il tour"}
          >
            <Icon name="x" size={14} />
          </button>
        </div>

        <h2 className="tour-title">{en ? step.title.en : step.title.it}</h2>
        <p className="tour-body">{en ? step.body.en : step.body.it}</p>

        <div className="tour-dots" aria-hidden>
          {STEPS.map((_, d) => (
            <span key={d} className={`tour-dot${d === i ? " is-active" : ""}${d < i ? " is-done" : ""}`} />
          ))}
        </div>

        <div className="tour-actions">
          <button type="button" className="ds-btn ds-btn-ghost tour-skip" onClick={() => finish()}>
            {en ? "Skip" : "Salta"}
          </button>
          <div className="tour-actions-right">
            <span className="tour-progress">{i + 1}/{STEPS.length}</span>
            {i > 0 && (
              <button type="button" className="ds-btn" onClick={prev}>
                {en ? "Back" : "Indietro"}
              </button>
            )}
            <button type="button" className="ds-btn ds-btn-primary" onClick={next}>
              {isLast ? (
                <>
                  {en ? "Start applying" : "Inizia"} <Icon name="arrow-right" size={13} />
                </>
              ) : (
                <>
                  {en ? "Next" : "Avanti"} <Icon name="arrow-right" size={13} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
