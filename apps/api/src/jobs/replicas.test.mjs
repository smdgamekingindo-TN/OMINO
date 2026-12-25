import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import postgres from "postgres";

const fixture = new URL("./replica-fixture.ts", import.meta.url);
async function startReplica(t, url) {
  const child = fork(fixture, [], {
    execArgv: ["--import", "tsx"],
    env: { PATH: process.env.PATH, DATABASE_URL: url, NODE_ENV: "test" },
    stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const ended = once(child, "exit");
    child.kill();
    await ended;
  });
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Replica did not start")), 20000);
    child.once("message", port => { clearTimeout(timer); resolve(port); });
    child.once("exit", code => { clearTimeout(timer); reject(Error("Replica exited: " + code)); });
    child.once("error", error => { clearTimeout(timer); reject(error); });
  });
  return "http://127.0.0.1:" + port;
}

const json = async (url, path, payload, headers = {}, status = 200) => {
  const response = await fetch(url + path, {
    method: payload === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: payload === undefined ? undefined : JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  });
  const data = await response.json();
  assert.equal(response.status, status, path + ": " + JSON.stringify(data).slice(0, 150));
  return data;
};

test("two HTTP API processes return exactly one checkout after committed response loss", { timeout: 60000 }, async t => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/omino");
  assert.equal(url.username, "omino");
  assert.equal(url.search, "");
  const sql = postgres(url.href, { max: 1 });
  t.after(() => sql.end());
  const [a, b] = await Promise.all([startReplica(t, url.href), startReplica(t, url.href)]);
  assert.notEqual(a, b);
  const email = "replica-" + randomUUID() + "@example.invalid";
  const { devOtp } = await json(a, "/auth/register", {
    email, password: "SyntheticPass123!", name: "Replica fixture",
  }, {}, 201);
  const session = await json(b, "/auth/email/otp/verify", { email, code: devOtp });
  const headers = { Authorization: "Bearer " + session.token, "X-Cart-Id": session.cart.id };
  const { address } = await json(a, "/addresses", {
    label: "Synthetic", line1: "100 Test Main", city: "Kakinada", pincode: "533001", lat: 16.984, lng: 82.247,
  }, headers);
  const home = await json(b, "/home");
  const product = home.shelves.flatMap(s => s.products)[0];
  assert.ok(product?.id);
  await json(b, "/cart", { productId: product.id, quantity: 1 }, headers);
  const { bill } = await json(a, "/cart/quote", {}, headers);
  const payload = {
    addressId: address.id, paymentMethod: "cod", expectedTotalPaise: bill.grandTotalPaise, idempotencyKey: randomUUID(),
  };

  await assert.rejects(fetch(a + "/orders", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", "X-OMINO-Drop-Test-Response": "1" },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(12000),
  }), error => error instanceof TypeError && error.cause?.code === "UND_ERR_SOCKET");
  // Disconnect was injected only after the API returned a successful committed checkout.
  const [receipt] = await sql`SELECT response FROM checkout_requests WHERE idempotency_key = ${payload.idempotencyKey} AND user_id = ${session.user.id}`;
  assert.ok(receipt?.response?.id);
  const replay = await json(b, "/orders", payload, headers);
  assert.deepEqual(replay.order, receipt.response);
  await json(b, "/orders", { ...payload, tipPaise: 200 }, headers, 409);
  const [counts] = await sql`
    SELECT
      (SELECT count(*)::int FROM orders WHERE user_id = ${session.user.id}) AS orders,
      (SELECT count(*)::int FROM checkout_requests WHERE user_id = ${session.user.id}) AS receipts,
      (SELECT count(*)::int FROM notifications WHERE user_id = ${session.user.id} AND order_id = ${replay.order.id}) AS notifications,
      (SELECT count(*)::int FROM cart_items WHERE cart_id = ${session.cart.id}) AS cart_items
  `;
  assert.deepEqual(counts, { orders: 1, receipts: 1, notifications: 1, cart_items: 0 });
});
