# LavorAI — dashboard redesign (globe home + 3-tab shell)

Surface: the signed-in dashboard. **Mode: Operate** (the user completes a task — checking
and advancing their active job search). Scene: mostly desktop web, must also feel calm on a
phone. This file is the design authority for the redesign; the root `DESIGN.md` stays the
authority for the **landing** only.

Grounded in the real product tokens (`src/components/design/product-workspace.css`), not the
landing palette. Reference: the 4 mockups the owner supplied (globe home, application detail,
"candidatura ricevuta" timeline, interview invite).

## Intent

Replace today's dense sidebar workspace (Dashboard, Discover, Applications, Inbox, CV,
Questions, Job board, Analytics, Interviews, Preferences, Settings) with a focused, three-
destination shell:

- **Home** — a full-bleed night-Earth globe centred on Italy. Each active application is a
  glowing city pin (company + city). Floating cards surface the one or two things that need
  the user: "manca la tua disponibilità", "da completare", a new reply, an interview invite.
  An **Elenco** toggle swaps the globe for a plain list of the same applications.
- **Candidature** — every application, filterable, with per-application detail
  (CV personalizzato ✓, Lettera pronta ✓, open questions, the delivery timeline).
- **Messaggi** — recruiter replies and interview threads (today's Inbox).

Everything else (Discover, Analytics, CV, Questions, Interviews, Preferences, Settings, admin)
moves into the **avatar menu**. No route is deleted; navigation is re-pointed. Ships behind a
feature flag until the screenshot review + audit pass, then becomes the default.

## Colour (reuse product-workspace tokens — light + dark both supported)

| Role | Token | Use |
| --- | --- | --- |
| Accent (mint) | `--primary-ds` `#00efa0` | active pin, active tab, checks, primary action, focus ring |
| On-accent ink | `--primary-fg-ds` `#010510` | text/icon on a mint fill |
| Accent wash | `--primary-weak` `rgba(0,239,160,.12)` | selected row, focus halo, pin aura |
| Field | `--bg` | app chrome (top bar, tab bar, list) |
| Space field | `#05070d → #0a1020` radial, below `--bg` | the globe canvas only — deepest surface |
| Card | `--bg-elev` | floating cards, list rows |
| Sunken | `--bg-sunken` | inputs, hover |
| Ink | `--fg` / secondary `--fg-subtle` (never flat gray on a tinted surface) | text |
| Hairline | `--border-strong` / `--border-ds` | card edge, dividers |
| Glass | `--glass-bg` + `blur(--glass-blur)` + `--glass-border` | cards that float **over the globe** only — a specific effect, not decoration |

The globe is the only place darker than `--bg`; the chrome stays on the app field so text
contrast holds (body ≥4.5:1, large ≥3:1).

## Type (Inter, the app's UI face — no landing serif in the app)

- Hero ("La tua ricerca è attiva"): Inter 600, `clamp(26px, 3.2vw, 38px)`, tracking -0.03em,
  balanced, 2 lines max. Subtitle (counts) Inter 400, 14–15px, `--fg-subtle`.
- Card title 15px/600; body 13–14px; meta 12px. Tab label 12px/600.
- Sentence case everywhere. No eyebrows, no uppercase tracked labels, no section numbers.

## Spacing · radius · depth

- Cards: radius **20px**, padding 16–20px. Tab bar: pill **999px**. Chips/radios: **10–12px**.
  Inputs: 10px. Pin label chip: 999px.
- Floating card shadow (over globe): offset + soft blur, never a zero-offset halo —
  `0 18px 50px -24px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.06)`.
- Chrome stays matte (cards in the Elenco/Candidature list use `box-shadow:none` like today's
  `ds-section-card`). Glass + blur belongs to globe-floating cards only.

## Components

- `TopBar` — wordmark **Lavor**+**AI** (AI in mint), a context chip ("Demo" in demo/seed
  mode), avatar → menu (everything folded out of the 3 tabs). Sticky, glass over globe.
- `GlobeHome` — reuse the existing `react-globe.gl`/`three` stack already in the repo
  (`dashboard-globe*.tsx`, `src/lib/dashboard-globe-data.ts`, `city-centroids.ts`). Night
  texture, atmosphere, centred on Italy. Pins from the user's real applications' city +
  company; selected pin brighter with a mint aura.
- `CityPin` + `PinLabel` — mint dot, label chip (company · city). Hover/focus raises it.
- `AttentionCard` (floating) — the single next action ("Studio Lume — Manca la tua
  disponibilità" → Rispondi).
- `ApplicationDetailCard` — checklist (CV personalizzato, Lettera pronta), open-question
  controls (radio group "Quando puoi iniziare?": Subito / Tra 15 giorni / Tra 30 giorni),
  **Salva risposta**, and the reassurance line "La candidatura non verrà inviata" /
  "Invio autorizzato da te" — consent stays explicit and user-driven.
- `DeliveryTimeline` — "Candidatura ricevuta": CV personalizzato · Invio autorizzato da te ·
  Ricevuta dal portale, each timestamped.
- `InterviewInviteCard` — from recruiter (name · email), **Prepara risposta** / **Apri email**.
- `BottomTabBar` — centred pill, 3 items (Home / Candidature / Messaggi), active = mint icon +
  label, generous touch target (≥44px). Icons drawn (lucide, consistent stroke) — never emoji.
- `ElencoView` — list of the same applications for users who don't want the map.

## States (all required)

Active search · in preparation · to complete (needs availability / needs an answer) · reply
received · interview invited · delivered (timeline) · **empty** (no applications yet → one
clear call to start a search) · loading · error. Keyboard focus visible on every control
(2px mint ring). Real Italian copy, pulled from the existing app strings where they exist.

## Motion

- Globe: slow idle auto-rotation; fly-to a pin on select (ease-out). Card entrance: fade +
  12px rise, one authored moment, not per-card confetti. Tab switch: cross-fade.
- Animate transform / opacity (and backdrop-filter on the glass cards) only.
- `prefers-reduced-motion`: globe static (no rotation, no fly-to travel — snap), no card
  travel; states appear immediately. (`product-workspace.css` already nukes transitions under
  reduced-motion; the globe's own rAF loop must check the media query too.)

## Guardrails (from CLAUDE.md + the specs)

- Never invent or "clean up" an address, company or city for pins/seed — only map points a map
  source returns for that address; otherwise leave as-is.
- Don't change copy, links, pricing, SEO, tracking or business logic during the redesign.
- Consent is explicit and user-authorized — never auto-send an application; the
  "non verrà inviata" / "autorizzato da te" language stays.
- Demo/seed data stays clearly labelled as demo.
- Feature-flagged; small reversible commits; preserve existing functionality and routes.
