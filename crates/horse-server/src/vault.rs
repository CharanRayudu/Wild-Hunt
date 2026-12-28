//! Evidence vault (Phase 2, review §4.2): protected artifact storage behind a
//! storage abstraction. `ArtifactStore` is the boundary; `LocalFileStore` is
//! the implemented adapter (filesystem, digest-addressed). An S3/MinIO adapter
//! can implement the same trait without changing callers — it is deferred and
//! is NOT claimed as implemented (see ADR matrix).
//! Integrity (SHA-256) is verified on write and on every retrieval.
use std::path::PathBuf;
use uuid::Uuid;
use crate::{error::{HorseError, Result}, services::digest_hex};

#[async_trait::async_trait]
pub trait ArtifactStore: Send + Sync {
    async fn put(&self, engagement_id: Uuid, digest: &str, data: &[u8]) -> Result<String>;
    async fn get(&self, engagement_id: Uuid, digest: &str) -> Result<Vec<u8>>;
}

pub struct LocalFileStore { root: PathBuf }

impl LocalFileStore {
    pub fn root_for_check(&self) -> PathBuf { self.root.clone() }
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

/// Distinguish vault retrieve outcomes for operational diagnosis.
/// `expired` is a retention disposition and takes precedence over retrieve
/// results so a retention decision is not reported as tampering or outage.
pub fn classify_integrity_status(retrieve: &Result<Vec<u8>>, disposition: Option<&str>) -> &'static str {
    if disposition == Some("expired") { return "expired"; }
    match retrieve {
        Ok(_) => "verified",
        Err(HorseError::Conflict(_)) => "integrity_failure",
        Err(_) => "unavailable",
    }
}

#[async_trait::async_trait]
impl ArtifactStore for LocalFileStore {
    async fn put(&self, engagement_id: Uuid, digest: &str, data: &[u8]) -> Result<String> {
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
    async fn get(&self, engagement_id: Uuid, digest: &str) -> Result<Vec<u8>> {
        let data = std::fs::read(self.path(engagement_id, digest))
            .map_err(|_| HorseError::Unavailable("artifact missing from vault".into()))?;
        if !verify_integrity(&data, digest) {
            return Err(HorseError::Conflict("artifact failed integrity verification".into()));
        }
        Ok(data)
    }
}

pub fn artifact_ref(engagement_id: Uuid, digest: &str) -> String { format!("vault://{engagement_id}/{digest}") }

/// Startup storage validation (Phase 4.1): in production the backend must be
/// explicitly selected; `s3` requires complete credentials and a reachable
/// endpoint, `local` requires a writable vault directory.
pub async fn startup_check(production: bool) -> Result<String> {
    let backend = std::env::var("HORSE_STORAGE_BACKEND").unwrap_or_default();
    if production && backend.is_empty() {
        return Err(HorseError::Invalid("production requires HORSE_STORAGE_BACKEND=local|s3".into()));
    }
    if backend == "s3" {
        let s3 = S3Store::from_env().ok_or_else(|| HorseError::Invalid(
            "s3 backend requires HORSE_S3_ENDPOINT, HORSE_S3_BUCKET, HORSE_S3_ACCESS_KEY, HORSE_S3_SECRET_KEY".into()))?;
        s3.probe().await?;
        Ok("s3 backend reachable".into())
    } else {
        let root = LocalFileStore::from_env().root_for_check();
        std::fs::create_dir_all(&root).map_err(|e| HorseError::Unavailable(e.to_string()))?;
        let probe = root.join(".horse-write-probe");
        std::fs::write(&probe, b"probe").map_err(|e| HorseError::Unavailable(e.to_string()))?;
        let _ = std::fs::remove_file(&probe);
        Ok(format!("local vault writable at {}", root.display()))
    }
}

// ---------- S3-compatible adapter (Phase 4, SigV4 path-style) ----------
pub fn hmac_sha256(key: &[u8], msg: &[u8]) -> Vec<u8> {
    use sha2::{Digest, Sha256};
    let mut k: Vec<u8> = if key.len() > 64 { Sha256::digest(key).to_vec() } else { key.to_vec() };
    k.resize(64, 0);
    let ipad: Vec<u8> = k.iter().map(|b| b ^ 0x36).collect();
    let opad: Vec<u8> = k.iter().map(|b| b ^ 0x5c).collect();
    let mut inner = Sha256::new(); inner.update(&ipad); inner.update(msg);
    let mut outer = Sha256::new(); outer.update(&opad); outer.update(inner.finalize());
    outer.finalize().to_vec()
}
fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }

