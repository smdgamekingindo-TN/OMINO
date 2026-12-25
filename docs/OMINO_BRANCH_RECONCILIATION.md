# OMINO branch reconciliation

The old branch tips are included in the history of the consolidation commit. The current implementation is retained where older work was already integrated under a different commit or superseded. A historical merge parent does not enable a feature that was intentionally held for rollout.

| Historical work | Resolution in main |
|---|---|
| Backup PostgreSQL 18, three-day Drive schedule, and restore checks | Keep the newer PostgreSQL 18, upload verification, and Neon restore code on main. The three real-backup rehearsal branches contain one-off triggers; those triggers are not copied. |
| Checkout retry audit | Keep the API receipt and tested replay. The web and Expo retry activation remains off until all Deplexo origins are verified. |
| Order list pagination and batching | Keep current customer, rider, merchant and admin pagination and tested query batching. |
| Drive-only photos, WebP, timeouts and read receipts | Keep the current code and tests, including the later native photo encoding, provider deadlines and migration sequencing. |
| Native Android publish guard rehearsal | Keep the split between build and publish. The one-off validation workflow is retained in history only. |
| Email/password auth and beta signing | Keep current login and password reset behavior; apply the older signer-fingerprint check to the current Capacitor beta artifact paths. This does not run a build or change signing keys. |
| Earlier Freebuff web and mobile UI versions | Retain the newer Google route and scooter marker, current account/reset flows, search fallback, notifications, navigation, selected-variant pricing and server checkout quote. Do not bring back the older tile map, order screens or request forms. |

This reconciliation does not trigger a signed Android build, Render deploy, production restore or manual live backup.
