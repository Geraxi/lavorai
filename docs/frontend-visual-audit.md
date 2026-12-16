# LavorAI frontend visual audit

## Constraints

Keep routes, auth, data, API contracts, permissions, filters, metrics and workflows unchanged.
Use the brand navy, mint and typography already in the repository. Only the primary action
should dominate. Distinguish states by icon/text as well as color. No global
`overflow:hidden` workaround, tiny text, or placeholder graphs that look like real data.

## Method

Use the evaluation criteria described by [Impeccable](https://github.com/pbakaus/impeccable):
critique the hierarchy, audit contrast and responsive behavior, then polish the shared
components before individual pages. [Unslop](https://github.com/heydamir/unslop) informs the visual pass: remove ornamental containers, give the information a clear order, and preserve the product’s personality. The project already has Chromium fixtures; use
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
| Triage | `/admin/users`, `/admin/reports` | Filters and visible complete rows; details appear only on selection where supported | Users geometry and explicitly selected-user view verified; separate reports inbox Chromium fixture. |
| Operations | `/admin/jobs`, `/admin/delivery`, `/admin/automation`, `/admin/reliability`, `/admin/system`, `/admin/db-health`, `/admin/traffic` | Status, period, core KPIs and actions, with summaries placed side by side where they fit | Traffico (layout; globe replaced in fixture), Consegna and Job pool have Chromium coverage. Automazione, Affidabilità, Sistema and DB health pending. |
| Product | `/admin/growth`, `/admin/product`, `/admin/revenue`, `/admin/outcomes`, `/admin/popups`, `/admin/nudges` | Main metrics, status and period; compact shared cards | Growth, Revenue, Outcomes and Product have Chromium coverage; product preferences tests pass. Popups and Nudges pending. |
| Tools | `/admin/assistant`, `/admin/ats-test`, `/admin/customer-rollout`, `/admin/email-test`, `/admin/ordinary-validation`, `/admin/ordinary-validation/main`, `/admin/test` | Instructions and relevant controls; keep all warnings and controls reachable | Static inventory only; no actions executed |

Per-page reviews still pending: preferences/settings, onboarding, inbox, CV tools,
interview surfaces, and any admin route listed as needing browser review. The dashboard,
applications, analytics, admin overview and the public showcase have separate synthetic
viewport coverage. No result here implies production deployment.
