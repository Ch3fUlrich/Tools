pub mod crypto;
pub mod csv_export;
pub mod ebay_client;
pub mod images;
pub mod llm_vision;
pub mod options;
pub mod validation;

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const TITLE_MAX_LENGTH: usize = 80;
pub const MAX_IMAGES: usize = 24;
pub const DEFAULT_TEMP_IMAGE_TTL_HOURS: i64 = 168; // 7 days

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ListingStatus {
    Pending,
    Listed,
    Failed,
}

impl ListingStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Listed => "listed",
            Self::Failed => "failed",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "listed" => Self::Listed,
            "failed" => Self::Failed,
            _ => Self::Pending,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EbayItem {
    pub sku: String,
    pub title: String,
    #[serde(default)]
    pub title_en: String,
    pub category_id: String,
    pub price: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_price: Option<f64>,
    #[serde(default = "default_listing_format")]
    pub listing_format: String,
    #[serde(default = "default_quantity")]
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shipping_service: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shipping_cost: Option<f64>,
    #[serde(default)]
    pub verified: bool,
    #[serde(default = "default_listing_status")]
    pub listing_status: ListingStatus,
    #[serde(default)]
    pub ebay_item_id: String,
    #[serde(default)]
    pub ebay_offer_id: String,
    #[serde(default)]
    pub status_message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reported_at: Option<String>,
}

fn default_listing_format() -> String {
    "Auction".to_string()
}

fn default_quantity() -> i32 {
    1
}

fn default_listing_status() -> ListingStatus {
    ListingStatus::Pending
}

impl EbayItem {
    pub fn is_auction(&self) -> bool {
        self.listing_format == "Auction"
    }

    pub fn listing_price(&self) -> f64 {
        if self.is_auction() {
            self.start_price.unwrap_or(self.price)
        } else {
            self.price
        }
    }

    pub fn condition_id(&self) -> Option<&'static str> {
        condition_id_for(&self.condition)
    }

    pub fn condition_ids_in_preference_order(&self) -> Vec<&'static str> {
        let Some(preferred) = self.condition_id() else {
            return Vec::new();
        };
        let mut out = vec![preferred];
        for fb in condition_fallbacks_for(preferred) {
            out.push(fb);
        }
        out
    }
}

pub fn condition_id_for(condition: &str) -> Option<&'static str> {
    match condition.trim() {
        "NEW" => Some("1000"),
        "NEW_OTHER" => Some("1500"),
        "SELLER_REFURBISHED" => Some("2500"),
        "LIKE_NEW" => Some("2750"),
        "USED_EXCELLENT" | "USED_VERY_GOOD" | "USED_GOOD" | "USED_ACCEPTABLE" => Some("3000"),
        "FOR_PARTS_OR_NOT_WORKING" => Some("7000"),
        _ => None,
    }
}

pub fn condition_fallbacks_for(condition_id: &str) -> &'static [&'static str] {
    match condition_id {
        "1000" => &["1500"],
        "1500" => &["1000", "3000"],
        "2500" => &["3000"],
        "2750" => &["3000"],
        "3000" => &["2750", "1500"],
        "7000" => &["3000"],
        _ => &[],
    }
}

