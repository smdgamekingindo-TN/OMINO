ALTER TABLE IF EXISTS pricing_config_history
  ADD COLUMN IF NOT EXISTS per_km_paise integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS included_meters integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS per_item_paise integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS included_items integer NOT NULL DEFAULT 0;
