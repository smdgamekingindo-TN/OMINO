-- Opt-in worker storage: deliberately separate from public app schema and startup migrations.
CREATE SCHEMA IF NOT EXISTS omino_worker;
CREATE TABLE IF NOT EXISTS omino_worker.jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL,
  dedupe_key text NOT NULL,
  status text NOT NULL DEFAULT 'ready' CHECK (status IN ('ready','running','done','dead')),
  available_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  lease_token uuid,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (kind, dedupe_key),
  CHECK (
    (status = 'running' AND lease_token IS NOT NULL AND lease_until IS NOT NULL)
    OR (status <> 'running' AND lease_token IS NULL AND lease_until IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS jobs_ready_idx
  ON omino_worker.jobs (kind, available_at, id) WHERE status = 'ready';
CREATE INDEX IF NOT EXISTS jobs_leased_idx
  ON omino_worker.jobs (kind, lease_until, id) WHERE status = 'running';
