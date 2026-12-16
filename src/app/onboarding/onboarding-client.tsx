"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Icon, type IconName } from "@/components/design/icon";
import { SupportLink } from "@/components/support-link";
import { Logo } from "@/components/logo";
import { LOCATION_PREFS, ROLE_PREFERENCES } from "@/lib/ui-applications";

type StepDef = {
  key: "cv" | "profile" | "details" | "prefs" | "confirm";
  label: string;
  icon: IconName;
};

type Seniority = "junior" | "mid" | "senior" | "lead" | "principal";
type EnglishLevel = "none" | "a2" | "b1" | "b2" | "c1" | "c2";
type Notice = "immediate" | "1m" | "2m" | "3m_plus";

interface Details {
  seniority: Seniority | null;
  yearsExperience: number;
  englishLevel: EnglishLevel;
  italianNative: boolean;
  euAuthorized: boolean;
  noticePeriod: Notice | null;
  avoidCompanies: string;
}

// Un profilo attivo deve avere CV, preferenze e dettagli professionali
// sufficienti a generare candidature pertinenti.
const STEPS: StepDef[] = [
  { key: "cv", label: "CV", icon: "file" },
  { key: "prefs", label: "Role & Location", icon: "target" },
  { key: "details", label: "Dettagli", icon: "user" },
  { key: "confirm", label: "Launch", icon: "zap" },
];

interface RolePref {
  title: string;
  count?: number; // opzionale, riferimento quando disponibile
  selected: boolean;
}
interface LocationPref {
  city: string;
  count?: number;
  selected: boolean;
}

interface InitialCvState {
  filename: string;
  chars: number;
  preview: string;
}

interface ProfileState {
  firstName: string;
  lastName: string;
  title: string;
  email: string;
  phone: string;
  city: string;
  seniority: Seniority | null;
  yearsExperience: number | null;
  englishLevel: EnglishLevel | null;
  suggestedRoles?: string[];
  suggestedCities?: string[];
}

interface InitialState {
  cv: InitialCvState | null;
  profile: ProfileState | null;
}

interface OnboardingDemo {
  target: { title: string; company: string | null; location: string | null; matchedJob: boolean };
  atsScore: number;
  summary: string;
  skills: string[];
  suggestions: string[];
  coverLetter: string;
}

