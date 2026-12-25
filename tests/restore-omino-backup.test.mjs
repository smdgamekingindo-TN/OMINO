import test from "node:test";
import assert from "node:assert/strict";
import { authorizeTarget } from "../scripts/restore-omino-backup.mjs";

const fixture = "postgresql://operator:fake%40secret@target.example:5440/omino_restore?sslmode=require";
const confirmation = { sourceHost: "prod.example", confirmHost: "target.example:5440", confirmDb: "omino_restore" };
test("uses libpq env, upgrades hosted target to verified TLS, and decodes password", () => {
  const env = authorizeTarget(fixture, confirmation);
  assert.equal(env.PGHOST, "target.example");
  assert.equal(env.PGPORT, "5440");
  assert.equal(env.PGDATABASE, "omino_restore");
  assert.equal(env.PGSSLMODE, "verify-full");
  assert.equal(env.PGSSLROOTCERT, "system");
  assert.equal(env.PGPASSWORD, "fake@secret");
});
test("rejects a production host, typo, pooler or TLS downgrade", () => {
  assert.throws(() => authorizeTarget(fixture, { ...confirmation, sourceHost:"target-pooler.example" }), /different server/);
  assert.throws(() => authorizeTarget(fixture, { ...confirmation, confirmHost:"target.example" }), /did not match/);
  assert.throws(() => authorizeTarget(fixture, { ...confirmation, confirmDb:"wrong" }), /did not match/);
  assert.throws(() => authorizeTarget(fixture.replace("target.", "target-pooler."), confirmation), /pooler/);
  assert.throws(() => authorizeTarget(fixture.replace("require", "disable"), confirmation), /verified TLS/);
  assert.throws(() => authorizeTarget(fixture + "&options=-c", confirmation), /only sslmode/);
});
test("loopback requires explicit opt-in", () => {
  const loc = "postgres://tester@127.0.0.1:5440/omino_restore";
  const opts = { ...confirmation, confirmHost:"127.0.0.1:5440" };
  assert.throws(() => authorizeTarget(loc, opts), /allow-loopback/);
  assert.equal(authorizeTarget(loc, { ...opts, allowLoopback:true }).PGSSLMODE, "disable");
});
