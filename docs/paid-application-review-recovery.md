# Paid application recovery (2026-12-29)

Production b475ea8: the 09:00 UTC auto-apply cycle processed 61 selected accounts and 249 candidate rows; zero queued, attempted or accepted. The active paid subset processed 2 users, scanned 4 title rows, fetched 3 candidates. Recruitee question prechecks rejected four visits (not necessarily distinct postings). The queue was idle; the job import success did not prove delivery.

## Change

- Preserve the existing automatic-send filters, provider policy, answer truthfulness, consent, liveness, dedupe and send budgets. Do not start a failed or historical application again.
- If a paid user gets no queued/consent/manual action in a scheduled run, search a separate, bounded pool of fresh provider-confirmed Recruitee question forms. Apply the saved role, location, employment, salary, protected-category, CV score and active-round checks. No relaxed score threshold. Prepare at most one outstanding review draft per user; aggregate budget is bounded. An explicit feature-disable, operational pause, invalid policy, ineligible account, stale/changed form, dismissed or already-applied posting causes no draft.
- The read-only form request sends no candidate data. The draft uses the existing owner-selected-CV review workspace, preselects the most recent readable existing document (the candidate can change it), and starts with **empty** answers and letter. No LLM fabrication, no transport, no quota consumption, no submitted evidence. It is not a tailored CV or an ATS receipt.
- The candidate sees the draft as a next action, even with an older history of failed applications; the existing assisted review supports completing required questions and manual completion on the employer's website. The assisted review can be disabled explicitly with `ASSISTED_OPPORTUNITIES_REVIEW=false`; invalid values fail closed. Old drafts remain readable/cancellable when the posting expires, but approval must still revalidate.
- Review drafts have a separate `applicationsReviewDrafts` telemetry field and are not attempts or accepted applications.

## Validation and release boundary

`npm run test:auto-apply-quality` includes synthetic review eligibility, packet validation and producer tests. No production CV, employer, email, application or external application submission is used. A real accepted receipt for a user-approved job remains required for delivery sign-off. The assisted lane intentionally does not auto-submit question forms; existing standard-form sending is unchanged. Extending verified screening-answer submission requires an exact owner-reviewed packet, immutable attachment hash, final authorization check, provider form validation and a transport receipt (no uncertain replays); do not disable safety gates to manufacture throughput.

The targeted PostgreSQL harness also exercises the actual cron, duplicate rerun, legacy consent (with and without ID), worker claim, self-heal, drain and owner attention link in the restricted-catalogue/proven-channel setting. Use an empty disposable `lavorai_paid_review_test` database on localhost and `PAID_REVIEW_TEST_DATABASE_URL` with `npm run test:paid-review-postgres`. The ordinary adapter integration test uses a mock ATS and real local PostgreSQL, including HTTP 201 receipt persistence and no replay after ambiguity.
