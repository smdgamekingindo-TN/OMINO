import { sql } from "drizzle-orm";
import { db } from "../db/client";
import { hashValue } from "./crypto";

let checks = 0;

// One atomic upsert per bucket across all replicas. Keep only the newest N
// accepted timestamps. A rejection never extends the lockout.
export async function takeAttempt(key: string, limit: number, windowMs: number) {
  const digest = hashValue("auth-limit:" + key);
  const result = await db.execute(sql`
    INSERT INTO auth_rate_limits AS bucket (bucket_hash, hits, expires_at)
    VALUES (${digest}, ARRAY[clock_timestamp()],
      clock_timestamp() + ${windowMs}::integer * interval '1 millisecond')
    ON CONFLICT (bucket_hash) DO UPDATE SET
      hits = array_prepend(clock_timestamp(), bucket.hits[1:${limit - 1}::integer]),
      expires_at = clock_timestamp() + ${windowMs}::integer * interval '1 millisecond'
    WHERE bucket.hits[${limit}::integer] IS NULL
       OR bucket.hits[${limit}::integer] <= clock_timestamp() - ${windowMs}::integer * interval '1 millisecond'
    RETURNING 1
  `);
  if (++checks % 128 === 0) {
    await db.execute(sql`
      DELETE FROM auth_rate_limits WHERE bucket_hash IN (
        SELECT bucket_hash FROM auth_rate_limits WHERE expires_at < now()
        ORDER BY expires_at LIMIT 512 FOR UPDATE SKIP LOCKED
      )
    `);
  }
  return result.length === 1;
}

export async function checkRateLimit(key: string, limit: number, windowMs: number) {
  if (process.env.NODE_ENV === "test") return;
  if (!(await takeAttempt(key, limit, windowMs))) {
    throw Object.assign(new Error("Too many requests. Please wait a moment and try again."), { status: 429 });
  }
}
