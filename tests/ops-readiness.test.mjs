import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { evaluateProbe, monitorOnce, parseProbeOrigin } from "../scripts/probe-api-latency.mjs";
import { rollbackDecision, rehearseRollback } from "../scripts/release-rollback-plan.mjs";

test("performs only the intended anonymous GET requests against a local HTTP app", async t => {
  const visits = [];
  const server = createServer((req, res) => {
    visits.push([req.method, req.url, req.headers.authorization, req.headers.cookie]);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(req.url === "/health" ? { ok: true } : { pincode: "000000", serviceable: false }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const result = await monitorOnce({ url: "http://127.0.0.1:" + server.address().port, allowLoopback: true, maxP95: 10000, timeoutMs: 10000 });
  assert.equal(result.ok, true);
  assert.equal(result.warmup.outcome, "ok");
  assert.equal(visits.length, 41);
  assert.deepEqual([...new Set(visits.map(v => v[1]))], ["/health", "/serviceability?pincode=000000"]);
  assert.ok(visits.every(([verb, , authorization, cookie]) => verb === "GET" && !authorization && !cookie));
  assert.ok(result.routes.every(r => r.samples === 20 && r.successes === 20 && r.p95Ms >= 0));
});

test("p95 is nearest rank, requires enough samples and does not hide failures", async () => {
  const inputs = Array.from({ length: 20 }, (_, i) => ({ outcome: "ok", ms: i + 1 }));
  const limits = { maxP95: 20, minSuccess: 19, maxErrorRate: 0.05 };
  assert.equal(evaluateProbe(inputs, limits).p95Ms, 19);
  assert.equal(evaluateProbe(inputs, { ...limits, maxP95: 18 }).ok, false);
  const failures = [...inputs.slice(0, 18), { outcome: "timeout", ms: 99 }, { outcome: "http_5xx", ms: 10 }];
  assert.equal(evaluateProbe(failures, limits).ok, false);
  assert.deepEqual(evaluateProbe(failures, limits).failureKinds, { timeout: 1, http_5xx: 1 });
  assert.throws(() => parseProbeOrigin("http://127.0.0.1"), /HTTPS/);
  assert.throws(() => parseProbeOrigin("https://user:secret@example.test/"), /HTTPS/);
  assert.throws(() => parseProbeOrigin("https://example.test/cart"), /HTTPS/);
  await assert.rejects(monitorOnce({ url:"https://example.test", sampleCount: 10 }), /limits/);

  let calls = 0;
  const degraded = await monitorOnce({
    url:"https://example.test",
    fetchImpl: async url => {
      calls++;
      assert.match(url, /^https:\/\/example.test\/(health|serviceability\?pincode=000000)$/);
      if (url.endsWith("/health")) return Response.json({ ok: true });
      return new Response("PRIVATE error text", { status: 503 });
    },
  });
  assert.equal(calls, 41);
  assert.equal(degraded.ok, false);
  assert.equal(degraded.routes[1].failures, 20);
  assert.equal(degraded.routes[1].p95Ms, null);
  assert.doesNotMatch(JSON.stringify(degraded), /PRIVATE/);
});

const now = 2_000_000;
const current = { id: "candidate", commit: "a".repeat(40) };
const previous = { id: "previous", commit: "b".repeat(40), knownGood: true };
const fixture = () => ({
  environment: "mock", currentId: current.id, currentCommit: current.commit, previous,
  schemaBackwardCompatible: true, rollbackInProgress: false,
  windows: [
    { deploymentId: current.id, startMs: now - 180000, endMs: now - 120000, signal: "elevated_5xx", samples: 20, errors5xx: 4 },
    { deploymentId: current.id, startMs: now - 120000, endMs: now - 60000, signal: "elevated_5xx", samples: 20, errors5xx: 3 },
  ],
});
test("rollback gate holds production, incompatible migrations, insufficient or stale evidence", () => {
  assert.equal(rollbackDecision(fixture(), now).to, previous.id);
  for (const overrides of [
    { environment: "production" }, { schemaBackwardCompatible: false },
    { previous: { ...previous, knownGood: false } }, { rollbackInProgress: true },
    { windows: fixture().windows.slice(0, 1) },
    { windows: fixture().windows.map(w => ({ ...w, samples: 4 })) },
    { windows: fixture().windows.map(w => ({ ...w, errors5xx: 1 })) },
    { windows: fixture().windows.map(w => ({ ...w, signal: "p95_high" })) },
    { windows: fixture().windows.map(w => ({ ...w, startMs: w.startMs - 6000000, endMs: w.endMs - 6000000 })) },
    { windows: fixture().windows.map(w => ({ ...w, deploymentId: "different" })) },
    { windows: fixture().windows.map(w => ({ ...w, startMs: w.startMs - 1000 })) },
  ]) assert.equal(rollbackDecision({ ...fixture(), ...overrides }, now).action, "hold");
});

test("rollback rehearsal uses compare-and-swap, verifies fallback and never rolls back a newer deploy", async () => {
  let active = current;
  let changes = 0;
  const adapter = {
    environment: "mock",
    readCurrent: async () => active,
    rollbackIfCurrent: async ({ expected, prior, idempotencyKey }) => {
      assert.equal(idempotencyKey, "omino-rollback-candidate-previous");
      if (active.id !== expected.id || active.commit !== expected.commit) return false;
      active = prior; changes++;
      return true;
    },
    verify: async prior => prior.id === previous.id && prior.commit === previous.commit && prior.id === active.id,
  };
  assert.equal((await rehearseRollback(fixture(), adapter, now)).action, "rolled_back_and_verified");
  assert.equal((await rehearseRollback(fixture(), adapter, now)).reason, "active_release_changed");
  assert.equal(changes, 1);
  active = current;
  assert.equal((await rehearseRollback(fixture(), { ...adapter, verify: async () => false }, now)).action, "rollback_requested_unverified");
  active = current;
  assert.equal((await rehearseRollback(fixture(), { ...adapter, environment: "production" }, now)).reason, "adapter_environment_mismatch");
});
