# Reviewed auto-apply: local synthetic pilot

This is not a production sender. Approval is enabled only in development/test,
with an explicitly opted-in, named loopback PostgreSQL DB. The sole destination
is a static intercepted Greenhouse fixture; Chromium aborts all other HTTP/WebSocket
traffic and cannot resolve real hosts. The fixture accepts only the approved
PDF bytes, cover letter, identity and question answer. Its receipt remains on the
pilot record and never increments real delivery metrics. No email, portal
account, third-party credentials or background schedule is used.

## Try it

1. Use a fresh, **disposable local** PostgreSQL database named
   `lavorai_approved_pilot`. Set `DATABASE_URL` and `DIRECT_URL` to it, using
   `127.0.0.1` or `[::1]`. Never point the pilot at a production DB. Set
   `APPROVED_APPLY_PILOT=true`, `APP_ENCRYPTION_KEY` to an independent local secret
   of at least 32 characters, and the normal local Auth.js settings. No AI or
   mail credentials are needed. Generate Prisma and run `prisma db push` for
   this fresh local sandbox only.
2. In your local terminal set `NODE_ENV=development` and provide an isolated
   password (12–72 bytes) via `APPROVED_PILOT_DEMO_PASSWORD`. Then run
   `node --import tsx scripts/seed-reviewed-apply-pilot.ts pilot-demo@example.invalid`.
   Unset the password variable after seeding. Use the local password login
   for that fixture user. This does not create an account on any external
   site or send an email. For a test with automatically generated local
   sessions, use the E2E below.
3. Open `/applications/pilot` in the local dev server. Prepare the draft,
   inspect the exact PDF, edit the letter/answer and save. Approve the saved
   revision. Approval expires after 15 minutes; this pilot allows one
   attempt per account per UTC day. Edit invalidates approval; cancel
   before transmission revokes it.
4. In a separate local process with the same settings run
   `NODE_ENV=development node --import tsx scripts/run-reviewed-apply-pilot.ts`.
   It consumes at most one approved record. Refresh the review to see the
   synthetic receipt, timestamp and CV digest. Stop with
   `APPROVED_APPLY_PILOT_STOP=true` or the existing `APPLICATIONS_PAUSED` flag.
   Ambiguous and previously claimed work is never retried automatically.

## Test

Use an *empty* disposable PostgreSQL DB named `lavorai_approved_pilot_test`
and point `REVIEWED_PILOT_TEST_DATABASE_URL` to it. Run
`node --import tsx scripts/test-reviewed-apply-pilot.ts`. It applies the
Prisma schema and the actual pilot SQL constraints, runs the actual Next route handlers in a loopback HTTP
harness with synthetic Auth.js JWTs and Playwright's
Greenhouse adapter. No external provider connections are required.
The normal application states, cron paths and production settings are not
changed.

## Guardrails and deferred scope

The encrypted snapshot contains the reviewed CV, letter and exact answer.
Schema plus content digest and revision gates prevent sending a different
version. The matching score is deterministic, and the offline planner can
only reorder verified experiences and skills. The existing AI router is the
integration point after provider/privacy acceptance. The local fixture has
one job and one screening question; this does not assert wider ATS coverage.
No production deployment, batch approvals, live provider activation, GDPR
export expansion, distributed email outbox, other ATS adapters or real email
delivery is part of this fixture. Those require separate validation before live
release; do not flip a flag to start a real campaign.
