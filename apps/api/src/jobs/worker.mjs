import postgres from "postgres";
import { enqueueSessionPrune, runNext } from "./queue.mjs";

const mode = process.argv[2];
if (!process.env.OMINO_WORKER_DATABASE_URL || !["enqueue", "once"].includes(mode)) {
  console.error("Set OMINO_WORKER_DATABASE_URL and provide enqueue or once.");
  process.exitCode = 1;
} else {
  // No fallback to the API's production URL. Review permissions before enabling a worker.
  const sql = postgres(process.env.OMINO_WORKER_DATABASE_URL, { max: 1, connect_timeout: 10, prepare: false });
  try {
    const result = mode === "enqueue" ? {
      status: await enqueueSessionPrune(sql) ? "queued" : "already-queued",
    } : await runNext(sql);
    console.log(JSON.stringify(result));
    if (["worker-failed", "retry-recorded"].includes(result.status)) process.exitCode = 1;
  } catch {
    console.error("OMINO worker operation failed. Inspect database availability and worker permissions.");
    process.exitCode = 1;
  } finally {
    await sql.end();
  }
}
