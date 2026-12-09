-- Migration: Create eBay Seller tables and Personal Access Tokens (PATs) for remote AI agents

CREATE TABLE IF NOT EXISTS user_api_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    token_prefix TEXT NOT NULL,
    last_used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_api_tokens_user_id ON user_api_tokens (user_id);

CREATE TABLE IF NOT EXISTS ebay_user_settings (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    environment TEXT NOT NULL DEFAULT 'PRODUCTION',
    marketplace_id TEXT NOT NULL DEFAULT 'EBAY_DE',
    item_location TEXT NOT NULL DEFAULT 'Deutschland',
    postal_code TEXT NOT NULL DEFAULT '10115',
    dispatch_days INT NOT NULL DEFAULT 3,
    shipping_service TEXT NOT NULL DEFAULT 'DE_DHLPaket',
    shipping_cost NUMERIC(10, 2) NOT NULL DEFAULT 5.49,
    returns_option TEXT NOT NULL DEFAULT 'ReturnsNotAccepted',
    auction_days INT NOT NULL DEFAULT 7,
    merchant_location_key TEXT NOT NULL DEFAULT 'default_warehouse',
    fulfillment_policy_id TEXT,
    payment_policy_id TEXT,
    return_policy_id TEXT,
    ebay_client_id_enc TEXT,
    ebay_client_secret_enc TEXT,
    ebay_refresh_token_enc TEXT,
    ebay_redirect_uri TEXT,
    llm_base_url TEXT,
    llm_model TEXT,
    llm_api_key_enc TEXT,
    drive_folder_hint TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ebay_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sku TEXT NOT NULL,
    title TEXT NOT NULL,
    title_en TEXT NOT NULL DEFAULT '',
    category_id TEXT NOT NULL,
    price NUMERIC(10, 2) NOT NULL,
    start_price NUMERIC(10, 2),
    listing_format TEXT NOT NULL DEFAULT 'Auction',
    quantity INT NOT NULL DEFAULT 1,
    condition TEXT NOT NULL,
    condition_description TEXT NOT NULL DEFAULT '',
    brand TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    aspects JSONB NOT NULL DEFAULT '{}'::jsonb,
    description TEXT NOT NULL DEFAULT '',
    images JSONB NOT NULL DEFAULT '[]'::jsonb,
    image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
    listing_status TEXT NOT NULL DEFAULT 'pending',
    ebay_item_id TEXT NOT NULL DEFAULT '',
    ebay_offer_id TEXT NOT NULL DEFAULT '',
    status_message TEXT NOT NULL DEFAULT '',
    reported_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, sku)
);

CREATE INDEX IF NOT EXISTS idx_ebay_items_user_updated ON ebay_items (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ebay_category_rules (
    marketplace_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    rules JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (marketplace_id, category_id)
);

CREATE TABLE IF NOT EXISTS ebay_temp_images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    public_token TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    content_type TEXT NOT NULL DEFAULT 'image/jpeg',
    width INT NOT NULL,
    height INT NOT NULL,
    bytes BYTEA NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ebay_temp_images_user_id ON ebay_temp_images (user_id);
CREATE INDEX IF NOT EXISTS idx_ebay_temp_images_expires_at ON ebay_temp_images (expires_at);
