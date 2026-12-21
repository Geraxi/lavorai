"use client";

import { useState, useRef, useEffect, type FormEvent, type CSSProperties } from "react";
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
 * assistant). Floating panel a destra, toggle con bottone fisso.
 */
export function AdminAssistant({ embedded = false }: { embedded?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  // Apertura dalla voce "Assistente AI" della sidebar (evento globale) + Esc per chiudere.
  useEffect(() => {
    const onOpen = () => setOpen(true);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("lavorai:admin-assistant", onOpen);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("lavorai:admin-assistant", onOpen); window.removeEventListener("keydown", onKey); };
  }, []);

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
      <AssistantOrb onClick={() => setOpen(true)} />

      {open && (
        <div className="admin-ai-panel">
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
                onClick={() => setOpen(false)}
                aria-label="Chiudi"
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
              placeholder="Chiedi qualcosa..."
              disabled={loading}
              autoFocus
            />
            <button type="submit" disabled={loading || !input.trim()} aria-label="Invia">
              <Icon name="arrow-up-right" size={15} />
            </button>
          </form>
          <div className="admin-ai-privacy">
            Solo dati aggregati. Non inserire informazioni personali, CV o contenuti delle candidature.
          </div>
        </div>
      )}

      <style>{`
        /* Assistant orb: the reference render itself, used as the orb texture
           and framed to a circle, with a soft green outer glow. Motion
           (the glow breathe) respects prefers-reduced-motion. */
        .admin-ai-fab {
          position: fixed; bottom: 24px; right: 24px; z-index: 70;
          width: 60px; height: 60px; padding: 0; border: 0; border-radius: 50%;
          overflow: hidden; isolation: isolate;
          background: #02060e;
          cursor: pointer;
          box-shadow: 0 16px 36px -12px rgba(8,120,78,0.58), 0 0 40px -10px rgba(16,185,129,0.52);
          transition: transform .22s cubic-bezier(.23,1,.32,1), box-shadow .22s;
          animation: admin-orb-breathe 5s ease-in-out infinite;
        }
        .admin-ai-fab-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        /* animated orb loop (LIA-Loop), framed so the sphere fills the circle */
        .admin-ai-orb-video { position: absolute; left: 50%; top: 46%; width: 142%; height: 142%; transform: translate(-50%, -50%); object-fit: cover; pointer-events: none; z-index: 1; }
        @keyframes admin-orb-breathe {
          0%, 100% { box-shadow: 0 16px 34px -12px rgba(8,120,78,0.48), 0 0 34px -14px rgba(16,185,129,0.42); }
          50%      { box-shadow: 0 18px 44px -12px rgba(8,120,78,0.62), 0 0 56px -8px rgba(16,185,129,0.64); }
        }
        @media (hover: hover) and (pointer: fine) {
          .admin-ai-fab:hover { transform: translateY(-2px) scale(1.06); }
        }
        .admin-ai-fab:active { transform: translateY(0) scale(.98); }
        .admin-ai-fab:focus-visible { outline: 2px solid #00efa0; outline-offset: 3px; }
        /* Mobile: above the bottom nav, a touch smaller. */
        @media (max-width: 1023px) {
          .admin-ai-fab {
            bottom: calc(88px + env(safe-area-inset-bottom)); right: max(14px, env(safe-area-inset-right));
            width: 54px; height: 54px;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .admin-ai-fab { animation: none; }
        }
        .admin-ai-panel {
          position: fixed; top: 0; right: 0; bottom: 0; z-index: 71;
          width: 400px; max-width: 92vw;
          background: var(--bg); border-left: 1px solid var(--border-ds);
          box-shadow: -20px 0 50px rgba(0,0,0,0.4);
          display: flex; flex-direction: column;
          animation: admin-ai-slide 0.22s cubic-bezier(0.2,0.8,0.3,1);
        }
        @keyframes admin-ai-slide { from { transform: translateX(100%); } to { transform: translateX(0); } }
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
          flex: 1; overflow-y: auto; padding: 14px 16px;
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
          flex: 1; padding: 10px 12px; border-radius: 9px;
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
          padding: 0 14px 12px; font-size: 11px; line-height: 1.4;
          color: var(--fg-subtle); border-top: 0;
        }
        .admin-ai-input button:disabled { opacity: 0.4; cursor: not-allowed; }
      `}</style>
    </>
  );
}

/**
 * Orb flottante dell'assistente: il loop video fornito (LIA-Loop) con le
 * particelle smeraldo in movimento, ritagliato a cerchio. Il poster .webp
 * copre il primo paint e fa da fallback per prefers-reduced-motion
 * (niente autoplay → resta il fotogramma statico).
 */
export function AssistantOrb({
  onClick,
  style,
}: {
  onClick?: () => void;
  style?: CSSProperties;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduce) {
      video.pause();
      return;
    }
    const play = () => { void video.play().catch(() => {}); };
    if (video.readyState >= 2) play();
    else video.addEventListener("canplay", play, { once: true });
    return () => video.removeEventListener("canplay", play);
  }, []);

  return (
    <button
      type="button"
      className="admin-ai-fab"
      onClick={onClick}
      aria-label="Apri Admin AI"
      style={style}
    >
      <video
        ref={videoRef}
        className="admin-ai-orb-video"
        poster="/assistant-orb.webp"
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
      >
        <source src="/assistant-orb.mp4" type="video/mp4" />
      </video>
      <span className="admin-ai-fab-label">Admin AI</span>
    </button>
  );
}
