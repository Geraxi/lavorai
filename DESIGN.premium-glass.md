# DESIGN — Premium Glass Dashboard

Design system for the Pro / Pro+ **glass dashboard** (spec: "premium glassmorphism admin UI").
Dark canvas, frosted-glass panes, shared-layout motion. Mode: **Operate** (the user completes a
task) with a Persuade-grade first viewport. UI copy in **Italian**.

This world is **dark-locked** — it does NOT follow `[data-theme=light|dark]`; the glass only reads on
a near-black canvas. It extends the existing matte `--pm-*` tokens (`src/components/ui-premium/premium.css`)
but defines its own `--ga-*` ("glass admin") layer scoped to `.glass-dash` so nothing leaks into the
rest of the app and the Regia skin (`/dashboard`, `/admin`) is never touched.

Preview route: `/premium` (self-contained, own layout, no app-shell). Integration target later:
`/dashboard` for Pro/Pro+ behind the `PREMIUM_DASHBOARD` flag.

---

## Color tokens (`.glass-dash`, dark-locked)

| Token | Value | Use |
|---|---|---|
| `--ga-canvas` | `#090c12` | page base (below the glow); slate-tinted toward brand slate-900 |
| `--ga-canvas-2` | `#0c1018` | secondary wells |
| `--ga-glass` | `rgba(255,255,255,0.045)` | pane fill (4.5%) |
| `--ga-glass-2` | `rgba(255,255,255,0.065)` | raised pane / hover |
| `--ga-edge` | `rgba(255,255,255,0.10)` | 1px pane border |
| `--ga-edge-top` | `rgba(255,255,255,0.14)` | inner top highlight |
| `--ga-fg` | `#f4f6f8` | primary text (AA on canvas) |
| `--ga-fg-2` | `#c6ccd6` | secondary text |
| `--ga-muted` | `#8b93a3` | labels, hints |
| `--ga-faint` | `#5b6474` | axis, disabled |
| `--ga-grid` | `rgba(255,255,255,0.06)` | chart gridlines / empty heatmap cell |
| `--ga-pos` | `#3ecf8e` | positive / confirmed (reuse `--pm-green`) |
| `--ga-warn` | `#e5a54b` | warning / unverified (reuse `--pm-amber`) |

**Accent themes** — 3, switched via `data-accent` on `.glass-dash`, saved in `localStorage["lavorai:premium-accent"]`.
Default **verde** — the LavorAI brand green (`#16A34A`). This is non-negotiable brand DNA: the glass world is LavorAI green on a slate-near-black canvas, never a generic violet. Teal/amber are optional alternates only. Accent drives: active nav pill, ring fill, focus ring, KPI accent dot, glow blobs.

| `data-accent` | `--ga-accent` | `--ga-accent-2` | `--ga-glow-a` | `--ga-glow-b` |
|---|---|---|---|---|
| `verde` (default, LavorAI) | `#16a34a` | `#4ade80` | `#15803d` | `#0f766e` |
| `teal` | `#2fd4c4` | `#67e4d6` | `#0f7d8c` | `#1f5fae` |
| `amber` | `#f0a65a` | `#f6c488` | `#b5541f` | `#9e3f6e` |

Accent-tinted fills: `--ga-accent-weak: color-mix(in srgb, var(--ga-accent) 16%, transparent)`.

## Glass pane recipe

```
background: var(--ga-glass);
backdrop-filter: blur(22px) saturate(1.25);
border: 1px solid var(--ga-edge);
border-radius: 20px;              /* --ga-r */
box-shadow: inset 0 1px 0 var(--ga-edge-top), 0 24px 60px -24px rgba(0,0,0,.65);
```
Hover (interactive panes only): `background: var(--ga-glass-2)`, `transform: translateY(-2px)`.

## Type scale
system/Geist (inherit). Tabular figures (`font-variant-numeric: tabular-nums`) on every number.

| Role | Size / weight / tracking |
|---|---|
| KPI value / hero figure | 34px · 600 · -0.035em |
| h1 (section title) | 22px · 600 · -0.02em |
| h2 (pane head) | 14px · 600 · -0.01em |
| body | 13.5px · 450 · 1.5 |
| label / eyebrow | 11px · 600 · 0.07em · UPPERCASE |
| hint | 12.5px · 450 |

## Spacing / radius
Scale 4·8·12·16·20·24·32. Pane padding 20–24px. Grid gap 18px. Radii: pane `--ga-r:20px`,
inset/chip `--ga-r-s:12px`, pill 999px.

## Motion tokens
- `--ga-ease: cubic-bezier(0.2,0.8,0.2,1)`
- **Section morph**: `motion` `layoutId` on the shared pane frame, ~0.45s `--ga-ease` (spring-ish). Only transform/opacity.
- **Count-up**: KPI numbers animate 0→value once on mount, ~0.9s ease-out. Never loop.
- **Glow drift**: two blurred blobs, 24s/30s `linear infinite`, translate only, low opacity (~0.5).
- **prefers-reduced-motion**: glow static, numbers render final immediately, section change is an instant swap (no morph), no hover translate.

## Charts (custom SVG, no library)
- **Heatmap**: GitHub-style, last **12 weeks** of confirmed sends, per day. Cell = `--ga-grid` → `--ga-accent` ramp by intensity. Source: `getActivityCalendar(userId, 12)` (new read-only helper, same confirmed-evidence rule as `getConfirmedSubmissions`).
- **Funnel**: horizontal bars Opportunità → Preparate → Approvate → Inviate.
- **Usage ring**: SVG arc, used/limit.
- **KPI sparkline**: reuse the 30-day daily arrays (`peakChartCurve` from `chart-path.ts`).

## Sections (glass sidebar desktop / bottom bar mobile)
1. **Panoramica** — KPI panes, 12-week heatmap, funnel, plan-usage ring. *(Phase 1: fully built)*
2. Candidature · 3. Opportunità · 4. CV e lettere · 5. Abbonamento — *(Phase 1: elegant "in arrivo" glass placeholders; wired in later phases)*

## Data rules (non-negotiable — real data only)
| Pane | Source (all `userId`-scoped, test accounts already excluded) |
|---|---|
| Candidature inviate | `getApplicationStageCounts().stages.sent` (= confirmed delivery evidence only) |
| In attesa di conferma | `stages.sent_unverified` |
| Da completare | `getActionsNeeded()` (awaiting approval + manual) |
| Colloqui | `getInterviewInvites()` (evidence-only) |
| Offerte | `getOffers()` (user-declared) |
| Opportunità (funnel top) | `getMatchingOpportunityCount()` |
| Heatmap | `getActivityCalendar(userId, 12)` — confirmed sends/day, 84 days |
| Usage ring | apps created this calendar month vs `getLimits(effectiveTier(user)).monthlyApplications` (Pro+ = count only) |

No fake/sample/rounded numbers. Empty states (glass, with a clear next step) whenever a count is 0 or data fails to load.

## Accessibility
AA contrast on glass; visible `--ga-accent` focus rings; aria-labels on icon-only buttons; section
nav is a real tablist (arrow-key navigable); numbers have accessible final values even mid-animation;
honors reduced-motion.
