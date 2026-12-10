use super::CategorySuggestion;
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
                    service_code: "DE_DPBuecherWarensendung",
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
                    service_code: "DE_DHLPackchen",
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

/// Maps deprecated or misspelled German shipping service codes to eBay's valid `ShippingServiceCodeType` values.
pub fn normalise_shipping_service_code(code: &str) -> &str {
    match code.trim() {
        "DE_DHLPaeckchen" => "DE_DHLPackchen",
        "DE_DeutschePostWarensendung" => "DE_DPBuecherWarensendung",
        "DE_Sonstige" => "DE_SonstigeDomestic",
        other => other,
    }
}

/// Returns `true` when the shipping service represents buyer local pickup / collection in person.
pub fn is_pickup_service_code(code: &str) -> bool {
    let trimmed = code.trim();
    trimmed.eq_ignore_ascii_case("DE_Pickup")
        || trimmed.eq_ignore_ascii_case("US_Pickup")
        || trimmed.eq_ignore_ascii_case("UK_CollectInPerson")
        || trimmed.eq_ignore_ascii_case("LocalPickup")
}

/// Companion domestic non-pickup shipping service code paired when exporting a local pickup item,
/// because eBay Seller Hub rejects `DE_Pickup` unless a standard domestic service is also present.
pub fn companion_domestic_service_for_pickup(marketplace_id: &str) -> &'static str {
    match marketplace_id.trim().to_ascii_uppercase().as_str() {
        "EBAY_DE" | "EBAY_AT" | "EBAY_CH" => "DE_SonstigeDomestic",
        "EBAY_GB" => "UK_OtherCourierOrDelivery",
        _ => "ShippingMethodStandard",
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

struct LocalCategoryEntry {
    id: &'static str,
    name: &'static str,
    path: &'static str,
    keywords: &'static [&'static str],
}

