---
name: ebay-seller
description: >
  Operate the Tools repository's eBay Seller Studio full-stack workspace locally or remotely
  using a Personal Access Token (tools_pat_...) and the Axum REST API. Supports discovering
  canonical marketplace options and shipping tariffs (/options), uploading and cropping/splitting
  multiple product photos, AI Vision article detection, eBay category/price research, catalog
  CRUD with per-item shipping presets, validation, Seller Hub UTF-8 BOM CSV export, and
  direct eBay Sell Inventory API publishing.
---

# eBay Seller Studio — AI Agent Skill & Navigation Guide

Use this skill whenever asked to stage photos, detect or draft eBay listings, assign German/US/UK shipping tariffs, validate a catalog, export an eBay Seller Hub CSV, or publish listings through the `Tools` repository's eBay Seller Studio.

## Architecture & Single Source of Truth

| Layer | Location | Purpose |
|---|---|---|
| DB schema | `backend/migrations/20261209001_create_ebay_seller_tables.sql`, `20261209002_add_ebay_item_shipping.sql` | PostgreSQL persistence (`user_api_tokens`, `ebay_user_settings`, `ebay_items`, `ebay_category_rules`, `ebay_temp_images`) |
| Canonical options | `backend/src/tools/ebay/options.rs` | Single source of truth for shipping presets (`DE_Pickup`, `DE_DeutschePostBrief`, `DE_DeutschePostWarensendung`, `DE_DHLPaeckchen`, `DE_HermesPaket`, `DE_DHLPaket`, US/GB tariffs), conditions, formats, durations |
| Pure business logic | `backend/src/tools/ebay/{mod,crypto,validation,csv_export,images,ebay_client,llm_vision}.rs` | AES-256-GCM credential encryption, SHA-256 PAT tokens, Seller Hub CSV (`Add`/`Revise`), SSRF-safe image staging/crop/split, Vision LLM client |
| HTTP API | `backend/src/api/ebay.rs` & `backend/src/app.rs` | Axum handlers accepting `sid` session cookies or `Authorization: Bearer tools_pat_<token>` |
| Frontend UI | `frontend/components/tools/ebay/` | Preview Cards, Compact Multi-Article Grid (`ListingGridView`), Editable Table, `ShippingPicker`, Portal Editor Modal, `AiPhotoIntake`, Settings & PATs, Agent Guide |
| Frontend API & Types | `frontend/lib/api/ebay.ts` (re-exported by `frontend/lib/api/client.ts`), `frontend/lib/types/ebay.ts`, `frontend/lib/ebayOptions.ts` | Single frontend API entrypoint and fallback catalogue matching `options.rs` |

## Authentication for Remote Agents (PAT)

1. In the web UI, sign in and open **eBay Seller Studio → Settings & Keys → Personal Access Tokens**.
2. Generate a token (`tools_pat_<random>`). It is shown once; only its SHA-256 hash is stored in PostgreSQL (`user_api_tokens`).
3. Send every request with:
   ```
   Authorization: Bearer tools_pat_<your-token>
   ```

## Step-by-Step Remote Agent Workflow

### 1. Discover Live Endpoints & Canonical Shipping/Option Catalogue (Public)
```bash
curl -s http://localhost:3002/api/tools/ebay/agent-guide
curl -s "http://localhost:3002/api/tools/ebay/options?marketplace=EBAY_DE"
```
Never invent shipping service codes or prices manually — read them from `shippingPresets` in `/api/tools/ebay/options` (e.g., `DE_Pickup` `€0.00`, `DE_DeutschePostBrief` `€1.80`, `DE_DeutschePostWarensendung` `€2.55`, `DE_DHLPaeckchen` `€4.19`, `DE_HermesPaket` `€4.89`, `DE_DHLPaket` `€6.19`/`€7.69`/`€10.49`/`€19.99`).

### 2. Upload Multiple Product Photos per Article
Upload each angle cleanly via multipart form or base64 JSON (`<= 10 MB`; resized/hosted temporarily with configurable `ttlHours`):
```bash
curl -s -X POST http://localhost:3002/api/tools/ebay/images \
  -H "Authorization: Bearer $PAT" \
  -F "ttlHours=168" \
  -F "file=@angle1.jpg"
```
Collect ALL returned `publicUrl` values in order into the item's `imageUrls` array (`#1` = main gallery photo, remaining URLs = extra angles, up to 24).
- If a single photo contains multiple items, call `POST /api/tools/ebay/images/{id}/split` (`{"cols":2,"rows":2}`) or `POST /api/tools/ebay/images/{id}/crop`.

### 3. Research & Draft Listings
- Optional server-side AI Vision drafting: `POST /api/tools/ebay/analyze` with `{"tempImageIds": [...], "hint": "...", "language": "de"}`.
- Search live categories (if eBay App credentials are configured): `GET /api/tools/ebay/categories/search?q=...` and `GET /api/tools/ebay/categories/{id}/rules`.
- Check market prices: `POST /api/tools/ebay/price-check` with `{"query": "...", "categoryId": "..."}`.

### 4. Upsert Items into Catalog (with Per-Item Shipping Preset)
```bash
curl -s -X POST http://localhost:3002/api/tools/ebay/items \
  -H "Authorization: Bearer $PAT" \
  -H "Content-Type: application/json" \
  -d '{
    "sku": "GIANT-CONTACT-SWITCH",
    "title": "Giant Contact Switch Vario Sattelstütze Dropper Post inkl. Anleitung",
    "categoryId": "177824",
    "price": 75.0,
    "startPrice": 45.0,
    "listingFormat": "Auction",
    "quantity": 1,
    "condition": "USED_EXCELLENT",
    "shippingService": "DE_DHLPaket",
    "shippingCost": 6.19,
    "aspects": {"Produktart": ["Teleskopsattelstütze"], "Farbe": ["Schwarz"]},
    "description": "<p>Original Giant Contact Switch...</p>",
    "imageUrls": ["https://.../img1", "https://.../img2"]
  }'
```
Keep titles `<= 80` chars, sanitize descriptions to safe HTML (`<p>`, `<ul>`, `<li>`, `<strong>`, `<br />`), and attach all angle photos in `imageUrls`.

### 5. Validate, Export Seller Hub CSV, Import Report, or Publish
- **Validate all**: `POST /api/tools/ebay/validate` `{}` (must return `"errorCount": 0`).
- **Export Seller Hub CSV (UTF-8 BOM)**: `POST /api/tools/ebay/export-csv` `{"action": "Add", "force": false}` — per-item `shippingService` and `shippingCost` override account defaults in each CSV row.
- **Import Seller Hub result CSV**: `POST /api/tools/ebay/import-results` (`{"csvText": "..."}`) so listed SKUs are marked `listed` and never duplicated.
- **Direct Publish (requires user OAuth + policies)**: `POST /api/tools/ebay/publish` (`{"skus": []}`).

## Safety & Repository Rules
- Never log, commit, or echo `tools_pat_*` tokens, eBay OAuth secrets, Vision LLM keys, or `.env`.
- Never place personal photos inside the git working tree or `/tmp` workspace.
- Always run `test-and-lint` checks before committing.
