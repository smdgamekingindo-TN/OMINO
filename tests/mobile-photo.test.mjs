import assert from "node:assert/strict";
import test from "node:test";
import { prepareMobilePhoto } from "../apps/mobile/src/lib/prepare-photo.ts";

const webp = Buffer.from("RIFF1234WEBPmock").toString("base64");
const png = Buffer.from("89504e470d0a1a0a000000", "hex").toString("base64");

test("uses correctly labelled WebP and keeps aspect ratio when downsampling", async () => {
  const calls = [];
  const result = await prepareMobilePhoto({ width: 2400, height: 1200 }, async (...args) => {
    calls.push(args);
    return webp;
  });
  assert.deepEqual(calls, [["webp", 1400, 700, 0.8]]);
  assert.equal(result, "data:image/webp;base64," + webp);
});

test("preserves transparency with PNG fallback when WebP encoding is unavailable", async () => {
  const calls = [];
  const result = await prepareMobilePhoto({ width: 500, height: 1000 }, async (...args) => {
    calls.push(args);
    if (args[0] === "webp") throw new Error("codec not supported");
    return png;
  });
  assert.deepEqual(calls, [["webp", 500, 1000, 0.8], ["png", 500, 1000, 1]]);
  assert.equal(result, "data:image/png;base64," + png);
});

test("checks output MIME and total upload length through every retry", async () => {
  let attempts = 0;
  await assert.rejects(prepareMobilePhoto({ width: 1, height: 1 }, async (format, width, height) => {
    attempts++;
    assert.deepEqual([width, height], [1, 1]);
    return format === "webp" ? png : png + "A".repeat(1_500_000);
  }), /upload limit/);
  assert.equal(attempts, 6);
});

test("invalid dimensions do not invoke a codec", async () => {
  await assert.rejects(prepareMobilePhoto({ width: 0, height: 50 }, () => {
    assert.fail("codec invoked for invalid dimensions");
  }), /usable dimensions/);
});
