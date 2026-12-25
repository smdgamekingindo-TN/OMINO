import assert from "node:assert/strict";
import { test } from "node:test";
import { createCatalogCache } from "./catalog-cache";

test("optional cache reads and invalidates only the public category list", async () => {
  let stored: string | null = null;
  let originLoads = 0;
  const calls: unknown[][] = [];
  const cache = createCatalogCache({
    url: "https://cache.example.test",
    token: "fixture",
    fetcher: async (_, init) => {
      assert.equal(init?.redirect, "error");
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture");
      assert.ok(init?.signal);
      const parts = JSON.parse(String(init?.body));
      calls.push(parts);
      if (parts[0] === "GET") return Response.json({ result: stored });
      if (parts[0] === "SET") stored = parts[2];
      if (parts[0] === "DEL") stored = null;
      return Response.json({ result: "OK" });
    },
  });
  const origin = async () => [{ id: ++originLoads }];
  assert.deepEqual(await cache.categories(origin), [{ id: 1 }]);
  assert.deepEqual(await cache.categories(origin), [{ id: 1 }]);
  await cache.invalidateCategories();
  assert.deepEqual(await cache.categories(origin), [{ id: 2 }]);
  assert.deepEqual(calls[1].slice(-2), ["EX", 15]);
});

test("transient cache errors trip a cooldown and recover without changing the origin response", async () => {
  let ms = 0;
  let remoteCalls = 0;
  let fail = true;
  const cache = createCatalogCache({
    url: "https://cache.example.test",
    token: "fixture",
    now: () => ms,
    fetcher: async () => {
      remoteCalls += 1;
      return fail ? new Response(null, { status: 503 }) : Response.json({ result: '[{"id":"cached"}]' });
    },
  });
  const origin = async () => [{ id: "origin" }];
  assert.deepEqual(await cache.categories(origin), [{ id: "origin" }]);
  assert.deepEqual(await cache.categories(origin), [{ id: "origin" }]);
  assert.equal(remoteCalls, 2);
  ms = 15_001;
  fail = false;
  assert.deepEqual(await cache.categories(origin), [{ id: "cached" }]);
  assert.equal(remoteCalls, 3);
});

test("non-HTTPS and missing credentials bypass the optional cache", async () => {
  for (const config of [
    {url: "http://cache.example.test", token: "fixture"},
    {url: "https://cache.example.test"},
  ]) {
    const cache = createCatalogCache({
      ...config, fetcher: async () => assert.fail("disabled cache made a request"),
    });
    assert.deepEqual(await cache.categories(async () => [{ id: "origin" }]), [{ id: "origin" }]);
  }
});
