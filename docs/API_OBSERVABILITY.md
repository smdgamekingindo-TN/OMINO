# API request logs and latency

HTTP completion emits one JSON record per response, with a generated request ID
also returned in `X-Request-Id`. Logs use the registered route (e.g.
`/orders/:id`), a bounded method, response status and elapsed time until response
headers are ready. The ID is not copied from incoming headers. Raw paths, query
strings, auth headers, bodies and exception messages do not enter these records.
The duration does not measure an entire streamed response or client-perceived
network latency.

For a time window, feed exported application logs as NDJSON to:

```sh
node scripts/http-latency.mjs --min-samples=20 < api.ndjson
```

The input accepts bare completion records or log records whose JSON `message`
field contains a completion record. Report by method and route; health probes,
unknown routes and CORS preflights are excluded. A null p95 means fewer than the
minimum sample count. Use the full time window rather than the most recent
truncated page of logs. Compare counts, p95 and 5xx together, and review
checkout and login separately from lightweight endpoints.

This is a baseline reporting tool, not an alert or OpenTelemetry exporter.
