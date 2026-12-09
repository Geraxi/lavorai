import { createHash } from "node:crypto";
import { z } from "zod";
import { CVProfileSchema, type CVProfile } from "@/lib/cv-profile-types";
import { quickMatchScore } from "@/lib/match-score";
import { PILOT_JOB_ID, PILOT_JOB_URL, PILOT_QUESTION, PILOT_OPTIONS, syntheticEmail } from "./scope";

const reviewPlanSchema = z.object({
  experienceOrder: z.array(z.number().int().nonnegative()).max(50),
  skillOrder: z.array(z.number().int().nonnegative()).max(60),
}).strict();

export interface ReviewPlanProvider {
  // A future provider can call ai-router.complete and supply validated indices.
  // Never give it authority to write facts, answers, or trigger delivery.
  plan(profile: CVProfile, posting: string): Promise<unknown>;
}

const tokens = (s: string) => s.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(s => s.length > 2);
const norm = (s: string) => " " + s.normalize("NFKC").toLowerCase().replace(/\s+/g," ").trim() + " ";
function literal(haystack: string, value: string): boolean {
  const term = value.trim().normalize("NFKC").toLowerCase();
  if (term.length < 2) return false;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "u").test(norm(haystack));
}

export const offlinePlanner: ReviewPlanProvider = {
  async plan(profile, posting) {
    const rank = (items: string[]) => items.map((item, index) => ({ index, score: tokens(item).filter(token => literal(posting, token)).length }))
      .sort((a,b) => b.score - a.score || a.index - b.index).map(x => x.index);
    return {
      experienceOrder: rank(profile.experiences.map(x => x.role)),
      skillOrder: rank(profile.skills.map(x => x.name)),
    };
  },
};

function reorder<T>(items: T[], indices: number[]): T[] {
  if (indices.length !== items.length || new Set(indices).size !== items.length ||
    indices.some(i => !Number.isInteger(i) || i < 0 || i >= items.length)) throw new Error("invalid_plan");
  return indices.map(i => items[i]);
}
export function digest(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export const snapshotSchema = z.object({
  job: z.object({ id: z.literal(PILOT_JOB_ID), url: z.literal(PILOT_JOB_URL), title: z.string().min(1).max(200), company: z.string().min(1).max(200), descriptionDigest: z.string().length(64) }),
  source: CVProfileSchema,
  tailored: CVProfileSchema,
  score: z.number().int().min(0).max(99).nullable(),
  reasons: z.array(z.string().max(200)).max(12),
  question: z.literal(PILOT_QUESTION),
  answer: z.enum(PILOT_OPTIONS).nullable(),
  coverLetter: z.string().trim().min(1).max(3000).refine(value => value.split(/\s+/).length <= 300),
  cvBase64: z.string().max(1_400_000),
  cvDigest: z.string().length(64),
}).strict();
export type Snapshot = z.infer<typeof snapshotSchema>;
export const editSchema = snapshotSchema.pick({coverLetter: true, answer: true}).strict();

export function snapshotDigest(snapshot: Snapshot, revision: number): string {
  // Reparse by schema for a deterministic key order.
  return digest(JSON.stringify([1, revision, snapshotSchema.parse(snapshot)]));
}
export function validateSnapshot(raw: unknown) {
  const snapshot = snapshotSchema.parse(raw);
  if (!syntheticEmail(snapshot.source.email) || snapshot.source.email !== snapshot.tailored.email ||
      !snapshot.source.firstName.trim() || !snapshot.source.lastName.trim()) throw new Error("synthetic_contact_required");
  const pdf = Buffer.from(snapshot.cvBase64, "base64");
  if (pdf.length > 1_000_000 || pdf.subarray(0,5).toString() !== "%PDF-" || digest(pdf) !== snapshot.cvDigest) throw new Error("invalid_cv");
  return { snapshot, pdf };
}

export async function makeDraft(profile: CVProfile, job: { title: string; company: string; description: string },
  render: (profile: CVProfile) => Promise<Buffer>, planner: ReviewPlanProvider = offlinePlanner) {
  const source = CVProfileSchema.parse(profile);
  const plan = reviewPlanSchema.parse(await planner.plan(source, job.description));
  const tailored = { ...source, experiences: reorder(source.experiences, plan.experienceOrder), skills: reorder(source.skills, plan.skillOrder) };
  const doc = await render(tailored);
  const text = `${job.title}\n${job.description}`;
  const score = quickMatchScore(source, text);
  const skills = tailored.skills.filter(skill => literal(text, skill.name)).slice(0, 6).map(skill => skill.name);
  return validateSnapshot({
    job: { id: PILOT_JOB_ID, url: PILOT_JOB_URL, title: job.title, company: job.company, descriptionDigest: digest(job.description) },
    source, tailored, score: score === 100 ? null : score,
    reasons: skills.map(skill => `Competenza presente nel profilo e citata nell’annuncio: ${skill}`),
    question: PILOT_QUESTION, answer: null,
    coverLetter: `Gentile team di ${job.company},\n\nDesidero candidarmi per la posizione ${job.title}.${skills.length ? ` Nel mio profilo trovate le competenze pertinenti: ${skills.join(", ")}.` : ""}\n\nGrazie per l’attenzione,\n${source.firstName} ${source.lastName}`,
    cvBase64: doc.toString("base64"), cvDigest: digest(doc),
  }).snapshot;
}
