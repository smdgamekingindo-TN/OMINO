import assert from "node:assert/strict";
import { test } from "node:test";
import { createCheckoutRetry, type Cart, type PlaceOrderInput } from "@omino/shared";

const cart = {
  id: "cart",
  items: [{ product: { id: "a", pricePaise: 200 }, quantity: 1 }],
} as Pick<Cart, "id" | "items">;
const intent: PlaceOrderInput = {
  addressId: "05ee393f-eb22-4e04-84b7-cfc8d0929f87",
  paymentMethod: "cod", expectedTotalPaise: 333,
};

test("checkout retains the same key after a lost response and deduplicates repeated taps", async () => {
  let serial = 0;
  const retry = createCheckoutRetry<string>(() => String(++serial));
  const keys: string[] = [];
  const send = async (request: PlaceOrderInput) => {
    keys.push(request.idempotencyKey!);
    if (keys.length === 1) throw new Error("Disconnected");
    return "confirmed";
  };
  const first = retry.submit("customer", cart, intent, send);
  assert.equal(retry.submit("customer", cart, intent, send), first);
  await assert.rejects(retry.submit("customer", cart, { ...intent, tipPaise: 40 }, send), /finish/);
  await assert.rejects(first, /Disconnected/);
  assert.deepEqual(keys, ["1"]); // no automatic resubmission
  assert.equal(await retry.submit("customer", cart, intent, send), "confirmed");
  assert.deepEqual(keys, ["1", "1"]);
  await retry.submit("customer", cart, intent, send);
  assert.deepEqual(keys, ["1", "1", "2"]);
});

test("different customers, cart contents and checkout intent each get a new key", async () => {
  let serial = 0;
  const retry = createCheckoutRetry<never>(() => String(++serial));
  const keys: string[] = [];
  const send = async (request: PlaceOrderInput) => {
    keys.push(request.idempotencyKey!);
    throw new Error("Disconnected");
  };
  const changedCart = { ...cart, items: cart.items.map(item => ({ ...item, quantity: 2 })) };
  await assert.rejects(retry.submit("one", cart, intent, send), /Disconnected/);
  await assert.rejects(retry.submit("one", changedCart, intent, send), /Disconnected/);
  await assert.rejects(retry.submit("one", changedCart, { ...intent, tipPaise: 20 }, send), /Disconnected/);
  await assert.rejects(retry.submit("two", cart, intent, send), /Disconnected/);
  retry.clear();
  await assert.rejects(retry.submit("two", cart, intent, send), /Disconnected/);
  assert.deepEqual(keys, ["1", "2", "3", "4", "5"]);
});