pub struct S3Store { endpoint: String, bucket: String, access: String, secret: String, region: String, client: reqwest::Client }
impl S3Store {
    pub fn new(endpoint: &str, bucket: &str, access: &str, secret: &str, region: &str) -> Self {
        Self { endpoint: endpoint.trim_end_matches('/').into(), bucket: bucket.into(), access: access.into(),
               secret: secret.into(), region: region.into(), client: reqwest::Client::new() }
    }
    pub fn from_env() -> Option<Self> {
        Some(Self::new(&std::env::var("HORSE_S3_ENDPOINT").ok()?, &std::env::var("HORSE_S3_BUCKET").ok()?,
                       &std::env::var("HORSE_S3_ACCESS_KEY").ok()?, &std::env::var("HORSE_S3_SECRET_KEY").ok()?,
                       &std::env::var("HORSE_S3_REGION").unwrap_or_else(|_| "us-east-1".into())))
    }
    fn signed_headers(&self, method: &str, uri_path: &str, host: &str, payload_hash: &str) -> Vec<(String, String)> {
        let now = chrono::Utc::now();
        let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
        let date = now.format("%Y%m%d").to_string();
        let canonical = format!("{method}\n{uri_path}\n\nhost:{host}\nx-amz-content-sha256:{payload_hash}\nx-amz-date:{amz_date}\n\nhost;x-amz-content-sha256;x-amz-date\n{payload_hash}");
        let scope = format!("{date}/{}/s3/aws4_request", self.region);
        let to_sign = format!("AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}", crate::services::digest_hex(canonical.as_bytes()));
        let k_date = hmac_sha256(format!("AWS4{}", self.secret).as_bytes(), date.as_bytes());
        let k_region = hmac_sha256(&k_date, self.region.as_bytes());
        let k_service = hmac_sha256(&k_region, b"s3");
        let k_signing = hmac_sha256(&k_service, b"aws4_request");
        let signature = hex(&hmac_sha256(&k_signing, to_sign.as_bytes()));
        vec![("x-amz-content-sha256".into(), payload_hash.into()), ("x-amz-date".into(), amz_date),
             ("authorization".into(), format!("AWS4-HMAC-SHA256 Credential={}/{scope}, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature={signature}", self.access))]
    }
    /// Reachability probe: a signed GET for a random probe key; 404 means the
    /// endpoint answered (reachable), transport/5xx errors mean it did not.
    pub async fn probe(&self) -> Result<()> {
        match self.get(Uuid::nil(), &crate::services::digest_hex(b"horse-probe-absent")).await {
            Ok(_) => Ok(()),
            Err(HorseError::Unavailable(msg)) if msg.contains("404") || msg.contains("status 404") => Ok(()),
            Err(e) => Err(e),
        }
    }
    pub async fn create_bucket(&self) -> Result<()> {
        let path = format!("/{}", self.bucket);
        let host = self.endpoint.trim_start_matches("http://").trim_start_matches("https://").to_string();
        let empty = crate::services::digest_hex(b"");
        let mut req = self.client.put(format!("{}{path}", self.endpoint));
        for (k, v) in self.signed_headers("PUT", &path, &host, &empty) { req = req.header(k, v); }
        let resp = req.send().await.map_err(|e| HorseError::Unavailable(format!("s3 create-bucket: {e}")))?;
        if resp.status().is_success() || resp.status().as_u16() == 409 { Ok(()) }
        else { Err(HorseError::Unavailable(format!("s3 create-bucket status {}", resp.status()))) }
    }
    fn url_and_host(&self, engagement_id: Uuid, digest: &str) -> (String, String, String) {
        let path = format!("/{}/{engagement_id}/{digest}.bin", self.bucket);
        let host = self.endpoint.trim_start_matches("http://").trim_start_matches("https://").to_string();
        (format!("{}{path}", self.endpoint), host, path)
    }
}

