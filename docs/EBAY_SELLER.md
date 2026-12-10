# eBay Seller Studio

Full-stack integration of the `ebay-seller` listing toolkit into the **Tools** monorepo (**Rust/Axum** backend + **Next.js 16** frontend + **PostgreSQL** persistence).

## Features

1. **AI Vision Photo Intake & Cloud Image Hosting (`POST /api/tools/ebay/analyze`)**
   - Upload product photos into temporary backend hosting (`POST /api/tools/ebay/images`) with configurable TTL (default 7 days), configure **ImgBB Cloud Upload** or a **Public Base URL** in **Settings & Keys**, or paste **Google Drive / Dropbox / ImgBB share links** (auto-normalized to direct HTTPS URLs such as `https://lh3.googleusercontent.com/d/<FILE_ID>`).
   - Split multi-article photos into grids (`split`) or crop by fractional `[0..1]` / pixel coordinates (`crop`), or rotate upside-down/sideways photos (`rotate`).
   - Connect any **OpenAI-compatible Vision API** (OpenAI `gpt-4o-mini`, Google Gemini OpenAI-compat, OpenRouter, or local Ollama) to detect articles, draft SEO titles (<=80 chars), write HTML descriptions, propose prices, and extract item specifics.
2. **Visual Preview Cards, Compact Grid & Editable Table**
   - **Preview Cards**: Photo carousel (`object-contain` un-cropped gallery), price + auction start bid, condition/format badges, validation pills, clickable per-item shipping tariff picker (`ShippingPicker`), and sanitized HTML description preview.
   - **Compact Grid (`ListingGridView`)**: Dense multi-article grid displaying 4–6+ articles simultaneously with thumbnail, photo count, price, and inline shipping selector.
   - **Editable Table (`ListingTableView`)**: Batch inline table with thumbnails, format button toggles, and inline shipping picker, plus a portaled **Listing Editor Modal** with a visual Multi-Photo Gallery Strip (make `#1` primary / rotate / remove / multi-file upload / paste cloud links), clickable Format/Condition/Shipping buttons, live eBay Category Search, Category Rules inspection, and eBay Browse API Price Check.
3. **Single Source of Truth: Shipping Catalogue & PostgreSQL Schema**
   - `GET /api/tools/ebay/options?marketplace=EBAY_DE` (implemented in `backend/src/tools/ebay/options.rs`, mirrored only as initial fallback in `frontend/lib/ebayOptions.ts`) serves all constrained options: German parcel tariffs (`DE_Pickup €0.00`, `DE_DeutschePostBrief €1.80`, `DE_DPBuecherWarensendung €2.55`, `DE_DHLPackchen €4.19`, `DE_HermesPaket €4.89`, `DE_DHLPaket €6.19–€19.99`), US/GB presets, conditions, formats, durations, dispatch days, and TTLs.
   - Connected PostgreSQL tables (`20261209001` through `20261210005` migrations): `ebay_items` (including per-item `shipping_service` / `shipping_cost`), `ebay_user_settings` (including encrypted `image_host_api_key_enc`, `image_host_provider`, `image_host_public_url`), `ebay_temp_images`, `ebay_category_rules`, and `user_api_tokens`.
4. **Rule Validation & Dual Publishing Paths**
   - **CSV Export (`POST /api/tools/ebay/export-csv`)**: UTF-8 BOM Seller Hub bulk-upload CSV (`Add` and `Revise`) using per-item shipping when set (falling back to account defaults), `ShippingService-1:Priority=1`, automatic pickup pairing (`ShippingType=Flat` with `ShippingService-1:Option=DE_SonstigeDomestic` Priority `1` + `ShippingService-2:Option=DE_Pickup` `0.00` Priority `2` so Seller Hub never rejects `err:216309`), leaf category IDs (e.g. `164` with `Prozessormodell`, never parent `171957`), automatic `C:Marke`/`C:Modell` (`Markenlos` fallback), pipe sanitization + single-value aspect clamping + report importer (`POST /api/tools/ebay/import-results`) so live listings are never duplicated.
   - **Direct Sell Inventory API (`POST /api/tools/ebay/publish`)**: Enabled automatically when user OAuth (`refresh_token`) and eBay Business Policies (`fulfillment`, `payment`, `return`) are configured; enforces the same brand/aspect/leaf-category/public-image guards, sets `auctionStartPrice` for auctions, and persists `listing_id` and `offer_id` directly to PostgreSQL.
5. **Remote AI Agent REST API, Skill & Personal Access Tokens (PAT)**
   - Generate scoped Bearer tokens (`tools_pat_...`, stored as SHA-256 hashes) in **Settings & Keys** so AI agents on any device can drive the entire pipeline.
   - Machine-readable discovery: `GET /api/tools/ebay/agent-guide` and `GET /api/tools/ebay/options`.
   - Repository skill: [`.claude/skills/ebay-seller/SKILL.md`](../.claude/skills/ebay-seller/SKILL.md).

## Security

- **Per-user isolation**: All catalog, temporary image management, settings, and PAT queries filter by `user_id` via `AuthenticatedUser`.
- **Encrypted secret storage**: eBay client secrets, refresh tokens, and LLM API keys are encrypted at rest with **AES-256-GCM** (`EBAY_ENCRYPTION_KEY`) and never returned in `GET /api/tools/ebay/settings`.
- **SSRF protection**: External image checks only allow `https://` and block loopback, private, link-local, and cloud metadata IPs/hosts.
- **XSS protection**: Listing HTML descriptions are sanitized with a strict allowlist (`frontend/lib/sanitizeHtml.ts`) before preview rendering.

## Environment Variables

| Variable | Purpose | Default |
|---|---|---|
| `EBAY_ENCRYPTION_KEY` | Secret used to derive the AES-256-GCM key for stored API keys | Falls back to `SESSION_SECRET` or dev seed |
| `PUBLIC_BASE_URL` | Public base URL for `publicUrl` returned on temp image uploads | Derived from `Host` header or relative path |
| `EBAY_CLIENT_ID` / `EBAY_CLIENT_SECRET` | Optional server-level read-only app credentials for Taxonomy/Browse lookups | Unset |

## Remote AI Agent Quickstart

```bash
# 1. Discover endpoints and canonical shipping tariffs
curl -s http://localhost:3002/api/tools/ebay/agent-guide | jq
curl -s "http://localhost:3002/api/tools/ebay/options?marketplace=EBAY_DE" | jq

# 2. Upload a product photo (receives { id, publicUrl })
curl -s -X POST http://localhost:3001/api/tools/ebay/images \
  -H "Authorization: Bearer tools_pat_..." \
  -F "file=@article.jpg"

# 3. Analyze photo with configured Vision LLM
curl -s -X POST http://localhost:3001/api/tools/ebay/analyze \
  -H "Authorization: Bearer tools_pat_..." \
  -H "Content-Type: application/json" \
  -d '{"tempImageIds":["<IMAGE_ID>"],"language":"de"}'

# 4. Save item, validate, and export Seller Hub CSV
curl -s -X POST http://localhost:3001/api/tools/ebay/export-csv \
  -H "Authorization: Bearer tools_pat_..." \
  -H "Content-Type: application/json" \
  -d '{"action":"Add"}' -o ebay_seller_hub_listings.csv
```
