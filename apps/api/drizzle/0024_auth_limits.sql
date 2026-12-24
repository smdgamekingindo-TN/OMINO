CREATE TABLE IF NOT EXISTS auth_rate_limits (
  bucket_hash text PRIMARY KEY,
  hits timestamptz[] NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_rate_limits_expiry_idx ON auth_rate_limits (expires_at);
DO $migration$ BEGIN
  IF to_regclass('public.sessions') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);
  END IF;
END;
$migration$;
