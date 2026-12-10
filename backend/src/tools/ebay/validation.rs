use super::{
    CategoryRules, ConditionChoice, EbayItem, ValidationIssue, ValidationLevel, MAX_IMAGES,
    TITLE_MAX_LENGTH,
};
use std::collections::{BTreeMap, BTreeSet};

pub fn resolve_condition(item: &EbayItem, rules: Option<&CategoryRules>) -> ConditionChoice {
    let Some(preferred) = item.condition_id() else {
        return ConditionChoice {
            condition_id: String::new(),
            issue: Some(ValidationIssue {
                level: ValidationLevel::Error,
                sku: item.sku.clone(),
                message: format!("unknown condition {:?}", item.condition),
            }),
        };
    };

    let Some(rules) = rules.filter(|r| !r.condition_ids.is_empty()) else {
        return ConditionChoice { condition_id: preferred.to_string(), issue: None };
    };

    for candidate in item.condition_ids_in_preference_order() {
        if rules.allows_condition(candidate) {
            if candidate != preferred {
                return ConditionChoice {
                    condition_id: candidate.to_string(),
                    issue: Some(ValidationIssue {
                        level: ValidationLevel::Warning,
                        sku: item.sku.clone(),
                        message: format!(
                            "condition {} ({}) is not allowed in category {}; using {} instead",
                            item.condition, preferred, item.category_id, candidate
                        ),
                    }),
                };
            }
            return ConditionChoice { condition_id: candidate.to_string(), issue: None };
        }
    }

    ConditionChoice {
        condition_id: preferred.to_string(),
        issue: Some(ValidationIssue {
            level: ValidationLevel::Error,
            sku: item.sku.clone(),
            message: format!(
                "condition {} ({}) is not allowed in category {}; allowed: {}",
                item.condition,
                preferred,
                item.category_id,
                rules.condition_ids.join(", ")
            ),
        }),
    }
}

pub(crate) fn is_universal_single_value_aspect(name: &str) -> bool {
    matches!(
        name.trim().to_lowercase().as_str(),
        "marke"
            | "brand"
            | "modell"
            | "model"
            | "farbe"
            | "color"
            | "colour"
            | "produktart"
            | "type"
            | "herstellernummer"
            | "mpn"
            | "ean"
            | "upc"
            | "isbn"
            | "größe"
            | "grösse"
            | "size"
            | "laufradgröße"
            | "laufradgrösse"
            | "rahmengröße"
            | "rahmengrösse"
            | "sockel"
            | "material"
            | "prozessormodell"
    )
}

pub(crate) fn is_localhost_image_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    lower.starts_with("http://localhost")
        || lower.starts_with("https://localhost")
        || lower.starts_with("http://127.0.0.1")
        || lower.starts_with("https://127.0.0.1")
}

fn normalise_aspect_name(name: &str) -> String {
    name.chars().flat_map(|c| c.to_lowercase()).filter(|c| c.is_ascii_alphanumeric()).collect()
}

fn single_value_collision<'a>(
    name: &str,
    normalised_single: &'a BTreeMap<String, &'a str>,
) -> Option<&'a str> {
    let key = normalise_aspect_name(name);
    if key.is_empty() {
        return None;
    }
    for (other_key, other_name) in normalised_single {
        if &key == other_key {
            continue;
        }
        if key.starts_with(other_key.as_str())
            || key.ends_with(other_key.as_str())
            || other_key.starts_with(key.as_str())
            || other_key.ends_with(key.as_str())
        {
            return Some(other_name);
        }
    }
    None
}

fn push_issue(issues: &mut Vec<ValidationIssue>, level: ValidationLevel, sku: &str, msg: String) {
    issues.push(ValidationIssue { level, sku: sku.to_string(), message: msg });
}

