import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { build as buildEsbuild } from "esbuild";
import { chromium } from "playwright";
import { sanitizeMockInterviewContext, workspaceMockHref, type MockInterviewContext } from "../src/lib/interview-mock-context";
import { workspaceNavigation } from "../src/lib/workspace-navigation";

type Result = { readonly props: { readonly children: ReadonlyArray<{ props: { initialContext?: MockInterviewContext } }> } };

function load<T>(file: string, fixtures: Record<string, unknown> = {}) {
  const full = resolve(file);
  const local = createRequire(full);
  const output = ts.transpileModule(readFileSync(full, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(output.outputText, {
    exports, require: (id: string) => id in fixtures ? fixtures[id] : local(id),
  }, { filename: full });
  return exports as T;
}

async function main() {
  let user: { id: string } | null = { id: "fixture-owner" };
  const queries: Array<{ where: { userId: string; id: string } }> = [];
  const fixtures = {
    "next/": {},
    "next-intl/server": { getLocale: async () => "it" },
    "next/navigation": { notFound: () => { throw Error("not found"); }, redirect: (url: string) => { throw Error(`redirect ${url}`); } },
    "@/components/design/topbar": { AppTopbar: "AppTopbar" },
    "@/lib/session": { getCurrentUser: async () => user },
    "@/lib/interview-mock-context": { sanitizeMockInterviewContext },
    "../../../(marketing)/interview-buddy/interview-buddy-client": { InterviewBuddyClient: "Mock" },
    "@/lib/db": { prisma: { application: {
      findFirst: async (q: { where: { userId: string; id: string } }) => {
        queries.push(q);
        return q.where.userId === "fixture-owner" && q.where.id === "owned-job" ?
          { job: { title: "Frontend Engineer", company: "Example Studio", description: "React and accessibility." } } : null;
      },
    } } },
  };
  const { default: page } = load<{ default: (p: { searchParams?: Promise<{ applicationId: string | string[] }> }) => Promise<Result> }>("src/app/(app)/interview/mock/page.tsx", fixtures);
  const open = (id: string | string[]) => page({ searchParams: Promise.resolve({ applicationId: id }) });
  const context = (await open("owned-job")).props.children[1].props.initialContext;
  assert.deepEqual(context, { role: "Frontend Engineer", company: "Example Studio", jobDescription: "React and accessibility." });
  assert.equal(queries[0].where.userId, "fixture-owner");
  await assert.rejects(() => open("foreign-job"), /not found/);
  await assert.rejects(() => open(["owned-job", "foreign-job"]), /not found/);
  assert.equal(queries.length, 2, "Malformed filters fail before any query");
  assert.equal((await page({})).props.children[1].props.initialContext, undefined);
  user = null;
  await assert.rejects(() => open("owned-job"), /redirect \/login/);
  assert.equal(queries.length, 2);
  assert.equal(sanitizeMockInterviewContext({ jobDescription: "x".repeat(9000) }).jobDescription?.length, 8000);
  assert.equal(workspaceMockHref("owned-job"), "/interview/mock?applicationId=owned-job");
  assert.equal(workspaceMockHref(), "/interview/mock");
  for (const language of ["it", "en"]) {
    const links = workspaceNavigation(language).work;
    assert.equal(links.filter(link => link.href === "/inbox").length, 1);
    assert.ok(!links.some(link => ["/posta", "/founder-coach"].includes(link.href)));
  }
  const coach = load<{ default: () => never }>("src/app/(app)/founder-coach/layout.tsx", fixtures);
  assert.throws(() => coach.default(), /redirect \/dashboard/);

  const { build } = createRequire(require.resolve("tsx/package.json"))("esbuild") as { build: typeof buildEsbuild };
  const entry = await build({
    stdin: { contents: `import React from "react";import {createRoot} from "react-dom/client";
import {InterviewBuddyClient} from "./src/app/(marketing)/interview-buddy/interview-buddy-client";
window.calls=[];window.deny=false;
window.fetch=async (url, opts)=>{ window.calls.push({url,body:JSON.parse(opts.body)});
if(window.deny) return Response.json({message:"quota"},{status:402});
return Response.json({message:"Prima domanda sintetica",questionNumber:1,freeRemaining:2}); };
createRoot(document.getElementById("root")).render(<InterviewBuddyClient workspace initialContext={${JSON.stringify(context)}}/>);`,
      resolveDir: process.cwd(), loader: "tsx" },
    bundle:true, jsx:"automatic", write:false, define:{"process.env.NODE_ENV":'"production"'},
    plugins:[{name:"mock-workspace-ui",setup(b){
      b.onResolve({filter:/^next\/(?:link)$|^next-intl$|^sonner$/}, args=>({path:args.path,namespace:"fixture"}));
      b.onLoad({filter:/.*/,namespace:"fixture"},args=>({contents: args.path==="next-intl" ? 'export const useLocale=()=>"it";export const useTranslations=()=>key=>key;' : args.path==="sonner" ? 'export const toast={error:()=>{}};' : 'import React from "react";export default function Link(props){return React.createElement("a",props);}',resolveDir:process.cwd()}));
    }}],
  });
  const chromiumPackage = (await import("@sparticuz/chromium")).default;
  chromiumPackage.setGraphicsMode = false;
  const browser = await chromium.launch({executablePath: await chromiumPackage.executablePath(), args: chromiumPackage.args, headless: true});
  try {
    const ui = await browser.newPage({viewport:{width:390,height:844},reducedMotion:"reduce"});
    await ui.route("**/*",route=>route.abort());
    await ui.setContent('<!doctype html><meta charset="utf-8"><div id="root"></div>');
    await ui.addScriptTag({content:entry.outputFiles![0].text});
    await ui.getByRole("heading",{name:"Simulazione colloquio"}).waitFor();
    assert.equal(await ui.getByLabel("roleLabel").inputValue(),"Frontend Engineer");
    assert.equal(await ui.getByLabel("companyLabel").inputValue(),"Example Studio");
    assert.equal(await ui.getByLabel("jdLabel").inputValue(),"React and accessibility.");
    assert.equal(await ui.evaluate(()=> (window as any).calls.length),0,"Opening the prefilled form makes no provider request");
    await ui.evaluate(()=> { (window as any).deny=true; });
    await ui.getByRole("button",{name:"startCta"}).click();
    await ui.getByText("Hai raggiunto il limite attuale del Mock Interview.").waitFor();
    assert.equal(await ui.getByLabel("roleLabel").inputValue(),"Frontend Engineer","Quota leaves the setup and context intact");
    await ui.evaluate(()=> { (window as any).deny=false; });
    await ui.getByRole("button",{name:"startCta"}).click();
    await ui.getByText("Prima domanda sintetica").waitFor();
    assert.deepEqual(await ui.evaluate(()=> (window as any).calls.at(-1)),{
      url:"/api/interview-buddy/turn",body:{context:{jobDescription:"React and accessibility.",role:"Frontend Engineer",company:"Example Studio",locale:"it"},history:[]},
    });
  } finally { await browser.close(); }
  console.log("PASS mock route auth/ownership, prefilled workspace, explicit start, and unchanged mock quota handling.");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
