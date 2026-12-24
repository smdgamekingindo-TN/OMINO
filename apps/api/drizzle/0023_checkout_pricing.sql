CREATE TABLE IF NOT EXISTS checkout_pricing_events (
  id serial PRIMARY KEY,
  configuration_id uuid REFERENCES pricing_config_history(id),
  changed_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
