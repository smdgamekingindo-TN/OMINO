// Server entry only. The browser sees a random session label, never the API bearer.
type Role = "customer" | "merchant" | "rider" | "admin";
type Options = {
  role: Role;
  backend: string;
  proxyKey?: string;
  production: boolean;
};
const ages = { customer: 604800, merchant: 86400, rider: 86400, admin: 28800 };
const bytes = new TextEncoder();

export async function browserProxy(
  req: Request,
  path: string[],
  config: Options,
) {
  const fail = (status: number, error: string) =>
    Response.json(
      { error },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  const { role, production } = config;
  const source = new URL(req.url);
  const origin = req.headers.get("origin");
  const host = req.headers.get("host") || source.host;
  const write = !["GET", "HEAD"].includes(req.method);
  if (
    (write || origin) &&
    origin !== (production ? "https:" : source.protocol) + "//" + host
  )
    return fail(403, "Use the same site to submit this request.");
  if (
    path.some(
      (segment) =>
        !segment ||
        segment === "." ||
        segment === ".." ||
        /[\\/\x00-\x1f]/.test(segment),
    )
  )
    return fail(400, "Invalid path");
  const route = "/" + path.map(encodeURIComponent).join("/");
  const backend = new URL(config.backend);
  if (production && backend.protocol !== "https:")
    return fail(503, "Secure backend required");
  const url = new URL(route, backend.origin);
  if (url.origin !== backend.origin) return fail(400, "Invalid destination");
  url.search = source.search;
  const base = role === "customer" ? "/auth" : "/" + role + "/auth";
  const login =
    req.method === "POST" &&
    (route === base + "/login" ||
      (role === "customer" &&
        ["/auth/email/otp/verify", "/auth/otp/verify"].includes(route)));
  if (!login && /\/auth\/(?:login|(?:email\/)?otp\/verify)$/.test(route))
    return fail(403, "Use the correct app to sign in.");
  const logout =
    req.method === "POST" &&
    (route === base + "/logout" || route === base + "/logout-all");
  const name = (production ? "__Host-" : "") + "omino-" + role;
  const cookie = (value: string, age: number) =>
    name +
    "=" +
    value +
    "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
    age +
    (production ? "; Secure" : "");
  const headers = new Headers();
  for (const h of ["content-type", "x-cart-id", "accept"]) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const auth = req.headers.get("authorization");
  if (
    auth &&
    !login &&
    ![
      "/auth/register",
      "/auth/email/otp/request",
      "/auth/otp/request",
      "/auth/password/forgot",
      "/auth/password/reset",
    ].includes(route)
  ) {
    const pair = req.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((s) => s.startsWith(name + "="))
      ?.slice(name.length + 1);
    const [label, token] = pair?.split(".") ?? [];
    if (token && /^[a-f0-9]{64}$/.test(token) && auth === "Bearer " + label) {
      headers.set("authorization", "Bearer " + token);
    } else if (
      !(
        req.method === "GET" &&
        ["/cart", "/home", "/serviceability"].includes(route)
      )
    ) {
      return fail(401, "Session expired. Please sign in again.");
    }
  }
  // This header is supplied by Vercel. Never relay arbitrary browser proxy headers.
  const ip = req.headers.get("x-vercel-forwarded-for")?.trim();
  if (config.proxyKey && ip && /^[a-fA-F0-9:.]{2,45}$/.test(ip) && write) {
    const time = String(Date.now());
    const key = await crypto.subtle.importKey(
      "raw",
      bytes.encode(config.proxyKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const signature = await crypto.subtle.sign(
      "HMAC",
      key,
      bytes.encode(time + "|" + ip + "|" + req.method + "|" + route),
    );
    headers.set("x-omino-ip", ip);
    headers.set("x-omino-time", time);
    headers.set(
      "x-omino-proof",
      Array.from(new Uint8Array(signature), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join(""),
    );
  }
  try {
    const response = await fetch(url, {
      method: req.method,
      headers,
      redirect: "manual",
      cache: "no-store",
      ...(write && req.body ? { body: req.body, duplex: "half" as const } : {}),
    });
    const out = new Headers({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'none'; frame-ancestors 'none'; sandbox",
    });
    for (const h of ["content-type", "x-cart-id", "retry-after", "x-request-id"]) {
      const v = response.headers.get(h);
      if (v) out.set(h, v);
    }
    if (login && response.ok) {
      const data = await response.json();
      if (typeof data.token !== "string" || !/^[a-f0-9]{64}$/.test(data.token))
        return fail(502, "Invalid login response");
      const label = "web-" + crypto.randomUUID();
      out.set("Set-Cookie", cookie(label + "." + data.token, ages[role]));
      return Response.json({ ...data, token: label }, { headers: out });
    }
    if (logout) out.set("Set-Cookie", cookie("", 0));
    return new Response(response.body, {
      status: response.status,
      headers: out,
    });
  } catch {
    const response = fail(502, "Unable to reach OMINO.");
    if (logout) response.headers.set("Set-Cookie", cookie("", 0));
    return response;
  }
}
