ALTER TABLE IF EXISTS service_areas ADD COLUMN IF NOT EXISTS zones jsonb;
ALTER TABLE IF EXISTS addresses ADD COLUMN IF NOT EXISTS delivery_point jsonb;
