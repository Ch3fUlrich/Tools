ALTER TABLE ebay_temp_images
    ADD COLUMN IF NOT EXISTS storage_path TEXT;
