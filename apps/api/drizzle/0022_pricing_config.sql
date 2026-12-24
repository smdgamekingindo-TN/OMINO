CREATE TABLE IF NOT EXISTS pricing_config_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_fee_paise integer NOT NULL CHECK (delivery_fee_paise BETWEEN 0 AND 100000),
  handling_fee_paise integer NOT NULL CHECK (handling_fee_paise BETWEEN 0 AND 100000),
  small_cart_fee_paise integer NOT NULL CHECK (small_cart_fee_paise BETWEEN 0 AND 100000),
  free_delivery_threshold_paise integer NOT NULL CHECK (free_delivery_threshold_paise BETWEEN 0 AND 10000000),
  small_cart_threshold_paise integer NOT NULL CHECK (small_cart_threshold_paise BETWEEN 0 AND 10000000),
  changed_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pricing_config_history_created_idx ON pricing_config_history (created_at DESC, id DESC);