export default function OnboardingClient({
  initial,
}: {
  initial: InitialState;
}) {
  const t = useTranslations("onboarding");
  const router = useRouter();
  const { update: updateSession } = useSession();
  const [step, setStep] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const [demo, setDemo] = useState<OnboardingDemo | null>(null);
  // Modalità di invio scelta esplicitamente dall'utente. Default = con
  // conferma ("hybrid": il motore prepara, l'utente approva ogni invio).
  // L'invio automatico è opt-in: parte solo se l'utente lo seleziona qui
  // o dalle Preferenze.
  const [sendMode, setSendMode] = useState<SendMode>("hybrid");
  // Steps localized — usiamo questo array invece di STEPS in render
  const stepsLocalized: StepDef[] = STEPS.map((s, i) => ({
    ...s,
    label:
      i === 0
        ? t("stepCv")
        : i === 1
          ? t("stepPrefs")
          : i === 2
            ? "Dettagli"
            : t("stepLaunch"),
  }));
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [replacingCv, setReplacingCv] = useState(false);
  const uploadInFlight = useRef(false);
  const [cvInfo, setCvInfo] = useState<InitialCvState | null>(initial.cv);
  const [profile, setProfile] = useState<ProfileState | null>(initial.profile);
  // Ruoli: pre-popolati dai suggeriti AI dal CV (se disponibili), altrimenti
  // lista default. L'utente può aggiungerne altri manualmente in Step 3.
  const [roles, setRoles] = useState<RolePref[]>(() => {
    const suggested = (initial.profile as ProfileState | null)?.suggestedRoles;
    if (suggested && suggested.length > 0) {
      return suggested.map((title, i) => ({ title, selected: i < 3 }));
    }
    return ROLE_PREFERENCES.map((r) => ({
      title: r.title,
      selected: r.selected,
    }));
  });
  const [locations, setLocations] = useState<LocationPref[]>(() => {
    const suggested = (initial.profile as ProfileState | null)?.suggestedCities;
    if (suggested && suggested.length > 0) {
      return suggested.map((city, i) => ({ city, selected: i < 3 }));
    }
    return LOCATION_PREFS.map((l) => ({
      city: l.city,
      selected: l.selected,
    }));
  });
  const [salary, setSalary] = useState(45);
  const [modeSel, setModeSel] = useState({
    remoto: true,
    ibrido: true,
    sede: false,
  });
  const [employmentType, setEmploymentType] = useState<
    "employee" | "piva" | "both"
  >("employee");
  const [dailyRate, setDailyRate] = useState<string>("");
  const [availableFrom, setAvailableFrom] = useState<string>("");
  const [portfolioUrl, setPortfolioUrl] = useState<string>("");
  const [details, setDetails] = useState<Details>({
    seniority: initial.profile?.seniority ?? null,
    yearsExperience:
      initial.profile?.yearsExperience != null
        ? initial.profile.yearsExperience
        : 3,
    englishLevel: initial.profile?.englishLevel ?? "b2",
    italianNative: true,
    euAuthorized: true,
    noticePeriod: null,
    avoidCompanies: "",
  });
  const [savingDetails, setSavingDetails] = useState(false);

  async function onUpload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file || uploadInFlight.current) return;
    uploadInFlight.current = true;
    setUploading(true);
    const fd = new FormData();
    fd.set("cv", file);
    try {
      const res = await fetch("/api/onboarding/cv", {
        method: "POST",
        body: fd,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(body?.message ?? t("errorUpload"));
        return;
      }
      setCvInfo({
        filename: file.name,
        chars: body.chars,
        preview: body.preview ?? "",
      });
      const extracted = (body.profile ?? null) as ProfileState | null;
      setProfile(extracted);
      if (extracted) {
        if (extracted.suggestedRoles?.length) setRoles(extracted.suggestedRoles.map((title, i) => ({ title, selected: i < 3 })));
        else if (extracted.title) setRoles([{ title: extracted.title, selected: true }]);
        if (extracted.suggestedCities?.length) setLocations(extracted.suggestedCities.map((city, i) => ({ city, selected: i < 3 })));
        else if (extracted.city) setLocations([{ city: extracted.city, selected: true }]);
      }
      setFile(null);
      setReplacingCv(false);
      toast.success(t("cvUploaded"));
    } catch {
      toast.error(t("errorUpload"));
    } finally {
      uploadInFlight.current = false;
      setUploading(false);
    }
  }

  async function saveDetails() {
    setSavingDetails(true);
    try {
      const response = await fetch("/api/onboarding/details", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          seniority: details.seniority,
          yearsExperience: details.yearsExperience,
          englishLevel: details.englishLevel,
          italianNative: details.italianNative,
          euAuthorized: details.euAuthorized,
          noticePeriod: details.noticePeriod,
          avoidCompanies: details.avoidCompanies.trim() || null,
        }),
      });
      return response.ok;
    } catch (err) {
      console.error("saveDetails failed", err);
      return false;
    } finally {
      setSavingDetails(false);
    }
  }

  const preferencesValid = () => {
    if (!roles.some(r => r.selected)) { toast.error(t("selectRoleError")); return false; }
    if (!modeSel.remoto && !modeSel.ibrido && !modeSel.sede) { toast.error(t("selectModeError")); return false; }
    return true;
  };
  const next = async () => {
    if (step === 1) {
      const hasRole = roles.some((role) => role.selected);
      const hasLocation = locations.some((location) => location.selected);
      const hasWorkMode = Object.values(modeSel).some(Boolean);
      if (!hasRole || !hasLocation || !hasWorkMode) {
        toast.error("Scegli almeno un ruolo, una località e una modalità di lavoro.");
        return;
      }
    }
    if (step === 2) {
      if (!details.seniority || !details.englishLevel || !details.noticePeriod) {
        toast.error("Completa seniority, inglese e preavviso per continuare.");
        return;
      }
      if (!(await saveDetails())) {
        toast.error(t("retryError"));
        return;
      }
    }
    setStep((s) => Math.min(stepsLocalized.length - 1, s + 1));
  };
  const prev = () => setStep((s) => Math.max(0, s - 1));
  const finish = async () => {
    if (finishing || !preferencesValid()) return;
    setFinishing(true);
    try {
    // Salviamo il setup prima della demo, ma l'onboarding termina soltanto
    // dopo che l'utente ha visto il CV e la lettera personalizzati.
    const selectedRoles = roles.filter((r) => r.selected).map((r) => r.title);
    const selectedCities = locations
      .filter((l) => l.selected)
      .map((l) => l.city);
    const result = await fetch("/api/onboarding/preferences", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        roles: selectedRoles,
        locations: selectedCities,
        salaryMin: salary,
        modeSel,
        employmentType,
        dailyRate: dailyRate.trim()
          ? Math.max(0, Math.min(5000, parseInt(dailyRate, 10) || 0))
          : null,
        availableFrom: availableFrom.trim() || null,
        portfolioUrl: portfolioUrl.trim() || null,
      }),
    }).catch(() => null);

    if (!result?.ok) {
      const error = result
        ? await result.json().catch(() => null)
        : null;
      toast.error(error?.message ?? t("retryError"));
      return;
    }

    const modeResult = await fetch("/api/preferences/mode", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ autoApplyMode: sendMode }),
    }).catch(() => null);
    if (!modeResult?.ok) {
      toast.error(t("retryError"));
      return;
    }

    if (!demo) {
      const preview = await fetch("/api/onboarding/demo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetRole: selectedRoles[0] }),
      });
      const previewBody = await preview.json().catch(() => null);
      if (!preview.ok) {
        toast.error(previewBody?.message ?? "Non siamo riusciti a creare l'anteprima. Riprova.");
        return;
      }
      setDemo(previewBody as OnboardingDemo);
      toast.success("La tua anteprima personalizzata è pronta.");
      return;
    }

    const complete = await fetch("/api/onboarding/demo/complete", { method: "POST" });
    if (!complete.ok) {
      const error = await complete.json().catch(() => null);
      toast.error(error?.message ?? t("retryError"));
      return;
    }

    // Carta già confermata: completa il profilo dopo l’anteprima.
    await fetch("/api/onboarding/welcome-seen", { method: "POST" }).catch(
      () => null,
    );
    await updateSession().catch(() => null);
    router.push("/dashboard");
    router.refresh();
    } catch {
      toast.error(t("retryError"));
    } finally {
      setFinishing(false);
    }
  };

  const canContinueStep0 = cvInfo !== null && !replacingCv;

  return (
    <div className="ob-root">
      {/* ===== Mobile / tablet: progress bar orizzontale in alto ===== */}
      <div className="ob-mobile-bar">
        <div className="ob-mobile-brand" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <Logo size="sm" />
          <SupportLink compact />
        </div>
        <div className="ob-mobile-progress">
          {STEPS.map((_, i) => (
            <div
              key={i}
              className="ob-mobile-dot"
              data-done={i < step ? "true" : "false"}
              data-current={i === step ? "true" : "false"}
            />
          ))}
          <div
            className="mono"
            style={{ fontSize: 11, color: "var(--fg-muted)", marginLeft: 6 }}
          >
            {step + 1}/{stepsLocalized.length} · {stepsLocalized[step].label}
          </div>
        </div>
      </div>

      {/* ===== Desktop: Rail sinistro con stepper verticale ===== */}
      <aside className="ob-rail">
        <Logo size="sm" />
        <SupportLink compact />

        <div className="ob-stepper">
          {stepsLocalized.map((s, i) => {
            const done = i < step;
            const current = i === step;
            return (
              <button
                key={s.key}
                type="button"
                disabled={!done}
                aria-current={current ? "step" : undefined}
                className="ob-step"
                data-done={done ? "true" : "false"}
                data-current={current ? "true" : "false"}
                onClick={() => {
                  if (done) setStep(i);
                }}
              >
                <div className="ob-step-dot">
                  {done ? (
                    <Icon name="check" size={13} />
                  ) : (
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>
                      {i + 1}
                    </span>
                  )}
                </div>
                <div className="ob-step-label">
                  <div className="ob-step-index">Step {i + 1}</div>
                  <div className="ob-step-name">{s.label}</div>
                </div>
              </button>
            );
          })}
        </div>

        <div style={{ marginTop: "auto", fontSize: 11.5, color: "var(--fg-subtle)", lineHeight: 1.5 }}>
          Bastano 2 minuti. LavorAI prepara le candidature, tu decidi quando inviarle.
        </div>
      </aside>

      {/* ===== Main content ===== */}
      <main className="ob-main">
        <div style={{ flex: 1, maxWidth: 560, width: "100%" }}>
          {step === 0 && (
            <StepCvUpload
              cvInfo={cvInfo}
              file={file}
              setFile={setFile}
              uploading={uploading}
              replacing={replacingCv}
              onReplace={() => { setFile(null); setReplacingCv(true); }}
              onCancel={() => { setFile(null); setReplacingCv(false); }}
              onUpload={onUpload}
            />
          )}
          {step === 1 && (
            <StepPreferences
              roles={roles}
              setRoles={setRoles}
              locations={locations}
              setLocations={setLocations}
              salary={salary}
              setSalary={setSalary}
              modeSel={modeSel}
              setModeSel={setModeSel}
              employmentType={employmentType}
              setEmploymentType={setEmploymentType}
              dailyRate={dailyRate}
              setDailyRate={setDailyRate}
              availableFrom={availableFrom}
              setAvailableFrom={setAvailableFrom}
              portfolioUrl={portfolioUrl}
              setPortfolioUrl={setPortfolioUrl}
            />
          )}
          {step === 2 && (
            <StepDetails details={details} setDetails={setDetails} />
          )}
          {step === 3 && (
            <StepConfirm
              salary={salary}
              rolesSelected={roles.filter((r) => r.selected).length}
              locationsSummary={locations
                .filter((l) => l.selected)
                .map((l) => l.city)
                .join(" · ")}
              details={details}
              demo={demo}
              sendMode={sendMode}
              setSendMode={setSendMode}
            />
          )}
        </div>

        {/* Nav */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginTop: 40,
            maxWidth: 520,
            width: "100%",
          }}
        >
          <button
            type="button"
            className="ds-btn ds-btn-ghost"
            style={{ visibility: step === 0 ? "hidden" : "visible" }}
            onClick={prev}
            disabled={finishing}
          >
            ← {t("back")}
          </button>
          <button
            type="button"
            className="ds-btn ds-btn-primary"
            onClick={step === stepsLocalized.length - 1 ? finish : next}
            disabled={finishing || uploading || savingDetails || (step === 0 && !canContinueStep0)}
            style={{
              opacity: finishing || uploading || savingDetails || (step === 0 && !canContinueStep0) ? 0.5 : 1,
              cursor: finishing || uploading || savingDetails || (step === 0 && !canContinueStep0) ? "not-allowed" : "pointer",
            }}
          >
            {finishing
              ? (demo ? "Apertura dashboard…" : "Creo la tua anteprima…")
              : step === stepsLocalized.length - 1
                ? (demo ? "Completa il profilo" : "Vedi CV e lettera personalizzati")
                : t("continue")}{" "}
            <Icon name="arrow-right" size={13} />
          </button>
        </div>
      </main>

      {/* ===== Right: CV preview reale ===== */}
      <aside className="ob-preview">
        <RealCvPreview cvInfo={cvInfo} profile={profile} />

        <div
          style={{
            position: "absolute",
            top: 24,
            right: 28,
            display: "flex",
            gap: 6,
          }}
        >
          {cvInfo && (
            <>
              <span className="ds-chip">
                <span className="ds-dot ds-dot-green" /> CV analizzato
              </span>
              <span className="ds-chip ds-chip-blue">ATS-friendly</span>
            </>
          )}
        </div>
        <div
          className="mono"
          style={{
            position: "absolute",
            bottom: 32,
            left: 40,
            right: 40,
            fontSize: 11.5,
            color: "var(--fg-muted)",
          }}
        >
          Anteprima · verrà adattato automaticamente al JD di ogni candidatura
        </div>
      </aside>

    </div>
  );
}

