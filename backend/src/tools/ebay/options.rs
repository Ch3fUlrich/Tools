use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ShippingPreset {
    pub id: &'static str,
    pub label: &'static str,
    pub short_label: &'static str,
    pub service_code: &'static str,
    pub cost: f64,
    pub currency: &'static str,
    pub currency_symbol: &'static str,
    pub max_weight_kg: Option<f64>,
    pub insured: bool,
    pub is_pickup: bool,
    pub description: &'static str,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OptionChoice {
    pub value: &'static str,
    pub label: &'static str,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EbayOptionsCatalogue {
    pub marketplace_id: String,
    pub currency: &'static str,
    pub currency_symbol: &'static str,
    pub shipping_presets: Vec<ShippingPreset>,
    pub listing_formats: Vec<OptionChoice>,
    pub conditions: Vec<OptionChoice>,
    pub dispatch_days: Vec<i32>,
    pub auction_durations: Vec<i32>,
    pub returns_options: Vec<OptionChoice>,
    pub marketplaces: Vec<OptionChoice>,
    pub environments: Vec<OptionChoice>,
    pub photo_ttl_hours: Vec<i64>,
    pub statuses: Vec<OptionChoice>,
}

fn shipping_presets_for(marketplace_id: &str) -> (&'static str, &'static str, Vec<ShippingPreset>) {
    match marketplace_id.trim().to_ascii_uppercase().as_str() {
        "EBAY_US" => (
            "USD",
            "$",
            vec![
                ShippingPreset {
                    id: "pickup",
                    label: "Local Pickup Only ($0.00)",
                    short_label: "Local Pickup",
                    service_code: "US_Pickup",
                    cost: 0.0,
                    currency: "USD",
                    currency_symbol: "$",
                    max_weight_kg: None,
                    insured: false,
                    is_pickup: true,
                    description: "Buyer picks up in person; no shipping charge.",
                },
                ShippingPreset {
                    id: "free_shipping",
                    label: "Free Shipping — USPS Ground ($0.00)",
                    short_label: "Free Shipping",
                    service_code: "US_USPSGroundAdvantage",
                    cost: 0.0,
                    currency: "USD",
                    currency_symbol: "$",
                    max_weight_kg: Some(31.5),
                    insured: true,
                    is_pickup: false,
                    description: "Seller covers domestic USPS Ground shipping.",
                },
                ShippingPreset {
                    id: "usps_ground",
                    label: "USPS Ground Advantage ($6.95)",
                    short_label: "USPS Ground",
                    service_code: "US_USPSGroundAdvantage",
                    cost: 6.95,
                    currency: "USD",
                    currency_symbol: "$",
                    max_weight_kg: Some(5.0),
                    insured: true,
                    is_pickup: false,
                    description: "Standard tracked domestic parcel.",
                },
                ShippingPreset {
                    id: "usps_priority",
                    label: "USPS Priority Mail ($11.95)",
                    short_label: "USPS Priority",
                    service_code: "US_USPSPriority",
                    cost: 11.95,
                    currency: "USD",
                    currency_symbol: "$",
                    max_weight_kg: Some(10.0),
                    insured: true,
                    is_pickup: false,
                    description: "Faster 1-3 business day insured parcel.",
                },
            ],
        ),
        "EBAY_GB" => (
            "GBP",
            "£",
            vec![
                ShippingPreset {
                    id: "pickup",
                    label: "Collection in Person (£0.00)",
                    short_label: "Collection",
                    service_code: "UK_CollectInPerson",
                    cost: 0.0,
                    currency: "GBP",
                    currency_symbol: "£",
                    max_weight_kg: None,
                    insured: false,
                    is_pickup: true,
                    description: "Buyer collects in person.",
                },
                ShippingPreset {
                    id: "royal_mail_2nd",
                    label: "Royal Mail 2nd Class (£3.50)",
                    short_label: "RM 2nd Class",
                    service_code: "UK_RoyalMailSecondClassStandard",
                    cost: 3.50,
                    currency: "GBP",
                    currency_symbol: "£",
                    max_weight_kg: Some(2.0),
                    insured: false,
                    is_pickup: false,
                    description: "Small UK parcel via Royal Mail 2nd Class.",
                },
                ShippingPreset {
                    id: "royal_mail_1st",
                    label: "Royal Mail 1st Class (£4.95)",
                    short_label: "RM 1st Class",
                    service_code: "UK_RoyalMailFirstClassStandard",
                    cost: 4.95,
                    currency: "GBP",
                    currency_symbol: "£",
                    max_weight_kg: Some(2.0),
                    insured: false,
                    is_pickup: false,
                    description: "Tracked/fast small parcel.",
                },
                ShippingPreset {
                    id: "evri_parcel",
                    label: "Evri Tracked Parcel (£6.49)",
                    short_label: "Evri Tracked",
                    service_code: "UK_OtherCourierOrDelivery",
                    cost: 6.49,
                    currency: "GBP",
                    currency_symbol: "£",
                    max_weight_kg: Some(15.0),
                    insured: true,
                    is_pickup: false,
                    description: "Larger UK insured courier parcel.",
                },
            ],
        ),
        _ => (
            "EUR",
            "€",
            vec![
                ShippingPreset {
                    id: "pickup",
                    label: "Abholung (Nur Selbstabholung · €0.00)",
                    short_label: "Abholung",
                    service_code: "DE_Pickup",
                    cost: 0.0,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: None,
                    insured: false,
                    is_pickup: true,
                    description: "Nur Barzahlung/Abholung vor Ort (z. B. Fahrrad, Sperrgut).",
                },
                ShippingPreset {
                    id: "free_shipping",
                    label: "Kostenloser Versand (DHL Paket · €0.00)",
                    short_label: "Kostenlos",
                    service_code: "DE_DHLPaket",
                    cost: 0.0,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: Some(31.5),
                    insured: true,
                    is_pickup: false,
                    description: "Versandkosten übernimmt der Verkäufer.",
                },
                ShippingPreset {
                    id: "grossbrief",
                    label: "Deutsche Post Großbrief (€1.80)",
                    short_label: "Großbrief",
                    service_code: "DE_DeutschePostBrief",
                    cost: 1.80,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: Some(0.5),
                    insured: false,
                    is_pickup: false,
                    description: "Flache Artikel bis 500 g, max. 2 cm Höhe.",
                },
                ShippingPreset {
                    id: "warensendung",
                    label: "Deutsche Post Warensendung (€2.55)",
                    short_label: "Warensendung",
                    service_code: "DE_DeutschePostWarensendung",
                    cost: 2.55,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: Some(1.0),
                    insured: false,
                    is_pickup: false,
                    description: "Kleinteile & Zubehör bis 1 kg, max. 5 cm Höhe.",
                },
                ShippingPreset {
                    id: "dhl_paeckchen_s",
                    label: "DHL Päckchen S bis 2 kg (€4.19)",
                    short_label: "DHL Päckchen S",
                    service_code: "DE_DHLPaeckchen",
                    cost: 4.19,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: Some(2.0),
                    insured: false,
                    is_pickup: false,
                    description: "Kompakte Kartons (z. B. OVP, Akkus, Ständer) unversichert.",
                },
                ShippingPreset {
                    id: "hermes_s",
                    label: "Hermes S-Paket versichert (€4.89)",
                    short_label: "Hermes S",
                    service_code: "DE_HermesPaket",
                    cost: 4.89,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: Some(25.0),
                    insured: true,
                    is_pickup: false,
                    description: "Günstiger versicherter Paketversand inkl. Sendungsverfolgung.",
                },
                ShippingPreset {
                    id: "dhl_paket_2kg",
                    label: "DHL Paket 2 kg versichert (€6.19)",
                    short_label: "DHL Paket 2 kg",
                    service_code: "DE_DHLPaket",
                    cost: 6.19,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: Some(2.0),
                    insured: true,
                    is_pickup: false,
                    description: "Versichert bis 500 € inkl. Sendungsverfolgung (bis 2 kg).",
                },
                ShippingPreset {
                    id: "dhl_paket_5kg",
                    label: "DHL Paket 5 kg versichert (€7.69)",
                    short_label: "DHL Paket 5 kg",
                    service_code: "DE_DHLPaket",
                    cost: 7.69,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: Some(5.0),
                    insured: true,
                    is_pickup: false,
                    description: "Standard-Paket versichert bis 500 € (bis 5 kg).",
                },
                ShippingPreset {
                    id: "dhl_paket_10kg",
                    label: "DHL Paket 10 kg versichert (€10.49)",
                    short_label: "DHL Paket 10 kg",
                    service_code: "DE_DHLPaket",
                    cost: 10.49,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: Some(10.0),
                    insured: true,
                    is_pickup: false,
                    description: "Schwere Elektronik oder Fahrradteile (bis 10 kg).",
                },
                ShippingPreset {
                    id: "dhl_paket_31kg",
                    label: "DHL Paket bis 31,5 kg (€19.99)",
                    short_label: "DHL Paket 31,5 kg",
                    service_code: "DE_DHLPaket",
                    cost: 19.99,
                    currency: "EUR",
                    currency_symbol: "€",
                    max_weight_kg: Some(31.5),
                    insured: true,
                    is_pickup: false,
                    description: "Großpakete & schwere Komponenten bis 31,5 kg.",
                },
            ],
        ),
    }
}

