use super::{
    validation::resolve_condition, CategoryRules, EbayItem, EbaySellerConfig, ListingStatus,
    ValidationIssue,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

pub const BASE_COLUMNS: &[&str] = &[
    "CustomLabel",
    "*Category",
    "*Title",
    "*Format",
    "*Duration",
    "*StartPrice",
    "*Quantity",
    "*ConditionID",
    "Location",
    "PostalCode",
    "DispatchTimeMax",
    "ShippingType",
    "ShippingService-1:Option",
    "ShippingService-1:Cost",
    "ReturnsAcceptedOption",
    "PicURL",
    "*Description",
];

pub const ASPECT_PREFIX: &str = "C:";
pub const VALUE_SEPARATOR: &str = "|";
pub const ACTION_ADD: &str = "Add";
pub const ACTION_REVISE: &str = "Revise";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CsvExportOutput {
    pub csv_content: String,
    pub skus: Vec<String>,
    pub columns: usize,
    pub issues: Vec<ValidationIssue>,
}

pub fn action_column(config: &EbaySellerConfig) -> String {
    format!(
        "*Action(SiteID={}|Country={}|Currency={}|Version=1193|CC=UTF-8)",
        config.site_name(),
        config.country_code(),
        config.currency()
    )
}

pub fn aspect_columns(items: &[EbayItem]) -> Vec<String> {
    let mut usage: HashMap<String, usize> = HashMap::new();
    for item in items {
        for name in item.aspects.keys() {
            *usage.entry(name.clone()).or_insert(0) += 1;
        }
    }
    let mut names: Vec<String> = usage.keys().cloned().collect();
    names.sort_by(|a, b| {
        let count_cmp = usage[b].cmp(&usage[a]);
        count_cmp.then_with(|| a.cmp(b))
    });
    names
}

pub fn export_csv(
    items: &[EbayItem],
    config: &EbaySellerConfig,
    rules_by_cat: &BTreeMap<String, CategoryRules>,
    action: &str,
) -> Result<CsvExportOutput, String> {
    let action = if action == ACTION_REVISE { ACTION_REVISE } else { ACTION_ADD };
    let aspects = aspect_columns(items);
    let mut headers = Vec::new();
    headers.push(action_column(config));
    if action == ACTION_REVISE {
        headers.push("ItemID".to_string());
    }
    for col in BASE_COLUMNS {
        headers.push((*col).to_string());
    }
    for aspect in &aspects {
        headers.push(format!("{ASPECT_PREFIX}{aspect}"));
    }

    let mut wtr = csv::Writer::from_writer(Vec::new());
    wtr.write_record(&headers).map_err(|e| format!("CSV header write failed: {e}"))?;

    let mut issues = Vec::new();
    let mut skus = Vec::with_capacity(items.len());

    for item in items {
        let choice = resolve_condition(item, rules_by_cat.get(&item.category_id));
        if let Some(issue) = choice.issue {
            issues.push(issue);
        }
        skus.push(item.sku.clone());

        let duration =
            if item.is_auction() { config.auction_days.to_string() } else { "GTC".to_string() };
        let ship_svc = item
            .shipping_service
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&config.shipping_service);
        let ship_cost = item.shipping_cost.unwrap_or(config.shipping_cost).max(0.0);

        let mut row = Vec::with_capacity(headers.len());
        row.push(action.to_string());
        if action == ACTION_REVISE {
            row.push(item.ebay_item_id.clone());
        }
        row.extend([
            item.sku.clone(),
            item.category_id.clone(),
            item.title.clone(),
            item.listing_format.clone(),
            duration,
            format!("{:.2}", item.listing_price()),
            item.quantity.to_string(),
            choice.condition_id,
            config.item_location.clone(),
            config.postal_code.clone(),
            config.dispatch_days.to_string(),
            "Flat".to_string(),
            ship_svc.to_string(),
            format!("{ship_cost:.2}"),
            config.returns_option.clone(),
            item.image_urls.join(VALUE_SEPARATOR),
            item.description.clone(),
        ]);

        for aspect in &aspects {
            let joined =
                item.aspects.get(aspect).map(|vals| vals.join(VALUE_SEPARATOR)).unwrap_or_default();
            row.push(joined);
        }

        wtr.write_record(&row).map_err(|e| format!("CSV row write failed: {e}"))?;
    }

    let bytes = wtr.into_inner().map_err(|e| format!("CSV flush failed: {e}"))?;
    let body = String::from_utf8(bytes).map_err(|e| format!("CSV UTF-8 error: {e}"))?;
    // Prepend UTF-8 BOM so Excel and eBay Seller Hub parse German umlauts reliably.
    let csv_content = format!("\u{FEFF}{body}");

    Ok(CsvExportOutput { csv_content, skus, columns: headers.len(), issues })
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedReportRecord {
    pub sku: String,
    pub status: ListingStatus,
    pub item_id: String,
    pub message: String,
    pub reported_at: String,
}

fn clean_error_message(raw: &str) -> String {
    let head = raw.split('|').next().unwrap_or(raw).trim();
    head.strip_prefix("Error - ").unwrap_or(head).trim().to_string()
}

pub fn parse_seller_hub_report(csv_bytes: &[u8]) -> Result<Vec<ImportedReportRecord>, String> {
    let text =
        std::str::from_utf8(csv_bytes).map_err(|_| "Report CSV is not valid UTF-8".to_string())?;
    let text = text.strip_prefix('\u{FEFF}').unwrap_or(text);

    let mut rdr = csv::ReaderBuilder::new().has_headers(true).from_reader(text.as_bytes());
    let headers = rdr.headers().map_err(|e| format!("Failed to read CSV headers: {e}"))?.clone();

    let status_idx = headers
        .iter()
        .position(|h| h.trim() == "Status")
        .ok_or_else(|| "Not a Seller Hub upload report: 'Status' column missing".to_string())?;
    let label_idx = headers.iter().position(|h| h.trim() == "CustomLabel");
    let item_id_idx = headers.iter().position(|h| h.trim() == "ItemID");
    let error_idx = headers.iter().position(|h| h.trim() == "ErrorMessage");

    let timestamp = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let mut records = Vec::new();

    for row_res in rdr.records() {
        let row = row_res.map_err(|e| format!("Failed to parse CSV row: {e}"))?;
        let sku = label_idx.and_then(|i| row.get(i)).unwrap_or("").trim();
        if sku.is_empty() {
            continue;
        }
        let status_raw = row.get(status_idx).unwrap_or("").trim().to_ascii_lowercase();
        let status = if status_raw == "success" || status_raw == "warning" {
            ListingStatus::Listed
        } else {
            ListingStatus::Failed
        };
        let item_id = item_id_idx.and_then(|i| row.get(i)).unwrap_or("").trim().to_string();
        let message = if status == ListingStatus::Failed {
            clean_error_message(error_idx.and_then(|i| row.get(i)).unwrap_or(""))
        } else {
            String::new()
        };

        records.push(ImportedReportRecord {
            sku: sku.to_string(),
            status,
            item_id,
            message,
            reported_at: timestamp.clone(),
        });
    }

    Ok(records)
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct PythonCatalogItem {
    pub sku: String,
    pub title: String,
    #[serde(default)]
    pub title_en: String,
    #[serde(deserialize_with = "deserialize_string_or_int")]
    pub category_id: String,
    pub price: f64,
    #[serde(default)]
    pub start_price: Option<f64>,
    #[serde(default = "default_fmt")]
    pub listing_format: String,
    #[serde(default = "default_qty")]
    pub quantity: i32,
    pub condition: String,
    #[serde(default)]
    pub condition_description: String,
    #[serde(default)]
    pub brand: String,
    #[serde(default)]
    pub model: String,
    #[serde(default)]
    pub aspects: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub images: Vec<String>,
    #[serde(default)]
    pub image_urls: Vec<String>,
}

fn default_fmt() -> String {
    "Auction".to_string()
}

fn default_qty() -> i32 {
    1
}

fn deserialize_string_or_int<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum StrOrInt {
        Str(String),
        Int(i64),
        Uint(u64),
    }
    match StrOrInt::deserialize(deserializer)? {
        StrOrInt::Str(s) => Ok(s),
        StrOrInt::Int(n) => Ok(n.to_string()),
        StrOrInt::Uint(n) => Ok(n.to_string()),
    }
}

pub fn link_drive_images(
    items: &mut [EbayItem],
    drive_file_ids: &BTreeMap<String, String>,
) -> Vec<String> {
    let mut missing = Vec::new();
    for item in items.iter_mut() {
        if item.images.is_empty() {
            continue;
        }
        let mut urls = Vec::new();
        for img_name in &item.images {
            if let Some(file_id) = drive_file_ids.get(img_name) {
                if !file_id.trim().is_empty() {
                    urls.push(format!("https://lh3.googleusercontent.com/d/{}", file_id.trim()));
                }
            } else {
                missing.push(format!("{}: {img_name}", item.sku));
            }
        }
        if !urls.is_empty() {
            item.image_urls = urls;
        }
    }
    missing
}

pub fn parse_python_catalog_json(
    catalog_json: &str,
    drive_images_json: Option<&str>,
) -> Result<(Vec<EbayItem>, Vec<String>), String> {
    let raw_items: Vec<PythonCatalogItem> = serde_json::from_str(catalog_json)
        .map_err(|e| format!("Invalid items_catalog JSON: {e}"))?;

    let mut seen_skus = std::collections::HashSet::new();
    let mut items = Vec::with_capacity(raw_items.len());
    for r in raw_items {
        if !seen_skus.insert(r.sku.clone()) {
            return Err(format!("Duplicate SKU in catalog JSON: {}", r.sku));
        }
        items.push(EbayItem {
            sku: r.sku,
            title: r.title,
            title_en: r.title_en,
            category_id: r.category_id,
            price: r.price,
            start_price: r.start_price,
            listing_format: r.listing_format,
            quantity: r.quantity,
            condition: r.condition,
            condition_description: r.condition_description,
            brand: r.brand,
            model: r.model,
            aspects: r.aspects,
            description: r.description,
            images: r.images,
            image_urls: r.image_urls,
            shipping_service: None,
            shipping_cost: None,
            verified: false,
            listing_status: ListingStatus::Pending,
            ebay_item_id: String::new(),
            ebay_offer_id: String::new(),
            status_message: String::new(),
            reported_at: None,
        });
    }

    let missing = if let Some(drive_json) = drive_images_json.filter(|s| !s.trim().is_empty()) {
        let drive_map: BTreeMap<String, String> = serde_json::from_str(drive_json)
            .map_err(|e| format!("Invalid drive_images JSON: {e}"))?;
        link_drive_images(&mut items, &drive_map)
    } else {
        Vec::new()
    };

    Ok((items, missing))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_item(sku: &str, format: &str) -> EbayItem {
        let mut aspects = BTreeMap::new();
        aspects.insert("Marke".to_string(), vec!["Dell".to_string()]);
        aspects.insert("Besonderheiten".to_string(), vec!["USB-C".to_string(), "HDMI".to_string()]);
        EbayItem {
            sku: sku.to_string(),
            title: "Dell Dock WD19".to_string(),
            title_en: String::new(),
            category_id: "175690".to_string(),
            price: 49.99,
            start_price: Some(24.99),
            listing_format: format.to_string(),
            quantity: 1,
            condition: "USED_EXCELLENT".to_string(),
            condition_description: String::new(),
            brand: "Dell".to_string(),
            model: "WD19".to_string(),
            aspects,
            description: "<p>Funktioniert einwandfrei.</p>".to_string(),
            images: vec!["dock.jpg".to_string()],
            image_urls: vec!["https://lh3.googleusercontent.com/d/FILE1".to_string()],
            shipping_service: None,
            shipping_cost: None,
            verified: false,
            listing_status: ListingStatus::Pending,
            ebay_item_id: "1234567890".to_string(),
            ebay_offer_id: String::new(),
            status_message: String::new(),
            reported_at: None,
        }
    }

    #[test]
    fn test_export_csv_add_and_revise_with_bom() {
        let items =
            vec![test_item("DELL-WD19", "Auction"), test_item("DELL-WD19-FP", "FixedPrice")];
        let cfg = EbaySellerConfig::default();
        let rules = BTreeMap::new();

        let add_res = export_csv(&items, &cfg, &rules, ACTION_ADD).unwrap();
        assert!(add_res.csv_content.starts_with('\u{FEFF}'));
        assert!(add_res
            .csv_content
            .contains("*Action(SiteID=Germany|Country=DE|Currency=EUR|Version=1193|CC=UTF-8)"));
        assert!(add_res.csv_content.contains("C:Marke"));
        assert!(add_res.csv_content.contains("USB-C|HDMI"));
        assert!(add_res.csv_content.contains(",7,24.99,"));
        assert!(add_res.csv_content.contains(",GTC,49.99,"));

        let rev_res = export_csv(&items, &cfg, &rules, ACTION_REVISE).unwrap();
        assert!(rev_res.csv_content.contains(",ItemID,CustomLabel"));
        assert!(rev_res.csv_content.contains("Revise,1234567890,DELL-WD19"));
    }

    #[test]
    fn test_parse_seller_hub_report() {
        let csv_data = "\u{FEFF}Action,Status,CustomLabel,ItemID,ErrorMessage\n\
            Add,Success,SKU-1,111222333,\n\
            Add,Warning,SKU-2,444555666,Payment hold notice\n\
            Add,Failure,SKU-3,,Error - Missing aspect | Extra details\n\
            Add,Failure,,,\n";
        let records = parse_seller_hub_report(csv_data.as_bytes()).unwrap();
        assert_eq!(records.len(), 3);
        assert_eq!(records[0].status, ListingStatus::Listed);
        assert_eq!(records[0].item_id, "111222333");
        assert_eq!(records[1].status, ListingStatus::Listed);
        assert_eq!(records[2].status, ListingStatus::Failed);
        assert_eq!(records[2].message, "Missing aspect");
    }

    #[test]
    fn test_parse_seller_hub_report_missing_status_fails() {
        let res = parse_seller_hub_report(b"CustomLabel,ItemID\nSKU-1,123\n");
        assert!(res.is_err());
    }

    #[test]
    fn test_parse_python_catalog_and_drive_link() {
        let catalog = r#"[{"sku":"S1","title":"Test","category_id":12345,"price":10.5,"condition":"USED_GOOD","images":["a.jpg","missing.jpg"]}]"#;
        let drive = r#"{"a.jpg":"DRIVE_ID_1"}"#;
        let (items, missing) = parse_python_catalog_json(catalog, Some(drive)).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].category_id, "12345");
        assert_eq!(items[0].image_urls, vec!["https://lh3.googleusercontent.com/d/DRIVE_ID_1"]);
        assert_eq!(missing, vec!["S1: missing.jpg"]);

        let dup = r#"[{"sku":"S1","title":"A","category_id":"1","price":5,"condition":"NEW"},{"sku":"S1","title":"B","category_id":"1","price":5,"condition":"NEW"}]"#;
        assert!(parse_python_catalog_json(dup, None).is_err());
    }

    #[test]
    fn test_export_csv_per_item_shipping_override() {
        let mut pickup_item = test_item("BIKE-1", "Auction");
        pickup_item.shipping_service = Some("DE_Pickup".to_string());
        pickup_item.shipping_cost = Some(0.0);

        let default_item = test_item("PART-1", "FixedPrice");
        let cfg = EbaySellerConfig::default();
        let out = export_csv(&[pickup_item, default_item], &cfg, &BTreeMap::new(), ACTION_ADD)
            .expect("csv export succeeds");
        assert!(out.csv_content.contains(",DE_Pickup,0.00,"));
        assert!(out.csv_content.contains(",DE_DHLPaket,5.49,"));
    }
}