function StepCvUpload({
  cvInfo,
  file,
  setFile,
  uploading,
  replacing,
  onReplace,
  onCancel,
  onUpload,
}: {
  cvInfo: { filename: string; chars: number } | null;
  file: File | null;
  setFile: (f: File | null) => void;
  uploading: boolean;
  replacing: boolean;
  onReplace: () => void;
  onCancel: () => void;
  onUpload: (e: FormEvent<HTMLFormElement>) => void;
}) {
  const t = useTranslations("onboarding");
  if (cvInfo && !replacing) {
    return (
      <>
        <h1 style={stepTitle}>{t("cvReadyTitle")}</h1>
        <p style={stepLead}>{t("cvReadyBody")}</p>
        <div
          className="ds-card"
          style={{
            padding: 20,
            display: "flex",
            alignItems: "center",
            gap: 16,
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 10,
              background: "var(--primary-weak)",
              color: "var(--primary-ds)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <Icon name="file" size={20} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 2 }}>
              {cvInfo.filename}
            </div>
            <div className="mono" style={{ fontSize: 11.5, color: "var(--fg-muted)" }}>
              {t("charsExtracted", { count: cvInfo.chars.toLocaleString() })}
            </div>
          </div>
          <span
            className="ds-chip"
            style={{
              background: "var(--primary-weak)",
              color: "var(--primary-ds)",
              borderColor: "transparent",
            }}
          >
            <Icon name="check" size={11} />
            {t("cvAnalyzed")}
          </span>
        </div>
        <button type="button" className="ds-btn" style={{ marginTop: 14 }} onClick={onReplace}>
          {t("cvReplace")}
        </button>
      </>
    );
  }

  return (
    <>
      <h1 style={stepTitle}>{t(replacing ? "cvReplace" : "cvStartTitle")}</h1>
      <p style={stepLead}>{t(replacing ? "cvReplaceBody" : "cvStartBody")}</p>

      <form onSubmit={onUpload}>
        <label
          htmlFor="cv-input"
          className={`ds-upload-zone premium${file ? " has-file" : ""}`}
          style={{ padding: "44px 28px" }}
        >
          {!file ? (
            <>
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 14,
                  background: "var(--bg-sunken)",
                  border: "1px solid var(--border-ds)",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 16px",
                  transition: "transform 0.3s",
                }}
              >
                <Icon name="upload" size={22} />
              </div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 600,
                  marginBottom: 4,
                  letterSpacing: "-0.01em",
                }}
              >
                Trascina qui il tuo CV
              </div>
              <div style={{ fontSize: 12.5, color: "var(--fg-muted)" }}>
                oppure clicca per selezionare · PDF o DOCX · max 10 MB
              </div>
            </>
          ) : (
            <div className="flex items-center justify-center gap-3">
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 8,
                  background: "var(--bg-elev)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon
                  name="check"
                  size={18}
                  style={{ color: "var(--primary-ds)" }}
                />
              </div>
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{file.name}</div>
                <div
                  className="mono"
                  style={{ fontSize: 11, color: "var(--fg-muted)" }}
                >
                  {(file.size / 1024).toFixed(1)} KB
                </div>
              </div>
            </div>
          )}
          <input
            id="cv-input"
            type="file"
            accept=".pdf,.docx"
            disabled={uploading}
            className="sr-only"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>

        {file && (
          <button
            type="submit"
            className="ds-btn ds-btn-primary"
            style={{ marginTop: 14, width: "100%" }}
            disabled={uploading}
          >
            {uploading ? t("analyzing") : t("analyzeCv")}
          </button>
        )}
      </form>
      {replacing && (
        <button type="button" className="ds-btn" style={{ marginTop: 12 }} onClick={onCancel} disabled={uploading}>
          {t("cvKeepCurrent")}
        </button>
      )}
    </>
  );
}

