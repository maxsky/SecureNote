//! 只拉取的同步，普通流（docs/09-sync-protocol.md 第 4、8、10 节）：隔一段时间核对一次 meta → 探测 → 拉取变更 →
//! 下载落后的正文。流程和 App 的 `sync_engine.dart` 一样，去掉了推送、冲突和租约。
//!
//! 中途断开没有关系：每一页和游标在同一个事务里写，下次接着拉。
use thiserror::Error;

use crate::api::{ApiClient, ApiError, FailureKind};
use crate::models::NoteContent;
use crate::store::{Position, Store, StoreError};
use crate::version::{Incompatible, check_compatibility};

/// 多久核对一次 meta、重新读一次偏好
const META_INTERVAL_MS: i64 = 60 * 60 * 1000;

/// 一次最多要几篇正文（接口的上限）
const CONTENT_BATCH: usize = 50;

#[derive(Debug, Error)]
pub enum SyncError {
    /// 连不上服务端
    #[error("offline")]
    Offline,
    #[error("cancelled")]
    Cancelled,
    /// 会话失效，要重新登录。本地的数据留着
    #[error("login required")]
    NeedsLogin,
    /// 用的不是实例的规范地址。换不换由调用方用 [`crate::instance::acceptable_canonical`] 判断
    #[error("wrong origin")]
    WrongOrigin { canonical: Option<String> },
    /// 今天的请求额度用完了，`until`（毫秒）之前不再请求
    #[error("paused")]
    Paused { until: i64 },
    /// 地址上的已经不是登录过的那个实例
    #[error("a different instance")]
    InstanceChanged,
    #[error("the server is too old")]
    ServerTooOld,
    #[error("this client is too old")]
    ClientTooOld,
    #[error(transparent)]
    Api(ApiError),
    #[error(transparent)]
    Store(#[from] StoreError),
}

impl From<ApiError> for SyncError {
    fn from(error: ApiError) -> Self {
        match error.kind {
            FailureKind::Network => Self::Offline,
            FailureKind::Cancelled => Self::Cancelled,
            FailureKind::Unauthenticated => Self::NeedsLogin,
            FailureKind::WrongOrigin => Self::WrongOrigin {
                canonical: error.canonical_origin().map(str::to_owned),
            },
            // 实例没有这个接口：它的版本比桌面版旧
            _ if error.is_code("unknown_endpoint") => Self::ServerTooOld,
            _ => Self::Api(error),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SyncReport {
    /// 拉到的文件夹、笔记、附件、删除的条数
    pub pulled: usize,
    /// 下载的正文篇数
    pub contents: usize,
}

pub struct SyncOptions<'a> {
    /// 登录过的实例 id，对不上就拒绝同步
    pub instance_id: &'a str,
    /// 现在的时间（Unix 毫秒）
    pub now: i64,
    /// 不等间隔到，这次就重新读偏好（回到前台时）
    pub refresh_preferences: bool,
}

/// 同步一次。`progress` 在每次写完本地库之后调用，界面据此重新查列表
pub fn sync(
    store: &mut Store,
    client: &ApiClient,
    options: &SyncOptions,
    progress: &mut dyn FnMut(SyncReport),
) -> Result<SyncReport, SyncError> {
    if let Some(until) = store
        .sync_state()?
        .paused_until
        .filter(|until| *until > options.now)
    {
        return Err(SyncError::Paused { until });
    }
    let mut run = Run {
        store,
        client,
        options,
        progress,
        report: SyncReport::default(),
    };
    match run.all() {
        Ok(()) => Ok(run.report),
        Err(SyncError::Api(error)) if error.is_code("budget_exhausted") => {
            let wait = error.retry_after.map_or(META_INTERVAL_MS, |wait| {
                i64::try_from(wait.as_millis()).unwrap_or(0)
            });
            let until = options.now.saturating_add(wait);
            store.set_paused_until(Some(until))?;
            Err(SyncError::Paused { until })
        }
        Err(error) => Err(error),
    }
}

/// 马上下载一篇的正文（用户点开了还没下载的笔记）。返回本地现在的正文；服务端已经没有时为 `None`
pub fn fetch_content(
    store: &mut Store,
    client: &ApiClient,
    note_id: &str,
) -> Result<Option<NoteContent>, SyncError> {
    let page = client.sync_contents(&[note_id.to_owned()])?;
    store.put_contents(&page.contents)?;
    Ok(store.content(note_id)?)
}

struct Run<'a> {
    store: &'a mut Store,
    client: &'a ApiClient,
    options: &'a SyncOptions<'a>,
    progress: &'a mut dyn FnMut(SyncReport),
    report: SyncReport,
}

impl Run<'_> {
    fn all(&mut self) -> Result<(), SyncError> {
        let meta_checked = self.check_meta()?;
        self.pull()?;
        self.fetch_contents()?;
        if meta_checked || self.options.refresh_preferences {
            // 读不到就用上次的，下次再读
            if let Ok(preferences) = self.client.preferences() {
                self.store.set_preferences(&preferences)?;
            }
        }
        self.store.set_last_synced(self.options.now)?;
        Ok(())
    }

