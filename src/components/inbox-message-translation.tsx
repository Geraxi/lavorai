"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Languages } from "lucide-react";

// Translator / LanguageDetector = API di traduzione on-device del browser
// (Chrome 138+). Quando presenti traduciamo in locale: nessun contenuto email
// lascia il dispositivo. Altrimenti si passa al fallback server /api/inbox/translate.
type BrowserTranslator = {
  translate(text: string, options?: { signal?: AbortSignal }): Promise<string>;
  destroy?(): void;
};
type BrowserTranslatorApi = {
  create(options: { sourceLanguage: string; targetLanguage: string; signal?: AbortSignal }): Promise<BrowserTranslator>;
  availability?(options: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
};
type BrowserDetector = {
  detect(text: string): Promise<Array<{ detectedLanguage: string; confidence: number }>>;
  destroy?(): void;
};
type BrowserDetectorApi = { create(options?: { signal?: AbortSignal }): Promise<BrowserDetector> };

type Target = "en" | "it";
type Translation = {
  subject: string;
  body: string;
  source: string;
  via: "device" | "server";
  original: { subject: string | null; body: string; target: Target };
};
type Notice = "unsupported" | "failed" | "same" | "copied" | "copy-failed" | null;
// Esiti espliciti: evitano di leggere lo stato "notice" (stale) nel flusso async.
type DeviceOutcome = { status: "ok"; value: Translation } | { status: "same" } | { status: "none" };
type ServerOutcome = { status: "ok"; value: Translation } | { status: "unavailable" } | { status: "failed" };

const translatorApi = () => (globalThis as { Translator?: BrowserTranslatorApi }).Translator;
const detectorApi = () => (globalThis as { LanguageDetector?: BrowserDetectorApi }).LanguageDetector;

function languageLabel(code: string, locale: string): string {
  const trimmed = code?.trim();
  if (!trimmed || trimmed === "und") return "";
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(trimmed) ?? trimmed;
  } catch {
    return trimmed;
  }
}

