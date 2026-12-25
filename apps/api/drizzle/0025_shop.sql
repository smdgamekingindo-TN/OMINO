CREATE TABLE IF NOT EXISTS shop_revisions (
  id serial PRIMARY KEY,
  configuration text NOT NULL,
  changed_by text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);