const stepTitle: React.CSSProperties = {
  fontSize: 30,
  fontWeight: 600,
  letterSpacing: "-0.025em",
  margin: "0 0 10px",
  lineHeight: 1.15,
};

const stepLead: React.CSSProperties = {
  fontSize: 14.5,
  color: "var(--fg-muted)",
  margin: "0 0 32px",
  lineHeight: 1.55,
};

function RealCvPreview({
  cvInfo,
  profile,
}: {
  cvInfo: InitialCvState | null;
  profile: ProfileState | null;
}) {
  if (!cvInfo) {
    return (
      <div
        className="ds-cv-preview"
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 280,
          color: "#5B5D61",
          fontSize: 13,
          textAlign: "center",
        }}
      >
        <div style={{ marginBottom: 10, opacity: 0.4, display: "flex", justifyContent: "center" }}><Icon name="file" size={32} /></div>
        <div>Carica il CV per vedere l&apos;anteprima</div>
      </div>
    );
  }

  const name =
    profile && (profile.firstName || profile.lastName)
      ? `${profile.firstName} ${profile.lastName}`.trim()
      : cvInfo.filename.replace(/\.[^.]+$/, "");

  const subtitleParts = [profile?.title, profile?.city, profile?.email].filter(
    (p): p is string => Boolean(p && p.length > 0),
  );

  return (
    <div className="ds-cv-preview">
      <h1 style={{ margin: "0 0 2px", fontSize: 18, letterSpacing: "-0.02em" }}>
        {name}
      </h1>
      {subtitleParts.length > 0 && (
        <div style={{ fontSize: 11, color: "#5B5D61", marginBottom: 14 }}>
          {subtitleParts.join(" · ")}
        </div>
      )}
      <CvHeading>Estratto dal tuo CV</CvHeading>
      <div
        style={{
          fontSize: 11,
          lineHeight: 1.55,
          color: "#0F1012",
          whiteSpace: "pre-wrap",
          maxHeight: 380,
          overflow: "hidden",
          position: "relative",
          maskImage:
            "linear-gradient(to bottom, black calc(100% - 40px), transparent)",
          WebkitMaskImage:
            "linear-gradient(to bottom, black calc(100% - 40px), transparent)",
        }}
      >
        {cvInfo.preview}
      </div>
      <div
        className="mono"
        style={{
          marginTop: 10,
          fontSize: 10.5,
          color: "#8A8C90",
          letterSpacing: "0.04em",
        }}
      >
        {cvInfo.chars.toLocaleString("it-IT")} caratteri · {cvInfo.filename}
      </div>
    </div>
  );
}

