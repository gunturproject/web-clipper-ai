use aes_gcm::{aead::{Aead, KeyInit, OsRng}, Aes256Gcm, Nonce};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use hkdf::Hkdf;
use rand::RngCore;
use sha2::Sha256;
use zeroize::Zeroize;

use crate::error::AppError;

const VERSION: u8 = 1;

fn decode_master(master: &str) -> Result<[u8; 32], AppError> {
    let raw = master.trim();
    let bytes = if raw.len() == 64 && raw.chars().all(|c| c.is_ascii_hexdigit()) {
        hex::decode(raw).map_err(|_| AppError::Anyhow("invalid MASTER_KEY hex".into()))?
    } else {
        URL_SAFE_NO_PAD.decode(raw).or_else(|_| base64::engine::general_purpose::STANDARD.decode(raw))
            .map_err(|_| AppError::Anyhow("invalid MASTER_KEY base64/hex".into()))?
    };
    if bytes.len() != 32 { return Err(AppError::Anyhow("MASTER_KEY must be 32 bytes".into())); }
    let mut out = [0u8; 32]; out.copy_from_slice(&bytes); Ok(out)
}

fn derive_record_key(master: &[u8; 32], salt: &[u8], info: &[u8]) -> Result<[u8; 32], AppError> {
    let hk = Hkdf::<Sha256>::new(Some(salt), master);
    let mut okm = [0u8; 32];
    hk.expand(info, &mut okm).map_err(|_| AppError::Anyhow("hkdf expand failed".into()))?;
    Ok(okm)
}

pub fn encrypt_secret(master: &str, plaintext: &str, aad: &str) -> Result<String, AppError> {
    let mut master_key = decode_master(master)?;
    let mut salt = [0u8; 16]; OsRng.fill_bytes(&mut salt);
    let mut nonce_bytes = [0u8; 12]; OsRng.fill_bytes(&mut nonce_bytes);
    let mut key = derive_record_key(&master_key, &salt, aad.as_bytes())?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| AppError::Anyhow("cipher init failed".into()))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let ct = cipher.encrypt(nonce, aes_gcm::aead::Payload { msg: plaintext.as_bytes(), aad: aad.as_bytes() })
        .map_err(|_| AppError::Anyhow("encrypt failed".into()))?;
    key.zeroize(); master_key.zeroize();
    Ok(format!("v{}:{}:{}:{}", VERSION, URL_SAFE_NO_PAD.encode(salt), URL_SAFE_NO_PAD.encode(nonce_bytes), URL_SAFE_NO_PAD.encode(ct)))
}

pub fn decrypt_secret(master: &str, packed: &str, aad: &str) -> Result<String, AppError> {
    let mut master_key = decode_master(master)?;
    let parts: Vec<&str> = packed.split(':').collect();
    if parts.len() != 4 || parts[0] != "v1" { return Err(AppError::Anyhow("invalid encrypted payload".into())); }
    let salt = URL_SAFE_NO_PAD.decode(parts[1]).map_err(|_| AppError::Anyhow("invalid payload".into()))?;
    let nonce_bytes = URL_SAFE_NO_PAD.decode(parts[2]).map_err(|_| AppError::Anyhow("invalid payload".into()))?;
    let ct = URL_SAFE_NO_PAD.decode(parts[3]).map_err(|_| AppError::Anyhow("invalid payload".into()))?;
    let mut key = derive_record_key(&master_key, &salt, aad.as_bytes())?;
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| AppError::Anyhow("cipher init failed".into()))?;
    let nonce = Nonce::from_slice(&nonce_bytes);
    let pt = cipher.decrypt(nonce, aes_gcm::aead::Payload { msg: &ct, aad: aad.as_bytes() })
        .map_err(|_| AppError::Anyhow("decrypt failed".into()))?;
    key.zeroize(); master_key.zeroize();
    String::from_utf8(pt).map_err(|_| AppError::Anyhow("decrypt utf8 failed".into()))
}

pub fn hash_password(password: &str) -> Result<String, AppError> {
    let salt = SaltString::generate(&mut OsRng);
    let hash = Argon2::default().hash_password(password.as_bytes(), &salt)
        .map_err(|_| AppError::Anyhow("password hash failed".into()))?;
    Ok(hash.to_string())
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else { return false; };
    Argon2::default().verify_password(password.as_bytes(), &parsed).is_ok()
}

pub fn fingerprint(secret: &str) -> String {
    let d = Sha256::digest(secret.as_bytes());
    hex::encode(d)[..16].to_string()
}

pub fn last4(secret: &str) -> String {
    let t = secret.trim();
    let n = t.chars().count();
    t.chars().skip(n.saturating_sub(4)).collect()
}
