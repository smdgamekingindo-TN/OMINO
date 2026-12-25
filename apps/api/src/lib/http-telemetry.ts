import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";

const budget = 256;
const batchSize = 64;
const stringAttr = (key: string, stringValue: string) => ({ key, value: { stringValue } });

type Span = {
  traceId: string; spanId: string; name: string; kind: number;
  startTimeUnixNano: string; endTimeUnixNano: string;
  attributes: Array<{ key: string; value: { stringValue: string } | { intValue: string } }>;
  status?: { code: number };
};
type Trace = { traceId: string; spanId: string; start: bigint; started: number };
type Options = { endpoint: string; sampleRatio: number; timeoutMs?: number; fetchImpl?: typeof fetch };

export function createOtlpHttpTracer({
  endpoint, sampleRatio, timeoutMs = 2000, fetchImpl = fetch,
}: Options) {
  const url = new URL(endpoint);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
      !["https:", ...(loopback ? ["http:"] : [])].includes(url.protocol)) {
    throw new Error("Invalid OTLP trace endpoint");
  }
  if (!Number.isFinite(sampleRatio) || sampleRatio < 0 || sampleRatio > 1 ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000) {
    throw new Error("Invalid OTLP options");
  }

  const queue: Span[] = [];
  let inflight: Promise<void> | undefined;
  let dropped = 0;
  let sent = 0;
  let failed = 0;

  function flush(): Promise<void> {
    if (inflight) return inflight;
    if (!queue.length) return Promise.resolve();
    const spans = queue.splice(0, batchSize);
    inflight = (async () => {
      try {
        const response = await fetchImpl(url.href, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resourceSpans: [{
              resource: { attributes: [stringAttr("service.name", "omino-api")] },
              scopeSpans: [{ scope: { name: "omino.http" }, spans }],
            }],
          }),
          signal: AbortSignal.timeout(timeoutMs),
          redirect: "error",
        });
        // Do not log or buffer arbitrary collector responses.
        void response.body?.cancel().catch(() => undefined);
        if (response.ok) sent += spans.length;
        else failed += spans.length;
      } catch {
        failed += spans.length;
      }
    })().finally(() => { inflight = undefined; });
    return inflight;
  }

  const timer = setInterval(() => {
    void flush();
  }, 1000);
  timer.unref();

  return {
    start(): Trace | undefined {
      if (sampleRatio === 0 || (sampleRatio < 1 && Math.random() >= sampleRatio)) return;
      const started = performance.now();
      const start = BigInt(Date.now()) * 1000000n;
      return { traceId: randomBytes(16).toString("hex"), spanId: randomBytes(8).toString("hex"), start, started };
    },
    finish(trace: Trace, method: string, route: string, status: number) {
      if (queue.length >= budget) { dropped++; return; }
      const end = trace.start + BigInt(Math.max(0, Math.round((performance.now() - trace.started) * 1000000)));
      const span: Span = {
        traceId: trace.traceId,
        spanId: trace.spanId,
        name: route === "unmatched" ? method : method + " " + route,
        kind: 2,
        startTimeUnixNano: String(trace.start),
        endTimeUnixNano: String(end),
        attributes: [
          stringAttr("http.request.method", method === "OTHER" ? "_OTHER" : method),
          { key: "http.response.status_code", value: { intValue: String(status) } },
        ],
      };
      if (route !== "unmatched") span.attributes.push(stringAttr("http.route", route));
      if (status >= 500) {
        span.status = { code: 2 };
        span.attributes.push(stringAttr("error.type", String(status)));
      }
      queue.push(span);
    },
    flush,
    stop() { clearInterval(timer); },
    stats() { return { pending: queue.length, dropped, sent, failed }; },
  };
}

export function otlpFromEnv(env: NodeJS.ProcessEnv = process.env) {
  if (env.OMINO_OTLP_ENABLED !== "true") return undefined;
  if (!env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) throw new Error("Set OTEL_EXPORTER_OTLP_TRACES_ENDPOINT");
  return createOtlpHttpTracer({
    endpoint: env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
    sampleRatio: Number(env.OMINO_OTLP_SAMPLE_RATIO ?? "0.05"),
  });
}