function CvHeading({ children }: { children: React.ReactNode }) {
  return (
    <h2
      style={{
        fontSize: 10.5,
        textTransform: "uppercase",
        letterSpacing: "0.08em",
        color: "#5B5D61",
        margin: "14px 0 6px",
        borderBottom: "1px solid #E6E4DD",
        paddingBottom: 4,
      }}
    >
      {children}
    </h2>
  );
}

function StepProfile({ profile }: { profile: ProfileState | null }) {
  return (
    <>
      <h1 style={stepTitle}>Conferma i tuoi dati</h1>
      <p style={stepLead}>
        {profile
          ? "Abbiamo estratto queste informazioni dal tuo CV. Verifica e correggi dove serve — le useremo in ogni candidatura."
          : "Inserisci i tuoi dati — li useremo in ogni candidatura."}
      </p>
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <label className="ds-label">Nome</label>
            <input
              className="ds-input"
              defaultValue={profile?.firstName ?? ""}
              placeholder="Mario"
            />
          </div>
          <div>
            <label className="ds-label">Cognome</label>
            <input
              className="ds-input"
              defaultValue={profile?.lastName ?? ""}
              placeholder="Rossi"
            />
          </div>
        </div>
        <div>
          <label className="ds-label">Titolo professionale</label>
          <input
            className="ds-input"
            defaultValue={profile?.title ?? ""}
            placeholder="es. Senior Product Designer"
          />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <div>
            <label className="ds-label">Email</label>
            <input
              className="ds-input"
              defaultValue={profile?.email ?? ""}
              placeholder="mario.rossi@esempio.it"
            />
          </div>
          <div>
            <label className="ds-label">Telefono</label>
            <input
              className="ds-input"
              defaultValue={profile?.phone ?? ""}
              placeholder="+39 ..."
            />
          </div>
        </div>
        <div>
          <label className="ds-label">Città</label>
          <input
            className="ds-input"
            defaultValue={profile?.city ?? ""}
            placeholder="Milano"
          />
        </div>
      </div>
    </>
  );
}

function StepDetails({
  details,
  setDetails,
}: {
  details: Details;
  setDetails: React.Dispatch<React.SetStateAction<Details>>;
}) {
  const seniorityOpts: { k: Seniority; l: string }[] = [
    { k: "junior", l: "Junior" },
    { k: "mid", l: "Mid" },
    { k: "senior", l: "Senior" },
    { k: "lead", l: "Lead" },
    { k: "principal", l: "Principal" },
  ];
  const englishOpts: { k: EnglishLevel; l: string }[] = [
    { k: "none", l: "—" },
    { k: "a2", l: "A2" },
    { k: "b1", l: "B1" },
    { k: "b2", l: "B2" },
    { k: "c1", l: "C1" },
    { k: "c2", l: "C2" },
  ];
  const noticeOpts: { k: Notice; l: string }[] = [
    { k: "immediate", l: "Subito" },
    { k: "1m", l: "1 mese" },
    { k: "2m", l: "2 mesi" },
    { k: "3m_plus", l: "3+ mesi" },
  ];

  return (
    <>
      <h1 style={stepTitle}>Qualche dettaglio</h1>
      <p style={stepLead}>
        Più preciso è il tuo profilo, più mirate saranno le candidature
        automatiche. Bastano 30 secondi.
      </p>
      <div style={{ display: "grid", gap: 20 }}>
        <div>
          <label className="ds-label">Seniority</label>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {seniorityOpts.map((o) => (
              <Pill
                key={o.k}
                selected={details.seniority === o.k}
                onClick={() =>
                  setDetails((d) => ({
                    ...d,
                    seniority: d.seniority === o.k ? null : o.k,
                  }))
                }
              >
                {o.l}
              </Pill>
            ))}
          </div>
        </div>

        <div>
          <label className="ds-label">
            Anni di esperienza ·{" "}
            <span className="mono" style={{ color: "var(--fg)" }}>
              {details.yearsExperience}
              {details.yearsExperience >= 20 ? "+" : ""}
            </span>
          </label>
          <input
            type="range"
            min="0"
            max="20"
            value={details.yearsExperience}
            onChange={(e) =>
              setDetails((d) => ({
                ...d,
                yearsExperience: Number(e.target.value),
              }))
            }
            style={{ width: "100%" }}
          />
        </div>

        <div>
          <label className="ds-label">Inglese</label>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {englishOpts.map((o) => (
              <Pill
                key={o.k}
                selected={details.englishLevel === o.k}
                onClick={() =>
                  setDetails((d) => ({ ...d, englishLevel: o.k }))
                }
              >
                {o.l}
              </Pill>
            ))}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <ToggleCard
            checked={details.italianNative}
            onChange={(v) => setDetails((d) => ({ ...d, italianNative: v }))}
            title="Italiano madrelingua"
            body="Alcuni annunci lo richiedono esplicitamente."
          />
          <ToggleCard
            checked={details.euAuthorized}
            onChange={(v) => setDetails((d) => ({ ...d, euAuthorized: v }))}
            title="Autorizzato a lavorare in UE"
            body="Evita annunci che richiedono sponsor."
          />
        </div>

        <div>
          <label className="ds-label">Preavviso</label>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {noticeOpts.map((o) => (
              <Pill
                key={o.k}
                selected={details.noticePeriod === o.k}
                onClick={() =>
                  setDetails((d) => ({
                    ...d,
                    noticePeriod: d.noticePeriod === o.k ? null : o.k,
                  }))
                }
              >
                {o.l}
              </Pill>
            ))}
          </div>
        </div>

        <div>
          <label className="ds-label">
            Aziende da evitare{" "}
            <span style={{ color: "var(--fg-subtle)", fontWeight: 400 }}>
              · opzionale
            </span>
          </label>
          <input
            className="ds-input"
            placeholder="es. Accenture, Deloitte, Capgemini"
            value={details.avoidCompanies}
            onChange={(e) =>
              setDetails((d) => ({ ...d, avoidCompanies: e.target.value }))
            }
          />
          <div style={{ fontSize: 11.5, color: "var(--fg-subtle)", marginTop: 6 }}>
            Separa con virgola. Non candideremo a queste aziende.
          </div>
        </div>
      </div>
    </>
  );
}

