import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeLatency } from "../scripts/http-latency.mjs";

const line = (overrides = {}) => JSON.stringify({
  event: "http.request.completed", method: "GET", route: "/orders/:id",
  status: 200, durationMs: 0, ...overrides,
});

test("groups trusted completion events and reports nearest-rank p95 with enough samples", async () => {
  const input = Array.from({ length: 20 }, (_, i) => line({
    durationMs: i + 1,
    status: i === 19 ? 503 : 200,
  }));
  input.push(JSON.stringify({ message: line({ route: "/cart", durationMs: 10 }) }));
  input.push(line({ route: "/health" }), line({ route: "unmatched" }), line({ route: "/cart?secret=secret" }));
  input.push("normal log", line({ method: "OPTIONS" }), line({ durationMs: -1 }));
  assert.deepEqual(await summarizeLatency(input), [
    { method: "GET", route: "/cart", samples: 1, errors5xx: 0, p95Ms: null },
    { method: "GET", route: "/orders/:id", samples: 20, errors5xx: 1, p95Ms: 19 },
  ]);
  await assert.rejects(summarizeLatency([], 0), /positive integer/);
});
