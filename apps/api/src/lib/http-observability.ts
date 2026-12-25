import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { createMiddleware } from "hono/factory";
import { otlpFromEnv } from "./http-telemetry";

const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const routePattern = /^\/(?:[A-Za-z0-9_:-]+(?:\/[A-Za-z0-9_:-]+)*)?$/;

export function createHttpObservability(tracer?: ReturnType<typeof otlpFromEnv>) {
  return createMiddleware(async (c, next) => {
    const requestId = randomUUID();
    const started = performance.now();
    const trace = tracer?.start();
    await next();

    if (!c.res.headers.has("Cache-Control") || c.res.headers.has("X-Cart-Id")) {
      c.header("Cache-Control", "private, no-store");
    }
    c.header("X-Request-Id", requestId);

    const method = methods.has(c.req.method) ? c.req.method : "OTHER";
    // Use the router's registered template, never the request path or query.
    const matches = c.req.matchedRoutes;
    let path: string | undefined;
    for (let i = matches.length - 1; i >= 0; i--) {
      if (matches[i].method === method) {
        path = matches[i].path;
        break;
      }
    }
    const route = path && path.length <= 160 && routePattern.test(path) ? path : "unmatched";
    const log = c.res.status >= 500 ? console.error : console.info;
    log(JSON.stringify({
      event: "http.request.completed",
      requestId,
      ...(trace ? { trace_id: trace.traceId, span_id: trace.spanId } : {}),
      method,
      route,
      status: c.res.status,
      durationMs: Math.round(performance.now() - started),
    }));
    if (tracer && trace) tracer.finish(trace, method, route, c.res.status);
  });
}

export const httpObservability = createHttpObservability(otlpFromEnv());