pub fn validate_item(item: &EbayItem, rules: Option<&CategoryRules>) -> Vec<ValidationIssue> {
    let mut issues = Vec::new();
    let sku = &item.sku;

    if item.title.chars().count() > TITLE_MAX_LENGTH {
        push_issue(
            &mut issues,
            ValidationLevel::Error,
            sku,
            format!(
                "title is {} characters, eBay allows {TITLE_MAX_LENGTH}",
                item.title.chars().count()
            ),
        );
    }
    if item.description.trim().is_empty() {
        push_issue(&mut issues, ValidationLevel::Error, sku, "description is empty".to_string());
    }
    if item.image_urls.is_empty() {
        push_issue(
            &mut issues,
            ValidationLevel::Error,
            sku,
            "no image URLs - eBay rejects listings without a picture".to_string(),
        );
    } else if item.image_urls.len() > MAX_IMAGES {
        push_issue(
            &mut issues,
            ValidationLevel::Error,
            sku,
            format!("{} images, eBay allows {MAX_IMAGES}", item.image_urls.len()),
        );
    }
    if item.image_urls.iter().any(|u| is_localhost_image_url(u)) {
        push_issue(
            &mut issues,
            ValidationLevel::Warning,
            sku,
            "image URL points to localhost/127.0.0.1; eBay cannot fetch local URLs unless PUBLIC_BASE_URL or public HTTPS links are used".to_string(),
        );
    }
    if item.price <= 0.0 || !item.price.is_finite() {
        push_issue(
            &mut issues,
            ValidationLevel::Error,
            sku,
            format!("price must be positive, got {}", item.price),
        );
    }
    if let Some(start_price) = item.start_price {
        if start_price <= 0.0 || !start_price.is_finite() {
            push_issue(
                &mut issues,
                ValidationLevel::Error,
                sku,
                format!("start_price must be positive, got {start_price}"),
            );
        } else if start_price > item.price {
            push_issue(
                &mut issues,
                ValidationLevel::Warning,
                sku,
                format!(
                    "start_price {start_price:.2} is above the estimated price {:.2}",
                    item.price
                ),
            );
        }
    }
    if item.quantity < 1 {
        push_issue(
            &mut issues,
            ValidationLevel::Error,
            sku,
            format!("quantity must be at least 1, got {}", item.quantity),
        );
    }
    if item.is_auction() && item.quantity != 1 {
        push_issue(
            &mut issues,
            ValidationLevel::Error,
            sku,
            "auctions must have quantity 1".to_string(),
        );
    }

    let Some(rules) = rules else {
        for (name, values) in &item.aspects {
            if is_universal_single_value_aspect(name) && values.len() > 1 {
                issues.push(ValidationIssue {
                    level: ValidationLevel::Error,
                    sku: sku.clone(),
                    message: format!(
                        "item specific {name:?} accepts one value only, got {}: {:?}",
                        values.len(),
                        values
                    ),
                });
            }
        }
        issues.push(ValidationIssue {
            level: ValidationLevel::Warning,
            sku: sku.clone(),
            message: format!(
                "no cached rules for category {} - refresh category rules",
                item.category_id
            ),
        });
        return issues;
    };

    let condition = resolve_condition(item, Some(rules));
    if let Some(issue) = condition.issue {
        issues.push(issue);
    }

    for req_name in &rules.required_aspects {
        let req_lower = req_name.trim().to_lowercase();
        let satisfied_by_item_field = ((req_lower == "marke" || req_lower == "brand")
            && !item.brand.trim().is_empty())
            || ((req_lower == "modell" || req_lower == "model") && !item.model.trim().is_empty());
        let missing =
            item.aspects.get(req_name).is_none_or(|v| v.iter().all(|s| s.trim().is_empty()))
                && !satisfied_by_item_field;
        if missing {
            issues.push(ValidationIssue {
                level: ValidationLevel::Error,
                sku: sku.clone(),
                message: format!(
                    "required item specific {:?} is missing for category {}",
                    req_name, item.category_id
                ),
            });
        }
    }

    let mut normalised_single: BTreeMap<String, &str> = BTreeMap::new();
    for single_name in &rules.single_value_aspects {
        normalised_single.insert(normalise_aspect_name(single_name), single_name.as_str());
    }

    for (name, values) in &item.aspects {
        if values.is_empty() {
            issues.push(ValidationIssue {
                level: ValidationLevel::Warning,
                sku: sku.clone(),
                message: format!("item specific {name:?} has no value"),
            });
            continue;
        }

        if (rules.single_value_aspects.iter().any(|s| s == name)
            || is_universal_single_value_aspect(name))
            && values.len() > 1
        {
            issues.push(ValidationIssue {
                level: ValidationLevel::Error,
                sku: sku.clone(),
                message: format!(
                    "item specific {name:?} accepts one value only, got {}: {:?}",
                    values.len(),
                    values
                ),
            });
        } else if !rules.is_known_aspect(name) {
            if let Some(collision) = single_value_collision(name, &normalised_single) {
                if values.len() > 1 {
                    issues.push(ValidationIssue {
                        level: ValidationLevel::Error,
                        sku: sku.clone(),
                        message: format!(
                            "item specific {name:?} is not a known aspect of category {}; \
                             eBay maps it onto {collision:?}, which accepts one value only. \
                             Rename it to {collision:?} and keep a single value.",
                            item.category_id
                        ),
                    });
                } else {
                    issues.push(ValidationIssue {
                        level: ValidationLevel::Warning,
                        sku: sku.clone(),
                        message: format!(
                            "item specific {name:?} is a free-text extra in category {}",
                            item.category_id
                        ),
                    });
                }
            } else {
                issues.push(ValidationIssue {
                    level: ValidationLevel::Warning,
                    sku: sku.clone(),
                    message: format!(
                        "item specific {name:?} is a free-text extra in category {}",
                        item.category_id
                    ),
                });
            }
        }

        if let Some(allowed) = rules.selection_only_values.get(name) {
            for val in values {
                if !allowed.iter().any(|a| a == val) {
                    issues.push(ValidationIssue {
                        level: ValidationLevel::Error,
                        sku: sku.clone(),
                        message: format!(
                            "item specific {name}={val:?} is not an allowed value for category {}",
                            item.category_id
                        ),
                    });
                }
            }
        }
    }

    issues
}

