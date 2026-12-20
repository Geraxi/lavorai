/**
 * Compile Tailwind for Playwright/SSR dashboard fixtures.
 * Injecting raw `src/app/globals.css` leaves `@tailwind` directives unexpanded,
 * so utilities like `inline-flex` / `items-center` and preflight (`a{text-decoration}`)
 * are missing — producing fake logo underlines and top-left initials in screenshots.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const DEFAULT_OUT = resolve("/tmp/lavorai-dash-shots");

export function compileGlobalsCss(outDir = DEFAULT_OUT): string {
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, "globals.compiled.css");
  execFileSync(
    process.execPath,
    ["node_modules/tailwindcss/lib/cli.js", "-i", "src/app/globals.css", "-o", outFile],
    { stdio: "pipe", cwd: resolve(".") },
  );
  return readFileSync(outFile, "utf8");
}

/** Tailwind-compiled globals + the listed product CSS files (in order). */
export function buildDashboardFixtureCss(cssPaths: string[], outDir = DEFAULT_OUT): string {
  const compiledGlobals = compileGlobalsCss(outDir);
  const rest = cssPaths
    .filter((path) => !path.endsWith("globals.css") && !path.endsWith("globals.compiled.css"))
    .map((path) => readFileSync(path, "utf8"))
    .join("\n");
  return `${compiledGlobals}\n${rest}`;
}
