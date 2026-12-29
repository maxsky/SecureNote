//! 本地库：整库用 SQLCipher 加密，密钥是随机的 32 字节，由调用方存在系统的钥匙串里。每个实例一个库。
//!
//! 界面和同步各开一个连接（WAL）：同步在写的时候列表照样能读。
mod library;
mod mirror;
mod schema;

use std::fmt::Write as _;
use std::path::Path;
use std::time::Duration;

use rusqlite::{Connection, ErrorCode};
use thiserror::Error;
use zeroize::Zeroizing;

pub use library::{NoteItem, NoteOrder, NoteScope, SearchHits};
pub use mirror::{Position, SyncState};

#[derive(Debug, Error)]
pub enum StoreError {
    /// 密钥不对，或者文件不是数据库
    #[error("wrong key or not a database")]
    WrongKey,
    /// 库是更新的版本建的
    #[error("created by a newer version")]
    TooNew,
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    #[error("bad data in the store: {0}")]
    Json(#[from] serde_json::Error),
}

pub type StoreKey = [u8; 32];

pub struct Store {
    db: Connection,
}

impl Store {
    pub fn open(path: &Path, key: &StoreKey) -> Result<Self, StoreError> {
        let mut db = Connection::open(path)?;
        // 直接给出 32 字节的密钥（x'…'），不再做口令派生：密钥本来就是随机的
        let mut sql = Zeroizing::new(String::with_capacity(96));
        sql.push_str("PRAGMA key = \"x'");
        for byte in key {
            let _ = write!(sql, "{byte:02x}");
        }
        sql.push_str("'\"");
        db.execute_batch(&sql)?;
        // 第一次真正读文件：密钥不对在这里就知道
        match db.query_row("SELECT count(*) FROM sqlite_master", [], |_| Ok(())) {
            Err(error) if error.sqlite_error_code() == Some(ErrorCode::NotADatabase) => {
                return Err(StoreError::WrongKey);
            }
            other => other?,
        }
        db.busy_timeout(Duration::from_secs(5))?;
        // 临时数据只放内存：不在磁盘上留明文
        db.execute_batch(
            "PRAGMA temp_store = MEMORY; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;",
        )?;
        if !schema::migrate(&mut db)? {
            return Err(StoreError::TooNew);
        }
        Ok(Self { db })
    }

    /// 把 SQLite 缓存着的页还给系统（窗口关掉、大批量同步之后）
    pub fn release_memory(&self) -> Result<(), StoreError> {
        self.db.release_memory()?;
        Ok(())
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub const KEY: StoreKey = [7; 32];

    pub fn temp_store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("store.db"), &KEY).unwrap();
        (dir, store)
    }

    #[test]
    fn the_file_is_encrypted_and_needs_the_right_key() {
        let (dir, store) = temp_store();
        store
            .db
            .execute_batch(
                "CREATE TABLE plain (x); INSERT INTO plain VALUES ('needle in the file');",
            )
            .unwrap();
        store
            .db
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE)")
            .unwrap();
        let path = dir.path().join("store.db");
        let bytes = std::fs::read(&path).unwrap();
        assert!(!bytes.starts_with(b"SQLite format 3"));
        assert!(!bytes.windows(6).any(|window| window == b"needle"));
        assert!(matches!(
            Store::open(&path, &[8; 32]),
            Err(StoreError::WrongKey)
        ));
        Store::open(&path, &KEY).unwrap();
    }

    #[test]
    fn a_store_from_a_newer_version_is_refused() {
        let (dir, store) = temp_store();
        store.db.pragma_update(None, "user_version", 99).unwrap();
        drop(store);
        assert!(matches!(
            Store::open(&dir.path().join("store.db"), &KEY),
            Err(StoreError::TooNew)
        ));
    }

    /// 加密用的是系统自带的 CommonCrypto，不用另带 OpenSSL
    #[test]
    #[cfg(target_os = "macos")]
    fn encryption_comes_from_the_system() {
        let (_dir, store) = temp_store();
        let provider: String = store
            .db
            .query_row("PRAGMA cipher_provider", [], |row| row.get(0))
            .unwrap();
        assert_eq!(provider, "commoncrypto");
    }
}
