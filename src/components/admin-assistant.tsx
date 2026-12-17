"use client";

import { useState, useRef, useEffect, useCallback, type FormEvent } from "react";
import { Icon } from "@/components/design/icon";

interface Msg {
  role: "user" | "assistant";
  content: string;
}

const SUGGESTIONS = [
  "Quanti utenti reali ho e quanti pagano?",
  "Le candidature arrivano davvero alle aziende?",
  "Da dove arriva il traffico questa settimana?",
  "Quali errori bloccano le candidature?",
  "Il job pool è aggiornato?",
  "Cosa dovrei sistemare per primo?",
];

/**
 * Sidebar assistente AI per la dashboard admin. Chat con OpenAI che
 * riceve solo uno snapshot live aggregato della piattaforma (via /api/admin/
 * assistant). Pannello a destra, accessibile dal bordo della pagina.
 */
export function AdminAssistant({ embedded = false }: { embedded?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const railTriggerRef = useRef<HTMLButtonElement>(null);
  const openFromRail = () => {
    openerRef.current = null;
    setOpen(true);
  };
  const panelInputRef = useRef<HTMLInputElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => {
      const opener = openerRef.current;
      const railTrigger = railTriggerRef.current;
      if (opener?.isConnected && opener.getClientRects().length) opener.focus();
      else if (railTrigger?.getClientRects().length) railTrigger.focus();
      else document.querySelector<HTMLElement>(".lavorai-mobile-topbar .lavorai-menu-btn")?.focus();
    });
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  // Apertura dalla voce "Assistente AI" della sidebar (evento globale) + Esc per chiudere.
  useEffect(() => {
    if (embedded) return;
    const onOpen = (event: Event) => {
      const opener = (event as CustomEvent<{ opener?: HTMLElement }>).detail?.opener;
      openerRef.current = opener ?? null;
      setOpen(true);
    };
    window.addEventListener("lavorai:admin-assistant", onOpen);
    return () => window.removeEventListener("lavorai:admin-assistant", onOpen);
  }, [embedded]);

  useEffect(() => {
    if (!open || embedded) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && event.target instanceof Element && event.target.closest("#admin-ai-panel")) close();
    };
    const focusFrame = requestAnimationFrame(() => {
      const input = panelInputRef.current;
      if (input && !input.disabled) input.focus({ preventScroll: true });
      else document.querySelector<HTMLElement>("#admin-ai-panel button[aria-label]")?.focus({ preventScroll: true });
    });
    window.addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(focusFrame); window.removeEventListener("keydown", onKey); };
  }, [close, embedded, open]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || loading) return;
    const next = [...messages, { role: "user" as const, content: q }];
    setMessages(next);
    setInput("");
    setLoading(true);
    try {
      const res = await fetch("/api/admin/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((m) => [...m, { role: "assistant", content: `⚠️ ${data.message ?? data.error ?? "Errore"}` }]);
      } else {
        setMessages((m) => [...m, { role: "assistant", content: data.reply }]);
      }
    } catch {
      setMessages((m) => [...m, { role: "assistant", content: "⚠️ Errore di rete." }]);
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }

  if (embedded) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 10, minHeight: 0 }}>
        {(messages.length > 0 || loading) && (
          <div ref={scrollRef} style={{ maxHeight: 180, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, paddingRight: 4 }}>
            {messages.map((m, i) => (
              <div key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "92%", padding: "8px 11px", borderRadius: 10, background: m.role === "user" ? "hsl(var(--primary) / 0.18)" : "var(--bg-sunken)", border: `1px solid ${m.role === "user" ? "hsl(var(--primary) / 0.3)" : "var(--border-ds)"}`, fontSize: 12.5, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
                {m.content}
              </div>
            ))}
            {loading && <div style={{ fontSize: 12, color: "var(--fg-subtle)" }}>sto leggendo i dati…</div>}
          </div>
        )}
        <form onSubmit={onSubmit} style={{ display: "flex", gap: 8 }}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Es. Mostrami gli utenti bloccati per CV e invia un nudge…"
            disabled={loading}
            style={{ flex: 1, padding: "10px 12px", borderRadius: 10, background: "var(--bg-sunken)", border: "1px solid var(--border-ds)", color: "var(--fg)", fontSize: 13, outline: "none", minWidth: 0 }}
          />
          <button type="submit" disabled={loading || !input.trim()} aria-label="Invia" style={{ width: 40, borderRadius: 10, border: "1px solid var(--border-ds)", background: "var(--bg-sunken)", color: "var(--fg)", cursor: "pointer" }}>
            <Icon name="send" size={14} />
          </button>
        </form>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {SUGGESTIONS.map((c) => (
            <button key={c} type="button" onClick={() => void send(c)} className="adm-pill neutral" style={{ fontWeight: 500, fontSize: 11, cursor: "pointer" }}>
              {c}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="admin-ai-rail" hidden={open}>
        <button ref={railTriggerRef} type="button" className="admin-ai-rail-trigger" onClick={openFromRail}
          aria-label="Apri assistente AI" aria-controls="admin-ai-panel" aria-expanded={open}>
          <span className="admin-ai-rail-icon" aria-hidden="true"><Icon name="sparkles" size={20} /></span>
          <span className="admin-ai-rail-label">Assistente AI</span>
        </button>
      </div>
      {open && (
        <aside id="admin-ai-panel" className="admin-ai-panel" aria-label="Assistente AI">
          {/* Header */}
          <div className="admin-ai-head">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Icon name="sparkles" size={15} />
              <span style={{ fontWeight: 700, fontSize: 14 }}>Admin AI</span>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  title="Nuova conversazione"
                  className="admin-ai-iconbtn"
                >
                  <Icon name="refresh" size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={close}
                aria-label="Chiudi assistente AI"
                className="admin-ai-iconbtn"
              >
                <Icon name="x" size={14} />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="admin-ai-body">
            {messages.length === 0 ? (
              <div style={{ padding: "8px 2px" }}>
                <div style={{ fontSize: 13, color: "var(--fg-muted)", lineHeight: 1.55, marginBottom: 14 }}>
                  Chiedimi dei dati della piattaforma: crescita, conversioni, traffico, candidature, consegne e job pool. Rispondo da metriche aggregate live.
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void send(s)}
                      className="admin-ai-suggestion"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, i) => (
                <div
                  key={i}
                  style={{
                    alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                    maxWidth: "92%",
                    padding: "9px 12px",
                    borderRadius: 12,
                    background: m.role === "user" ? "hsl(var(--primary) / 0.18)" : "var(--bg-elev)",
                    border: m.role === "user" ? "1px solid hsl(var(--primary) / 0.3)" : "1px solid var(--border-ds)",
                    fontSize: 13,
                    lineHeight: 1.55,
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {m.content}
                </div>
              ))
            )}
            {loading && (
              <div style={{ alignSelf: "flex-start", fontSize: 12.5, color: "var(--fg-subtle)", padding: "9px 12px" }}>
                <Icon name="refresh" size={12} /> sto leggendo i dati...
              </div>
            )}
          </div>

          {/* Input */}
          <form onSubmit={onSubmit} className="admin-ai-input">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="Scrivi all’assistente AI"
              placeholder="Chiedi qualcosa..."
              disabled={loading}
              ref={panelInputRef}
            />
            <button type="submit" disabled={loading || !input.trim()} aria-label="Invia">
              <Icon name="arrow-up-right" size={15} />
            </button>
          </form>
          <div className="admin-ai-privacy">
            Solo dati aggregati. Non inserire informazioni personali, CV o contenuti delle candidature.
          </div>
        </aside>
      )}

      <style>{`
        .admin-ai-rail {
          grid-area: 1 / 2;
          display: grid; align-items: center; justify-items: end;
          min-inline-size: 0; z-index: 1; pointer-events: none;
          padding-inline-end: env(safe-area-inset-right, 0px);
        }
        .admin-ai-rail[hidden] { display: none; }
        .admin-ai-rail-trigger {
          display: flex; flex-direction: column; align-items: center; justify-content: center;
          gap: 9px;
          width: 40px; min-height: 154px; padding: 14px 0;
          border: 0; border-radius: 12px 0 0 12px;
          color: var(--primary-fg-ds); background: var(--primary-ds);
          font-size: 13px; font-weight: 650; line-height: 1.15;
          cursor: pointer; pointer-events: auto;
        }
        .admin-ai-rail-icon { display: flex; }
        .admin-ai-rail-label { writing-mode: vertical-rl; white-space: nowrap; }
        .admin-ai-rail-trigger:hover { background: color-mix(in srgb, var(--primary-ds) 88%, var(--primary-fg-ds)); }
        .admin-ai-rail-trigger:focus-visible { outline: 2px solid currentColor; outline-offset: -4px; }
        @media (max-width: 1023px) {
          .admin-ai-rail { display: none; }
        }
        .admin-ai-panel {
          grid-column: 3; grid-row: 1;
          min-width: 0; min-height: 0;
          background: var(--bg-elev); border-inline-start: 1px solid var(--border-ds);
          display: flex; flex-direction: column;
        }
        .admin-ai-head {
          display: flex; align-items: center; justify-content: space-between;
          padding: 14px 16px; border-bottom: 1px solid var(--border-ds); flex-shrink: 0;
        }
        .admin-ai-iconbtn {
          width: 28px; height: 28px; border-radius: 7px; border: 1px solid var(--border-ds);
          background: var(--bg-elev); color: var(--fg-muted); cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center;
        }
        .admin-ai-body {
          flex: 1; min-height: 0; overflow-y: auto; overflow-wrap: anywhere; padding: 14px 16px;
          display: flex; flex-direction: column; gap: 10px;
        }
        .admin-ai-suggestion {
          text-align: left; padding: 9px 12px; border-radius: 10px;
          background: var(--bg-elev); border: 1px solid var(--border-ds);
          color: var(--fg); font-size: 12.5px; cursor: pointer; line-height: 1.4;
        }
        .admin-ai-suggestion:hover { background: var(--bg-sunken); }
        .admin-ai-input {
          display: flex; gap: 8px; padding: 12px 14px;
          border-top: 1px solid var(--border-ds); flex-shrink: 0;
        }
        .admin-ai-input input {
          flex: 1; min-width: 0; padding: 10px 12px; border-radius: 9px;
          background: var(--bg-elev); border: 1px solid var(--border-ds);
          color: var(--fg); font-size: 13px; outline: none;
        }
        .admin-ai-input input:focus { border-color: hsl(var(--primary)); }
        .admin-ai-input button {
          width: 40px; border-radius: 9px; border: none;
          background: hsl(var(--primary)); color: #001a0d; cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center;
        }
        .admin-ai-privacy {
          padding: 0 14px max(12px, env(safe-area-inset-bottom)); font-size: 11px; line-height: 1.4;
          color: var(--fg-subtle); border-top: 0;
        }
        .admin-ai-input button:disabled { opacity: 0.4; cursor: not-allowed; }
      `}</style>
    </>
  );
}