    fn check_meta(&mut self) -> Result<bool, SyncError> {
        let now = self.options.now;
        // 时钟往回拨过时也重新核对
        let fresh = |checked: i64| (0..META_INTERVAL_MS).contains(&now.saturating_sub(checked));
        if self.store.sync_state()?.meta_checked_at.is_some_and(fresh) {
            return Ok(false);
        }
        let meta = self.client.meta()?;
        if meta.instance_id.as_deref() != Some(self.options.instance_id) {
            return Err(SyncError::InstanceChanged);
        }
        check_compatibility(&meta).map_err(|reason| match reason {
            Incompatible::ServerTooOld => SyncError::ServerTooOld,
            Incompatible::ClientTooOld => SyncError::ClientTooOld,
        })?;
        self.store
            .set_meta_checked(now, meta.client_hints.sync_poll_interval_sec)?;
        Ok(true)
    }

    fn pull(&mut self) -> Result<(), SyncError> {
        let head = self.client.sync_head()?;
        let mut position = self.store.sync_state()?.position;
        // 纪元变了，或者服务端的序号比自己的游标还小：数据库被恢复到了过去（第 8.2 节）
        if position.epoch.is_some_and(|epoch| epoch != head.epoch) || head.normal < position.cursor
        {
            position = self.store.begin_rewound_resync()?;
        }
        if position.resync.is_none() && head.normal == position.cursor {
            return Ok(());
        }
        loop {
            let page = match self.client.sync_changes(position.cursor) {
                // 游标失效（离线太久）：全量重同步。游标 0 始终可用，再报就是服务端有问题
                Err(error) if error.status == Some(410) && position.cursor > 0 => {
                    position = self.store.begin_resync()?;
                    continue;
                }
                other => other?,
            };
            if position.epoch.is_some_and(|epoch| epoch != page.epoch) {
                position = self.store.begin_rewound_resync()?;
                continue;
            }
            if page.has_more && page.next_cursor <= position.cursor {
                return Err(ApiError::unexpected(None, "the sync cursor does not advance").into());
            }
            position = self.apply(&page)?;
            if !page.has_more {
                break;
            }
        }
        if position.resync.is_some() {
            self.store.finish_resync()?;
            (self.progress)(self.report);
        }
        Ok(())
    }

    fn apply(&mut self, page: &crate::models::SyncChanges) -> Result<Position, SyncError> {
        let position = self.store.apply_changes(page)?;
        let count =
            page.folders.len() + page.notes.len() + page.attachments.len() + page.deleted.len();
        self.report.pulled += count;
        if count > 0 {
            (self.progress)(self.report);
        }
        Ok(position)
    }

    fn fetch_contents(&mut self) -> Result<(), SyncError> {
        for batch in self.store.stale_content_ids()?.chunks(CONTENT_BATCH) {
            let mut queue = batch.to_vec();
            while !queue.is_empty() {
                let page = self.client.sync_contents(&queue)?;
                self.report.contents += self.store.put_contents(&page.contents)?;
                (self.progress)(self.report);
                if page.remaining_ids.len() >= queue.len() {
                    return Err(
                        ApiError::unexpected(None, "the content queue does not shrink").into(),
                    );
                }
                queue = page.remaining_ids;
            }
        }
        Ok(())
    }
}
