import assert from "node:assert/strict";
import { test } from "node:test";
import { Hono } from "hono";
import { createOtlpHttpTracer, otlpFromEnv } from "./http-telemetry";
import { createHttpObservability, httpObservability } from "./http-observability";

test("correlates request logs without recording request inputs", async (t) => {
  const info = t.mock.method(console, "info", () => {});
  const error = t.mock.method(console, "error", () => {});
  const app = new Hono();
  app.use("*", httpObservability);
  app.post("/orders/:id", async (c) => {
    await c.req.text();
    return c.json({ ok: true });
  });
  app.get("/fails", () => { throw new Error("private-error-message"); });
  app.onError((_error, c) => c.json({ error: "Internal server error" }, 500));

  const response = await app.request("/orders/private-id?token=private-query", {
    method: "POST",
    headers: { Authorization: "Bearer private-secret", "X-Request-Id": "private-fake-id" },
    body: "private-body",
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("X-Request-Id") ?? "", /^[a-f0-9-]{36}$/);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const line = String(info.mock.calls[0].arguments[0]);
  assert.doesNotMatch(line, /private-(?:id|query|secret|fake-id|body)/);
  const result = JSON.parse(line);
  assert.equal(result.requestId, response.headers.get("X-Request-Id"));
  assert.equal(result.route, "/orders/:id");
  assert.equal(result.status, 200);
  assert.ok(result.durationMs >= 0);

  await app.request("/private-invalid");
  const missing = JSON.parse(String(info.mock.calls[1].arguments[0]));
  assert.equal(missing.route, "unmatched");
  assert.equal(missing.status, 404);

  await app.request("/fails");
  const failed = String(error.mock.calls[0].arguments[0]);
  assert.doesNotMatch(failed, /private-error-message/);
  assert.equal(JSON.parse(failed).status, 500);
  assert.equal(JSON.parse(failed).route, "/fails");
});

test("sends correlated, low-cardinality OTLP server spans without request data", async (t) => {
  const info = t.mock.method(console, "info", () => {});
  t.mock.method(console, "error", () => {});
  const captured: Array<{ url: string; init?: RequestInit }> = [];
  const tracer = createOtlpHttpTracer({
    endpoint: "http://127.0.0.1:4318/v1/traces",
    sampleRatio: 1,
    fetchImpl: async (input, init) => {
      captured.push({ url: String(input), init });
      return Response.json({});
    },
  });
  t.after(() => tracer.stop());
  const app = new Hono();
  app.use("*", createHttpObservability(tracer));
  app.get("/orders/:id", (c) => c.json({ ok: true }));
  app.post("/fails", (c) => c.text("private-result", 503));
  const response = await app.request("/orders/private-id?token=private-query", {
    headers: { Authorization: "Bearer private-secret", baggage: "email=private-email" },
  });
  assert.equal(response.status, 200);
  assert.equal(captured.length, 0, "requests do not wait for trace export");
  await app.request("/fails", { method: "POST", body: "private-body" });
  await app.request("/private-missing");
  await tracer.flush();
  assert.equal(captured.length, 1);
  assert.equal(captured[0].url, "http://127.0.0.1:4318/v1/traces");
  assert.equal(captured[0].init?.redirect, "error");
  const wire = String(captured[0].init?.body);
  assert.doesNotMatch(wire, /private-(?:id|query|secret|email|body|result|missing)/);
  const group = JSON.parse(wire).resourceSpans[0];
  assert.equal(group.resource.attributes[0].value.stringValue, "omino-api");
  const [span, failed, unmatched] = group.scopeSpans[0].spans;
  assert.equal(span.name, "GET /orders/:id");
  assert.equal(span.kind, 2);
  assert.match(span.traceId, /^[0-9a-f]{32}$/);
  assert.match(span.spanId, /^[0-9a-f]{16}$/);
  assert.ok(BigInt(span.endTimeUnixNano) >= BigInt(span.startTimeUnixNano));
  assert.equal(span.status, undefined);
  assert.equal(failed.status.code, 2);
  assert.equal(unmatched.attributes.some((a: { key: string }) => a.key === "http.route"), false);
  const log = JSON.parse(String(info.mock.calls[0].arguments[0]));
  assert.equal(log.trace_id, span.traceId);
  assert.equal(log.span_id, span.spanId);
});

test("opt-in tracing bounds failed export queues and rejects unsafe endpoints", async (t) => {
  assert.equal(otlpFromEnv({}), undefined);
  assert.throws(() => otlpFromEnv({ OMINO_OTLP_ENABLED: "true" }), /OTEL_EXPORTER/);
  assert.throws(() => createOtlpHttpTracer({ endpoint: "http://collector.private/v1/traces", sampleRatio: 1 }), /Invalid/);
  assert.throws(() => createOtlpHttpTracer({ endpoint: "https://user:secret@example.test/v1/traces", sampleRatio: 1 }), /Invalid/);
  const tracer = createOtlpHttpTracer({
    endpoint: "https://collector.example.test/v1/traces",
    sampleRatio: 1,
    fetchImpl: async () => { throw new Error("private-provider-response"); },
  });
  t.after(() => tracer.stop());
  for (let i = 0; i < 300; i++) tracer.finish(tracer.start()!, "GET", "/products", 200);
  assert.deepEqual(tracer.stats(), { pending: 256, dropped: 44, sent: 0, failed: 0 });
  await tracer.flush();
  assert.deepEqual(tracer.stats(), { pending: 192, dropped: 44, sent: 0, failed: 64 });
});
