-- Replace non-leaf parent category 171957 (rejected by eBay Seller Hub with Error 87) with active leaf category 164 (CPUs/Prozessoren).
UPDATE ebay_items
SET category_id = '164', updated_at = now()
WHERE category_id = '171957';
