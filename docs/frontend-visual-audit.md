# LavorAI frontend visual audit

## Constraints

Keep routes, auth, data, API contracts, permissions, filters, metrics and workflows unchanged.
Use the brand navy, mint and typography already in the repository. Only the primary action
should dominate. Distinguish states by icon/text as well as color. No global
`overflow:hidden` workaround, tiny text, or placeholder graphs that look like real data.

## Method

Use the evaluation criteria described by [Impeccable](https://github.com/pbakaus/impeccable):
critique the hierarchy, audit contrast and responsive behavior, then polish the shared
components before individual pages. The project already has Chromium fixtures; use
[Playwright visual comparisons](https://playwright.dev/docs/test-snapshots) and behavioral
assertions. No external package or skill installation is needed for this pass.

Capture populated, empty and selected states with synthetic records; include expanded
sections when present, light and dark themes, keyboard focus, and 1440×900, 1366×768,
1280×800 and narrow phone widths. Verify no overlapping cards, page-wide horizontal
overflow, clipped labels or unreachable controls. Keep the primary task above the fold;
long lists and exceptional content should grow in normal reading order.

## Admin route inventory (static scan)

| Family | Routes | First-screen target | Verification |
| --- | --- | --- | --- |
| Overview | `/admin` | Period, five KPIs, chart, health, funnels and credit summary | Chromium populated fixture; alerts/recent rows continue below when needed |
| Triage | `/admin/users`, `/admin/reports` | Filters and visible complete rows; details appear only on selection where supported | Existing users geometry fixture; isolated reports inbox fixture |
| Operations | `/admin/jobs`, `/admin/delivery`, `/admin/automation`, `/admin/reliability`, `/admin/system`, `/admin/db-health`, `/admin/traffic` | Status, period, core KPIs and actions, with summaries placed side by side where they fit | Shared CSS only in this pass; page-specific browser review still needed |
| Product | `/admin/growth`, `/admin/product`, `/admin/revenue`, `/admin/outcomes`, `/admin/popups`, `/admin/nudges` | Main metrics, status and period; compact shared cards | Existing product preferences unit fixture; page-specific browser review still needed |
| Tools | `/admin/assistant`, `/admin/ats-test`, `/admin/customer-rollout`, `/admin/email-test`, `/admin/ordinary-validation`, `/admin/ordinary-validation/main`, `/admin/test` | Instructions and relevant controls; keep all warnings and controls reachable | Static inventory only; no actions executed |

Per-page reviews still pending: preferences/settings, onboarding, inbox, CV tools,
interview surfaces, and any admin route listed as needing browser review. The dashboard,
applications, analytics, admin overview and the public showcase have separate synthetic
viewport coverage. No result here implies production deployment.
