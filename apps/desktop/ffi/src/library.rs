//! 界面读的本地库：文件夹、列表、搜索。
use std::path::Path;
use std::sync::Mutex;

use securenote_core::models;
use securenote_core::store::{self, NoteScope, Store, StoreError, StoreKey};
use zeroize::Zeroizing;

use crate::lock;

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum LibraryError {
    /// 密钥不对，或者文件坏了：删掉重新同步
    #[error("wrong key or not a database")]
    WrongKey,
    /// 库是更新的版本建的
    #[error("created by a newer version")]
    TooNew,
    #[error("{reason}")]
    Failed { reason: String },
}

impl From<StoreError> for LibraryError {
    fn from(error: StoreError) -> Self {
        match error {
            StoreError::WrongKey => Self::WrongKey,
            StoreError::TooNew => Self::TooNew,
            other => Self::Failed {
                reason: other.to_string(),
            },
        }
    }
}

/// 32 字节的密钥。传进来的那一份用完清零
pub(crate) fn store_key(bytes: Vec<u8>) -> Result<Zeroizing<StoreKey>, LibraryError> {
    let bytes = Zeroizing::new(bytes);
    let mut key = Zeroizing::new([0; 32]);
    if bytes.len() != key.len() {
        return Err(LibraryError::WrongKey);
    }
    key.copy_from_slice(&bytes);
    Ok(key)
}

#[derive(uniffi::Record)]
pub struct Preferences {
    pub app_title: String,
    pub folder_sort: String,
    pub note_sort: String,
    pub language: String,
    /// 外部图片和媒体：always、click、proxy、never
    pub external_media: String,
    pub time_display: String,
}

impl From<models::Preferences> for Preferences {
    fn from(preferences: models::Preferences) -> Self {
        Self {
            app_title: preferences.app_title,
            folder_sort: preferences.folder_sort,
            note_sort: preferences.note_sort,
            language: preferences.language,
            external_media: preferences.external_media_normal,
            time_display: preferences.time_display,
        }
    }
}

#[derive(uniffi::Record)]
pub struct SyncStatus {
    pub last_synced_at: Option<i64>,
    pub poll_interval_sec: i64,
    pub preferences: Preferences,
}

#[derive(uniffi::Record)]
pub struct Folder {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub sort_key: String,
    pub created_at: i64,
    pub updated_at: i64,
}

/// 按时间排的几种。按标题排用 `note_titles`，由界面排
#[derive(uniffi::Enum)]
pub enum NoteOrder {
    UpdatedDesc,
    UpdatedAsc,
    CreatedDesc,
    CreatedAsc,
}

impl From<NoteOrder> for store::NoteOrder {
    fn from(order: NoteOrder) -> Self {
        match order {
            NoteOrder::UpdatedDesc => Self::UpdatedDesc,
            NoteOrder::UpdatedAsc => Self::UpdatedAsc,
            NoteOrder::CreatedDesc => Self::CreatedDesc,
            NoteOrder::CreatedAsc => Self::CreatedAsc,
        }
    }
}

#[derive(uniffi::Record)]
pub struct NoteTitle {
    pub rid: i64,
    /// 标题一样的按它排
    pub id: String,
    pub title: String,
    pub pinned: bool,
}

#[derive(uniffi::Record)]
pub struct NoteItem {
    pub rid: i64,
    pub id: String,
    pub title: String,
    pub excerpt: String,
    pub is_markdown: bool,
    pub pinned: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(uniffi::Record)]
pub struct SearchHits {
    pub rids: Vec<i64>,
    pub more: bool,
}

/// 正文。富文本笔记是文档的 JSON，Markdown 笔记是源码
#[derive(uniffi::Record)]
pub struct NoteBody {
    pub version: i64,
    pub is_markdown: bool,
    pub text: String,
}

#[derive(uniffi::Record)]
pub struct Attachment {
    pub id: String,
    pub name: String,
    pub size: i64,
    pub width: Option<i64>,
    pub height: Option<i64>,
    /// 内容的 SHA-256（Base64URL），大文件没有
    pub sha256: Option<String>,
}

#[derive(uniffi::Object)]
pub struct Library {
    store: Mutex<Store>,
}

#[uniffi::export]
impl Library {
    #[uniffi::constructor]
    pub fn new(store_path: &str, store_key: Vec<u8>) -> Result<Self, LibraryError> {
        let store = Store::open(Path::new(store_path), &*self::store_key(store_key)?)?;
        Ok(Self {
            store: Mutex::new(store),
        })
    }

