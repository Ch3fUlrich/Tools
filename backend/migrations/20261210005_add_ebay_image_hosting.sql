-- Allow per-user cloud/public image hosting settings (ImgBB API key, custom public base URL, or Google Drive links)
ALTER TABLE ebay_user_settings
    ADD COLUMN IF NOT EXISTS image_host_provider TEXT NOT NULL DEFAULT 'local';

ALTER TABLE ebay_user_settings
    ADD COLUMN IF NOT EXISTS image_host_public_url TEXT NOT NULL DEFAULT '';

ALTER TABLE ebay_user_settings
    ADD COLUMN IF NOT EXISTS image_host_api_key_enc TEXT;
