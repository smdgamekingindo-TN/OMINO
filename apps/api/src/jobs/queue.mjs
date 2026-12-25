import { randomUUID } from "node:crypto";

const kind = "prune-expired-sessions";
const sessionTables = ["sessions", "merchant_sessions", "rider_sessions", "admin_sessions"];

export async function enqueueSessionPrune(sql, now = new Date()) {
  const key = now.toISOString().slice(0, 13);
  const [job] = await sql`
    INSERT INTO omino_worker.jobs (kind, dedupe_key) VALUES (${kind}, ${key})
    ON CONFLICT (kind, dedupe_key) DO NOTHING RETURNING id
  `;
  return job?.id ?? null;
}

export async function claimJob(sql) {
  const token = randomUUID();
  await sql`
    WITH expired AS (
      SELECT id FROM omino_worker.jobs
      WHERE kind = ${kind} AND status = 'running' AND lease_until <= now()
        AND attempts >= max_attempts
      ORDER BY lease_until, id LIMIT 100 FOR UPDATE SKIP LOCKED
    )
    UPDATE omino_worker.jobs j SET status = 'dead', lease_token = NULL,
      lease_until = NULL, finished_at = now()
    FROM expired WHERE j.id = expired.id
  `;
  const [job] = await sql`
    WITH candidate AS (
      SELECT id FROM omino_worker.jobs
      WHERE kind = ${kind} AND attempts < max_attempts AND (
        (status = 'ready' AND available_at <= now()) OR
        (status = 'running' AND lease_until <= now())
      )
      ORDER BY available_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE omino_worker.jobs j SET status = 'running', lease_token = ${token},
      lease_until = now() + interval '2 minutes', attempts = attempts + 1
    FROM candidate WHERE j.id = candidate.id
    RETURNING j.id, j.lease_token AS token
  `;
  return job ?? null;
}

export async function retryJob(sql, job) {
  const rows = await sql`
    UPDATE omino_worker.jobs SET
      status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'ready' END,
      available_at = now() + (interval '15 seconds' * power(2, attempts - 1)),
      finished_at = CASE WHEN attempts >= max_attempts THEN now() ELSE NULL END,
      lease_token = NULL, lease_until = NULL
    WHERE id = ${job.id} AND status = 'running' AND lease_token = ${job.token}
      AND lease_until > now()
    RETURNING id
  `;
  return rows.length === 1;
}

export async function runJob(sql, job) {
  return sql.begin(async tx => {
    // Fence the claimed job before touching session rows. The effect and its receipt commit together.
    const [valid] = await tx`
      SELECT id FROM omino_worker.jobs
      WHERE id = ${job.id} AND kind = ${kind} AND status = 'running'
        AND lease_token = ${job.token} AND lease_until > now()
      FOR UPDATE
    `;
    if (!valid) return { status: "lease-lost", deleted: 0 };
    await tx`SET LOCAL statement_timeout = '15000ms'`;
    let deleted = 0, more = false;
    for (const name of sessionTables) {
      const table = tx("public." + name);
      const rows = await tx`
        WITH expired AS (
          SELECT id FROM ${table} WHERE expires_at < now() - interval '1 day'
          ORDER BY expires_at, id LIMIT 500 FOR UPDATE SKIP LOCKED
        )
        DELETE FROM ${table} AS s USING expired WHERE s.id = expired.id RETURNING s.id
      `;
      deleted += rows.length;
      if (rows.length === 500) more = true;
    }
    // Yield between bounded batches; this continuation isn't a failed attempt.
    await tx`
      UPDATE omino_worker.jobs SET status = CASE WHEN ${more} THEN 'ready' ELSE 'done' END,
        attempts = CASE WHEN ${more} THEN 0 ELSE attempts END,
        available_at = now(), finished_at = CASE WHEN ${more} THEN NULL ELSE now() END,
        lease_token = NULL, lease_until = NULL WHERE id = ${job.id}
    `;
    return { status: more ? "continued" : "done", deleted };
  });
}

export async function runNext(sql) {
  const job = await claimJob(sql);
  if (!job) return { status: "idle", deleted: 0 };
  try {
    return await runJob(sql, job);
  } catch {
    // No database details, credentials, session IDs or token material are logged.
    const recorded = await retryJob(sql, job).catch(() => false);
    return { status: recorded ? "retry-recorded" : "worker-failed", deleted: 0 };
  }
}
