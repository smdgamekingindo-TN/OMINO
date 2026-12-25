import assert from "node:assert/strict";
import { test } from "node:test";
import { preparePhoto } from "../apps/admin/src/lib/prepare-photo.ts";

function fixture(t, { outputs, alpha = 255, decodeError = false }) {
  const calls = [];
  let fillCount = 0;
  const source = "blob:photo-fixture";
  class FixtureImage {
    width = 2800;
    height = 1400;
    async decode() {
      if (decodeError) throw new Error("bad photo");
    }
  }
  const context = {
    drawImage() {},
    fillRect() { fillCount++; },
    getImageData() { return { data: Uint8ClampedArray.from([0, 0, 0, alpha]) }; },
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => context,
    toDataURL(mime, quality) {
      calls.push([mime, quality, this.width, this.height]);
      return outputs(mime, quality, this.width);
    },
  };
  t.mock.method(URL, "createObjectURL", () => source);
  const revoke = t.mock.method(URL, "revokeObjectURL", () => {});
  const priorImage = globalThis.Image;
  const priorDocument = globalThis.document;
  globalThis.Image = FixtureImage;
  globalThis.document = { createElement: () => canvas };
  t.after(() => {
    if (priorImage === undefined) delete globalThis.Image;
    else globalThis.Image = priorImage;
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  });
  return { calls, revoke, filled: () => fillCount, source };
}

const data = mime => `data:${mime};base64,AAAA`;
const huge = mime => `data:${mime};base64,${"A".repeat(1_500_000)}`;

test("selects WebP only when MIME and length are valid", async t => {
  const f = fixture(t, {
    alpha: 100,
    outputs: (mime, quality) => quality === 0.85 ? huge(mime) : data(mime),
  });
  assert.equal(await preparePhoto(new File([], "photo.png", { type: "image/png" })), data("image/webp"));
  assert.deepEqual(f.calls, [["image/webp", 0.85, 1400, 700], ["image/webp", 0.72, 1400, 700]]);
  assert.equal(f.filled(), 0);
  assert.equal(f.revoke.mock.calls[0].arguments[0], f.source);
});

test("does not mistake a browser's PNG response for WebP; shrinks transparent fallback", async t => {
  const f = fixture(t, {
    alpha: 128,
    outputs: (_mime, _quality, width) => width > 1050 ? huge("image/png") : data("image/png"),
  });
  assert.equal(await preparePhoto(new File([], "photo.webp", { type: "image/webp" })), data("image/png"));
  assert.deepEqual(f.calls.map(([mime, , width]) => [mime, width]), [["image/webp", 1400], ["image/png", 1400], ["image/png", 1050]]);
  assert.equal(f.filled(), 0);
});

test("uses JPEG fallback for opaque photos and rejects over-limit encodings", async t => {
  const f = fixture(t, {
    outputs: (mime, quality) => mime === "image/webp" ? data("image/png") : quality >= 0.72 ? huge(mime) : data(mime),
  });
  assert.equal(await preparePhoto(new File([], "photo.jpg", { type: "image/jpeg" })), data("image/jpeg"));
  assert.equal(f.filled(), 1);
  assert.equal(f.calls.at(-1)[1], 0.55);
});

test("revokes the object URL if decoding fails", async t => {
  const f = fixture(t, { decodeError: true });
  await assert.rejects(preparePhoto(new File([], "photo.png", { type: "image/png" })), /bad photo/);
  assert.equal(f.revoke.mock.calls[0].arguments[0], f.source);
});
