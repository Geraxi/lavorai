import type { Prisma } from "@prisma/client";
import { parsePreferenceList } from "./auto-apply-preferences";

/** Selection only. Billing, matching, consent and delivery gates run separately. */
export const AUTO_APPLY_SELECTION_WHERE = {
  suspendedAt: null,
  emailVerified: { not: null },
  onboardedAt: { not: null },
  seniority: { not: null },
  englishLevel: { not: null },
  noticePeriod: { not: null },
  preferences: {
    is: {
      autoApplyMode: { in: ["auto", "hybrid"] },
      rolesJson: { not: "[]" },
      locationsJson: { not: "[]" },
      sourcesJson: { not: "[]" },
    },
  },
  cvDocuments: { some: {} },
  cvProfile: { isNot: null },
} satisfies Prisma.UserWhereInput;

export const AUTO_APPLY_SELECTION_LABELS = {
  suspended: "Account sospeso",
  email: "Email non verificata",
  onboarding: "Onboarding non completato",
  seniority: "Seniority mancante",
  english: "Livello di inglese mancante",
  notice: "Preavviso mancante",
  preferences: "Preferenze non impostate",
  mode: "Modalità automatica o ibrida non attiva",
  upload: "CV non caricato",
  profile: "Profilo CV strutturato non disponibile",
  roles: "Ruoli mancanti",
  locations: "Località mancanti o non valide",
  sources: "Modalità di lavoro mancanti",
} as const;

export type AutoApplySelectionAccount = {
  suspendedAt: Date | null;
  emailVerified: Date | null;
  onboardedAt: Date | null;
  seniority: string | null;
  englishLevel: string | null;
  noticePeriod: string | null;
  preferences: {
    autoApplyMode: string;
    rolesJson: string;
    locationsJson: string;
    sourcesJson: string;
  } | null;
  cvProfile: { id: string } | null;
  _count: { cvDocuments: number };
};

export function autoApplySelectionIssues(user: AutoApplySelectionAccount) {
  const issues: (keyof typeof AUTO_APPLY_SELECTION_LABELS)[] = [];
  if (user.suspendedAt) issues.push("suspended");
  if (!user.emailVerified) issues.push("email");
  if (!user.onboardedAt) issues.push("onboarding");
  if (user.seniority === null) issues.push("seniority");
  if (user.englishLevel === null) issues.push("english");
  if (user.noticePeriod === null) issues.push("notice");
  if (!user._count.cvDocuments) issues.push("upload");
  if (!user.cvProfile) issues.push("profile");
  const prefs = user.preferences;
  if (!prefs) return [...issues, "preferences" as const];
  if (!AUTO_APPLY_SELECTION_WHERE.preferences.is.autoApplyMode.in.includes(prefs.autoApplyMode)) issues.push("mode");
  if (prefs.rolesJson === AUTO_APPLY_SELECTION_WHERE.preferences.is.rolesJson.not) issues.push("roles");
  if (!parsePreferenceList(prefs.locationsJson)?.length) issues.push("locations");
  if (prefs.sourcesJson === AUTO_APPLY_SELECTION_WHERE.preferences.is.sourcesJson.not) issues.push("sources");
  return issues;
}
