# OMINO: 32-point production review

Review branch only. Nothing in this review activates a production cache, runs a live migration, deploys another replica, enables checkout-client retries, exports production traces, changes a live order, or builds or publishes an APK.

**How to read this:** **Verified** means a named check exercised the stated scope. **Reviewed** means implementation was inspected, not demonstrated across every surface. **Partial** means the named code or sandbox test exists, but broader coverage or activation remains. No status implies a new production deploy.

## Evidence

- Integrated code at [c2f4ff1](https://github.com/smdgamekingindo-TN/OMINO/commit/c2f4ff137ca2381a0ffdbd304ecbadcf03166c04) passed [full CI](https://github.com/smdgamekingindo-TN/OMINO/actions/runs/51834862765) and [two-process checkout and queue CI](https://github.com/smdgamekingindo-TN/OMINO/actions/runs/51834862710). This report is the only follow-up edit after that tested code. Non-DB local unit run: 45 passed, one database-only case skipped locally and covered in CI.
- Chromium against the live Shop UI with all product/API requests intercepted by synthetic fixtures: 390 px, one request for a typing burst, separate empty and unavailable states, loading skeleton observed, 38 lazy-image attributes and only two fixture images requested before horizontal scrolling. Reduced-motion animation duration was 0.00001 seconds. Nothing was posted to production.

- [Main baseline CI](https://github.com/smdgamekingindo-TN/OMINO/actions/runs/51832498864): disposable PostgreSQL, API integration, gateway, backup/restore and Android JS bundling. No signed APK.
- [Performance candidate CI](https://github.com/smdgamekingindo-TN/OMINO/actions/runs/51834023589), [UX candidate CI](https://github.com/smdgamekingindo-TN/OMINO/actions/runs/51834162801), [observability candidate CI](https://github.com/smdgamekingindo-TN/OMINO/actions/runs/51834236927), [worker and two-API-process CI](https://github.com/smdgamekingindo-TN/OMINO/actions/runs/51834363945).
- Public read-only checks: HTTP 200 and Brotli for company, shop, rider and merchant pages and both API health routes; health responses carry request IDs. This establishes neither the number of configured Deplexo origins nor signed-in order behavior.

| # | Checklist item | Evidence and remaining limit |
|---|---|---|
| 1 | Redis caching | **Partial.** Optional public-category cache with a 15-second TTL, invalidation and DB fallback passed synthetic tests. No Redis configured or provisioned; no customer, cart or auth data cached. |
| 2 | Debounce search | **Verified in a browser fixture.** The 220 ms debounce produced one request for a three-edit typing burst. Code suppresses stale results; overlapping slow queries were not explicitly replayed. |
| 3 | Lazy-load images | **Verified in a browser fixture.** A 40-product shelf rendered 2 eager and 38 lazy images; only 2 requested in the initial view. |
| 4 | WebP photos | **Partial.** Web admin PNG/JPEG conversion and an Android WebP-preferred path with bounded PNG fallback have tests. Verify native codec on a phone; existing photos were not converted or uploaded. |
| 5 | API pagination | **Partial.** Bounded admin, customer, rider and now merchant order pages. Merchant paging integration passed; other large collections were not universally converted. |
| 6 | N+1 queries | **Partial.** Merchant order enrichment now uses at most four DB calls for a non-empty page rather than one plus three per order. Customer/rider/catalog paths already batch related records. No claim for every route. |
| 7 | Brotli | **Verified on public sample.** Four sites and both health routes returned Brotli for requests advertising support. Not a measurement of every response type. |
| 8 | Skeleton loaders | **Verified in a browser fixture.** Loading skeleton appeared with a delayed catalog; separate UI checks cover placeholder reservation. |
| 9 | Optimistic UI | **Verified for catalog quantities.** Immediate preview, rapid actions and rejection rollback tested. Payable totals, checkout and orders are not optimistic. |
| 10 | Layout shifts | **Partial.** Product image and skeleton geometry reserved. Company hero geometry fixed; Chromium measured CLS 0 with the SVG delayed 600 ms at 360, 390, 768 and 1440 pixels; still measure Shop and native Android on real devices. |
| 11 | Responsive layouts | **Partial.** Chromium verified no horizontal overflow on the company page at 360, 390, 768 and 1440 pixels; storefront breakpoints reviewed. Rider/Merchant and physical Android layouts not visually verified across viewport sizes. |
| 12 | Empty states | **Verified for search in a browser fixture.** Empty results and a simulated 503 produced distinct messages and a retry action. Signed-in empty orders remain untested in a browser. |
| 13 | Page transitions | **Verified in part.** Chromium measured the reduced-motion duration on the Shop page. No exhaustive navigation or native transition audit. |
| 14 | Argon2id passwords | **Partial.** Argon2id writes are opt-in after all origins can read both Argon2id and legacy scrypt. The compatibility default leaves existing credentials untouched. See the rollout guide. |
| 15 | API keys on server | **Reviewed.** Provider secrets stay server-side. Public Maps browser key is intentional; API/domain restrictions still need account-side verification. |
| 16 | RBAC | **Partial.** Scoped admin permissions and filtered dashboard are implemented alongside legacy full admin access. Candidate checks use synthetic roles; no real staff assignment or native UI capability audit. |
| 17 | SQL injection prevention | **Reviewed.** User inputs in reviewed paths use bound Drizzle predicates; catalog wildcards are escaped. No production attack tests. |
| 18 | Rate limiting | **Verified in CI.** Concurrent sandbox login/OTP limits share Postgres. Repeat on actual replicas before scaling. |
| 19 | Secure cookies | **Verified in CI.** Browser session tests exercise HttpOnly, SameSite=Strict, bearer isolation and forwarded IP handling; Android uses SecureStore. |
| 20 | Horizontal scaling | **Verified in sandbox.** Two real HTTP API processes used one disposable database. Production origins, replica capacity and DB connection budget remain unverified. |
| 21 | Job queue | **Verified in sandbox.** PostgreSQL queue with an opt-in expired-session pruning worker. Tests cover concurrent claims, deduplication, retry, stale leases and dead jobs. No scheduler, migration or workers activated in production. |
| 22 | Stateless servers | **Verified for tested flows.** Authentication and checkout crossed two API processes without sticky sessions. No blanket claim for every workflow. |
| 23 | Load balancing | **Verified in scope.** Live gateway health responds and mocked origins cover distribution/failover. Active Deplexo backend list is still not independently confirmed. |
| 24 | Circuit breakers | **Partial.** Existing gateway breaker and optional Redis breaker passed isolated tests; not all providers are wrapped. |
| 25 | Idempotency keys | **Verified in sandbox.** Lost committed response on replica A then replay on B returned the same receipt. One order, one receipt, one notification, and 409 on changed payload. Web/mobile retry rollout remains off. |
| 26 | Automated backups | **Verified manual cycle.** Encrypted [Drive upload](https://github.com/smdgamekingindo-TN/OMINO/actions/runs/51796033828) and [isolated restore](https://github.com/smdgamekingindo-TN/OMINO/actions/runs/51796600174) succeeded. The first scheduled three-day cycle is not yet due. Product image files aren't part of the database archive. |
| 27 | Structured logging | **Verified in CI.** Request completion logs and correlation are checked without raw request input; live health responses include request IDs. |
| 28 | OpenTelemetry | **Partial.** Optional bounded OTLP HTTP server spans passed collector-mock tests with safe attributes. No production export or distributed traces enabled. |
| 29 | API timeouts | **Partial.** Drive, Gmail, gateway, Redis and Razorpay status-read deadlines covered; no blanket cutoff for already-committed writes. |
| 30 | Integration tests | **Verified suites.** Disposable PostgreSQL CI, scoped fixtures and restored company regressions. A real device and live end-to-end cash-on-delivery run are separate. |
| 31 | Automated rollback | **Partial.** Tested policy and guard using a mock/staging adapter. No provider rollback adapter or live mutation was enabled. |
| 32 | p95 monitoring | **Partial.** Tested synthetic probe and opt-in hourly workflow. No automatic monitoring configured and no live user-traffic p95 claim. |

## Review before any deployment

1. Check the combined CI jobs on this review branch. Keep the current production ref and checkout clients unchanged until explicitly approved.
2. Confirm the Deplexo origin list and test loss/retry through the approved rollout environment. Do one synthetic cash-on-delivery order through merchant acceptance and rider delivery.
3. Verify a real Admin product photo saves to Drive and renders in a guest shop view. Verify the scheduled backup when due.
4. Check Expo access and original APK signing keys. Seed Android version codes above published build 3 and install a private preview over build 3 without uninstalling. No release until that succeeds.
5. Select and explicitly configure only the optional Redis, OTLP, worker and monitoring features you want. No paid infrastructure is required for the sandbox tests.