    pub fn status(&self) -> Result<SyncStatus, LibraryError> {
        let state = lock(&self.store).sync_state()?;
        Ok(SyncStatus {
            last_synced_at: state.last_synced_at,
            poll_interval_sec: state.poll_interval_sec,
            preferences: state.preferences.into(),
        })
    }

    /// 登录时读到的偏好先写进来，首屏就按它排
    pub fn set_preferences(&self, preferences: Preferences) -> Result<(), LibraryError> {
        lock(&self.store).set_preferences(&models::Preferences {
            app_title: preferences.app_title,
            folder_sort: preferences.folder_sort,
            note_sort: preferences.note_sort,
            language: preferences.language,
            external_media_normal: preferences.external_media,
            time_display: preferences.time_display,
        })?;
        Ok(())
    }

    /// 没进回收站的文件夹，不排序
    pub fn folders(&self) -> Result<Vec<Folder>, LibraryError> {
        let folders = lock(&self.store).live_folders()?;
        Ok(folders
            .into_iter()
            .map(|folder| Folder {
                id: folder.id,
                parent_id: folder.parent_id,
                name: folder.name,
                sort_key: folder.sort_key,
                created_at: folder.created_at,
                updated_at: folder.updated_at,
            })
            .collect())
    }

    /// 最外层（`folder_id` 为空）或某个文件夹里的笔记的行号，置顶的在前
    pub fn note_rids(
        &self,
        folder_id: Option<String>,
        order: NoteOrder,
    ) -> Result<Vec<i64>, LibraryError> {
        let scope = folder_id
            .as_deref()
            .map_or(NoteScope::Root, NoteScope::Folder);
        Ok(lock(&self.store).note_rids(scope, order.into())?)
    }

    /// 「最新」：所有文件夹里的笔记的行号，最近编辑的在前，不看置顶
    pub fn recent_rids(&self) -> Result<Vec<i64>, LibraryError> {
        Ok(lock(&self.store).note_rids(NoteScope::Recent, store::NoteOrder::UpdatedDesc)?)
    }

    pub fn note_titles(&self, folder_id: Option<String>) -> Result<Vec<NoteTitle>, LibraryError> {
        let titles = lock(&self.store).note_titles(folder_id.as_deref())?;
        Ok(titles
            .into_iter()
            .map(|(rid, id, title, pinned)| NoteTitle {
                rid,
                id,
                title,
                pinned,
            })
            .collect())
    }

    /// 按行号取几行；已经没有了的跳过
    pub fn notes(&self, rids: Vec<i64>) -> Result<Vec<NoteItem>, LibraryError> {
        let notes = lock(&self.store).notes(&rids)?;
        Ok(notes
            .into_iter()
            .map(|note| NoteItem {
                rid: note.rid,
                id: note.id,
                title: note.title,
                excerpt: note.excerpt,
                is_markdown: note.format == "markdown",
                pinned: note.pinned,
                created_at: note.created_at,
                updated_at: note.updated_at,
            })
            .collect())
    }

    /// 正文是第几版。还没下载到的为空。用它判断显示着的要不要换，不用把正文读出来
    pub fn body_version(&self, note_id: &str) -> Result<Option<i64>, LibraryError> {
        Ok(lock(&self.store).content_version(note_id)?)
    }

    pub fn body(&self, note_id: &str) -> Result<Option<NoteBody>, LibraryError> {
        let content = lock(&self.store).content(note_id)?;
        Ok(content.map(|content| NoteBody {
            version: content.content_version,
            is_markdown: content.format == "markdown",
            text: content.doc.unwrap_or(content.markdown),
        }))
    }

    /// 本机不知道的附件为空：别的设备还没传完，或者已经删掉了
    pub fn attachment(&self, id: &str) -> Result<Option<Attachment>, LibraryError> {
        let attachment = lock(&self.store).attachment(id)?;
        Ok(attachment.map(|attachment| Attachment {
            id: attachment.id,
            name: attachment.name,
            size: attachment.size,
            width: attachment.width,
            height: attachment.height,
            sha256: attachment.sha256,
        }))
    }

    pub fn search(&self, keyword: &str, limit: u32) -> Result<SearchHits, LibraryError> {
        let hits = lock(&self.store).search(keyword, limit as usize)?;
        Ok(SearchHits {
            rids: hits.rids,
            more: hits.more,
        })
    }

    /// 把缓存的页还给系统
    pub fn release_memory(&self) -> Result<(), LibraryError> {
        Ok(lock(&self.store).release_memory()?)
    }
}
