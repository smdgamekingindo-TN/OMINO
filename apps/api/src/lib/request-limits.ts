import { isIP } from "node:net";
import { createHmac, timingSafeEqual } from "node:crypto";
import { checkRateLimit } from "./auth-limit";

type Incoming = {
  method: string;
  path: string;
  header: (key: string) => string | undefined;
};

export function requestSource(
  req: Incoming,
  key = process.env.OMINO_WEB_PROXY_KEY,
) {
  const ip = req.header("x-omino-ip") ?? "";
  const time = req.header("x-omino-time") ?? "";
  const proof = req.header("x-omino-proof") ?? "";
  if (
    key &&
    isIP(ip) &&
    /^[0-9a-f]{64}$/.test(proof) &&
    Math.abs(Date.now() - Number(time)) <= 60000
  ) {
    const expected = createHmac("sha256", key)
      .update([time, ip, req.method, req.path].join("|"))
      .digest();
    if (timingSafeEqual(expected, Buffer.from(proof, "hex")))
      return "web:" + ip;
  }
  // Never use the caller-controlled leftmost entry. The outer gateway may
  // share one egress IP across native users. Keep a separate aggregate cap.
  const peer =
    process.env.RENDER === "true"
      ? req.header("x-forwarded-for")?.split(",").at(-1)?.trim()
      : undefined;
  return "edge:" + (peer && isIP(peer) ? peer : "shared");
}

function mailRoute(path: string) {
  if (path.endsWith("/login")) return "login";
  if (/\/(request|forgot|register)$/.test(path)) return "send";
  return "verify";
}

export async function enforceLimits(req: Incoming) {
  if (req.method === "OPTIONS" || req.method === "HEAD") return;
  const path = req.path;
  const auth = req.method === "POST" && !/\/logout(?:-all)?$/.test(path) && (
    /^\/(?:admin\/|merchant\/|rider\/)?auth\//.test(path) ||
    path === "/partner-applications");
  const admin = path.startsWith("/admin/");
  const order = path === "/orders" || /^\/orders\/[^/]+\/claim$/.test(path);
  if (!auth && !admin && !order && path !== "/cart/quote") return;
  if (req.method === "GET" && !admin) return;
  const source = requestSource(req);
  const web = source.startsWith("web:");
  const bucket = auth
    ? admin
      ? "admin-auth"
      : mailRoute(path)
    : admin
      ? req.method === "GET"
        ? "admin-read"
        : "admin-write"
      : order
        ? "checkout"
        : "quote";
  const minute = 60000;
  const mail = bucket === "send";
  const limit = auth
    ? mail
      ? 5
      : admin
        ? 8
        : 12
    : admin
      ? req.method === "GET"
        ? 240
        : 90
      : order
        ? 12
        : 90;
  const window = mail ? 5 * minute : minute;
  await checkRateLimit(
    "source:" + source + ":" + bucket,
    web || (auth && admin) ? limit : limit * 4,
    window,
  );
  if (auth) await checkRateLimit("auth-total:" + bucket, limit * 15, window);
}
