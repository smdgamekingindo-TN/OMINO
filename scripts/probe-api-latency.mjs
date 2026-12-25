import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

const endpoints = [
  { name: "health", path: "/health", valid: (body) => body?.ok === true },
  { name: "serviceability", path: "/serviceability?pincode=000000",
    valid: (body) => typeof body?.serviceable === "boolean" && body?.pincode === "000000" },
];

export function parseProbeOrigin(value, allowLoopback = false) {
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(allowLoopback && loopback && url.protocol === "http:")) ||
      url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("Set an HTTPS OMINO API origin without credentials, path, or query");
  }
  return url.origin;
}

async function smallJson(response) {
  if (!response.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
    await response.body?.cancel();
    throw new Error("unexpected type");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("empty response");
  const chunks = [];
  let bytes = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > 8192) throw new Error("response too large");
      chunks.push(next.value);
    }
    return JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
  } catch (err) {
    void reader.cancel().catch(() => undefined);
    throw err;
  } finally {
    reader.releaseLock();
  }
}

async function sample(origin, entry, timeoutMs, fetchImpl, clock) {
  const start = clock();
  let outcome = "network_error";
  try {
    const response = await fetchImpl(origin + entry.path, {
      method: "GET", cache: "no-store", redirect: "error",
      headers: { Accept: "application/json", "Cache-Control": "no-cache" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status !== 200) {
      outcome = response.status >= 500 ? "http_5xx" : "unexpected_http";
      void response.body?.cancel().catch(() => undefined);
    } else {
      outcome = entry.valid(await smallJson(response).catch(() => null)) ? "ok" : "invalid_response";
    }
  } catch (err) {
    if (err?.name === "TimeoutError" || err?.name === "AbortError") outcome = "timeout";
  }
  return { outcome, ms: Math.max(0, Math.ceil(clock() - start)) };
}

export function evaluateProbe(samples, { maxP95, minSuccess, maxErrorRate }) {
  const good = samples.filter((s) => s.outcome === "ok").map((s) => s.ms).sort((a, b) => a - b);
  const failures = samples.length - good.length;
  const p95Ms = good.length < minSuccess ? null : good[Math.ceil(good.length * 0.95) - 1];
  const failureKinds = {};
  for (const { outcome } of samples) if (outcome !== "ok") failureKinds[outcome] = (failureKinds[outcome] ?? 0) + 1;
  return {
    samples: samples.length, successes: good.length, failures, failureKinds, p95Ms,
    ok: p95Ms !== null && p95Ms <= maxP95 && failures / samples.length <= maxErrorRate,
  };
}

export async function monitorOnce({
  url,
  sampleCount = 20,
  maxP95 = 1500,
  maxErrorRate = 0.05,
  timeoutMs = 3000,
  warmupTimeoutMs = 60000,
  allowLoopback = false,
  fetchImpl = fetch,
  clock = () => performance.now(),
}) {
  const origin = parseProbeOrigin(url, allowLoopback);
  if (!Number.isInteger(sampleCount) || sampleCount < 20 || sampleCount > 30 ||
      !Number.isInteger(maxP95) || maxP95 < 1 || maxP95 > 10000 ||
      !Number.isFinite(maxErrorRate) || maxErrorRate < 0 || maxErrorRate > 0.2 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000 ||
      !Number.isInteger(warmupTimeoutMs) || warmupTimeoutMs < 1 || warmupTimeoutMs > 90000) {
    throw new Error("Invalid p95 probe limits");
  }

  const warmup = await sample(origin, endpoints[0], warmupTimeoutMs, fetchImpl, clock);
  const rows = [];
  for (const endpoint of endpoints) {
    // Bound run time and measurements if an upstream stays unavailable.
    const measurements = [];
    for (let i = 0; i < sampleCount; i++) {
      measurements.push(await sample(origin, endpoint, timeoutMs, fetchImpl, clock));
    }
    rows.push({
      route: endpoint.name,
      ...evaluateProbe(measurements, { maxP95, minSuccess: 19, maxErrorRate }),
    });
  }
  return { warmup, maxP95Ms: maxP95, maxErrorRate, ok: warmup.outcome === "ok" && rows.every((r) => r.ok), routes: rows };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 2) throw new Error("Usage: OMINO_P95_API_ORIGIN=https://... node scripts/probe-api-latency.mjs");
    const result = await monitorOnce({
      url: process.env.OMINO_P95_API_ORIGIN,
      maxP95: Number(process.env.OMINO_P95_MAX_MS ?? "1500"),
    });
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 2;
  } catch {
    console.error("OMINO p95 probe could not start. Check OMINO_P95_API_ORIGIN and OMINO_P95_MAX_MS.");
    process.exitCode = 1;
  }
}
