# API observability and rollback rehearsal

Nothing in this runbook enables telemetry, probes a live service, or performs a production rollback by default.

## #28: OpenTelemetry HTTP traces

The API can export sampled HTTP server spans in [OTLP/HTTP JSON](https://opentelemetry.io/docs/specs/otlp/) without a paid vendor or an extra API dependency. In a development/staging API process set all of the following:

```sh
export OMINO_OTLP_ENABLED=true
export OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://127.0.0.1:4318/v1/traces
export OMINO_OTLP_SAMPLE_RATIO=1
pnpm --filter @omino/api dev
```

Use any local OpenTelemetry Collector with its OTLP HTTP receiver enabled, e.g. the official Collector running with a local debug exporter. A non-loopback collector requires HTTPS; the URL must not carry credentials. Set the ratio to `0.05` for lower volume. Missing or malformed configuration is rejected only when opt-in is enabled.

This intentionally exports only the HTTP method, registered route template, response code, timing, and generated trace/span IDs. There are no raw paths, request/response bodies, request headers, query strings, identities, or exception messages. Incoming trace headers are not adopted, and there is no automatic child-span instrumentation. On a sampled request, match `trace_id` and `span_id` in the existing API log. Extension points do not yet include database spans or cross-service propagation.

Batches leave the request path; there is one in-flight exporter, at most 256 pending spans (plus one batch of up to 64), and a two-second export deadline. On collector error the attempted batch is dropped, rather than retried or allowed to affect a response. Shut off by removing `OMINO_OTLP_ENABLED`. A real collector must be verified before claiming production telemetry is active.

## #32: Synthetic p95 watch

Run manually on an authorized stage or set GitHub Actions repository variables `OMINO_P95_API_ORIGIN` (an HTTPS origin, no path), `OMINO_P95_MAX_MS` (optional, default 1500), and `OMINO_P95_MONITOR_ENABLED=true` after approval. The workflow is inactive without that last value; on main it runs hourly and may be dispatched manually. It fails a run for a bad window and records an aggregate job summary without URLs or response content. To receive GitHub failure alerts, verify the account's Actions notification preferences. No paid collector or alerting service is used.

```sh
OMINO_P95_API_ORIGIN=https://YOUR-AUTHORIZED-STAGING-API node scripts/probe-api-latency.mjs
```

Each scheduled run uses 41 serial, anonymous, read-only GETs: one cold-start warmup, then 20 samples each for health and serviceability. Warmup timing is reported separately. Only successful samples feed the nearest-rank p95 (at least 19 required); failures also have their own threshold, so fast errors do not silently improve the reported p95. A scheduled run measures synthetic reachability and latency, not every production request or order route. Estimate the traffic and potential free-tier wake-ups before enabling. For per-route real traffic, the existing `scripts/http-latency.mjs` can summarize trusted API completion logs independently of the synthetic probe.

## #31: Guarded rollback rehearsal

`scripts/release-rollback-plan.mjs` reads an evidence document from standard input and prints a decision. It has **no live provider adapter or write permissions**. Run the test below for an end-to-end mock cutover. Never supply an unverified “previous known good” deployment or treat a p95 spike as a rollback signal.

For a rollout rehearsal, identify the candidate and previous immutable commit and deploy IDs. Require a known-good previous deploy and explicit evidence the current schema remains backward compatible. Require two consecutive non-overlapping, recent windows tied to the exact candidate: each at least 20 observations, consistent readiness failure or at least 10% 5xx. The rehearsal operation rechecks the active deploy, calls a staging adapter only with compare-and-swap semantics and an idempotency key, then verifies the previous release actually became healthy. If verification fails, notify a human rather than attempting an automatic cascade.

Do not connect a production provider action until you have a real isolated staging drill, explicit authorization, audited provider identity/permissions, a tested release-identity-aware health probe, and a revalidated rollback-compatible migration. This is a rollback decision and staging contract, not an enabled auto-rollback.

```sh
node --test tests/http-latency.test.mjs tests/ops-readiness.test.mjs
pnpm --filter @omino/api exec node --import tsx --test src/lib/http-observability.test.ts
```