function ChipGroup({
  items,
  onToggle,
  onRemove,
}: {
  items: { label: string; selected: boolean }[];
  onToggle: (i: number) => void;
  onRemove: (i: number) => void;
}) {
  if (items.length === 0) {
    return (
      <div
        style={{
          fontSize: 12.5,
          color: "var(--fg-subtle)",
          padding: "10px 0",
        }}
      >
        Nessun ruolo ancora. Aggiungi il primo qui sotto.
      </div>
    );
  }
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {items.map((it, i) => (
        <div
          key={`${it.label}-${i}`}
          className="group"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "6px 4px 6px 12px",
            borderRadius: 999,
            border: `1px solid ${it.selected ? "var(--fg)" : "var(--border-strong)"}`,
            background: it.selected ? "var(--fg)" : "var(--bg-elev)",
            color: it.selected ? "var(--bg)" : "var(--fg)",
            fontSize: 12.5,
            fontWeight: 500,
            cursor: "pointer",
            transition: "all 0.15s cubic-bezier(0.22,1,0.36,1)",
          }}
          onClick={() => onToggle(i)}
        >
          <span>{it.label}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(i);
            }}
            aria-label={`Rimuovi ${it.label}`}
            style={{
              width: 18,
              height: 18,
              borderRadius: "50%",
              border: "none",
              background: "transparent",
              color: "inherit",
              opacity: 0.55,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 14,
              lineHeight: 1,
              padding: 0,
            }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

function AddChipInput({
  placeholder,
  onAdd,
}: {
  placeholder: string;
  onAdd: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const v = value.trim();
        if (v.length < 2) return;
        onAdd(v);
        setValue("");
      }}
      style={{ display: "flex", gap: 6, marginTop: 10 }}
    >
      <input
        type="text"
        className="ds-input"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        style={{ flex: 1, padding: "8px 12px", fontSize: 13 }}
        maxLength={60}
      />
      <button
        type="submit"
        className="ds-btn"
        disabled={value.trim().length < 2}
        style={{ padding: "8px 14px", fontSize: 13 }}
      >
        + Aggiungi
      </button>
    </form>
  );
}

function Pill({
  children,
  selected,
  onClick,
}: {
  children: React.ReactNode;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: "7px 14px",
        borderRadius: 999,
        border: `1px solid ${selected ? "var(--fg)" : "var(--border-strong)"}`,
        background: selected ? "var(--fg)" : "var(--bg-elev)",
        color: selected ? "var(--bg)" : "var(--fg)",
        fontSize: 12.5,
        fontWeight: 500,
        cursor: "pointer",
        transition: "all 0.15s cubic-bezier(0.22,1,0.36,1)",
      }}
    >
      {children}
    </button>
  );
}

function ToggleCard({
  checked,
  onChange,
  title,
  body,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  body: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`ds-pref-card${checked ? " selected" : ""}`}
      style={{
        textAlign: "left",
        cursor: "pointer",
        padding: "12px 14px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          marginBottom: 3,
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 500 }}>{title}</div>
        <div
          aria-hidden
          style={{
            width: 14,
            height: 14,
            borderRadius: 4,
            border: `1.5px solid ${checked ? "var(--fg)" : "var(--border-strong)"}`,
            background: checked ? "var(--fg)" : "transparent",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--bg)",
            fontSize: 10,
            flexShrink: 0,
          }}
        >
          {checked ? "✓" : ""}
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: "var(--fg-subtle)", lineHeight: 1.4 }}>
        {body}
      </div>
    </button>
  );
}

