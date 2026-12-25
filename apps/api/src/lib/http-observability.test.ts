import assert from "node:assert/strict";
import { test } from "node:test";
import { Hono } from "hono";
import { httpObservability } from "./http-observability";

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
