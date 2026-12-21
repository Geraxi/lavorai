# LavorAI Stripe price cutover

Deploy against the tree currently serving `lavorai.it`, not an unrelated main or preview. This change needs no Prisma migration and must not update subscriptions, invoices, old prices, or customer data.

| Checkout variable | Product | Amount in cents | Interval |
| --- | --- | ---: | --- |
| STRIPE_PRICE_ID_PRO | Pro | 2999 | month |
| STRIPE_PRICE_ID_PRO_PLUS | Pro+ | 4999 | month |
| STRIPE_PRICE_ID_PRO_ANNUAL | Pro | 29900 | year |
| STRIPE_PRICE_ID_PRO_PLUS_ANNUAL | Pro+ | 49900 | year |

1. In the correct live Stripe account, identify the **existing** products and the four current checkout IDs. Cross-check the environment against the catalog and inventory historical prices referenced by existing subscriptions (including trialing and scheduled/past due). Do not rely on product names alone or ignore archived prices in use. Review whether the Stripe customer portal or a separate payment link allows new sales on old prices.
2. Get or create the four prices on these same products. Confirm the currency is EUR, interval count is 1, each amount matches the table, and tax behavior reflects the existing price. Reuse an identical verified new price if a previous attempt created it. Preserve all old products, prices, defaults, and subscriptions.
3. Before replacing checkout IDs, configure `STRIPE_LEGACY_PRICE_IDS_PRO` and `STRIPE_LEGACY_PRICE_IDS_PRO_PLUS` in Production with the corresponding comma-separated historical IDs, including the previous monthly and annual checkout IDs. No ID may be mapped to both tiers. For a rollback target, stage and verify a release with the compatibility commit alone, old checkout IDs and both old **and** new price IDs recognised, so reverting pricing does not downgrade new subscribers. Keep Preview sandbox variables separate.
4. Set the four checkout variables to the verified new IDs in Production and build the full release **without assigning production domains**. Validate the build before promotion. Local price mismatch protection returns 503 rather than offering an undisclosed amount. Compare Italian and English prices, switch to annual, and verify an authenticated controlled checkout in an isolated Stripe sandbox. If checking live, open a fresh session only for a test identity with no saved card; do not enter a payment method, confirm the purchase, or complete the Stripe session. Use a read-only check for an existing legacy subscriber; do not trigger invoice retries or replay live webhooks.
5. Promote the staged release only after verification, then check both public aliases and confirm an old subscription's stored tier and price are unchanged. If rollback is needed, use the compatibility-enabled rollback target, not a deployment that would classify new IDs as Free. Rerun pricing and grandfathered-tier smoke checks afterward.

`npm run test:card-onboarding` uses Stripe doubles and locally signed webhook events. It tests all four new checkout IDs, a stale amount, and active events for both legacy tiers/intervals without any network billing.
