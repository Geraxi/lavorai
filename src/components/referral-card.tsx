"use client";

import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { toast } from "sonner";
import {
  SectionBody,
  SectionCard,
  SectionHead,
} from "@/components/design/section-card";
import { Icon } from "@/components/design/icon";
import { SharePopover } from "@/components/ui-premium/share-popover";
import { AnalyticsEvent, trackEvent } from "@/lib/analytics";

interface MyReferral {
  code: string;
  link: string;
  stats: { total: number; paying: number; credits?: number; rewards?: number };
}

/**
 * Card "Invita un amico" nel /settings.
 * Mostra il link univoco dell'utente + stats (invitati totali, paganti).
 * Reward: quando un amico completa il primo pagamento, l'invitante riceve
 * un credito pari a un mese del suo piano.
 */
export function ReferralCard() {
  const locale = useLocale();
  const en = locale === "en";
  const tr = (it: string, english: string) => (en ? english : it);
  const [data, setData] = useState<MyReferral | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const response = await fetch("/api/referral/me");
      const body = await response.json();
      if (!response.ok || typeof body.link !== "string" || !body.stats) throw new Error("Referral unavailable");
      setData(body);
      trackEvent(AnalyticsEvent.REFERRAL_INVITE_OPEN);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function copyLink() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(data.link);
      trackEvent(AnalyticsEvent.REFERRAL_INVITE_SHARE, { channel: "copy" });
      toast.success(tr("Link copiato!", "Link copied!"));
    } catch {
      toast.error(tr("Copia fallita — copia manualmente", "Copy failed — copy it manually"));
    }
  }

  return (
    <SectionCard>
      <SectionHead
        icon={<Icon name="sparkles" size={14} />}
        title={tr("Invita un amico", "Invite a friend")}
      />
      <SectionBody>
        <p style={{ fontSize: 12.5, color: "var(--fg-muted)", margin: "0 0 14px", lineHeight: 1.55 }}>
          {tr(
            "Quando un amico si iscrive col tuo link e completa il primo pagamento dopo la prova, ricevi",
            "When a friend signs up with your link and completes their first payment after the trial, you get",
          )}{" "}
          <strong style={{ color: "var(--fg)" }}>
            {tr("un mese di credito", "one month of credit")}
          </strong>
          {tr(
            ": sul prossimo rinnovo se sei abbonato, altrimenti al tuo prossimo upgrade.",
            ": on your next renewal if you subscribe, otherwise on your next upgrade.",
          )}
          {data && (data.stats.credits ?? 0) > 0 && (
            <span style={{ display: "block", marginTop: 6, color: "hsl(var(--primary))", fontWeight: 600 }}>
              {tr("Hai", "You have")} {data.stats.credits}{" "}
              {(data.stats.credits === 1
                ? tr("mese gratis", "free month")
                : tr("mesi gratis", "free months"))}{" "}
              {tr("da usare al prossimo checkout.", "to use at your next checkout.")}
            </span>
          )}
        </p>

        {loading ? (
          <div style={{ fontSize: 13, color: "var(--fg-muted)" }}>{tr("Carico…", "Loading…")}</div>
        ) : !data ? (
          <div role="alert" style={{ fontSize: 13, color: "var(--fg-muted)" }}>
            {tr("Il link di invito non è disponibile.", "Your invite link is unavailable.")}{" "}
            <button type="button" className="ds-btn ds-btn-sm" onClick={() => void load()}>
              {tr("Riprova", "Retry")}
            </button>
          </div>
        ) : (
          <>
            <div
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                marginBottom: 14,
                flexWrap: "wrap",
              }}
            >
              <input
                readOnly
                aria-label={tr("Il tuo link di invito", "Your invite link")}
                value={data.link}
                style={{
                  flex: 1,
                  fontSize: 13,
                  padding: "9px 12px",
                  borderRadius: 8,
                  border: "1px solid var(--border-ds)",
                  background: "var(--bg)",
                  color: "var(--fg)",
                  fontFamily: "var(--font-mono, monospace)",
                  minWidth: 0,
                }}
                onFocus={(e) => e.currentTarget.select()}
              />
              <button
                type="button"
                onClick={() => void copyLink()}
                className="ds-btn"
                style={{ padding: "8px 14px", fontSize: 13, flexShrink: 0 }}
              >
                <Icon name="check" size={12} /> {tr("Copia", "Copy")}
              </button>
              <SharePopover
                link={data.link}
                onShare={(channel) => trackEvent(AnalyticsEvent.REFERRAL_INVITE_SHARE, { channel })}
                labels={{
                  share: tr("Condividi", "Share"),
                  copy: tr("Copia", "Copy"),
                  copied: tr("Copiato", "Copied"),
                  close: tr("Chiudi", "Close"),
                  channels: {
                    whatsapp: "WhatsApp",
                    x: "X",
                    linkedin: "LinkedIn",
                    email: tr("Email", "Email"),
                  },
                }}
              />
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
              }}
            >
              <Stat label={tr("Invitati", "Invited")} value={data.stats.total} />
              <Stat label={tr("Premi confermati", "Confirmed rewards")} value={data.stats.paying} tone="good" />
            </div>
          </>
        )}
      </SectionBody>
    </SectionCard>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "good";
}) {
  return (
    <div
      style={{
        padding: 12,
        borderRadius: 10,
        background: "var(--bg)",
        border: "1px solid var(--border-ds)",
      }}
    >
      <div
        style={{
          fontSize: 10.5,
          color: "var(--fg-subtle)",
          textTransform: "uppercase",
          letterSpacing: "0.08em",
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: 22,
          fontWeight: 700,
          color: tone === "good" ? "hsl(var(--primary))" : "var(--fg)",
          marginTop: 2,
          fontFeatureSettings: '"tnum"',
        }}
      >
        {value}
      </div>
    </div>
  );
}
