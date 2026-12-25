import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { createMiddleware } from "hono/factory";

const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const routePattern = /^\/(?:[A-Za-z0-9_:-]+(?:\/[A-Za-z0-9_:-]+)*)?$/;

export const httpObservability = createMiddleware(async (c, next) => {
  const requestId = randomUUID();
  const started = performance.now();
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
    method,
    route,
    status: c.res.status,
    durationMs: Math.round(performance.now() - started),
  }));
});
