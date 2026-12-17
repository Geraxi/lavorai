# ui-premium

Shared dark-first design system for the signed-in app (dashboard redesign, 2026-10).

- `premium.css` – tokens (`--pm-*`, scoped to `.lavorai-app-shell` / `.pm-scope`) and
  shared components: `pm-card`, `pm-kpi`, `pm-pill`/`pm-dot` (`tone-green|amber|red|neutral`),
  `pm-list`/`pm-row`, `pm-timeline`, `pm-statusbar`, `pm-legend`, `pm-trend`, `pm-spark`,
  `pm-empty`, `pm-btn-primary`, `pm-btn-ghost`.
- `shell.css` – sidebar, top bar, mobile header/bottom nav, app-wide notices; dark palette
  overrides for legacy `--bg`/`--fg`/`--primary` variables.
- React: `Card`/`CardHead`, `KpiCard`, `Pill`/`Dot`, `Avatar`, `EmptyState`, `Notice`,
  `StatusBar`, `Sparkline`, `TrendChart`/`TrendLegend` (hand-rolled SVG), `navIcon`,
  `ActivityPanel`, `AiPromptComposer`, `GenerationPlaceholder`, `AvatarGroup`,
  `SharePopover`, `ProgressStepper`.
- `tone.ts` – `STAGE_ORDER` / `STAGE_TONE` for application journey stages.
- Dashboard surfaces reuse Empty State Kit / KPI Stat Card / Progress Stepper patterns
  (recreated from 21st previews; no 21st API key).
- `PeakKpiCard` uses the quiet context footer of [affectUI Card](https://www.affectui.com/components/card)
  and the value/trend hierarchy shown in its public
  [Stat Card](https://www.affectui.com/components/stat-card) preview. LavorAI implements both
  with its existing React/CSS and real metric data; no external source or dependency is installed.

Rules: green only for primary CTAs, status dots and evidence; hairline borders; no glass,
no glow. Every number shown must come from `src/lib/dashboard-metrics-shared.ts`.