#[async_trait::async_trait]
impl ArtifactStore for S3Store {
    async fn put(&self, engagement_id: Uuid, digest: &str, data: &[u8]) -> Result<String> {
        if !verify_integrity(data, digest) { return Err(HorseError::Conflict("digest mismatch on intake".into())); }
        let (url, host, path) = self.url_and_host(engagement_id, digest);
        let mut req = self.client.put(&url);
        for (k, v) in self.signed_headers("PUT", &path, &host, digest) { req = req.header(k, v); }
        let resp = req.body(data.to_vec()).send().await.map_err(|e| HorseError::Unavailable(format!("s3 put: {e}")))?;
        if !resp.status().is_success() { return Err(HorseError::Unavailable(format!("s3 put status {}", resp.status()))); }
        Ok(format!("s3://{}/{engagement_id}/{digest}", self.bucket))
    }
    async fn get(&self, engagement_id: Uuid, digest: &str) -> Result<Vec<u8>> {
        let (url, host, path) = self.url_and_host(engagement_id, digest);
        let empty = crate::services::digest_hex(b"");
        let mut req = self.client.get(&url);
        for (k, v) in self.signed_headers("GET", &path, &host, &empty) { req = req.header(k, v); }
        let resp = req.send().await.map_err(|e| HorseError::Unavailable(format!("s3 get: {e}")))?;
        if !resp.status().is_success() { return Err(HorseError::Unavailable(format!("s3 get status {}", resp.status()))); }
        let data = resp.bytes().await.map_err(|e| HorseError::Unavailable(e.to_string()))?.to_vec();
        if !verify_integrity(&data, digest) { return Err(HorseError::Conflict("s3 artifact failed integrity verification".into())); }
        Ok(data)
    }
}

/// Default store (Phase 4): HORSE_STORAGE_BACKEND=s3 selects the S3-compatible
/// adapter; anything else uses the local filesystem adapter.
pub fn default_store() -> Box<dyn ArtifactStore> {
    if std::env::var("HORSE_STORAGE_BACKEND").map(|v| v == "s3").unwrap_or(false) {
        if let Some(s3) = S3Store::from_env() { return Box::new(s3); }
        tracing_s3_fallback();
    }
    Box::new(LocalFileStore::from_env())
}
fn tracing_s3_fallback() { eprintln!("HORSE_STORAGE_BACKEND=s3 but S3 env incomplete: falling back to local vault"); }
pub async fn store(engagement_id: Uuid, digest: &str, data: &[u8]) -> Result<String> { default_store().put(engagement_id, digest, data).await }
pub async fn retrieve(engagement_id: Uuid, digest: &str) -> Result<Vec<u8>> { default_store().get(engagement_id, digest).await }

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
    fn hmac_rfc4231_case1() {
        // RFC 4231 Test Case 1: key = 0x0b x20, data = "Hi There"
        assert_eq!(hex(&hmac_sha256(&[0x0b; 20], b"Hi There")),
                   "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
    }
    #[tokio::test]
    async fn local_store_roundtrip_and_tamper_detection() {
        let root = std::env::temp_dir().join(format!("horse-vault-unit-{}", Uuid::new_v4()));
        let store = LocalFileStore::new(root.clone());
        let eng = Uuid::new_v4();
        let data = b"original evidence";
        let digest = digest_hex(data);
        store.put(eng, &digest, data).await.unwrap();
        assert_eq!(store.get(eng, &digest).await.unwrap(), data);
        std::fs::write(root.join(eng.to_string()).join(format!("{digest}.bin")), b"tampered").unwrap();
        let tampered = store.get(eng, &digest).await;
        assert!(matches!(tampered, Err(HorseError::Conflict(_))), "tampered artifact must fail integrity");
        assert_eq!(classify_integrity_status(&tampered, None), "integrity_failure");
        let missing = store.get(eng, &digest_hex(b"absent")).await;
        assert!(matches!(missing, Err(HorseError::Unavailable(_))), "missing artifact must be unavailable");
        assert_eq!(classify_integrity_status(&missing, None), "unavailable");
        assert_eq!(classify_integrity_status(&Ok(data.to_vec()), Some("expired")), "expired");
        assert_eq!(classify_integrity_status(&Ok(data.to_vec()), None), "verified");
    }
}