/// Canonical single source of truth for all constrained eBay UI options & shipping tariffs.
pub fn catalogue_for_marketplace(marketplace_id: &str) -> EbayOptionsCatalogue {
    let normalised = if marketplace_id.trim().is_empty() {
        "EBAY_DE".to_string()
    } else {
        marketplace_id.trim().to_ascii_uppercase()
    };
    let (currency, currency_symbol, shipping_presets) = shipping_presets_for(&normalised);

    EbayOptionsCatalogue {
        marketplace_id: normalised,
        currency,
        currency_symbol,
        shipping_presets,
        listing_formats: vec![
            OptionChoice { value: "Auction", label: "Auction" },
            OptionChoice { value: "FixedPrice", label: "Fixed Price" },
        ],
        conditions: vec![
            OptionChoice { value: "NEW", label: "New" },
            OptionChoice { value: "NEW_OTHER", label: "New (Other)" },
            OptionChoice { value: "SELLER_REFURBISHED", label: "Refurbished" },
            OptionChoice { value: "LIKE_NEW", label: "Like New" },
            OptionChoice { value: "USED_EXCELLENT", label: "Used · Excellent" },
            OptionChoice { value: "USED_VERY_GOOD", label: "Used · Very Good" },
            OptionChoice { value: "USED_GOOD", label: "Used · Good" },
            OptionChoice { value: "USED_ACCEPTABLE", label: "Used · Acceptable" },
            OptionChoice { value: "FOR_PARTS_OR_NOT_WORKING", label: "For Parts / Defect" },
        ],
        dispatch_days: vec![1, 2, 3, 5],
        auction_durations: vec![3, 5, 7, 10],
        returns_options: vec![
            OptionChoice { value: "ReturnsNotAccepted", label: "No Returns (Private)" },
            OptionChoice { value: "ReturnsAccepted", label: "Returns Accepted" },
        ],
        marketplaces: vec![
            OptionChoice { value: "EBAY_DE", label: "DE (Germany)" },
            OptionChoice { value: "EBAY_AT", label: "AT (Austria)" },
            OptionChoice { value: "EBAY_CH", label: "CH (Switzerland)" },
            OptionChoice { value: "EBAY_US", label: "US (United States)" },
            OptionChoice { value: "EBAY_GB", label: "UK (United Kingdom)" },
        ],
        environments: vec![
            OptionChoice { value: "PRODUCTION", label: "Production" },
            OptionChoice { value: "SANDBOX", label: "Sandbox" },
        ],
        photo_ttl_hours: vec![24, 168, 720],
        statuses: vec![
            OptionChoice { value: "all", label: "All" },
            OptionChoice { value: "pending", label: "Pending" },
            OptionChoice { value: "listed", label: "Listed" },
            OptionChoice { value: "failed", label: "Failed" },
        ],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalogue_de_has_complete_shipping_and_constrained_options() {
        let cat = catalogue_for_marketplace("EBAY_DE");
        assert_eq!(cat.marketplace_id, "EBAY_DE");
        assert_eq!(cat.currency, "EUR");
        assert!(cat.shipping_presets.len() >= 8);
        assert!(cat.shipping_presets.iter().all(|p| p.cost >= 0.0));
        assert!(cat.shipping_presets.iter().any(|p| p.is_pickup && p.cost == 0.0));
        assert_eq!(cat.conditions.len(), 9);
        assert_eq!(cat.listing_formats.len(), 2);
        assert_eq!(cat.dispatch_days, vec![1, 2, 3, 5]);
        assert_eq!(cat.auction_durations, vec![3, 5, 7, 10]);
    }

    #[test]
    fn catalogue_switches_by_marketplace() {
        let us = catalogue_for_marketplace("ebay_us");
        assert_eq!(us.currency, "USD");
        assert!(us.shipping_presets.iter().any(|p| p.service_code == "US_Pickup"));

        let gb = catalogue_for_marketplace("EBAY_GB");
        assert_eq!(gb.currency, "GBP");
        assert!(gb.shipping_presets.iter().any(|p| p.service_code == "UK_CollectInPerson"));
    }
}
