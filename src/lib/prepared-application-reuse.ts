export const PREPARED_MATERIALS_REVIEW_MESSAGE =
  "Materiali già preparati incompleti o non leggibili. Verifica CV e lettera prima di candidarti dal portale; nessun nuovo invio automatico.";

type StoredMaterials = {
  cvDocxPath: string | null;
  coverLetterPath: string | null;
  coverLetterText: string | null;
};

type PreparedMaterialsReuse =
  | { kind: "new" }
  | { kind: "review" }
  | { kind: "reuse"; cvPath: string; clPath: string; cvBuffer: Buffer; clBuffer: Buffer; coverLetterText: string };

/** A recorded bundle is not permission to generate a replacement on retry. */
export async function resolvePreparedMaterialsReuse(
  stored: StoredMaterials,
  readFile: (path: string) => Promise<Buffer>,
): Promise<PreparedMaterialsReuse> {
  const { cvDocxPath, coverLetterPath, coverLetterText } = stored;
  if (!cvDocxPath && !coverLetterPath) return { kind: "new" };
  const letter = coverLetterText?.trim();
  if (!cvDocxPath || !coverLetterPath || !coverLetterText || !letter || letter.toLowerCase() === "(reused)") {
    return { kind: "review" };
  }
  try {
    const [cvBuffer, clBuffer] = await Promise.all([readFile(cvDocxPath), readFile(coverLetterPath)]);
    if (!cvBuffer.length || !clBuffer.length) return { kind: "review" };
    // Only trim for validation. Adapters and email receive the exact stored text.
    return { kind: "reuse", cvPath: cvDocxPath, clPath: coverLetterPath, cvBuffer, clBuffer, coverLetterText };
  } catch {
    return { kind: "review" };
  }
}
