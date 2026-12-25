-- Startup-safe receipt table for installations that predate per-user reads.
-- Do not replay the historical 0011 update of global notification flags.
CREATE TABLE IF NOT EXISTS notification_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_reads_user_notification_unique UNIQUE (user_id, notification_id)
);
