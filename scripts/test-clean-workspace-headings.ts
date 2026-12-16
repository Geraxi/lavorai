import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const app = "src/app/(app)/";
const routeFiles = [
  "questions/questions-view.tsx", "applications/page.tsx", "materiali/materiali-view.tsx",
  "analytics/page.tsx", "jobs/page.tsx", "interview/page.tsx", "cv/cv-builder.tsx",
  "founder-coach/layout.tsx", "admin/_ui.tsx",
].map(file => app + file).concat("src/components/job-swiper.tsx");

for (const name of routeFiles) {
  const file = ts.createSourceFile(name, readFileSync(name, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let count = 0;
  function walk(node: ts.Node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(file) === "h1" && ts.isJsxElement(node.parent)) {
      count++;
      const siblings = node.parent.children;
      const after = siblings.slice(siblings.indexOf(node) + 1).find(sibling => !ts.isJsxText(sibling) || sibling.getText(file).trim());
      assert.ok(!after || !ts.isJsxElement(after) || after.openingElement.tagName.getText(file) !== "p", name + " repeats a page introduction");
    }
    ts.forEachChild(node, walk);
  }
  walk(file);
  assert.ok(count, name + " retains a page title");
}

assert.match(readFileSync(app + "questions/questions-view.tsx", "utf8"), /Salvare non avvia l’invio/);
assert.match(readFileSync(app + "admin/ats-test/page.tsx", "utf8"), /Dry run never POSTs/);
assert.match(readFileSync(app + "admin/customer-rollout/page.tsx", "utf8"), /cannot activate sending/);
console.log("PASS sample workspace titles stay concise and action warnings remain.");
