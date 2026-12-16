/** Fixture screenshots for the five adapted 21st.dev dashboard components. */
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";

const out = resolve(process.env.WORKSPACE_SCREENSHOT_DIR || "/opt/cursor/artifacts");
await mkdir(out, { recursive: true });

const stub = {
  "next/link": `import React from 'react'; export default function Link({ prefetch, href, ...props }) { return React.createElement('a', { href, ...props }); }`,
  "next/navigation": `export const useRouter = () => ({ push() {}, refresh() {} }); export const useSearchParams = () => new URLSearchParams();`,
  "next-intl": `export const useLocale = () => window.__locale || 'en';`,
  "sonner": `export const toast = { success() {}, error() {} };`,
  "@/lib/analytics": `export const AnalyticsEvent = { REFERRAL_INVITE_OPEN: 'o', REFERRAL_INVITE_SHARE: 's' }; export const trackEvent = () => {};`,
  "@/components/design/company-logo-image": `export function CompanyLogoImage({ initials, color, size, rounded }) { return <span style={{ display: 'grid', placeItems: 'center', width: size, height: size, flexShrink: 0, background: color, borderRadius: rounded, color: 'white', fontSize: Math.max(10, size * 0.42), fontWeight: 600 }}>{initials}</span>; }`,
  "@/components/design/icon": `export function Icon() { return null; }`,
  "@/components/design/section-card": `import React from 'react'; export function SectionCard({ children }) { return <section className="pm-card" style={{ padding: 0, overflow: 'visible' }}>{children}</section>; } export function SectionHead({ title }) { return <header className="pm-card-head"><h2>{title}</h2></header>; } export function SectionBody({ children }) { return <div className="pm-pad">{children}</div>; }`,
};

const entry = `
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ActivityPanel } from './src/components/ui-premium/activity-panel';
import { AiPromptComposer } from './src/components/ui-premium/ai-prompt-composer';
import { GenerationPlaceholder } from './src/components/ui-premium/generation-placeholder';
import { AvatarGroup } from './src/components/ui-premium/avatar-group';
import { ReferralCard } from './src/components/referral-card';
import './src/components/ui-premium/premium.css';

window.__locale = new URLSearchParams(location.search).get('locale') || 'en';
window.fetch = async (url) => {
  if (String(url).includes('/api/referral/me')) {
    return Response.json({ code: 'ABC123', link: 'https://lavorai.com/r/ABC123', stats: { total: 3, paying: 1, credits: 1 } });
  }
  return Response.json({});
};

const items = [
  { id: '1', href: '/inbox', kind: 'reply', actor: 'Example Studio', action: 'needs a reply', target: null, timeLabel: '9:42 AM', unread: true },
  { id: '2', href: '/questions', kind: 'needs_action', actor: 'Sample Labs', action: 'needs action for', target: 'Product Designer', timeLabel: 'Yesterday', unread: true },
  { id: '3', href: '/applications/1', kind: 'delivered', actor: 'Demo Cloud', action: 'application delivered for', target: 'Platform Engineer', timeLabel: 'Mon', unread: false },
];

function Demo() {
  const [reply, setReply] = useState('Thanks for the update — I am available next Tuesday afternoon.');
  const theme = new URLSearchParams(location.search).get('theme') || 'dark';
  React.useEffect(() => {
    if (theme === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
  }, [theme]);
  return (
    <div className="lavorai-app-shell pm-scope product-workspace" style={{ minHeight: '100vh', background: 'var(--pm-page)', color: 'var(--pm-fg)', padding: 24, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div style={{ display: 'grid', gap: 28, maxWidth: 920, margin: '0 auto' }}>
        <section data-shot="activity" className="pm-card" style={{ overflow: 'hidden' }}>
          <ActivityPanel items={items} labels={{ title: 'Activity', newBadgeTemplate: '{count} new', tabs: { all: 'All', reply: 'Replies', needs_action: 'Needs action', delivered: 'Delivered' }, empty: 'Empty', unread: 'Unread', pagination: { label: 'Activity pages', previous: 'Previous page', next: 'Next page', pageTemplate: 'Page {page} of {pages}' } }} />
        </section>
        <section data-shot="composer" className="pm-card" style={{ padding: 16 }}>
          <h2 style={{ margin: '0 0 12px', fontSize: 14 }}>Inbox reply composer</h2>
          <AiPromptComposer value={reply} onChange={setReply} onSubmit={() => {}} placeholder="Write your reply…" ariaLabel="Reply" submitLabel="Send reply" modeLabel="Reply" />
        </section>
        <section data-shot="generation" className="pm-card" style={{ padding: 20 }}>
          <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--pm-muted)' }}>Shown only while status is queued/optimizing</p>
          <GenerationPlaceholder phase="generating" prompt="Senior React Engineer · Example Studio" resolution="A4" labels={{ queued: 'Queued', generating: 'Generating', refining: 'Refining details' }} />
        </section>
        <section data-shot="avatars" className="pm-card" style={{ padding: 20 }}>
          <h2 style={{ margin: '0 0 12px', fontSize: 14 }}>Board lane logos</h2>
          <AvatarGroup members={[{ id: 'a', name: 'Example Studio' }, { id: 'b', name: 'Sample Labs' }, { id: 'c', name: 'Demo Cloud' }, { id: 'd', name: 'Northwind' }, { id: 'e', name: 'Acme' }]} overflowLabel={(n) => '+' + n + ' more companies'} />
        </section>
        <section data-shot="share" style={{ overflow: 'visible' }}>
          <ReferralCard />
        </section>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<Demo />);
`;

