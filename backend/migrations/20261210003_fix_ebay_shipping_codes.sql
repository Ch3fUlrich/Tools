-- Replace deprecated/misspelled German shipping service codes with valid eBay Trading API / Seller Hub values.
UPDATE ebay_items
SET shipping_service = 'DE_DHLPackchen', updated_at = now()
WHERE shipping_service = 'DE_DHLPaeckchen';

UPDATE ebay_items
SET shipping_service = 'DE_DPBuecherWarensendung', updated_at = now()
WHERE shipping_service = 'DE_DeutschePostWarensendung';

UPDATE ebay_user_settings
SET shipping_service = 'DE_DHLPackchen', updated_at = now()
WHERE shipping_service = 'DE_DHLPaeckchen';

UPDATE ebay_user_settings
SET shipping_service = 'DE_DPBuecherWarensendung', updated_at = now()
WHERE shipping_service = 'DE_DeutschePostWarensendung';
