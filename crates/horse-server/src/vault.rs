//! Evidence vault (Phase 2, review §4.2): protected artifact storage behind a
//! storage abstraction. `ArtifactStore` is the boundary; `LocalFileStore` is
//! the implemented adapter (filesystem, digest-addressed). An S3/MinIO adapter
//! can implement the same trait without changing callers — it is deferred and
//! is NOT claimed as implemented (see ADR matrix).
//! Integrity (SHA-256) is verified on write and on every retrieval.
use std::path::PathBuf;
use uuid::Uuid;
use crate::{error::{HorseError, Result}, services::digest_hex};

pub trait ArtifactStore: Send + Sync {
    fn put(&self, engagement_id: Uuid, digest: &str, data: &[u8]) -> Result<String>;
    fn get(&self, engagement_id: Uuid, digest: &str) -> Result<Vec<u8>>;
}

pub struct LocalFileStore { root: PathBuf }

impl LocalFileStore {
    pub fn new(root: PathBuf) -> Self { Self { root } }
    pub fn from_env() -> Self {
        Self::new(PathBuf::from(std::env::var("HORSE_VAULT_DIR").unwrap_or_else(|_| "vault".into())))
    }
    fn path(&self, engagement_id: Uuid, digest: &str) -> PathBuf {
        // Built from server-side ids/digest only — never from stored strings.
        self.root.join(engagement_id.to_string()).join(format!("{digest}.bin"))
    }
}

pub fn verify_integrity(data: &[u8], expected_digest: &str) -> bool { digest_hex(data) == expected_digest }

impl ArtifactStore for LocalFileStore {
    fn put(&self, engagement_id: Uuid, digest: &str, data: &[u8]) -> Result<String> {
        if !verify_integrity(data, digest) { return Err(HorseError::Conflict("digest mismatch on intake".into())); }
        let path = self.path(engagement_id, digest);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| HorseError::Unavailable(e.to_string()))?;
        }
        if !path.exists() {
            std::fs::write(&path, data).map_err(|e| HorseError::Unavailable(e.to_string()))?;
        }
        let back = std::fs::read(&path).map_err(|e| HorseError::Unavailable(e.to_string()))?;
        if !verify_integrity(&back, digest) { return Err(HorseError::Conflict("vault integrity verification failed".into())); }
        Ok(format!("vault://{engagement_id}/{digest}"))
    }
    fn get(&self, engagement_id: Uuid, digest: &str) -> Result<Vec<u8>> {
        let data = std::fs::read(self.path(engagement_id, digest))
            .map_err(|_| HorseError::Unavailable("artifact missing from vault".into()))?;
        if !verify_integrity(&data, digest) {
            return Err(HorseError::Conflict("artifact failed integrity verification".into()));
        }
        Ok(data)
    }
}

pub fn artifact_ref(engagement_id: Uuid, digest: &str) -> String { format!("vault://{engagement_id}/{digest}") }

/// Default store used by services (env-configured local adapter).
pub fn default_store() -> LocalFileStore { LocalFileStore::from_env() }
pub fn store(engagement_id: Uuid, digest: &str, data: &[u8]) -> Result<String> { default_store().put(engagement_id, digest, data) }
pub fn retrieve(engagement_id: Uuid, digest: &str) -> Result<Vec<u8>> { default_store().get(engagement_id, digest) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn integrity_check() {
        let d = digest_hex(b"evidence");
        assert!(verify_integrity(b"evidence", &d));
        assert!(!verify_integrity(b"tampered", &d));
    }
    #[test]
    fn local_store_roundtrip_and_tamper_detection() {
        let root = std::env::temp_dir().join(format!("horse-vault-unit-{}", Uuid::new_v4()));
        let store = LocalFileStore::new(root.clone());
        let eng = Uuid::new_v4();
        let data = b"original evidence";
        let digest = digest_hex(data);
        store.put(eng, &digest, data).unwrap();
        assert_eq!(store.get(eng, &digest).unwrap(), data);
        std::fs::write(root.join(eng.to_string()).join(format!("{digest}.bin")), b"tampered").unwrap();
        assert!(store.get(eng, &digest).is_err(), "tampered artifact must fail integrity");
    }
}