pub fn validate_catalog(
    items: &[EbayItem],
    rules_by_cat: &BTreeMap<String, CategoryRules>,
) -> Vec<ValidationIssue> {
    items.iter().flat_map(|item| validate_item(item, rules_by_cat.get(&item.category_id))).collect()
}

pub fn has_errors(issues: &[ValidationIssue]) -> bool {
    issues.iter().any(|i| i.level == ValidationLevel::Error)
}

pub fn skus_with_errors(issues: &[ValidationIssue]) -> BTreeSet<String> {
    issues.iter().filter(|i| i.level == ValidationLevel::Error).map(|i| i.sku.clone()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::ebay::ListingStatus;

    fn sample_item() -> EbayItem {
        let mut aspects = BTreeMap::new();
        aspects.insert("Marke".to_string(), vec!["SK hynix".to_string()]);
        EbayItem {
            sku: "RAM-8GB-DDR4".to_string(),
            title: "8GB SK Hynix DDR4 2666MHz Laptop RAM".to_string(),
            title_en: String::new(),
            category_id: "170083".to_string(),
            price: 15.99,
            start_price: Some(7.49),
            listing_format: "Auction".to_string(),
            quantity: 1,
            condition: "USED_EXCELLENT".to_string(),
            condition_description: String::new(),
            brand: "SK hynix".to_string(),
            model: "HMA81".to_string(),
            aspects,
            description: "<p>Tested and working.</p>".to_string(),
            images: vec!["ram.jpg".to_string()],
            image_urls: vec!["https://example.com/ram.jpg".to_string()],
            shipping_service: None,
            shipping_cost: None,
            verified: false,
            listing_status: ListingStatus::Pending,
            ebay_item_id: String::new(),
            ebay_offer_id: String::new(),
            status_message: String::new(),
            reported_at: None,
        }
    }

    fn sample_rules() -> CategoryRules {
        let mut selection = BTreeMap::new();
        selection
            .insert("Speicherkapazität".to_string(), vec!["8 GB".to_string(), "16 GB".to_string()]);
        CategoryRules {
            category_id: "170083".to_string(),
            condition_ids: vec!["1000".to_string(), "2750".to_string(), "3000".to_string()],
            condition_required: true,
            required_aspects: vec!["Marke".to_string()],
            single_value_aspects: vec!["Marke".to_string(), "Akkukapazitaet".to_string()],
            multi_value_aspects: vec!["Besonderheiten".to_string()],
            selection_only_values: selection,
        }
    }

    #[test]
    fn test_valid_item_passes_cleanly() {
        let item = sample_item();
        let rules = sample_rules();
        let issues = validate_item(&item, Some(&rules));
        assert!(issues.is_empty(), "expected no issues, got {issues:?}");
        assert!(!has_errors(&issues));
    }

    #[test]
    fn test_all_core_error_rules() {
        let mut item = sample_item();
        item.title = "A".repeat(81);
        item.description = "   ".to_string();
        item.image_urls.clear();
        item.price = 0.0;
        item.start_price = Some(-1.0);
        item.quantity = 2;

        let issues = validate_item(&item, None);
        assert!(has_errors(&issues));
        assert!(issues.iter().any(|i| i.message.contains("81 characters")));
        assert!(issues.iter().any(|i| i.message.contains("description is empty")));
        assert!(issues.iter().any(|i| i.message.contains("no image URLs")));
        assert!(issues.iter().any(|i| i.message.contains("price must be positive")));
        assert!(issues.iter().any(|i| i.message.contains("start_price must be positive")));
        assert!(issues.iter().any(|i| i.message.contains("auctions must have quantity 1")));
        assert!(issues
            .iter()
            .any(|i| i.level == ValidationLevel::Warning && i.message.contains("no cached rules")));

        item.image_urls = (0..25).map(|i| format!("https://example.com/{i}.jpg")).collect();
        item.quantity = 0;
        let issues2 = validate_item(&item, None);
        assert!(issues2.iter().any(|i| i.message.contains("25 images")));
        assert!(issues2.iter().any(|i| i.message.contains("quantity must be at least 1")));
    }

    #[test]
    fn test_condition_fallback_and_disallowed() {
        let mut item = sample_item();
        let mut rules = sample_rules();
        rules.condition_ids = vec!["2750".to_string()]; // 3000 falls back to 2750

        let choice = resolve_condition(&item, Some(&rules));
        assert_eq!(choice.condition_id, "2750");
        assert_eq!(choice.issue.as_ref().unwrap().level, ValidationLevel::Warning);

        rules.condition_ids = vec!["7000".to_string()]; // 3000 cannot fall back to 7000
        let choice2 = resolve_condition(&item, Some(&rules));
        assert_eq!(choice2.issue.as_ref().unwrap().level, ValidationLevel::Error);

        item.condition = "BOGUS".to_string();
        let choice3 = resolve_condition(&item, Some(&rules));
        assert_eq!(choice3.issue.as_ref().unwrap().level, ValidationLevel::Error);
    }

    #[test]
    fn test_aspect_errors_and_warnings() {
        let mut item = sample_item();
        item.start_price = Some(25.0); // higher than price -> warning
        item.aspects.remove("Marke"); // missing required -> error
        item.brand.clear();
        item.aspects.insert("Empty".to_string(), vec![]); // empty -> warning
        item.aspects.insert("Kapazitaet".to_string(), vec!["1000".to_string(), "2000".to_string()]); // collision with Akkukapazitaet + multi-value -> error
        item.aspects.insert("Speicherkapazität".to_string(), vec!["32 GB".to_string()]); // invalid selection -> error
        item.aspects.insert("ExtraNote".to_string(), vec!["One".to_string()]); // free-text -> warning

        let mut rules = sample_rules();
        rules.single_value_aspects.push("Speicherkapazität".to_string());
        let issues = validate_item(&item, Some(&rules));

        assert!(issues.iter().any(|i| i.message.contains("above the estimated price")));
        assert!(issues.iter().any(|i| i.message.contains("required item specific")));
        assert!(issues.iter().any(|i| i.message.contains("has no value")));
        assert!(issues.iter().any(|i| i.message.contains("eBay maps it onto \"Akkukapazitaet\"")));
        assert!(issues.iter().any(|i| i.message.contains("not an allowed value")));
        assert!(issues.iter().any(|i| i.message.contains("free-text extra")));
        assert_eq!(skus_with_errors(&issues), BTreeSet::from(["RAM-8GB-DDR4".to_string()]));
    }

    #[test]
    fn test_single_value_direct_error() {
        let mut item = sample_item();
        item.aspects.insert("Marke".to_string(), vec!["A".to_string(), "B".to_string()]);
        let rules = sample_rules();
        let issues = validate_catalog(&[item], &BTreeMap::from([("170083".to_string(), rules)]));
        assert!(issues.iter().any(|i| i.message.contains("accepts one value only")));
    }

    #[test]
    fn test_universal_single_value_aspect_without_cached_rules_and_localhost_warning() {
        let mut item = sample_item();
        item.aspects
            .insert("Farbe".to_string(), vec!["Schwarz".to_string(), "Violett".to_string()]);
        item.image_urls = vec!["http://localhost:3002/api/tools/ebay/images/abc".to_string()];

        let issues = validate_item(&item, None);
        assert!(issues
            .iter()
            .any(|i| i.level == ValidationLevel::Error && i.message.contains("Farbe")));
        assert!(issues
            .iter()
            .any(|i| i.level == ValidationLevel::Warning && i.message.contains("localhost")));
    }
}
