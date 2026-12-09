use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::GenericImageView;
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use url::Url;

pub const MIN_EDGE_PX: u32 = 500;
pub const DEFAULT_MAX_EDGE_PX: u32 = 1600;
#[allow(dead_code)]
pub const PREVIEW_MAX_EDGE_PX: u32 = 768;
pub const JPEG_QUALITY: u8 = 88;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImageInfo {
    pub width: u32,
    pub height: u32,
    pub bytes: usize,
    pub megapixels: f64,
    pub is_large_enough: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProcessedImage {
    pub bytes: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

pub fn inspect_image(bytes: &[u8]) -> Result<ImageInfo, String> {
    let img = image::load_from_memory(bytes).map_err(|e| format!("Invalid image data: {e}"))?;
    let (width, height) = img.dimensions();
    let megapixels = ((width as f64 * height as f64) / 1_000_000.0 * 100.0).round() / 100.0;
    Ok(ImageInfo {
        width,
        height,
        bytes: bytes.len(),
        megapixels,
        is_large_enough: width.max(height) >= MIN_EDGE_PX,
    })
}

fn encode_jpeg(img: &image::DynamicImage, max_edge: u32) -> Result<ProcessedImage, String> {
    let (w, h) = img.dimensions();
    let resized = if max_edge > 0 && w.max(h) > max_edge {
        img.resize(max_edge, max_edge, FilterType::Lanczos3)
    } else {
        img.clone()
    };
    let (out_w, out_h) = resized.dimensions();
    let rgb = resized.to_rgb8();
    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut out, JPEG_QUALITY);
    encoder.encode_image(&rgb).map_err(|e| format!("JPEG encode failed: {e}"))?;
    Ok(ProcessedImage { bytes: out, width: out_w, height: out_h })
}

pub fn prepare_jpeg(bytes: &[u8], max_edge: u32) -> Result<ProcessedImage, String> {
    let img = image::load_from_memory(bytes).map_err(|e| format!("Invalid image data: {e}"))?;
    encode_jpeg(&img, max_edge)
}

pub fn crop_image(
    bytes: &[u8],
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
    max_edge: u32,
) -> Result<ProcessedImage, String> {
    if ![left, top, right, bottom].iter().all(|v| v.is_finite()) {
        return Err("Crop coordinates must be finite numbers".to_string());
    }
    let img = image::load_from_memory(bytes).map_err(|e| format!("Invalid image data: {e}"))?;
    let (w, h) = img.dimensions();
    let is_fractional = [left, top, right, bottom].iter().all(|&v| (0.0..=1.0).contains(&v));

    let (x0, y0, x1, y1) = if is_fractional {
        (
            (left * w as f64).round().clamp(0.0, w as f64) as u32,
            (top * h as f64).round().clamp(0.0, h as f64) as u32,
            (right * w as f64).round().clamp(0.0, w as f64) as u32,
            (bottom * h as f64).round().clamp(0.0, h as f64) as u32,
        )
    } else {
        (
            left.round().clamp(0.0, w as f64) as u32,
            top.round().clamp(0.0, h as f64) as u32,
            right.round().clamp(0.0, w as f64) as u32,
            bottom.round().clamp(0.0, h as f64) as u32,
        )
    };

    if x1 <= x0 || y1 <= y0 {
        return Err(format!("Crop box ({x0},{y0})..({x1},{y1}) is empty"));
    }

    let cropped = img.crop_imm(x0, y0, x1 - x0, y1 - y0);
    encode_jpeg(&cropped, max_edge)
}

pub fn split_grid(
    bytes: &[u8],
    columns: u32,
    rows: u32,
    max_edge: u32,
) -> Result<Vec<ProcessedImage>, String> {
    if columns == 0 || rows == 0 || columns > 10 || rows > 10 {
        return Err("columns and rows must be between 1 and 10".to_string());
    }
    let img = image::load_from_memory(bytes).map_err(|e| format!("Invalid image data: {e}"))?;
    let (w, h) = img.dimensions();
    if w < columns || h < rows {
        return Err("Image is too small for requested grid split".to_string());
    }

    let mut tiles = Vec::with_capacity((columns * rows) as usize);
    for r in 0..rows {
        let y0 = r * h / rows;
        let y1 = (r + 1) * h / rows;
        for c in 0..columns {
            let x0 = c * w / columns;
            let x1 = (c + 1) * w / columns;
            let tile = img.crop_imm(x0, y0, x1 - x0, y1 - y0);
            tiles.push(encode_jpeg(&tile, max_edge)?);
        }
    }
    Ok(tiles)
}

fn is_disallowed_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_multicast()
                || v4.is_unspecified()
                // CGNAT 100.64.0.0/10
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || ((v6.segments()[0] & 0xfe00) == 0xfc00) // ULA fc00::/7
                || ((v6.segments()[0] & 0xffc0) == 0xfe80) // link-local fe80::/10
        }
    }
}

