import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { multipartBody } from "../scripts/backup-multipart.mjs";

test("fetch-compatible multipart stream sends exact binary bytes and declared length", async () => {
  const prefix = Buffer.from("--backup-boundary\r\nContent-Type: application/octet-stream\r\n\r\n");
  const chunks = [Buffer.from([0, 255, 13]), Buffer.from([10, 128, 0, 42])];
  const suffix = Buffer.from("\r\n--backup-boundary--");
  const expected = Buffer.concat([prefix, ...chunks, suffix]);
  const request = new Request("http://localhost/upload", {
    method: "POST",
    body: multipartBody(prefix, Readable.from(chunks), suffix),
    duplex: "half",
    headers: { "Content-Length": String(expected.length) },
  });
  const actual = Buffer.from(await request.arrayBuffer());
  assert.deepEqual(actual, expected);
  assert.equal(Number(request.headers.get("Content-Length")), actual.length);
});

test("an encrypted file read error is propagated", async () => {
  async function* broken() {
    yield Buffer.from([0, 255]);
    throw new Error("source read failed");
  }
  const body = multipartBody(Buffer.from("prefix"), broken(), Buffer.from("suffix"));
  await assert.rejects(async () => { for await (const chunk of body) void chunk; }, /source read failed/);
});