function StepPreferences({
  roles,
  setRoles,
  locations,
  setLocations,
  salary,
  setSalary,
  modeSel,
  setModeSel,
  employmentType,
  setEmploymentType,
  dailyRate,
  setDailyRate,
  availableFrom,
  setAvailableFrom,
  portfolioUrl,
  setPortfolioUrl,
}: {
  roles: RolePref[];
  setRoles: React.Dispatch<React.SetStateAction<RolePref[]>>;
  locations: LocationPref[];
  setLocations: React.Dispatch<React.SetStateAction<LocationPref[]>>;
  salary: number;
  setSalary: (v: number) => void;
  modeSel: { remoto: boolean; ibrido: boolean; sede: boolean };
  setModeSel: React.Dispatch<React.SetStateAction<{ remoto: boolean; ibrido: boolean; sede: boolean }>>;
  employmentType: "employee" | "piva" | "both";
  setEmploymentType: React.Dispatch<
    React.SetStateAction<"employee" | "piva" | "both">
  >;
  dailyRate: string;
  setDailyRate: React.Dispatch<React.SetStateAction<string>>;
  availableFrom: string;
  setAvailableFrom: React.Dispatch<React.SetStateAction<string>>;
  portfolioUrl: string;
  setPortfolioUrl: React.Dispatch<React.SetStateAction<string>>;
}) {
  const t = useTranslations("onboarding");
  return (
    <>
      <h1 style={stepTitle}>{t("prefsTitle")}</h1>
      <p style={stepLead}>{t("prefsBody")}</p>
      <div style={{ display: "grid", gap: 22 }}>
        <div>
          <label className="ds-label">Tipologia di lavoro</label>
          <p
            style={{
              fontSize: 12,
              color: "var(--fg-subtle)",
              margin: "4px 0 8px",
            }}
          >
            Contratto da dipendente o progetti freelance con P.IVA?
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            {[
              {
                k: "employee" as const,
                title: "Dipendente",
                sub: "Full-time, contratto subordinato",
              },
              {
                k: "piva" as const,
                title: "P.IVA / Freelance",
                sub: "Progetti, consulenza, contract",
              },
              {
                k: "both" as const,
                title: "Entrambi",
                sub: "Qualsiasi opportunità",
              },
            ].map((o) => (
              <div
                key={o.k}
                className={`ds-pref-card${employmentType === o.k ? " selected" : ""}`}
                style={{ flex: 1, cursor: "pointer" }}
                onClick={() => setEmploymentType(o.k)}
              >
                <div style={{ fontSize: 13, fontWeight: 500 }}>{o.title}</div>
                <div
                  style={{
                    fontSize: 11,
                    color: "var(--fg-subtle)",
                    marginTop: 2,
                  }}
                >
                  {o.sub}
                </div>
              </div>
            ))}
          </div>
        </div>

        {(employmentType === "piva" || employmentType === "both") && (
          <div
            style={{
              padding: 16,
              borderRadius: 8,
              background: "var(--bg-elev)",
              border: "1px solid var(--border-ds)",
              display: "grid",
              gap: 12,
            }}
          >
            <div>
              <div style={{ fontSize: 13, fontWeight: 500 }}>Profilo P.IVA</div>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--fg-subtle)",
                  marginTop: 2,
                }}
              >
                Usato per generare un pitch commerciale. Puoi completarlo ora
                o dopo in Preferenze.
              </div>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
              }}
            >
              <div>
                <label className="ds-label">Tariffa giornaliera (€)</label>
                <input
                  type="number"
                  min="0"
                  max="5000"
                  step="50"
                  placeholder="es. 450"
                  value={dailyRate}
                  onChange={(e) => setDailyRate(e.target.value)}
                  className="ds-input"
                />
              </div>
              <div>
                <label className="ds-label">Disponibile dal</label>
                <input
                  type="text"
                  placeholder="immediata, 2 settimane…"
                  value={availableFrom}
                  onChange={(e) => setAvailableFrom(e.target.value)}
                  className="ds-input"
                  maxLength={60}
                />
              </div>
              <div style={{ gridColumn: "1 / span 2" }}>
                <label className="ds-label">Portfolio URL</label>
                <input
                  type="url"
                  placeholder="https://…"
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                  className="ds-input"
                  maxLength={300}
                />
              </div>
            </div>
          </div>
        )}

        <div>
          <label className="ds-label">
            Ruoli · {roles.filter((r) => r.selected).length} selezionati
          </label>
          <p style={{ fontSize: 12, color: "var(--fg-subtle)", margin: "4px 0 8px" }}>
            Suggeriti dall&apos;analisi del tuo CV. Clicca per selezionare, o aggiungi altri ruoli sotto.
          </p>
          <ChipGroup
            items={roles.map((r) => ({ label: r.title, selected: r.selected }))}
            onToggle={(i) =>
              setRoles((rs) =>
                rs.map((x, j) => (j === i ? { ...x, selected: !x.selected } : x)),
              )
            }
            onRemove={(i) => setRoles((rs) => rs.filter((_, j) => j !== i))}
          />
          <AddChipInput
            placeholder="Aggiungi ruolo (es. Backend Engineer)"
            onAdd={(title) => {
              if (roles.some((r) => r.title.toLowerCase() === title.toLowerCase())) return;
              setRoles((rs) => [...rs, { title, selected: true }]);
            }}
          />
        </div>

        <div>
          <label className="ds-label">
            Sedi · {locations.filter((l) => l.selected).length} selezionate
          </label>
          <p style={{ fontSize: 12, color: "var(--fg-subtle)", margin: "4px 0 8px" }}>
            Dove vuoi lavorare? Aggiungi città o &quot;Remoto&quot; per candidature remote.
          </p>
          <ChipGroup
            items={locations.map((l) => ({ label: l.city, selected: l.selected }))}
            onToggle={(i) =>
              setLocations((ls) =>
                ls.map((x, j) => (j === i ? { ...x, selected: !x.selected } : x)),
              )
            }
            onRemove={(i) => setLocations((ls) => ls.filter((_, j) => j !== i))}
          />
          <AddChipInput
            placeholder="Aggiungi città (es. Bologna)"
            onAdd={(city) => {
              if (locations.some((l) => l.city.toLowerCase() === city.toLowerCase())) return;
              setLocations((ls) => [...ls, { city, selected: true }]);
            }}
          />
        </div>
        <div>
          <label className="ds-label">
            RAL minima ·{" "}
            <span className="mono" style={{ color: "var(--fg)" }}>
              €{salary}k
            </span>
          </label>
          <input
            type="range"
            min="25"
            max="120"
            value={salary}
            onChange={(e) => setSalary(Number(e.target.value))}
            style={{ width: "100%" }}
          />
        </div>
        <div>
          <label className="ds-label">Modalità di lavoro</label>
          <div style={{ display: "flex", gap: 8 }}>
            {[
              { k: "remoto" as const, l: "Remoto" },
              { k: "ibrido" as const, l: "Ibrido" },
              { k: "sede" as const, l: "In sede" },
            ].map((m) => (
              <div
                key={m.k}
                className={`ds-pref-card${modeSel[m.k] ? " selected" : ""}`}
                style={{ flex: 1 }}
                onClick={() =>
                  setModeSel((s) => ({ ...s, [m.k]: !s[m.k] }))
                }
              >
                <div style={{ fontSize: 13, fontWeight: 500 }}>{m.l}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

type SendMode = "hybrid" | "auto";

function StepConfirm({
  salary,
  rolesSelected,
  locationsSummary,
  details,
  demo,
  sendMode,
  setSendMode,
}: {
  salary: number;
  rolesSelected: number;
  locationsSummary: string;
  details: Details;
  demo: OnboardingDemo | null;
  sendMode: SendMode;
  setSendMode: (mode: SendMode) => void;
}) {
  const t = useTranslations("onboarding");
  const seniorityLabel: Record<Seniority, string> = {
    junior: "Junior",
    mid: "Mid",
    senior: "Senior",
    lead: "Lead",
    principal: "Principal",
  };
  const noticeLabel: Record<Notice, string> = {
    immediate: t("noticeImmediate"),
    "1m": t("notice1m"),
    "2m": t("notice2m"),
    "3m_plus": t("notice3mPlus"),
  };

  return (
    <>
      <h1 style={stepTitle}>{demo ? "Il tuo primo risultato è pronto." : "Prima, guarda cosa cambia per te."}</h1>
      <p style={stepLead}>
        {demo
          ? "Abbiamo adattato il tuo profilo a una posizione concreta e preparato una lettera coerente. Questa è solo un’anteprima: non è stata inviata alcuna candidatura."
          : "Creiamo una piccola anteprima personale: un CV migliorato e una lettera di presentazione per un ruolo compatibile con le tue preferenze."}
      </p>
      {demo && (
        <div
          className="ds-card"
          style={{
            padding: 18,
            marginBottom: 14,
            borderColor: "color-mix(in srgb, var(--primary-ds) 45%, transparent)",
            background: "linear-gradient(135deg, color-mix(in srgb, var(--primary-ds) 12%, var(--bg-sunken)), var(--bg-sunken))",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "start" }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>{demo.target.title}</div>
              <div style={{ fontSize: 12, color: "var(--fg-muted)", marginTop: 3 }}>{[demo.target.company, demo.target.location].filter(Boolean).join(" · ") || "Ruolo scelto da te"}</div>
            </div>
            <span className="ds-chip ds-chip-green">ATS {demo.atsScore}/100</span>
          </div>
          <p style={{ margin: "14px 0 10px", fontSize: 13, lineHeight: 1.55, color: "var(--fg-muted)" }}>{demo.summary}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {demo.skills.map((skill) => <span key={skill} className="ds-chip" style={{ fontSize: 11 }}>{skill}</span>)}
          </div>
          <div style={{ marginTop: 16, borderTop: "1px solid var(--border)", paddingTop: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 650, marginBottom: 7 }}>Lettera di presentazione</div>
            <p style={{ margin: 0, whiteSpace: "pre-line", fontSize: 12.5, lineHeight: 1.6, color: "var(--fg-muted)", maxHeight: 170, overflowY: "auto", paddingRight: 4 }}>{demo.coverLetter}</p>
          </div>
        </div>
      )}
      <fieldset className="ob-send-mode" aria-describedby="ob-send-mode-note">
        <legend>Quando partono le candidature?</legend>
        {([
          { value: "hybrid", title: "Con conferma (consigliato)", body: "LavorAI prepara CV e lettera, tu li rivedi e approvi ogni invio." },
          { value: "auto", title: "Automatico", body: "Invia da solo le candidature sopra la soglia di compatibilità. Puoi disattivarlo quando vuoi." },
        ] as const).map((option) => (
          <label key={option.value} className="ob-send-option" data-active={sendMode === option.value ? "" : undefined}>
            <input
              type="radio"
              name="send-mode"
              value={option.value}
              checked={sendMode === option.value}
              onChange={() => setSendMode(option.value)}
            />
            <span>
              <strong>{option.title}</strong>
              <span>{option.body}</span>
            </span>
          </label>
        ))}
        <p id="ob-send-mode-note">
          In ogni caso datori di lavoro, ruoli, date e titoli di studio restano quelli del tuo CV: prima di ogni invio vedi cosa è cambiato rispetto all’originale.
        </p>
      </fieldset>
      <div
        className="ds-card"
        style={{ padding: 18, background: "var(--bg-sunken)" }}
      >
        <div style={{ display: "grid", gap: 12 }}>
          <ConfirmRow
            label={t("rowRoles")}
            value={t("rolesCount", { count: rolesSelected })}
          />
          <ConfirmRow label={t("rowLocations")} value={locationsSummary || "—"} />
          <ConfirmRow label={t("rowMinSalary")} value={`€${salary}k`} />
          <ConfirmRow
            label={t("rowSeniority")}
            value={details.seniority ? seniorityLabel[details.seniority] : t("notSpecified")}
          />
          <ConfirmRow
            label={t("rowEnglish")}
            value={details.englishLevel === "none" ? "—" : details.englishLevel.toUpperCase()}
          />
          <ConfirmRow
            label={t("rowNotice")}
            value={details.noticePeriod ? noticeLabel[details.noticePeriod] : "—"}
          />
          {details.avoidCompanies && (
            <ConfirmRow
              label={t("rowExcluded")}
              value={t("companiesCount", {
                count: details.avoidCompanies
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean).length,
              })}
            />
          )}
          <ConfirmRow
            label={t("rowSources")}
            value="Greenhouse · Lever · Ashby · Workable · altri ATS supportati"
          />
        </div>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "14px 2px",
          fontSize: 12,
          color: "var(--fg-muted)",
        }}
      >
        <Icon
          name="check"
          size={14}
          style={{ color: "var(--primary-ds)" }}
        />
        Puoi cambiare modalità, mettere in pausa o modificare tutto dalle Preferenze.
      </div>
    </>
  );
}

function ConfirmRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between" style={{ fontSize: 13 }}>
      <span style={{ color: "var(--fg-muted)" }}>{label}</span>
      <span style={{ fontWeight: 500 }}>{value}</span>
    </div>
  );
}