export function InboxMessageTranslation({ body, subject, en }: {
  body: string;
  subject: string | null;
  en: boolean;
}) {
  const tr = (english: string, italian: string) => (en ? english : italian);
  const uiLocale = en ? "en" : "it";
  const [target, setTarget] = useState<Target>(en ? "en" : "it");
  const [result, setResult] = useState<Translation | null>(null);
  const [showTranslation, setShowTranslation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const inflight = useRef<AbortController | null>(null);

  // La traduzione in memoria vale solo per questo testo e questa lingua target.
  const translation = result
    && result.original.body === body
    && result.original.subject === subject
    && result.original.target === target
    ? result : null;

  useEffect(() => () => inflight.current?.abort(), [body, subject]);

  // Cambiare lingua target azzera la vista: il pulsante torna "Traduci" finché
  // non esiste una traduzione valida per la nuova lingua.
  const chooseTarget = (next: Target) => {
    if (next === target) return;
    setTarget(next);
    setShowTranslation(false);
    setNotice(null);
  };

  const translateOnDevice = async (signal: AbortSignal): Promise<DeviceOutcome> => {
    const translator = translatorApi();
    const detector = detectorApi();
    if (!translator?.create || !detector?.create) return { status: "none" };

    const detect = await detector.create({ signal });
    const detected = await detect.detect(body);
    detect.destroy?.();
    const source = detected?.[0]?.detectedLanguage ?? "";
    if (!source || source === "und") return { status: "none" };
    if (source === target) return { status: "same" };
    // Prima volta: il pack lingua può scaricarsi. Oltre il cap passiamo al server.
    if (translator.availability) {
      const state = await translator.availability({ sourceLanguage: source, targetLanguage: target });
      if (state === "unavailable") return { status: "none" };
      if (state !== "available") setDownloading(true);
    }
    const engine = await translator.create({ sourceLanguage: source, targetLanguage: target, signal });
    try {
      const translatedBody = await engine.translate(body, { signal });
      const translatedSubject = subject?.trim() ? await engine.translate(subject, { signal }) : "";
      if (!translatedBody.trim()) return { status: "none" };
      return { status: "ok", value: { body: translatedBody, subject: translatedSubject, source, via: "device", original: { body, subject, target } } };
    } finally {
      engine.destroy?.();
    }
  };

  const translateOnServer = async (signal: AbortSignal): Promise<ServerOutcome> => {
    let response: Response;
    try {
      response = await fetch("/api/inbox/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, subject: subject ?? undefined, target }),
        signal,
      });
    } catch {
      return { status: "failed" };
    }
    // 503 = nessun provider AI configurato/raggiungibile: riprovare ora non aiuta.
    if (response.status === 503) return { status: "unavailable" };
    if (!response.ok) return { status: "failed" };
    let data: { body?: unknown; subject?: unknown; sourceLanguage?: unknown };
    try {
      data = await response.json();
    } catch {
      return { status: "failed" };
    }
    if (typeof data?.body !== "string" || !data.body.trim()) return { status: "failed" };
    return {
      status: "ok",
      value: {
        body: data.body,
        subject: typeof data.subject === "string" ? data.subject : "",
        source: typeof data.sourceLanguage === "string" ? data.sourceLanguage : "",
        via: "server",
        original: { body, subject, target },
      },
    };
  };

  const translate = async () => {
    if (inflight.current) return;
    if (translation) {
      setNotice(null);
      setShowTranslation((shown) => !shown);
      return;
    }
    // request = ciclo di vita (abortito solo allo smontaggio / cambio messaggio).
    // device = solo il tentativo on-device, con cap di 20s; il suo timeout NON
    // deve impedire il fallback server, quindi è un controller separato.
    const request = new AbortController();
    inflight.current = request;
    const device = new AbortController();
    const onUnmount = () => device.abort();
    request.signal.addEventListener("abort", onUnmount);
    setNotice(null);
    setBusy(true);
    const deviceTimer = setTimeout(() => device.abort(), 20_000);
    try {
      let outcome: DeviceOutcome = { status: "none" };
      try {
        // Chiamata diretta dal click: il primo download pack richiede user activation.
        outcome = await translateOnDevice(device.signal);
      } catch {
        outcome = { status: "none" }; // qualunque errore/timeout on-device → tenta il server
      }
      clearTimeout(deviceTimer);
      setDownloading(false);
      if (request.signal.aborted) return; // messaggio cambiato/smontato: non aggiornare lo stato

      if (outcome.status === "ok") {
        setResult(outcome.value);
        setShowTranslation(true);
      } else if (outcome.status === "same") {
        setNotice("same");
      } else {
        // Browser senza traduzione on-device → fallback server (il contenuto va all'AI).
        const served = await translateOnServer(request.signal);
        if (request.signal.aborted) return;
        if (served.status === "ok") {
          setResult(served.value);
          setShowTranslation(true);
        } else {
          setNotice(served.status === "unavailable" ? "unsupported" : "failed");
        }
      }
    } catch {
      if (!request.signal.aborted) setNotice("failed");
    } finally {
      clearTimeout(deviceTimer);
      request.signal.removeEventListener("abort", onUnmount);
      setDownloading(false);
      if (inflight.current === request) {
        inflight.current = null;
        setBusy(false);
      }
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(subject?.trim() ? `${subject}\n\n${body}` : body);
      setNotice("copied");
    } catch {
      setShowTranslation(false);
      setNotice("copy-failed");
    }
  };

  const targetLabel = useMemo(() => languageLabel(target, uiLocale), [target, uiLocale]);
  const sourceLabel = translation ? languageLabel(translation.source, uiLocale) : "";

  const status = busy
    ? downloading
      ? tr("Downloading a language pack on your device — one-time, then instant.", "Scarico un pacchetto lingua sul dispositivo — una tantum, poi immediato.")
      : tr("Translating…", "Traduco…")
    : notice === "same"
      ? tr(`This message is already in ${targetLabel}.`, `Questo messaggio è già in ${targetLabel}.`)
      : notice === "unsupported"
        ? tr("Translation isn’t available right now. You can copy the original.", "Traduzione non disponibile al momento. Puoi copiare l’originale.")
        : notice === "failed"
          ? tr("Couldn’t translate this message. Try again or copy the original.", "Impossibile tradurre il messaggio. Riprova o copia l’originale.")
          : notice === "copied"
            ? tr("Original copied.", "Originale copiato.")
            : notice === "copy-failed"
              ? tr("Couldn’t copy. Select the text to copy it.", "Copia non riuscita. Seleziona il testo per copiarlo.")
              : null;

  return <>
    <div className="mail-translation-actions">
      <button type="button" className="mail-text-button" disabled={busy} onClick={() => void translate()}>
        <Languages size={14} aria-hidden="true" />
        {showTranslation && translation ? tr("Show original", "Mostra originale") : tr("Translate", "Traduci")}
      </button>
      <div className="mail-translation-target" role="group" aria-label={tr("Translate to", "Traduci in")}>
        {(["en", "it"] as const).map((code) => (
          <button
            key={code}
            type="button"
            className={target === code ? "is-active" : ""}
            aria-pressed={target === code}
            aria-label={code === "en" ? tr("English", "Inglese") : tr("Italian", "Italiano")}
            disabled={busy}
            onClick={() => chooseTarget(code)}
          >
            {code === "en" ? "EN" : "IT"}
          </button>
        ))}
      </div>
      <button type="button" className="mail-text-button" disabled={busy} onClick={() => void copy()}>
        {tr("Copy original", "Copia originale")}
      </button>
    </div>
    {status && <p className="mail-notice" role="status">{status}</p>}
    {showTranslation && translation ? <div className="mail-translation">
      <p className="mail-delivery" role="status">
        {sourceLabel
          ? tr(`Machine translation from ${sourceLabel}`, `Traduzione automatica dal ${sourceLabel}`)
          : tr("Machine translation", "Traduzione automatica")}
      </p>
      {translation.subject && <strong className="mail-translation-subject">{translation.subject}</strong>}
      <div className="mail-body" data-testid="message-body">{translation.body}</div>
    </div> : <div className="mail-body" data-testid="message-body">{body}</div>}
  </>;
}
