import Link from "next/link";
import { Check } from "lucide-react";

export type ProgressStep = {
  id: string;
  label: string;
  href?: string;
  done: boolean;
  current?: boolean;
};

/**
 * Horizontal progress stepper adapted from 21st “Animated Progress Stepper” /
 * Origin UI stepper. Completed steps use mint evidence; current is outlined.
 */
export function ProgressStepper({
  steps,
  title,
  progressLabel,
}: {
  steps: ProgressStep[];
  title?: string;
  /** e.g. "2 of 3 complete" */
  progressLabel?: string;
}) {
  const currentIndex = Math.max(
    0,
    steps.findIndex((step) => step.current || !step.done),
  );

  return (
    <section className="pm-stepper" aria-label={title}>
      {(title || progressLabel) && (
        <header className="pm-stepper-head">
          {title ? <h2>{title}</h2> : null}
          {progressLabel ? <p>{progressLabel}</p> : null}
        </header>
      )}
      <ol className="pm-stepper-track">
        {steps.map((step, index) => {
          const state = step.done ? "done" : index === currentIndex ? "current" : "todo";
          const content = (
            <>
              <span className="pm-stepper-node" aria-hidden>
                {step.done ? <Check size={12} strokeWidth={2.4} /> : <span>{index + 1}</span>}
              </span>
              <span className="pm-stepper-label">{step.label}</span>
            </>
          );
          return (
            <li key={step.id} className={`pm-stepper-step is-${state}`} data-state={state}>
              {index > 0 ? <span className="pm-stepper-line" aria-hidden /> : null}
              {step.href && state !== "done" ? (
                <Link href={step.href} className="pm-stepper-link" aria-current={state === "current" ? "step" : undefined}>
                  {content}
                </Link>
              ) : (
                <span className="pm-stepper-link" aria-current={state === "current" ? "step" : undefined}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
