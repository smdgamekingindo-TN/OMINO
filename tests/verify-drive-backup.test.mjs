import test from "node:test";
import assert from "node:assert/strict";
import { assertBackupFresh, isEncryptedBackup, selectLatestBackup, isBackupDue, selectLatestVerifiedBackup } from "../scripts/verify-drive-backup.mjs";

const now = new Date("2026-12-16T12:00:00.000Z");
function file(id, ageHours, overrides = {}) {
  return {
    id,
    name: `omino-db-${id}.dump.omino.enc`,
    size: "2048",
    md5Checksum: "0123456789abcdef0123456789abcdef",
    createdTime: new Date(now.getTime() - ageHours * 3600000).toISOString(),
    parents: ["folder-1"],
    trashed: false,
    ...overrides,
  };
}

test("selects newest valid encrypted backup in the configured folder", () => {
  const latest = file("latest", 1);
  const result = selectLatestBackup([
    file("older", 12),
    latest,
    file("wrong-folder", 0, { parents: ["other"] }),
    file("unrelated", 0, { name: "orders.csv" }),
  ], "folder-1");
  assert.equal(result.id, "latest");
});

test("rejects invalid, trashed, empty, and malformed backup metadata", () => {
  assert.equal(isEncryptedBackup(file("ok", 1), "folder-1"), true);
  assert.equal(isEncryptedBackup(file("trash", 1, { trashed: true }), "folder-1"), false);
  assert.equal(isEncryptedBackup(file("empty", 1, { size: "0" }), "folder-1"), false);
  assert.equal(isEncryptedBackup(file("bad-date", 1, { createdTime: "bad" }), "folder-1"), false);
});

test("fails when no valid backup exists or the newest backup is stale", () => {
  assert.throws(() => assertBackupFresh(null, { now }), /No valid encrypted/);
  assert.throws(() => assertBackupFresh(file("old", 40), { now, maxAgeHours: 36 }), /stale/);
});

test("accepts a fresh backup and rejects future timestamps or invalid thresholds", () => {
  assert.equal(assertBackupFresh(file("fresh", 3), { now, maxAgeHours: 36 }), 3 * 3600000);
  assert.throws(() => assertBackupFresh(file("future", -1), { now }), /future/);
  assert.throws(() => assertBackupFresh(file("fresh", 1), { now, maxAgeHours: 0 }), /positive number/);
});

const verified = { appProperties: { ominoBackupVerified: "v1" } };

test("three-day gate is inclusive at the exact 72-hour boundary", () => {
  const at = file("boundary", 72, verified);
  assert.equal(isBackupDue([at], "folder-1", new Date(now.getTime() - 1)), false);
  assert.equal(isBackupDue([at], "folder-1", now), true);
  assert.equal(isBackupDue([at], "folder-1", new Date(now.getTime() + 1)), true);
});

test("incomplete or legacy files do not suppress retries; newest eligible file wins", () => {
  const dayOld = file("valid", 24, verified);
  const unmarked = file("upload-interrupted", 0);
  const future = file("future", -1, verified);
  const wrongFolder = file("other", 0, { ...verified, parents: ["other"] });
  const malformed = file("bad", 0, { ...verified, md5Checksum: "invalid" });
  const old = file("old", 100, verified);
  const candidates = [unmarked, future, wrongFolder, malformed, old];
  assert.equal(isBackupDue(candidates, "folder-1", now), true);
  assert.equal(isBackupDue([], "folder-1", now), true);
  assert.equal(selectLatestVerifiedBackup([...candidates, dayOld], "folder-1", now).id, "valid");
  assert.equal(isBackupDue([...candidates, dayOld], "folder-1", now), false);
});

test("freshness budget is 72 hours plus six hours polling and six hours grace", () => {
  assert.equal(assertBackupFresh(file("grace", 84), { now }), 84 * 3600000);
  assert.throws(() => assertBackupFresh(file("stale", 84.001), { now }), /stale/);
});

test("stock restore omits exactly the Neon extension and its comment", async () => {
  const { filterUnsupportedNeonExtension } = await import("../scripts/verify-drive-backup.mjs");
  const keep = [
    "; archive header",
    "41; 3079 123 EXTENSION - pgcrypto",
    "42; 0 0 COMMENT - EXTENSION pgcrypto",
    "43; 3079 124 EXTENSION - pg_session_jwt_other",
    "44; 0 0 COMMENT - EXTENSION pg_session_jwt_other",
    "45; 0 0 TABLE DATA public pg_session_jwt restore_test",
    "46; 0 0 COMMENT public TABLE pg_session_jwt restore_test",
  ];
  const drop = ["47; 3079 123 EXTENSION - pg_session_jwt", "48; 0 0 COMMENT - EXTENSION pg_session_jwt  "];
  assert.deepEqual(filterUnsupportedNeonExtension([...keep, ...drop, ""].join("\r\n")), {
    toc: [...keep, ""].join("\r\n"), omitted: 2,
  });
  assert.deepEqual(filterUnsupportedNeonExtension(keep.join("\n")), { toc: keep.join("\n"), omitted: 0 });
});