await build({
  stdin: { contents: entry, resolveDir: process.cwd(), loader: "tsx" },
  bundle: true,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  outfile: join(out, "fixture.js"),
  plugins: [{
    name: "fixture-stubs",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => (args.path in stub ? { path: args.path, namespace: "fixture" } : undefined));
      b.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({ contents: stub[args.path], loader: "tsx", resolveDir: process.cwd() }));
    },
  }],
});

const premiumCss = await readFile(resolve("src/components/ui-premium/premium.css"), "utf8");
await writeFile(join(out, "fixture.css"), premiumCss + "\n.pm-pad{padding:14px 16px}.pm-card{border:1px solid var(--pm-line-strong);border-radius:var(--pm-radius);background:var(--pm-card);box-shadow:var(--pm-highlight)}.pm-card-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--pm-line)}.pm-card-head h2{margin:0;font-size:14px;font-weight:650}");
await writeFile(
  join(out, "index.html"),
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><style>body{margin:0}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>`,
);

const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  const file = pathname === "/fixture.js" ? "fixture.js" : pathname === "/fixture.css" ? "fixture.css" : "index.html";
  res.setHeader("Content-Type", file.endsWith(".js") ? "text/javascript" : file.endsWith(".css") ? "text/css" : "text/html");
  try {
    res.end(await readFile(join(out, file)));
  } catch {
    res.statusCode = 404;
    res.end("missing");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });

async function shot(name, theme, width = 1280, height = 900) {
  await page.setViewportSize({ width, height });
  await page.goto(`${base}/?theme=${theme}`, { waitUntil: "networkidle" });
  await page.waitForSelector("[data-shot=activity]");
  if (name.includes("share")) {
    await page.locator(".pm-share-trigger").click();
    await page.waitForSelector(".pm-share-popover");
  }
  if (name.includes("avatars")) {
    await page.locator(".pm-avatar-group-item").first().focus();
    await page.waitForTimeout(80);
  }
  const target = name.includes("activity") ? "[data-shot=activity]"
    : name.includes("composer") ? "[data-shot=composer]"
    : name.includes("generation") ? "[data-shot=generation]"
    : name.includes("avatars") ? "[data-shot=avatars]"
    : "[data-shot=share]";
  await page.locator(target).screenshot({ path: join(out, `${name}.png`), animations: "disabled" });
}

for (const theme of ["dark", "light"]) {
  await shot(`activity_panel_${theme}_desktop`, theme);
  await shot(`ai_composer_${theme}_desktop`, theme);
  await shot(`generation_placeholder_${theme}_desktop`, theme);
  await shot(`avatar_group_${theme}_desktop`, theme);
  await shot(`share_popover_${theme}_desktop`, theme);
  await shot(`activity_panel_${theme}_mobile`, theme, 390, 844);
  await shot(`share_popover_${theme}_mobile`, theme, 390, 844);
}

await browser.close();
server.close();
console.log("PASS screenshots written to", out);
