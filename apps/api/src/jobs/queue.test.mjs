import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import postgres from "postgres";
import { claimJob, enqueueSessionPrune, retryJob, runJob, runNext } from "./queue.mjs";

test("two workers share durability, deduplication, lease fencing and retry limits", async () => {
  const url = new URL(process.env.OMINO_WORKER_TEST_URL ?? "postgres://omino@127.0.0.1:54329/omino_worker_test");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/omino_worker_test");
  assert.equal(url.username, "omino");
  assert.equal(url.search, "");
  const [a, b] = [0, 1].map(() => postgres(url.href, { max: 1 }));
  try {
    for (const table of ["sessions", "merchant_sessions", "rider_sessions", "admin_sessions"]) {
      await a`CREATE TABLE ${a("public." + table)} (id serial PRIMARY KEY, expires_at timestamptz NOT NULL)`;
      await a`INSERT INTO ${a("public." + table)} (expires_at) VALUES (now() - interval '2 days'), (now() + interval '3 hours')`;
    }
    const migration = await readFile(new URL("../../drizzle/0028_background_jobs.sql", import.meta.url), "utf8");
    await a.unsafe(migration);
    await a.unsafe(migration);

    const anchor = new Date("2026-12-25T12:00:00Z");
    const queued = await Promise.all([enqueueSessionPrune(a, anchor), enqueueSessionPrune(b, anchor)]);
    const ids = queued.filter(id => id !== null);
    assert.equal(ids.length, 1);
    const [fromA, fromB] = await Promise.all([claimJob(a), claimJob(b)]);
    assert.equal(Number(!!fromA) + Number(!!fromB), 1);
    const stale = fromA ?? fromB;
    await a`UPDATE omino_worker.jobs SET lease_until = now() - interval '1 second' WHERE id = ${stale.id}`;
    const resumed = await claimJob(b);
    assert.equal(resumed.id, stale.id);
    assert.notEqual(resumed.token, stale.token);
    assert.deepEqual(await runJob(a, stale), { status: "lease-lost", deleted: 0 });
    assert.deepEqual(await runJob(b, resumed), { status: "done", deleted: 4 });
    assert.equal((await runNext(a)).status, "idle");
    for (const table of ["sessions", "merchant_sessions", "rider_sessions", "admin_sessions"]) {
      const rows = await a`SELECT expires_at > now() AS active FROM ${a("public." + table)}`;
      assert.deepEqual(Array.from(rows), [{ active: true }]);
    }

    const task2 = await enqueueSessionPrune(a, new Date("2026-12-25T13:00:00Z"));
    const lease = await claimJob(a);
    assert.equal(lease.id, task2);
    assert.equal(await retryJob(b, lease), true);
    const [pending] = await a`SELECT status, available_at > now() AS delayed FROM omino_worker.jobs WHERE id = ${task2}`;
    assert.deepEqual(pending, { status: "ready", delayed: true });
    assert.equal(await claimJob(b), null);
    await a`UPDATE omino_worker.jobs SET available_at = now(), max_attempts = 2 WHERE id = ${task2}`;
    const last = await claimJob(b);
    await a`UPDATE omino_worker.jobs SET lease_until = now() - interval '1 second' WHERE id = ${task2}`;
    assert.equal(await retryJob(b, last), false);
    assert.equal(await claimJob(a), null);
    const [dead] = await a`SELECT status, attempts FROM omino_worker.jobs WHERE id = ${task2}`;
    assert.deepEqual(dead, { status: "dead", attempts: 2 });
  } finally {
    await Promise.all([a.end(), b.end()]);
  }
});
