//! 接口的数据，只列只读版用到的字段。不认识的字段忽略，取值会增加的（格式、种类等）保留成字符串
//! （docs/10-api.md 第 1.1 节：客户端必须容忍未知的字段和取值）。
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
pub struct Meta {
    pub claimed: bool,
    pub title: String,
    pub instance_id: Option<String>,
    pub canonical_origin: Option<String>,
    pub server_version: String,
    pub min_client_version: String,
    pub editor_schema_version: i64,
    pub capabilities: Vec<String>,
    pub turnstile_site_key: Option<String>,
    pub client_hints: ClientHints,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ClientHints {
    pub sync_poll_interval_sec: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AuthParams {
    pub salt: String,
    pub kdf: KdfParams,
}

#[derive(Debug, Clone, Deserialize)]
pub struct KdfParams {
    pub alg: String,
    pub memory_kib: u32,
    pub iterations: u32,
    pub parallelism: u32,
}

#[derive(Serialize)]
pub struct LoginRequest<'a> {
    pub login_auth: &'a str,
    pub device_name: &'a str,
    pub client: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub turnstile_token: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_token: Option<&'a str>,
}

/// 不实现 Debug：里面是令牌
#[derive(Deserialize)]
pub struct SessionGrant {
    pub token: Option<String>,
    pub device_token: Option<String>,
}

/// 偏好里只读版用到的几项。旧的实例没有的按默认
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Preferences {
    pub app_title: String,
    pub folder_sort: String,
    pub note_sort: String,
    pub language: String,
    pub external_media_normal: String,
    pub time_display: String,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            app_title: String::new(),
            folder_sort: "name_asc".into(),
            note_sort: "updated_desc".into(),
            language: "zh-CN".into(),
            external_media_normal: "click".into(),
            time_display: "local".into(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
pub struct SyncHead {
    pub epoch: i64,
    pub normal: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SyncChanges {
    pub epoch: i64,
    pub folders: Vec<Folder>,
    pub notes: Vec<Note>,
    pub attachments: Vec<Attachment>,
    pub deleted: Vec<Deleted>,
    pub next_cursor: i64,
    pub has_more: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Folder {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub sort_key: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub change_seq: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Note {
    pub id: String,
    pub folder_id: Option<String>,
    pub title: String,
    pub excerpt: String,
    pub format: String,
    pub pinned: bool,
    pub schema_version: i64,
    pub content_version: i64,
    pub content_size: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
    pub change_seq: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Attachment {
    pub id: String,
    pub kind: String,
    pub status: String,
    pub size: i64,
    pub name: String,
    pub mime: String,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub duration_ms: Option<i64>,
    pub sha256: Option<String>,
    pub has_thumb: bool,
    pub created_at: i64,
    pub change_seq: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Deleted {
    #[serde(rename = "type")]
    pub kind: String,
    pub id: String,
}

#[derive(Serialize)]
pub struct ContentsRequest<'a> {
    pub scope: &'static str,
    pub ids: &'a [String],
}

#[derive(Debug, Clone, Deserialize)]
pub struct SyncContents {
    pub contents: Vec<NoteContent>,
    pub remaining_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NoteContent {
    pub id: String,
    pub format: String,
    pub schema_version: i64,
    pub content_version: i64,
    /// 富文本笔记的 JSON；Markdown 笔记没有
    pub doc: Option<String>,
    /// 富文本笔记派生的 Markdown，或 Markdown 笔记的源码
    pub markdown: String,
}