/// Validates that an external image URL is safe to fetch server-side (SSRF guard).
pub fn validate_external_image_url(raw: &str) -> Result<Url, String> {
    let parsed = Url::parse(raw.trim()).map_err(|_| "Invalid URL".to_string())?;
    if parsed.scheme() != "https" {
        return Err("Only https:// external URLs are permitted".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Credentials inside URL are not permitted".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL must contain a host".to_string())?
        .to_ascii_lowercase();
    if host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host == "metadata.google.internal"
    {
        return Err("Disallowed internal host".to_string());
    }
    if let Ok(ip) = host.trim_matches(|c| c == '[' || c == ']').parse::<IpAddr>() {
        if is_disallowed_ip(ip) {
            return Err("Disallowed private or loopback IP address".to_string());
        }
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat, RgbImage};
    use std::io::Cursor;

    fn sample_png_bytes(w: u32, h: u32) -> Vec<u8> {
        let mut img = RgbImage::new(w, h);
        for (x, y, px) in img.enumerate_pixels_mut() {
            *px = image::Rgb([(x % 255) as u8, (y % 255) as u8, 128]);
        }
        let mut cursor = Cursor::new(Vec::new());
        image::DynamicImage::ImageRgb8(img).write_to(&mut cursor, ImageFormat::Png).unwrap();
        cursor.into_inner()
    }

    #[test]
    fn test_inspect_and_prepare_jpeg() {
        let png = sample_png_bytes(1000, 600);
        let info = inspect_image(&png).unwrap();
        assert_eq!(info.width, 1000);
        assert_eq!(info.height, 600);
        assert!(info.is_large_enough);
        assert_eq!(info.megapixels, 0.6);

        let prepared = prepare_jpeg(&png, PREVIEW_MAX_EDGE_PX).unwrap();
        assert_eq!(prepared.width, 768);
        assert!(prepared.bytes.starts_with(&[0xff, 0xd8]));
    }

    #[test]
    fn test_crop_fractional_and_pixel() {
        let png = sample_png_bytes(400, 200);
        let frac = crop_image(&png, 0.0, 0.0, 0.5, 1.0, DEFAULT_MAX_EDGE_PX).unwrap();
        assert_eq!(frac.width, 200);
        assert_eq!(frac.height, 200);

        let px = crop_image(&png, 10.0, 20.0, 110.0, 120.0, DEFAULT_MAX_EDGE_PX).unwrap();
        assert_eq!(px.width, 100);
        assert_eq!(px.height, 100);

        assert!(crop_image(&png, 0.5, 0.0, 0.5, 1.0, DEFAULT_MAX_EDGE_PX).is_err());
        assert!(crop_image(&png, f64::NAN, 0.0, 0.5, 1.0, DEFAULT_MAX_EDGE_PX).is_err());
    }

    #[test]
    fn test_split_grid() {
        let png = sample_png_bytes(400, 200);
        let tiles = split_grid(&png, 2, 2, DEFAULT_MAX_EDGE_PX).unwrap();
        assert_eq!(tiles.len(), 4);
        assert_eq!(tiles[0].width, 200);
        assert_eq!(tiles[0].height, 100);
        assert!(split_grid(&png, 0, 2, DEFAULT_MAX_EDGE_PX).is_err());
    }

    #[test]
    fn test_ssrf_url_guard() {
        assert!(validate_external_image_url("https://lh3.googleusercontent.com/d/ABC").is_ok());
        assert!(validate_external_image_url("http://lh3.googleusercontent.com/d/ABC").is_err());
        assert!(validate_external_image_url("https://127.0.0.1/img.jpg").is_err());
        assert!(validate_external_image_url("https://169.254.169.254/latest").is_err());
        assert!(validate_external_image_url("https://10.0.0.1/a.jpg").is_err());
        assert!(validate_external_image_url("https://localhost/a.jpg").is_err());
        assert!(validate_external_image_url("https://user:pass@example.com/a.jpg").is_err());
    }
}
