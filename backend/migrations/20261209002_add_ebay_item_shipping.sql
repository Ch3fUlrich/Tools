-- Add optional per-item shipping override columns to ebay_items so each listing
-- can carry its own preset shipping service & cost (or inherit user defaults).
ALTER TABLE ebay_items ADD COLUMN IF NOT EXISTS shipping_service TEXT;
ALTER TABLE ebay_items ADD COLUMN IF NOT EXISTS shipping_cost DOUBLE PRECISION;
