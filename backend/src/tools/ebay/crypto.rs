use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use rand::RngCore;
use sha2::{Digest, Sha256};

const ENV_KEY_NAME: &str = "EBAY_ENCRYPTION_KEY";
const FALLBACK_KEY_NAME: &str = "SESSION_SECRET";
const DEV_FALLBACK_SEED: &str = "tools-dev-only-ebay-encryption-key-do-not-use-in-prod";

fn derive_key_bytes(secret: &str) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(secret.as_bytes());
    let digest = hasher.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

fn configured_secret() -> String {
    if let Ok(v) = std::env::var(ENV_KEY_NAME) {
        if !v.trim().is_empty() {
            return v;
        }
    }
    if let Ok(v) = std::env::var(FALLBACK_KEY_NAME) {
        if !v.trim().is_empty() {
            return v;
        }
    }
    tracing::warn!(
        "{ENV_KEY_NAME} is not set; using development fallback key. Set {ENV_KEY_NAME} in production."
    );
    DEV_FALLBACK_SEED.to_string()
}

pub fn encrypt_secret_with_key(plaintext: &str, key_secret: &str) -> Result<String, String> {
    if plaintext.is_empty() {
        return Ok(String::new());
    }
    let key = derive_key_bytes(key_secret);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("Cipher init failed: {e}"))?;
    let mut nonce_bytes = [0u8; 12];
    rand::rng().fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_bytes())
        .map_err(|e| format!("Encryption failed: {e}"))?;

    let mut combined = Vec::with_capacity(12 + ciphertext.len());
    combined.extend_from_slice(&nonce_bytes);
    combined.extend_from_slice(&ciphertext);
    Ok(format!("v1:{}", B64.encode(combined)))
}

pub fn decrypt_secret_with_key(encoded: &str, key_secret: &str) -> Result<String, String> {
    if encoded.trim().is_empty() {
        return Ok(String::new());
    }
    let b64_part = encoded
        .strip_prefix("v1:")
        .ok_or_else(|| "Unsupported encrypted secret format".to_string())?;
    let raw = B64.decode(b64_part).map_err(|_| "Invalid base64 in encrypted secret".to_string())?;
    if raw.len() < 13 {
        return Err("Encrypted secret payload is truncated".to_string());
    }
    let (nonce_bytes, ciphertext) = raw.split_at(12);
    let key = derive_key_bytes(key_secret);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| format!("Cipher init failed: {e}"))?;
    let plaintext = cipher
        .decrypt(Nonce::from_slice(nonce_bytes), ciphertext)
        .map_err(|_| "Decryption failed (wrong key or tampered payload)".to_string())?;
    String::from_utf8(plaintext).map_err(|_| "Decrypted secret is not valid UTF-8".to_string())
}

pub fn encrypt_secret(plaintext: &str) -> Result<String, String> {
    let secret = configured_secret();
    encrypt_secret_with_key(plaintext, &secret)
}

pub fn decrypt_secret(encoded: &str) -> Result<String, String> {
    let secret = configured_secret();
    decrypt_secret_with_key(encoded, &secret)
}

/// Generate a new Personal Access Token (`tools_pat_<32-hex>`) and its SHA-256 hex digest.
pub fn generate_pat() -> (String, String, String) {
    let mut bytes = [0u8; 24];
    rand::rng().fill_bytes(&mut bytes);
    let random_hex = hex::encode(bytes);
    let raw = format!("tools_pat_{random_hex}");
    let prefix = raw.chars().take(16).collect::<String>();
    let hash = crate::middleware::session_middleware::hash_pat_token(&raw);
    (raw, prefix, hash)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_encrypt_decrypt_roundtrip() {
        let key = "super-secret-master-key";
        let secret = "ebay-refresh-token-12345";
        let enc = encrypt_secret_with_key(secret, key).unwrap();
        assert!(enc.starts_with("v1:"));
        assert_ne!(enc, secret);

        let dec = decrypt_secret_with_key(&enc, key).unwrap();
        assert_eq!(dec, secret);
    }

    #[test]
    fn test_encrypt_empty_and_wrong_key() {
        assert_eq!(encrypt_secret_with_key("", "k").unwrap(), "");
        assert_eq!(decrypt_secret_with_key("", "k").unwrap(), "");

        let enc = encrypt_secret_with_key("abc", "key-a").unwrap();
        assert!(decrypt_secret_with_key(&enc, "key-b").is_err());
        assert!(decrypt_secret_with_key("bad-prefix", "key-a").is_err());
        assert!(decrypt_secret_with_key("v1:not_base64!", "key-a").is_err());
        assert!(decrypt_secret_with_key("v1:AAAA", "key-a").is_err());
    }

    #[test]
    fn test_generate_pat() {
        let (raw, prefix, hash) = generate_pat();
        assert!(raw.starts_with("tools_pat_"));
        assert_eq!(prefix.len(), 16);
        assert_eq!(hash.len(), 64);
        assert_eq!(hash, crate::middleware::session_middleware::hash_pat_token(&raw));
    }
}
