use super::ebay_client::BoxFuture;
use super::validation::is_universal_single_value_aspect;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::time::Duration;

pub trait LlmHttp: Send + Sync {
    fn post_json<'a>(
        &'a self,
        url: &'a str,
        api_key: &'a str,
        body: Value,
    ) -> BoxFuture<'a, Result<(u16, String), String>>;
}

pub struct ReqwestLlmClient {
    client: reqwest::Client,
}

impl Default for ReqwestLlmClient {
    fn default() -> Self {
        Self::new()
    }
}

impl ReqwestLlmClient {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(90))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self { client }
    }
}

impl LlmHttp for ReqwestLlmClient {
    fn post_json<'a>(
        &'a self,
        url: &'a str,
        api_key: &'a str,
        body: Value,
    ) -> BoxFuture<'a, Result<(u16, String), String>> {
        Box::pin(async move {
            let mut req = self.client.post(url).header("Content-Type", "application/json");
            if !api_key.trim().is_empty() {
                req = req.header("Authorization", format!("Bearer {}", api_key.trim()));
            }
            let resp =
                req.json(&body).send().await.map_err(|e| format!("LLM request failed: {e}"))?;
            let status = resp.status().as_u16();
            let text = resp.text().await.map_err(|e| format!("LLM read failed: {e}"))?;
            Ok((status, text))
        })
    }
}

