# DESIGN — Mo-glass (LavorAI app re-skin)

Light **and** dark glassmorphism for the signed-in `(app)` product. Translucent cards on a
soft pastel gradient, large radii, soft shadows, pastel per-category accents, strong type
hierarchy. One token set, two palettes, driven by the existing `data-theme` switch.

## Principles
- **Tokens, not hardcode.** Components read tokens; palettes differ only in token values.
- **Operate surface** (dashboard/app): ambition = precision + restraint, not decoration.
- **Real data only.** Rich layouts that also read well at zero (graceful empty/zero-states);
  never fabricate numbers in production.
- **Motion:** transform/opacity only, 160–320ms, `--ease-glass`; honor `prefers-reduced-motion`.
- **A11y:** text on glass meets WCAG AA (surfaces stay opaque enough); visible `:focus-visible`.

## Canvas (page background)
- Light: layered soft radial washes (cool slate-blue + mint) over a near-white base — calm and brand-aligned, no pink/lavender cast.
- Dark: faint deep washes (navy + teal + green) over `#0a0b10`.
- Token `--glass-canvas`, painted on the app shell; `.lavorai-main` stays transparent so it shows through behind the glass cards.

## Surfaces (glass)
| token | light | dark |
|---|---|---|
| `--glass-surface` | `rgba(255,255,255,.72)` | `rgba(255,255,255,.055)` |
| `--glass-surface-2` (raised) | `rgba(255,255,255,.85)` | `rgba(255,255,255,.08)` |
| `--glass-hairline` | `rgba(17,24,39,.07)` | `rgba(255,255,255,.10)` |
| `--glass-blur` | `18px` | `18px` |
- `.pm-card` (every panel) → translucent surface + `backdrop-filter: blur(var(--glass-blur)) saturate(140%)` + `--radius-card` + `--shadow-card`.
- Note: elements with `container-type: inline-size` (the KPI tiles) can't blur — they use a
  slightly more opaque surface instead; still reads as glass on the gradient.

## Radius / shadow / blur
- `--radius-card: 20px`, `--radius-control: 12px`, pill `999px`.
- `--shadow-card`, `--shadow-card-hover` (soft, layered; light = cool grey, dark = black).
- Tailwind now exposes: `rounded-xl/2xl`, `shadow-glass{,-md,-lg}`, `backdrop-blur-glass`.

## Ink (text)
| token | light | dark |
|---|---|---|
| `--ink` | `#1a2030` | `#f3f5f9` |
| `--ink-2` | `#434b5c` | `#c3c9d6` |
| `--ink-muted` | `#697186` | `#8b93a3` |
| `--ink-faint` | `#99a0b0` | `#5b6476` |

## Accents (pastel, per category)
Primary **action** colour stays green (`--pm-green`): CTAs, active nav, primary buttons.
Category accents for KPIs / charts / badges / icons:
| accent | fg light | bg light | fg dark | bg dark | used for |
|---|---|---|---|---|---|
| violet | `#7c6cf0` | `#efeafe` | `#a99bff` | `rgba(140,124,246,.16)` | interviews |
| mint | `#10b981` | `#dcfaed` | `#4fe0a6` | `rgba(52,211,153,.16)` | confirmed / positive |
| peach | `#f97316` | `#ffede0` | `#ffb080` | `rgba(251,146,60,.16)` | replies / attention |
| sky | `#0ea5e9` | `#e2f3ff` | `#6fc8f7` | `rgba(56,189,248,.16)` | opportunities |
| amber | `#d97706` | `#fdf0d9` | `#f2c14e` | `rgba(234,179,8,.16)` | warning / unverified |
| rose | `#e11d6b` | `#ffe4ee` | `#ff8aa0` | `rgba(244,63,94,.16)` | danger / offers highlight |
Status tones (`tone.ts`) map onto: positive→mint, warning→amber/peach, danger→rose, neutral→ink-muted.

## Type
Inter. KPI number `clamp(26px,2.6vw,32px)/700`; eyebrow `10.5px/600` uppercase `0.14em` muted;
panel title `14–15px/600`; body `14px`; meta `12px` muted.

## Motion tokens
`--ease-glass: cubic-bezier(.2,.8,.2,1)`; durations `--dur-1:160ms --dur-2:220ms --dur-3:320ms`.
Hover lifts cards with `translateY(-2px)` + shadow swap; reduced-motion disables transforms.

## Where tokens live
- `src/app/globals.css` — `--glass-*`, `--radius-card`, `--shadow-card*`, `--ink*`, `--acc-*`
  in both `:root,[data-theme="dark"]` and `[data-theme="light"]`.
- `tailwind.config.ts` — radius/shadow/blur/accent utilities.
- `src/components/ui-premium/premium.css` — `--pm-*` surface tokens repointed to glass; `.pm-card` blurred.
- `.regia-skin` retired on `/dashboard` (app-shell) so these tokens drive it.