const LOCAL_CATEGORIES_DE: &[LocalCategoryEntry] = &[
    LocalCategoryEntry {
        id: "177831",
        name: "Fahrräder",
        path: "Sport > Radsport > Fahrräder",
        keywords: &[
            "fahrrad",
            "mountainbike",
            "mtb",
            "enduro",
            "fully",
            "ebike",
            "e-bike",
            "bike",
            "rennrad",
            "gravel",
        ],
    },
    LocalCategoryEntry {
        id: "177824",
        name: "Sattelstützen",
        path: "Sport > Radsport > Fahrradteile & -komponenten > Sattelstützen",
        keywords: &[
            "sattelstütze",
            "sattelstuetze",
            "dropper",
            "vario",
            "seatpost",
            "giant contact",
        ],
    },
    LocalCategoryEntry {
        id: "22689",
        name: "Fahrradständer",
        path: "Sport > Radsport > Fahrradzubehör > Fahrradständer",
        keywords: &[
            "fahrradständer",
            "fahrradstaender",
            "hinterbauständer",
            "ständer",
            "kickstand",
        ],
    },
    LocalCategoryEntry {
        id: "22691",
        name: "Schlösser & Sicherheit",
        path: "Sport > Radsport > Fahrradzubehör > Schlösser & Sicherheit",
        keywords: &["fahrradschloss", "schloss", "bügelschloss", "abus", "halterung", "lock"],
    },
    LocalCategoryEntry {
        id: "183068",
        name: "PC- & Konsolen-VR-Brillen",
        path: "PC- & Videospiele > VR-Brillen & Zubehör",
        keywords: &["oculus", "quest", "meta quest", "vr", "virtual reality", "headset"],
    },
    LocalCategoryEntry {
        id: "164",
        name: "Prozessoren (CPUs)",
        path: "Computer, Tablets & Netzwerk > Computer-Komponenten > CPUs",
        keywords: &[
            "cpu",
            "prozessor",
            "intel core",
            "amd ryzen",
            "ryzen",
            "threadripper",
            "ovp",
            "originalverpackung",
            "leerkarton",
            "tray",
        ],
    },
    LocalCategoryEntry {
        id: "170083",
        name: "Arbeitsspeicher (RAM)",
        path: "Computer, Tablets & Netzwerk > Computer-Komponenten > Arbeitsspeicher (RAM)",
        keywords: &["ram", "ddr4", "ddr5", "sodimm", "arbeitsspeicher", "memory"],
    },
    LocalCategoryEntry {
        id: "175690",
        name: "Laptop-Dockingstationen",
        path: "Computer, Tablets & Netzwerk > Notebook- & Desktop-Zubehör > Dockingstationen",
        keywords: &["docking", "dock", "wd19", "thunderbolt", "usb-c hub", "port replicator"],
    },
    LocalCategoryEntry {
        id: "117042",
        name: "Ladegeräte & Dockingstationen (Konsolen)",
        path: "PC- & Videospiele > Zubehör > Ladegeräte & Dockingstationen",
        keywords: &[
            "xbox",
            "playstation",
            "ps5",
            "ps4",
            "nintendo",
            "controller",
            "ladestation",
            "akku",
            "charger",
        ],
    },
    LocalCategoryEntry {
        id: "112529",
        name: "Kopfhörer",
        path: "TV, Video & Audio > Tragbare Audio & Kopfhörer > Kopfhörer",
        keywords: &[
            "kopfhörer",
            "kopfhoerer",
            "headphone",
            "headphones",
            "earbuds",
            "airpods",
            "sony wh",
            "anc",
            "bose",
        ],
    },
    LocalCategoryEntry {
        id: "177",
        name: "Notebooks & Netbooks",
        path: "Computer, Tablets & Netzwerk > Notebooks & Netbooks",
        keywords: &["laptop", "notebook", "macbook", "thinkpad", "ultrabook"],
    },
    LocalCategoryEntry {
        id: "80053",
        name: "Monitore",
        path: "Computer, Tablets & Netzwerk > Monitore, Projektoren & Zubehör > Monitore",
        keywords: &["monitor", "bildschirm", "display", "ultrawide", "4k monitor"],
    },
    LocalCategoryEntry {
        id: "9355",
        name: "Handys & Smartphones",
        path: "Handy & Kommunikation > Handys & Smartphones",
        keywords: &["iphone", "samsung galaxy", "smartphone", "handy", "pixel"],
    },
    LocalCategoryEntry {
        id: "31388",
        name: "Digitalkameras",
        path: "Foto & Camcorder > Digitalkameras",
        keywords: &["kamera", "camera", "dslr", "spiegellos", "canon", "nikon", "fujifilm"],
    },
    LocalCategoryEntry {
        id: "3676",
        name: "Tastaturen & Mäuse",
        path: "Computer, Tablets & Netzwerk > Mäuse, Tastaturen & Pointer",
        keywords: &["tastatur", "keyboard", "maus", "mouse", "logitech", "mechanical"],
    },
    LocalCategoryEntry {
        id: "11176",
        name: "WLAN-Router",
        path: "Computer, Tablets & Netzwerk > Heimnetzwerk & Connectivity > Router",
        keywords: &["router", "fritzbox", "fritz!box", "wlan", "wifi", "mesh", "switch"],
    },
    LocalCategoryEntry {
        id: "631",
        name: "Elektrowerkzeuge & Handwerkzeug",
        path: "Heimwerker > Werkzeuge",
        keywords: &["werkzeug", "bohrer", "akkuschrauber", "makita", "bosch", "wera", "drehmoment"],
    },
    LocalCategoryEntry {
        id: "31387",
        name: "Armbanduhren",
        path: "Uhren & Schmuck > Armbanduhren",
        keywords: &["uhr", "watch", "smartwatch", "garmin", "apple watch", "casio"],
    },
    LocalCategoryEntry {
        id: "93427",
        name: "Herrenschuhe & Sneaker",
        path: "Kleidung & Accessoires > Schuhe",
        keywords: &["schuhe", "sneaker", "stiefel", "laufschuhe", "nike", "adidas", "shoes"],
    },
    LocalCategoryEntry {
        id: "57988",
        name: "Jacken, Mäntel & Westen",
        path: "Kleidung & Accessoires > Jacken & Mäntel",
        keywords: &["jacke", "mantel", "jacket", "outdoor", "regenjacke", "hoodie"],
    },
    LocalCategoryEntry {
        id: "19006",
        name: "LEGO Baukästen & Sets",
        path: "Spielzeug > Baukästen & Konstruktion > LEGO",
        keywords: &["lego", "technic", "star wars lego", "klemmbausteine"],
    },
    LocalCategoryEntry {
        id: "267",
        name: "Bücher",
        path: "Bücher & Zeitschriften > Bücher",
        keywords: &["buch", "roman", "lehrbuch", "book", "fachbuch", "manga"],
    },
];

