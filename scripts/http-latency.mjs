// Pipe newline-delimited application logs into this script. Render-exported
// lines can be JSON objects containing the application log in "message".
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
const routePattern = /^\/(?:[A-Za-z0-9_:-]+(?:\/[A-Za-z0-9_:-]+)*)?$/;

export async function summarizeLatency(lines, minSamples = 20) {
  if (!Number.isSafeInteger(minSamples) || minSamples < 1) {
    throw new Error("Minimum sample count must be a positive integer");
  }
  const groups = new Map();
  for await (const line of lines) {
    let event;
    try {
      event = JSON.parse(line);
      if (typeof event?.message === "string") event = JSON.parse(event.message);
    } catch {
      continue;
    }

    const { method, route, status, durationMs } = event ?? {};
    if (
      event?.event !== "http.request.completed" || !methods.has(method) ||
      typeof route !== "string" || route.length > 160 ||
      !routePattern.test(route) || route === "/health" ||
      !Number.isInteger(status) || status < 100 || status > 599 ||
      !Number.isFinite(durationMs) || durationMs < 0
    ) continue;

    const key = `${method} ${route}`;
    const group = groups.get(key) ?? { method, route, errors5xx: 0, timings: [] };
    group.timings.push(durationMs);
    if (status >= 500) group.errors5xx++;
    groups.set(key, group);
  }

  return [...groups.values()].map(({ method, route, errors5xx, timings }) => {
    timings.sort((a, b) => a - b);
    const samples = timings.length;
    return {
      method, route, samples, errors5xx,
      p95Ms: samples < minSamples ? null : timings[Math.ceil(samples * 0.95) - 1],
    };
  }).sort((a, b) => a.route.localeCompare(b.route) || a.method.localeCompare(b.method));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const arg = process.argv[2];
    if (process.argv.length > 3 || (arg && !/^--min-samples=\d+$/.test(arg))) {
      throw new Error("Usage: node scripts/http-latency.mjs [--min-samples=N] < api.ndjson");
    }
    const minSamples = arg ? Number(arg.split("=")[1]) : 20;
    const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
    console.log(JSON.stringify(await summarizeLatency(lines, minSamples), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Failed to summarize logs");
    process.exitCode = 1;
  }
}
