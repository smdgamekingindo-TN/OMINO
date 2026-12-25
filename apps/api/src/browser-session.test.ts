import { test } from "node:test";
import assert from "node:assert/strict";
import { browserProxy } from "@omino/shared/browser-proxy";
import { requestSource } from "./lib/request-limits";

test("browser sessions keep bearer values server-side and authenticate forwarded client IPs", async (t) => {
  const token = "c".repeat(64);
  const origin = "https://shop.example.org";
  const key = "local-test-only";
  const options = {
    backend: "https://backend.example.org",
    role: "customer" as const,
    production: true,
    proxyKey: key,
  };
  let forwarded = new Headers();
  const upstream = t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init: RequestInit) => {
      forwarded = new Headers(init.headers);
      return Response.json({ token, user: { name: "Test" } });
    },
  );
  const go = (path: string, headers: Record<string, string> = {}) =>
    browserProxy(
      new Request(origin + "/api/" + path, {
        method: "POST",
        headers: { origin, "x-vercel-forwarded-for": "192.0.2.10", ...headers },
      }),
      path.split("/"),
      options,
    );
  assert.equal(
    (await go("auth/login", { origin: "https://other.example.org" })).status,
    403,
  );
  assert.equal((await go("admin/auth/login")).status, 403);
  assert.equal(upstream.mock.callCount(), 0);
  const login = await go("auth/login", { "x-forwarded-for": "192.0.2.99" });
  const label = (await login.json()).token;
  assert.match(label, /^web-/);
  const cookie = login.headers.get("set-cookie")!;
  for (const flag of [
    "__Host-",
    "Secure",
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
  ])
    assert.ok(cookie.includes(flag));
  const req = {
    path: "/auth/login",
    method: "POST",
    header: (k: string) => forwarded.get(k) ?? undefined,
  };
  assert.equal(requestSource(req, key), "web:192.0.2.10");
  forwarded.set("x-omino-ip", "192.0.2.20");
  assert.match(requestSource(req, key), /^edge:/);
  assert.equal(
    (await go("orders", { authorization: "Bearer " + label })).status,
    401,
  );
  const logout = await go("auth/logout", {
    cookie: cookie.split(";")[0],
    authorization: "Bearer " + label,
  });
  assert.equal(forwarded.get("authorization"), "Bearer " + token);
  assert.equal(forwarded.get("cookie"), null);
  assert.match(logout.headers.get("set-cookie")!, /Max-Age=0/);
});
