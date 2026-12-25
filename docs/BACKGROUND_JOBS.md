# PostgreSQL background jobs (review candidate)

The API startup and live endpoints do not turn on this worker. The opt-in first job is expired-session pruning, moving a bounded database maintenance task away from API requests. Do not configure production as part of the rehearsal. The job only removes customer, merchant, rider and admin sessions that have already expired for more than one day. It sends no notifications.

Queue table: `omino_worker.jobs`. The SQL migration is intentionally separate from the API startup migration list. Install it on an isolated database with:
```sh
psql "$OMINO_WORKER_DATABASE_URL" -v ON_ERROR_STOP=1 -f apps/api/drizzle/0028_background_jobs.sql
```
Use a distinct worker connection with verified TLS for hosted PostgreSQL. Review permissions so it can select, claim, and update jobs; delete expired rows in the four session tables; and use the queue identity sequence. Do not share the production API's credentials as a convenience.

Use a scheduler to invoke the enqueue command hourly, and a worker to run the once command as often as necessary. Each execution claims at most one job and touches at most 500 rows per table.
```sh
node apps/api/src/jobs/worker.mjs enqueue
node apps/api/src/jobs/worker.mjs once
```

Two concurrent workers use PostgreSQL's row locking; an expired two-minute lease can be reclaimed. The claim's token invalidates old workers. Session pruning and job completion happen in the same transaction. Failures are delayed exponentially and become dead jobs on exhaustion. There is intentionally no generic webhook or arbitrary command payload. This does not yet move checkout notifications or other external side effects to the worker. Avoid using the same pattern for external effects until providers and consumers have a reliable deduplication strategy.

Before enabling outside the sandbox, choose an execution environment, establish a dedicated role and retention/alert policy for terminal jobs, and confirm the workload does not compete with customer traffic. No scheduler or additional service was provisioned for this change.
