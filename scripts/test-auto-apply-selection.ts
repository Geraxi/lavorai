import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUTO_APPLY_SELECTION_WHERE, autoApplySelectionIssues, type AutoApplySelectionAccount } from "../src/lib/auto-apply-selection";

const now = new Date();
const ready: AutoApplySelectionAccount = {
  suspendedAt: null, emailVerified: now, onboardedAt: now,
  seniority: "mid", englishLevel: "B2", noticePeriod: "now",
  preferences: { autoApplyMode: "auto", rolesJson: '["Developer"]', locationsJson: '["Milano"]', sourcesJson: '["hybrid"]' },
  cvProfile: { id: "synthetic" }, _count: { cvDocuments: 1 },
};
assert.deepEqual(autoApplySelectionIssues(ready), []);
assert.deepEqual(autoApplySelectionIssues({ ...ready, cvProfile: null }), ["profile"]);
assert.deepEqual(autoApplySelectionIssues({ ...ready, _count: { cvDocuments: 0 } }), ["upload"]);
assert.deepEqual(autoApplySelectionIssues({ ...ready, seniority: null, englishLevel: null, noticePeriod: null }), ["seniority", "english", "notice"]);
assert.deepEqual(autoApplySelectionIssues({ ...ready, preferences: null }), ["preferences"]);
assert.deepEqual(autoApplySelectionIssues({ ...ready, preferences: { ...ready.preferences!, autoApplyMode: "manual", rolesJson: "[]", locationsJson: '[" "]', sourcesJson: "[]" } }), ["mode", "roles", "locations", "sources"]);
assert.deepEqual(autoApplySelectionIssues({ ...ready, preferences: { ...ready.preferences!, autoApplyMode: "hybrid" } }), []);
assert.deepEqual(AUTO_APPLY_SELECTION_WHERE.cvDocuments, { some: {} });
assert.deepEqual(AUTO_APPLY_SELECTION_WHERE.cvProfile, { isNot: null });

const cron = readFileSync("src/lib/auto-apply-cron.ts", "utf8");
assert.match(cron, /where: AUTO_APPLY_SELECTION_WHERE/);
assert.match(cron, /where: \{ id: userId, \.\.\.AUTO_APPLY_SELECTION_WHERE \}/);
const admin = readFileSync("src/app/(app)/admin/users/page.tsx", "utf8");
assert.match(admin, /where: \{ tier: \{ in: \["pro", "pro_plus"\] \}, subscriptionStatus: "active" \}/);
assert.match(admin, /paidAccounts\.filter\(\(u\) => !recentIds\.has\(u\.id\)\)/);
assert.doesNotMatch(admin, /runAutoApplyForUser|enqueueApplication/);
console.log("auto-apply selection tests passed");
