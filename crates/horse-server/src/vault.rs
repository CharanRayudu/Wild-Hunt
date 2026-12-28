//! Evidence vault (Phase 2, review §4.2): actual protected artifact storage.
//! Bytes are persisted under HORSE_VAULT_DIR/<engagement>/<digest>.bin and
//! integrity is verified (SHA-256) on write and on every retrieval — a digest
//! alone does not preserve evidence, the stored bytes do.
use std::path::PathBuf;
use uuid::Uuid;
use crate::{error::{HorseError, Result}, services::digest_hex};

pub fn vault_root() -> PathBuf {
    PathBuf::from(std::env::var("HORSE_VAULT_DIR").unwrap_or_else(|_| "vault".into()))
}
pub fn artifact_ref(engagement_id: Uuid, digest: &str) -> String { format!("vault://{engagement_id}/{digest}") }
fn artifact_path(engagement_id: Uuid, digest: &str) -> PathBuf {
    // Path is constructed from server-side ids/digest only — never from stored strings.
    vault_root().join(engagement_id.to_string()).join(format!("{digest}.bin"))
}

pub fn verify_integrity(data: &[u8], expected_digest: &str) -> bool { digest_hex(data) == expected_digest }

pub fn store(engagement_id: Uuid, digest: &str, data: &[u8]) -> Result<String> {
    if !verify_integrity(data, digest) { return Err(HorseError::Conflict("digest mismatch on intake".into())); }
    let path = artifact_path(engagement_id, digest);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| HorseError::Unavailable(e.to_string()))?;
    }
    if !path.exists() {
        std::fs::write(&path, data).map_err(|e| HorseError::Unavailable(e.to_string()))?;
    }
    let back = std::fs::read(&path).map_err(|e| HorseError::Unavailable(e.to_string()))?;
    if !verify_integrity(&back, digest) { return Err(HorseError::Conflict("vault integrity verification failed".into())); }
    Ok(artifact_ref(engagement_id, digest))
}

pub fn retrieve(engagement_id: Uuid, digest: &str) -> Result<Vec<u8>> {
    let data = std::fs::read(artifact_path(engagement_id, digest))
        .map_err(|_| HorseError::Unavailable("artifact missing from vault".into()))?;
    if !verify_integrity(&data, digest) {
        return Err(HorseError::Conflict("artifact failed integrity verification".into()));
    }
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn integrity_check() {
        let d = digest_hex(b"evidence");
        assert!(verify_integrity(b"evidence", &d));
        assert!(!verify_integrity(b"tampered", &d));
    }
}
