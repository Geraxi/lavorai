import assert from "node:assert/strict";
import { documentGenerationPhase } from "../src/components/ui-premium/generation-placeholder";

assert.equal(documentGenerationPhase({ status: "queued" }), "queued");
assert.equal(documentGenerationPhase({ status: "optimizing" }), "generating");
assert.equal(documentGenerationPhase({ status: "optimizing", hasPdf: true }), "refining");
assert.equal(documentGenerationPhase({ status: "optimizing", hasDocx: true, hasLetter: true }), null);
assert.equal(documentGenerationPhase({ status: "queued", hasPdf: true, hasLetter: true }), null);
assert.equal(documentGenerationPhase({ status: "ready_to_apply" }), null);
assert.equal(documentGenerationPhase({ status: "awaiting_consent" }), null);
assert.equal(documentGenerationPhase({ status: "failed" }), null);
assert.equal(documentGenerationPhase({ status: "cancelled" }), null);
assert.equal(documentGenerationPhase({ status: "success", hasLetter: true }), null);
assert.equal(documentGenerationPhase({ status: null }), null);
assert.equal(documentGenerationPhase({}), null);
assert.equal(documentGenerationPhase({ hasLetter: true }), null);

console.log("PASS documentGenerationPhase only reports queued/optimizing material work");
