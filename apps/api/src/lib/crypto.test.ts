import { scryptSync } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, verifyPassword } from "./crypto";

test("new passwords use salted Argon2id and verify without rewriting old records", async t => {
  const previous = process.env.OMINO_PASSWORD_HASH_WRITE;
  t.after(() => {
    if (previous === undefined) delete process.env.OMINO_PASSWORD_HASH_WRITE;
    else process.env.OMINO_PASSWORD_HASH_WRITE = previous;
  });
  process.env.OMINO_PASSWORD_HASH_WRITE = "argon2id";
  const password = "fixture-secret@example.invalid";
  const hash = await hashPassword(password);
  assert.match(hash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.notEqual(await hashPassword(password), hash);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword("not-the-password", hash), false);
  const salt = "00112233445566778899aabbccddeeff";
  const legacy = `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
  assert.equal(await verifyPassword(password, legacy), true);
  assert.equal(await verifyPassword("not-the-password", legacy), false);
  delete process.env.OMINO_PASSWORD_HASH_WRITE;
  const compatibilityWrite = await hashPassword(password);
  assert.match(compatibilityWrite, /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.equal(await verifyPassword(password, compatibilityWrite), true);
});

test("rejects malformed credential records", async () => {
  for (const value of ["", "bad:salt", "$argon2id$broken", "$argon2i$v=19$fake"]) {
    assert.equal(await verifyPassword("fixture", value), false);
  }
});