/// Offline/local eBay leaf-category matcher used when Taxonomy API credentials are absent
/// or as automatic fallback during AI intake & editor lookups.
pub fn suggest_local_categories(query: &str, _marketplace_id: &str) -> Vec<CategorySuggestion> {
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return Vec::new();
    }
    let words: Vec<&str> = q
        .split(|c: char| !c.is_alphanumeric() && c != '-' && c != '!')
        .filter(|w| w.len() >= 2)
        .collect();

    let mut scored: Vec<(usize, &LocalCategoryEntry)> = LOCAL_CATEGORIES_DE
        .iter()
        .filter_map(|entry| {
            let mut score = 0usize;
            for kw in entry.keywords {
                if q.contains(kw) {
                    score += 10 + kw.len();
                } else {
                    for w in &words {
                        if kw.contains(w) || w.contains(kw) {
                            score += 4;
                        }
                    }
                }
            }
            let name_lc = entry.name.to_ascii_lowercase();
            for w in &words {
                if name_lc.contains(w) {
                    score += 3;
                }
            }
            if score > 0 {
                Some((score, entry))
            } else {
                None
            }
        })
        .collect();

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(b.1.id)));
    scored
        .into_iter()
        .take(6)
        .map(|(_, e)| CategorySuggestion {
            category_id: e.id.to_string(),
            category_name: e.name.to_string(),
            path: e.path.to_string(),
        })
        .collect()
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

    #[test]
    fn local_category_matcher_finds_relevant_leaf_ids() {
        let oculus = suggest_local_categories("Oculus Quest 2 VR Headset", "EBAY_DE");
        assert_eq!(oculus.first().map(|s| s.category_id.as_str()), Some("183068"));

        let dropper = suggest_local_categories("Giant Dropper Sattelstütze", "EBAY_DE");
        assert_eq!(dropper.first().map(|s| s.category_id.as_str()), Some("177824"));

        assert!(suggest_local_categories("   ", "EBAY_DE").is_empty());
    }

    #[test]
    fn normalises_deprecated_shipping_codes_and_detects_pickup() {
        assert_eq!(normalise_shipping_service_code("DE_DHLPaeckchen"), "DE_DHLPackchen");
        assert_eq!(
            normalise_shipping_service_code("DE_DeutschePostWarensendung"),
            "DE_DPBuecherWarensendung"
        );
        assert_eq!(normalise_shipping_service_code("DE_Sonstige"), "DE_SonstigeDomestic");
        assert_eq!(normalise_shipping_service_code("  DE_DHLPaket  "), "DE_DHLPaket");
        assert!(is_pickup_service_code("DE_Pickup"));
        assert!(is_pickup_service_code("us_pickup"));
        assert!(is_pickup_service_code("UK_CollectInPerson"));
        assert!(!is_pickup_service_code("DE_DHLPaket"));
        assert_eq!(companion_domestic_service_for_pickup("EBAY_DE"), "DE_SonstigeDomestic");
        assert_eq!(companion_domestic_service_for_pickup("EBAY_US"), "ShippingMethodStandard");
        assert_eq!(companion_domestic_service_for_pickup("EBAY_GB"), "UK_OtherCourierOrDelivery");
    }
}
