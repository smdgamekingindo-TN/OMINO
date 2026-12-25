import assert from "node:assert/strict";
import test from "node:test";
import { createPendingQuantityAction, displayQuantity } from "../packages/shared/src/pending-quantity.ts";

test("previews latest requested quantity while a server write is pending", async () => {
  const changes = [];
  const calls = [];
  let finish;
  const run = createPendingQuantityAction(value => changes.push(value));
  const first = run("cart-product", 3, (id, value) => {
    calls.push([id, value]);
    return new Promise(resolve => { finish = resolve; });
  });
  assert.equal(displayQuantity(1, changes.at(-1), "cart-product"), 3);
  assert.equal(displayQuantity(2, changes.at(-1), "other-product"), 2);
  await run("cart-product", 4, () => assert.fail("duplicate pending write was started"));
  assert.deepEqual(calls, [["cart-product", 3]]);
  finish();
  await first;
  assert.equal(displayQuantity(2, changes.at(-1), "cart-product"), 2);
});

test("a rejected write rolls back to confirmed state and permits retry", async () => {
  let pending = null;
  const run = createPendingQuantityAction(value => { pending = value; });
  await assert.rejects(run("p", -1, async (_, quantity) => {
    assert.equal(quantity, 0);
    assert.equal(displayQuantity(3, pending, "p"), 0);
    throw new Error("out of stock");
  }), /out of stock/);
  assert.equal(displayQuantity(3, pending, "p"), 3);
  await run("p", 2, async (_, quantity) => assert.equal(quantity, 2));
  assert.equal(pending, null);
});

test("noninteger quantities never create a preview", async () => {
  const run = createPendingQuantityAction(() => assert.fail("unexpected UI update"));
  await run("p", 1.5, () => assert.fail("unexpected cart write"));
});
