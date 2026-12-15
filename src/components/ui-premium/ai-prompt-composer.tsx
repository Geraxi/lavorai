"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, Mic, Plus } from "lucide-react";

export type AiPromptComposerProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder: string;
  ariaLabel: string;
  submitLabel: string;
  disabled?: boolean;
  /** Disables only the send control (textarea can stay editable). */
  submitDisabled?: boolean;
  readOnly?: boolean;
  maxLength?: number;
  /** Optional mode pill on the left (e.g. “Reply”). */
  modeLabel?: string;
  /** Extra actions rendered next to the mode control. */
  leadingActions?: ReactNode;
  /** Extra footer actions on the left (draft/discard). */
  footerActions?: ReactNode;
  showAttach?: boolean;
  onAttachClick?: () => void;
  showMic?: boolean;
  className?: string;
  autoGrow?: boolean;
};

/**
 * Dark rounded AI-style composer adapted from 21st “AI Prompt Composer”.
 * Model selector and upgrade banner are intentionally omitted.
 */
export function AiPromptComposer({
  value,
  onChange,
  onSubmit,
  placeholder,
  ariaLabel,
  submitLabel,
  disabled = false,
  submitDisabled = false,
  readOnly = false,
  maxLength,
  modeLabel,
  leadingActions,
  footerActions,
  showAttach = false,
  onAttachClick,
  showMic = false,
  className,
  autoGrow = true,
}: AiPromptComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const labelId = useId();

  useEffect(() => {
    if (!autoGrow || !textareaRef.current) return;
    const el = textareaRef.current;
    el.style.height = "0px";
    el.style.height = `${Math.min(180, Math.max(52, el.scrollHeight))}px`;
  }, [value, autoGrow]);

  const canSubmit = !disabled && !submitDisabled && !readOnly && Boolean(value.trim()) && Boolean(onSubmit);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && canSubmit) {
      event.preventDefault();
      onSubmit?.();
    }
  };

  return (
    <div className={`pm-composer ${className ?? ""}`.trim()}>
      <label id={labelId} className="sr-only">{ariaLabel}</label>
      <textarea
        ref={textareaRef}
        className="pm-composer-input"
        aria-labelledby={labelId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        maxLength={maxLength}
        rows={2}
      />
      <div className="pm-composer-bar">
        <div className="pm-composer-leading">
          {showAttach ? (
            <button
              type="button"
              className="pm-composer-icon"
              aria-label="Attach"
              disabled={disabled || readOnly}
              onClick={onAttachClick}
            >
              <Plus size={15} strokeWidth={1.9} aria-hidden />
            </button>
          ) : null}
          {modeLabel ? <span className="pm-composer-mode">{modeLabel}</span> : null}
          {leadingActions}
          {footerActions}
        </div>
        <div className="pm-composer-trailing">
          {showMic ? (
            <button type="button" className="pm-composer-icon" disabled aria-hidden tabIndex={-1}>
              <Mic size={15} strokeWidth={1.9} />
            </button>
          ) : null}
          {onSubmit ? (
            <button
              type="button"
              className="pm-composer-send"
              aria-label={submitLabel}
              disabled={!canSubmit}
              onClick={() => onSubmit()}
            >
              <ArrowUp size={16} strokeWidth={2.1} aria-hidden />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
