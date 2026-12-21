# Regia skin — design system (ported from GecOS)

Scoped visual skin applied to the signed‑in **client dashboard** (`/dashboard`) and
**admin dashboard** (`/admin/*`) only, via the `.regia-skin` wrapper class on the
app shell. It reproduces GecOS's "Regia operativa" desktop‑OS look **without touching
any component markup or logic** — pure token + surface overrides in
`src/app/(app)/regia-skin.css`. Every other section keeps the existing LavorAI look.

Reference: GecOS `.gecos-desktop` / `.regia` world (navy + gold, warm off‑white,
glossy glass panels, white sidebar with a navy active pill).

## Color tokens

| Role | Light | Notes |
|---|---|---|
| Ink / headings | `#12283f` (navy) | `--heading-ink`, `--fg`, `--foreground 211 56% 16%` |
| Primary (buttons, active) | navy `#12283f` → gradient `#20394e→#12283f` | `--primary 211 56% 16%` |
| Accent / data (gold) | `#b8862f` base, `#e7bd7a` light, ring `38 63% 34%` | `--brand 36 61% 32%`, sparklines, active nav icon |
| Muted / quiet | `#505a55` (sage) | `--quiet`, `--muted-foreground 158 6% 34%` |
| Page background | warm off‑white `#eef1ec` + metallic frame | `--bg`, `--background 120 10% 94%` |
| Card / panel | white glass `linear-gradient(135deg,#fffffff0,#f4f6f2c4 70%,#f0f3efb8)` | `--panel-glass`, `--card 0 0% 100%` |
| Border | hairline warm `#d7dcd5` | `--border 145 8% 84%` |
| Status | green=ok, amber=warn, red=bad, navy/blue pill | existing status tones, retuned |

## Shape / depth / motion

- Panel radius **23px**, inset radius **16px** (`--panel-radius` / `--inset-radius`)
- Panel shadow `inset 0 1px 1px #ffffff90, 0 4px 15px #303a320b` (soft, warm)
- Glossy "monitor" frame: metallic wallpaper + inset glass bezel (`::before`, 32px radius, blur 16px)
- Sidebar: white/glass, **navy gradient active pill** `linear-gradient(125deg,#20394e,#12283f)`, active icon gold `#e7bd7a`
- Ease `cubic-bezier(0.23,1,0.32,1)`; animate transform/opacity only; respects `prefers-reduced-motion`

Dark variant mirrors GecOS `.dark .gecos-desktop` (matte panels `#36403e→#252d2c`, ink `#e6edf2`).