#[derive(Debug, Clone)]
pub enum VisionImageInput {
    JpegBytes(Vec<u8>),
    HttpsUrl(String),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DetectedArticleDraft {
    pub sku: String,
    pub title: String,
    #[serde(default)]
    pub title_en: String,
    #[serde(default)]
    pub brand: String,
    #[serde(default)]
    pub model: String,
    #[serde(default = "default_condition")]
    pub condition: String,
    #[serde(default)]
    pub condition_description: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub category_id: String,
    #[serde(default)]
    pub category_name: String,
    #[serde(default)]
    pub category_query: String,
    #[serde(default)]
    pub price_query: String,
    #[serde(default = "default_price")]
    pub estimated_price: f64,
    #[serde(default)]
    pub suggested_start_price: Option<f64>,
    #[serde(default)]
    pub aspects: BTreeMap<String, Vec<String>>,
    #[serde(default)]
    pub source_image_index: usize,
    #[serde(default)]
    pub crop_box: Option<[f64; 4]>,
    #[serde(default)]
    pub rotation_degrees: i32,
}

fn default_condition() -> String {
    "USED_EXCELLENT".to_string()
}

fn default_price() -> f64 {
    15.0
}

#[derive(Debug, Clone, Deserialize)]
struct VisionLlmResponseEnvelope {
    #[serde(default)]
    articles: Vec<DetectedArticleDraft>,
}

fn extract_json_block(raw: &str) -> &str {
    let trimmed = raw.trim();
    if let Some(start) = trimmed.find("```json") {
        let after = &trimmed[start + 7..];
        if let Some(end) = after.find("```") {
            return after[..end].trim();
        }
    }
    if let Some(start) = trimmed.find("```") {
        let after = &trimmed[start + 3..];
        if let Some(end) = after.find("```") {
            return after[..end].trim();
        }
    }
    trimmed
}

pub fn parse_vision_articles(content: &str) -> Result<Vec<DetectedArticleDraft>, String> {
    let json_str = extract_json_block(content);
    if let Ok(env) = serde_json::from_str::<VisionLlmResponseEnvelope>(json_str) {
        if !env.articles.is_empty() {
            return Ok(env.articles);
        }
    }
    if let Ok(arr) = serde_json::from_str::<Vec<DetectedArticleDraft>>(json_str) {
        return Ok(arr);
    }
    if let Ok(single) = serde_json::from_str::<DetectedArticleDraft>(json_str) {
        return Ok(vec![single]);
    }
    Err("LLM response did not contain valid article JSON".to_string())
}

pub async fn analyze_images_with_llm<H: LlmHttp>(
    http: &H,
    base_url: &str,
    model: &str,
    api_key: &str,
    images: &[VisionImageInput],
    hint: &str,
    language: &str,
) -> Result<Vec<DetectedArticleDraft>, String> {
    if images.is_empty() {
        return Err("At least one image is required for AI analysis".to_string());
    }
    let endpoint = format!("{}/chat/completions", base_url.trim_end_matches('/'));
    let lang_label = if language.eq_ignore_ascii_case("de") {
        "German (for eBay.de)"
    } else {
        "German (for eBay.de) with English title_en"
    };

    let system_prompt = format!(
        "You are an expert eBay second-hand listing assistant. Inspect the provided photo(s) and detect every distinct sellable article. \
        Respond ONLY with valid JSON matching: {{\"articles\":[{{\"sku\":\"BRAND-MODEL-VARIANT\",\"title\":\"max 80 chars SEO title in {lang_label}\",\
        \"titleEn\":\"English title\",\"brand\":\"...\",\"model\":\"...\",\"condition\":\"USED_EXCELLENT|USED_GOOD|LIKE_NEW|NEW|NEW_OTHER|FOR_PARTS_OR_NOT_WORKING\",\
        \"conditionDescription\":\"honest note on visible wear\",\"description\":\"<p>Clean HTML listing description mentioning brand, model, condition, included accessories, and any flaws</p>\",\
        \"categoryId\":\"best guess eBay leaf category ID or empty string\",\"categoryQuery\":\"short eBay category search query\",\"priceQuery\":\"short 2-5 word search query for price check\",\"estimatedPrice\":19.99,\
        \"suggestedStartPrice\":9.99,\"aspects\":{{\"Marke\":[\"...\"]}},\"sourceImageIndex\":0,\"cropBox\":[0.0,0.0,1.0,1.0],\"rotationDegrees\":0}}]}}. \
        If an image is rotated sideways or upside down, set rotationDegrees to 90, 180, or 270 (clockwise degrees needed to make it upright; otherwise 0). \
        If multiple distinct articles appear in one image, emit one object per article with accurate fractional cropBox [left,top,right,bottom] in 0..1. \
        Always set 'brand' ('Markenlos' if unbranded for DE) and include 'Marke' in 'aspects'. \
        Keep single-value aspects ('Marke', 'Modell', 'Farbe', 'Produktart', 'Material', 'Sockel', 'Größe', 'Laufradgröße') to exactly 1 element in their array. \
        Never embed literal '|' inside any aspect value (use '/' instead, e.g. 'Xbox Series X/S'). \
        Keep titles <= 80 characters and no ALL CAPS."
    );

    let mut user_content = vec![json!({
        "type": "text",
        "text": if hint.trim().is_empty() {
            "Analyze these product photo(s) and return the JSON articles array.".to_string()
        } else {
            format!("Analyze these product photo(s). Seller hint: {}. Return the JSON articles array.", hint.trim())
        }
    })];

    for img in images {
        let image_url = match img {
            VisionImageInput::JpegBytes(bytes) => {
                format!("data:image/jpeg;base64,{}", B64.encode(bytes))
            }
            VisionImageInput::HttpsUrl(u) => u.clone(),
        };
        user_content.push(json!({
            "type": "image_url",
            "image_url": { "url": image_url }
        }));
    }

    let payload = json!({
        "model": model,
        "temperature": 0.2,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_content }
        ]
    });

    let (status, resp_body) = http.post_json(&endpoint, api_key, payload).await?;
    if !(200..300).contains(&status) {
        return Err(format!("Vision LLM API error ({status}): {resp_body}"));
    }
    let parsed: Value =
        serde_json::from_str(&resp_body).map_err(|e| format!("Invalid LLM JSON response: {e}"))?;
    let content = parsed
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "LLM response missing choices[0].message.content".to_string())?;

    let mut articles = parse_vision_articles(content)?;
    for a in &mut articles {
        if a.title.chars().count() > 80 {
            a.title = a.title.chars().take(80).collect();
        }
        if a.sku.trim().is_empty() {
            a.sku = "ITEM-DETECTED".to_string();
        }
        a.sku = a.sku.trim().to_ascii_uppercase().replace(' ', "-");
        let norm_rot = a.rotation_degrees.rem_euclid(360);
        a.rotation_degrees = match norm_rot {
            45..=134 => 90,
            135..=224 => 180,
            225..=314 => 270,
            _ => 0,
        };
        if a.brand.trim().is_empty() && language.eq_ignore_ascii_case("de") {
            a.brand = "Markenlos".to_string();
        }
        let mut cleaned_aspects: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for (k, vals) in &a.aspects {
            let mut norm_vals: Vec<String> =
                vals.iter().map(|v| v.trim().replace('|', "/")).filter(|v| !v.is_empty()).collect();
            if is_universal_single_value_aspect(k) && norm_vals.len() > 1 {
                norm_vals.truncate(1);
            }
            if !norm_vals.is_empty() {
                cleaned_aspects.insert(k.clone(), norm_vals);
            }
        }
        let has_marke = cleaned_aspects.keys().any(|k| {
            k.trim().eq_ignore_ascii_case("marke") || k.trim().eq_ignore_ascii_case("brand")
        });
        if !has_marke && !a.brand.trim().is_empty() {
            cleaned_aspects.insert("Marke".to_string(), vec![a.brand.trim().replace('|', "/")]);
        }
        a.aspects = cleaned_aspects;
    }
    Ok(articles)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct MockLlmHttp {
        status: u16,
        body: String,
    }

    impl LlmHttp for MockLlmHttp {
        fn post_json<'a>(
            &'a self,
            _url: &'a str,
            _api_key: &'a str,
            _body: Value,
        ) -> BoxFuture<'a, Result<(u16, String), String>> {
            Box::pin(async move { Ok((self.status, self.body.clone())) })
        }
    }

    #[tokio::test]
    async fn test_analyze_images_with_fenced_json() {
        let llm_content = "```json\n{\"articles\":[{\"sku\":\"dell wd19\",\"title\":\"Dell Docking Station WD19 USB-C 130W\",\"brand\":\"Dell\",\"model\":\"WD19\",\"condition\":\"USED_EXCELLENT\",\"description\":\"<p>Top Zustand</p>\",\"categoryQuery\":\"Dell Dockingstation\",\"priceQuery\":\"Dell WD19\",\"estimatedPrice\":45.0,\"suggestedStartPrice\":22.5,\"aspects\":{\"Marke\":[\"Dell\"]},\"sourceImageIndex\":0,\"cropBox\":[0.0,0.0,0.5,1.0]}]}\n```";
        let envelope = json!({
            "choices": [{ "message": { "content": llm_content } }]
        });
        let mock = MockLlmHttp { status: 200, body: envelope.to_string() };

        let articles = analyze_images_with_llm(
            &mock,
            "https://api.openai.com/v1",
            "gpt-4o-mini",
            "sk-test",
            &[VisionImageInput::JpegBytes(vec![1, 2, 3])],
            "Docking station",
            "de",
        )
        .await
        .unwrap();

        assert_eq!(articles.len(), 1);
        assert_eq!(articles[0].sku, "DELL-WD19");
        assert_eq!(articles[0].estimated_price, 45.0);
        assert_eq!(articles[0].crop_box, Some([0.0, 0.0, 0.5, 1.0]));
    }

    #[tokio::test]
    async fn test_analyze_images_errors() {
        let mock = MockLlmHttp { status: 401, body: "Unauthorized".to_string() };
        assert!(analyze_images_with_llm(
            &mock,
            "https://api.openai.com/v1",
            "gpt-4o-mini",
            "",
            &[],
            "",
            "en"
        )
        .await
        .is_err());

        assert!(analyze_images_with_llm(
            &mock,
            "https://api.openai.com/v1",
            "gpt-4o-mini",
            "bad",
            &[VisionImageInput::HttpsUrl("https://example.com/a.jpg".to_string())],
            "",
            "en"
        )
        .await
        .is_err());
    }
}
