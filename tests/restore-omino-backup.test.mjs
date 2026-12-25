import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { authorizeTarget, EMPTY_SQL } from "../scripts/restore-omino-backup.mjs";

const fixture = "postgresql://operator:fake%40secret@target.example:5440/omino_restore?sslmode=require&channel_binding=require";
const confirmation = { sourceHost: "prod.example", confirmHost: "target.example:5440", confirmDb: "omino_restore" };
test("uses libpq env, upgrades hosted target to verified TLS, and decodes password", () => {
  const env = authorizeTarget(fixture, confirmation);
  assert.equal(env.PGHOST, "target.example");
  assert.equal(env.PGPORT, "5440");
  assert.equal(env.PGDATABASE, "omino_restore");
  assert.equal(env.PGSSLMODE, "verify-full");
  assert.equal(env.PGSSLROOTCERT, "system");
  assert.equal(env.PGCHANNELBINDING, "require");
  assert.equal(env.PGPASSWORD, "fake@secret");
});
test("rejects a production host, typo, pooler or TLS downgrade", () => {
  assert.throws(() => authorizeTarget(fixture, { ...confirmation, sourceHost:"target-pooler.example" }), /different server/);
  assert.throws(() => authorizeTarget(fixture, { ...confirmation, confirmHost:"target.example" }), /did not match/);
  assert.throws(() => authorizeTarget(fixture, { ...confirmation, confirmDb:"wrong" }), /did not match/);
  assert.throws(() => authorizeTarget(fixture.replace("target.", "target-pooler."), confirmation), /pooler/);
  assert.throws(() => authorizeTarget(fixture.replace("require", "disable"), confirmation), /verified TLS/);
  assert.throws(() => authorizeTarget(fixture + "&options=-c", confirmation), /only sslmode/);
  assert.throws(() => authorizeTarget(fixture.replace("channel_binding=require", "channel_binding=disable"), confirmation), /must be require or prefer/);
  assert.equal(authorizeTarget(fixture.replace("channel_binding=require", "channel_binding=prefer"), confirmation).PGCHANNELBINDING, "prefer");
});
test("loopback requires explicit opt-in", () => {
  const loc = "postgres://tester@127.0.0.1:5440/omino_restore";
  const opts = { ...confirmation, confirmHost:"127.0.0.1:5440" };
  assert.throws(() => authorizeTarget(loc, opts), /allow-loopback/);
  assert.equal(authorizeTarget(loc, { ...opts, allowLoopback:true }).PGSSLMODE, "disable");
});

test("isolated Postgres guard tolerates exact extension members but refuses user objects in the same schema",
  { skip: process.env.OMINO_RESTORE_CI_TEST !== "1" }, () => {
  // Never derive a connection from the runtime environment or a real database secret.
  const result = spawnSync("psql", ["-X","-qAt","-v","ON_ERROR_STOP=1","--dbname","postgres://omino@127.0.0.1:54329/omino"], {
    input: `BEGIN;
      CREATE SCHEMA restore_provider_fixture;
      ALTER EXTENSION plpgsql ADD SCHEMA restore_provider_fixture;
      CREATE FUNCTION restore_provider_fixture.owned_fn() RETURNS int LANGUAGE sql AS 'SELECT 1';
      ALTER EXTENSION plpgsql ADD FUNCTION restore_provider_fixture.owned_fn();
      ${EMPTY_SQL};
      CREATE FUNCTION restore_provider_fixture.user_fn() RETURNS int LANGUAGE sql AS 'SELECT 1';
      ${EMPTY_SQL};
      DROP FUNCTION restore_provider_fixture.user_fn();
      CREATE TABLE restore_provider_fixture.user_table (id int);
      ${EMPTY_SQL};
      ROLLBACK;`,
    encoding:"utf8",
    env: { PATH: process.env.PATH },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split(/\r?\n/), ["t","f","f"]);
});