pub fn condition_enum_by_id(condition_id: &str) -> &'static str {
    match condition_id {
        "1000" => "NEW",
        "1500" => "NEW_OTHER",
        "2500" => "SELLER_REFURBISHED",
        "2750" => "LIKE_NEW",
        "7000" => "FOR_PARTS_OR_NOT_WORKING",
        _ => "USED_EXCELLENT",
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CategoryRules {
    pub category_id: String,
    #[serde(default)]
    pub condition_ids: Vec<String>,
    #[serde(default = "default_true")]
    pub condition_required: bool,
    #[serde(default)]
    pub required_aspects: Vec<String>,
    #[serde(default)]
    pub single_value_aspects: Vec<String>,
    #[serde(default)]
    pub multi_value_aspects: Vec<String>,
    #[serde(default)]
    pub selection_only_values: BTreeMap<String, Vec<String>>,
}

fn default_true() -> bool {
    true
}

impl CategoryRules {
    pub fn allows_condition(&self, condition_id: &str) -> bool {
        self.condition_ids.is_empty() || self.condition_ids.iter().any(|c| c == condition_id)
    }

    pub fn is_known_aspect(&self, name: &str) -> bool {
        self.single_value_aspects.iter().any(|a| a == name)
            || self.multi_value_aspects.iter().any(|a| a == name)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum ValidationLevel {
    Error,
    Warning,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ValidationIssue {
    pub level: ValidationLevel,
    pub sku: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConditionChoice {
    pub condition_id: String,
    pub issue: Option<ValidationIssue>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EbaySellerConfig {
    pub environment: String,
    pub marketplace_id: String,
    pub item_location: String,
    pub postal_code: String,
    pub dispatch_days: i32,
    pub shipping_service: String,
    pub shipping_cost: f64,
    pub returns_option: String,
    pub auction_days: i32,
    pub merchant_location_key: String,
    pub fulfillment_policy_id: String,
    pub payment_policy_id: String,
    pub return_policy_id: String,
    pub ebay_client_id: String,
    pub ebay_client_secret: String,
    pub ebay_refresh_token: String,
    pub ebay_redirect_uri: String,
    pub llm_base_url: String,
    pub llm_model: String,
    pub llm_api_key: String,
    pub drive_folder_hint: String,
    pub image_host_provider: String,
    pub image_host_public_url: String,
    pub image_host_api_key: String,
}

impl Default for EbaySellerConfig {
    fn default() -> Self {
        Self {
            environment: "PRODUCTION".to_string(),
            marketplace_id: "EBAY_DE".to_string(),
            item_location: "Deutschland".to_string(),
            postal_code: "10115".to_string(),
            dispatch_days: 3,
            shipping_service: "DE_DHLPaket".to_string(),
            shipping_cost: 5.49,
            returns_option: "ReturnsNotAccepted".to_string(),
            auction_days: 7,
            merchant_location_key: "default_warehouse".to_string(),
            fulfillment_policy_id: String::new(),
            payment_policy_id: String::new(),
            return_policy_id: String::new(),
            ebay_client_id: String::new(),
            ebay_client_secret: String::new(),
            ebay_refresh_token: String::new(),
            ebay_redirect_uri: String::new(),
            llm_base_url: "https://api.openai.com/v1".to_string(),
            llm_model: "gpt-4o-mini".to_string(),
            llm_api_key: String::new(),
            drive_folder_hint: String::new(),
            image_host_provider: "local".to_string(),
            image_host_public_url: String::new(),
            image_host_api_key: String::new(),
        }
    }
}

impl EbaySellerConfig {
    pub fn is_german_site(&self) -> bool {
        self.marketplace_id.ends_with("_DE")
    }

    pub fn currency(&self) -> &'static str {
        if self.is_german_site() {
            "EUR"
        } else {
            "USD"
        }
    }

    pub fn content_language(&self) -> &'static str {
        if self.is_german_site() {
            "de-DE"
        } else {
            "en-US"
        }
    }

    pub fn site_name(&self) -> &'static str {
        if self.is_german_site() {
            "Germany"
        } else {
            "US"
        }
    }

    pub fn country_code(&self) -> &'static str {
        if self.is_german_site() {
            "DE"
        } else {
            "US"
        }
    }

    pub fn api_root(&self) -> &'static str {
        if self.environment.eq_ignore_ascii_case("SANDBOX") {
            "https://api.sandbox.ebay.com"
        } else {
            "https://api.ebay.com"
        }
    }

    pub fn auth_root(&self) -> &'static str {
        if self.environment.eq_ignore_ascii_case("SANDBOX") {
            "https://auth.sandbox.ebay.com"
        } else {
            "https://auth.ebay.com"
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CategorySuggestion {
    pub category_id: String,
    pub category_name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MarketOffer {
    pub title: String,
    pub price: f64,
    pub currency: String,
    pub condition: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PriceSummary {
    pub query: String,
    pub total: usize,
    pub sample_size: usize,
    pub currency: String,
    pub lowest: Option<f64>,
    pub median: Option<f64>,
    pub highest: Option<f64>,
    pub suggested_auction_start: Option<f64>,
    pub offers: Vec<MarketOffer>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PublishOutcome {
    pub sku: String,
    pub offer_id: String,
    pub listing_id: String,
    pub ok: bool,
    pub error: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_listing_status_roundtrip() {
        assert_eq!(ListingStatus::from_db("listed"), ListingStatus::Listed);
        assert_eq!(ListingStatus::from_db("FAILED"), ListingStatus::Failed);
        assert_eq!(ListingStatus::from_db("other"), ListingStatus::Pending);
        assert_eq!(ListingStatus::Pending.as_str(), "pending");
        assert_eq!(ListingStatus::Listed.as_str(), "listed");
        assert_eq!(ListingStatus::Failed.as_str(), "failed");
    }

    #[test]
    fn test_condition_mappings_and_marketplace_props() {
        assert_eq!(condition_id_for("NEW"), Some("1000"));
        assert_eq!(condition_id_for("USED_GOOD"), Some("3000"));
        assert_eq!(condition_id_for("UNKNOWN"), None);
        assert_eq!(condition_fallbacks_for("3000"), &["2750", "1500"]);
        assert_eq!(condition_enum_by_id("2750"), "LIKE_NEW");

        let mut cfg = EbaySellerConfig::default();
        assert!(cfg.is_german_site());
        assert_eq!(cfg.currency(), "EUR");
        assert_eq!(cfg.site_name(), "Germany");
        assert_eq!(cfg.api_root(), "https://api.ebay.com");

        cfg.marketplace_id = "EBAY_US".to_string();
        cfg.environment = "SANDBOX".to_string();
        assert!(!cfg.is_german_site());
        assert_eq!(cfg.currency(), "USD");
        assert_eq!(cfg.content_language(), "en-US");
        assert_eq!(cfg.country_code(), "US");
        assert_eq!(cfg.api_root(), "https://api.sandbox.ebay.com");
        assert_eq!(cfg.auth_root(), "https://auth.sandbox.ebay.com");
    }
}
