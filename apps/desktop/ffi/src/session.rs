//! 连接、登录、同步、登出。
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use securenote_core::api::{self, ApiClient};
use securenote_core::instance::{self, acceptable_canonical};
use securenote_core::store::Store;
use securenote_core::sync::{self, SyncOptions};

use crate::library::{LibraryError, Preferences, store_key};
use crate::lock;
use crate::transport::{HttpTransport, adapt};

/// 实例前面有 Cloudflare Access 时的服务令牌
#[derive(Clone, uniffi::Record)]
pub struct AccessToken {
    pub client_id: String,
    pub client_secret: String,
}

fn access_token(access: Option<AccessToken>) -> Option<api::AccessToken> {
    access.map(|access| api::AccessToken {
        client_id: access.client_id,
        client_secret: access.client_secret,
    })
}

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum ProbeError {
    #[error("bad address")]
    InvalidAddress,
    #[error("insecure address")]
    Insecure,
    #[error("unreachable")]
    Unreachable,
    #[error("not a SecureNote instance")]
    NotSecureNote,
    #[error("Cloudflare Access token required")]
    AccessRequired,
    #[error("Cloudflare Access rejected the token")]
    AccessRejected,
    #[error("instance not claimed")]
    Unclaimed,
    #[error("instance unavailable")]
    Unavailable,
    #[error("this client is too old")]
    ClientTooOld,
    #[error("the server is too old")]
    ServerTooOld,
    #[error("a different instance")]
    InstanceChanged,
}

impl From<instance::ProbeError> for ProbeError {
    fn from(error: instance::ProbeError) -> Self {
        use instance::ProbeError as E;
        match error {
            E::InvalidAddress => Self::InvalidAddress,
            E::Insecure => Self::Insecure,
            E::Unreachable => Self::Unreachable,
            E::NotSecureNote => Self::NotSecureNote,
            E::AccessRequired => Self::AccessRequired,
            E::AccessRejected => Self::AccessRejected,
            E::Unclaimed => Self::Unclaimed,
            E::Unavailable => Self::Unavailable,
            E::ClientTooOld => Self::ClientTooOld,
            E::ServerTooOld => Self::ServerTooOld,
            E::InstanceChanged => Self::InstanceChanged,
        }
    }
}

/// 找到的实例
#[derive(Debug, uniffi::Record)]
pub struct Probe {
    /// 规范地址，以后都用它
    pub origin: String,
    pub instance_id: String,
    pub title: String,
    /// 开着人机验证时的站点密钥：登录前先过一次
    pub turnstile_site_key: Option<String>,
}

/// 读实例的 meta，检查能不能用。重新登录时给 `expected_id`
#[uniffi::export]
pub fn probe(
    transport: Arc<dyn HttpTransport>,
    address: &str,
    access: Option<AccessToken>,
    expected_id: Option<String>,
) -> Result<Probe, ProbeError> {
    let found = instance::probe(
        &adapt(transport),
        address,
        access_token(access).as_ref(),
        expected_id.as_deref(),
    )?;
    Ok(Probe {
        origin: found.origin,
        instance_id: found.instance_id,
        title: found.meta.title,
        turnstile_site_key: found.meta.turnstile_site_key,
    })
}

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum LoginError {
    #[error("wrong password")]
    WrongPassword,
    #[error("turnstile token required")]
    TurnstileRequired,
    #[error("turnstile token rejected")]
    TurnstileFailed,
    #[error("turnstile unavailable")]
    TurnstileUnavailable,
    #[error("locked out")]
    LockedOut { retry_after_sec: Option<u64> },
    #[error("password login disabled")]
    LoginDisabled { retry_after_sec: Option<u64> },
    #[error("rate limited")]
    RateLimited,
    #[error("bad KDF parameters")]
    BadKdf,
    #[error("a different instance")]
    InstanceChanged,
    #[error("the server is too old")]
    ServerTooOld,
    #[error("instance not claimed")]
    Unclaimed,
    #[error("unreachable")]
    Unreachable,
    #[error("instance unavailable")]
    Unavailable,
    #[error("unexpected response")]
    Unexpected,
}

impl From<instance::LoginError> for LoginError {
    fn from(error: instance::LoginError) -> Self {
        use instance::LoginError as E;
        let seconds = |wait: Option<Duration>| wait.map(|wait| wait.as_secs());
        match error {
            E::WrongPassword => Self::WrongPassword,
            E::TurnstileRequired => Self::TurnstileRequired,
            E::TurnstileFailed => Self::TurnstileFailed,
            E::TurnstileUnavailable => Self::TurnstileUnavailable,
            E::LockedOut { retry_after } => Self::LockedOut {
                retry_after_sec: seconds(retry_after),
            },
            E::LoginDisabled { retry_after } => Self::LoginDisabled {
                retry_after_sec: seconds(retry_after),
            },
            E::RateLimited { .. } => Self::RateLimited,
            E::BadKdf => Self::BadKdf,
            E::InstanceChanged => Self::InstanceChanged,
            E::ServerTooOld => Self::ServerTooOld,
            E::Unclaimed => Self::Unclaimed,
            E::Unreachable => Self::Unreachable,
            E::Unavailable => Self::Unavailable,
            E::Unexpected => Self::Unexpected,
        }
    }
}

/// 里面有口令，不要写进日志
#[derive(uniffi::Record)]
pub struct LoginInput {
    pub origin: String,
    pub instance_id: String,
    pub password: String,
    pub device_name: String,
    pub device_token: Option<String>,
    pub turnstile_token: Option<String>,
}

/// 里面是令牌，不要写进日志
#[derive(uniffi::Record)]
pub struct Login {
    pub session_token: String,
    pub device_token: Option<String>,
    pub title: String,
    pub preferences: Preferences,
}

/// 用主密码登录。会用掉约 64 MiB 内存、零点几秒
#[uniffi::export]
pub fn login(
    transport: Arc<dyn HttpTransport>,
    access: Option<AccessToken>,
    input: LoginInput,
) -> Result<Login, LoginError> {
    let password = zeroize::Zeroizing::new(input.password);
    let login = instance::login(
        &adapt(transport),
        &input.origin,
        access_token(access).as_ref(),
        &input.instance_id,
        &instance::Credentials {
            password: &password,
            device_name: &input.device_name,
            device_token: input.device_token.as_deref(),
            turnstile_token: input.turnstile_token.as_deref(),
        },
    )?;
    Ok(Login {
        session_token: login.session_token,
        device_token: login.device_token,
        title: login.meta.title,
        preferences: login.preferences.into(),
    })
}

/// 在服务端吊销会话。返回成功没有；会话本来就失效了也算成功
#[uniffi::export]
pub fn logout(
    transport: Arc<dyn HttpTransport>,
    origin: &str,
    access: Option<AccessToken>,
    session_token: String,
) -> bool {
    let client =
        ApiClient::new(adapt(transport), origin, access_token(access)).with_token(session_token);
    instance::logout(&client).is_ok()
}

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum SyncError {
    #[error("offline")]
    Offline,
    #[error("cancelled")]
    Cancelled,
    /// 会话失效，要重新登录
    #[error("login required")]
    NeedsLogin,
    /// 会话在 Web 上锁着屏
    #[error("the session is locked")]
    SessionLocked,
    /// 用的不是规范地址。`canonical` 是可以换过去的地址，不能换时为空
    #[error("wrong origin")]
    WrongOrigin { canonical: Option<String> },
    /// 今天的请求额度用完了
    #[error("paused")]
    Paused { until: i64 },
    #[error("a different instance")]
    InstanceChanged,
    #[error("the server is too old")]
    ServerTooOld,
    #[error("this client is too old")]
    ClientTooOld,
    /// 其它的，稍后再试。`reason` 只用于日志
    #[error("failed: {reason}")]
    Failed { reason: String },
}

#[derive(uniffi::Record)]
pub struct SyncReport {
    /// 拉到的文件夹、笔记、附件、删除的条数
    pub pulled: u64,
    /// 下载的正文篇数
    pub contents: u64,
}

impl From<sync::SyncReport> for SyncReport {
    fn from(report: sync::SyncReport) -> Self {
        Self {
            pulled: report.pulled as u64,
            contents: report.contents as u64,
        }
    }
}

#[uniffi::export(with_foreign)]
pub trait SyncObserver: Send + Sync {
    /// 每次写完本地库之后，在同步的线程里调
    fn changed(&self, report: SyncReport);
}

/// 一个登录着的实例的同步，用自己的数据库连接：写的时候界面照样能读
#[derive(uniffi::Object)]
pub struct Syncer {
    store: Mutex<Store>,
    /// 点开的那一篇单独一个连接：同步正占着上面那个
    on_demand: Mutex<Store>,
    client: ApiClient,
    origin: String,
    instance_id: String,
}

#[uniffi::export]
impl Syncer {
    #[uniffi::constructor]
    pub fn new(
        transport: Arc<dyn HttpTransport>,
        store_path: &str,
        store_key: Vec<u8>,
        origin: String,
        instance_id: String,
        access: Option<AccessToken>,
        session_token: String,
    ) -> Result<Self, LibraryError> {
        let key = self::store_key(store_key)?;
        let store = Store::open(Path::new(store_path), &key)?;
        let on_demand = Store::open(Path::new(store_path), &key)?;
        let client = ApiClient::new(adapt(transport), &origin, access_token(access))
            .with_token(session_token);
        Ok(Self {
            store: Mutex::new(store),
            on_demand: Mutex::new(on_demand),
            client,
            origin,
            instance_id,
        })
    }

    /// 马上下载一篇的正文，返回本机现在有没有。服务端已经没有时为 false
    pub fn fetch_content(&self, note_id: &str) -> Result<bool, SyncError> {
        let mut store = lock(&self.on_demand);
        let result = sync::fetch_content(&mut store, &self.client, note_id);
        let released = store.release_memory();
        let content = result.map_err(|error| self.sync_error(error))?;
        released.map_err(|error| SyncError::Failed {
            reason: error.to_string(),
        })?;
        Ok(content.is_some())
    }

    /// 同步一次，`now` 是 Unix 毫秒。做完把 SQLite 缓存的页还给系统
    pub fn sync(
        &self,
        now: i64,
        refresh_preferences: bool,
        observer: Arc<dyn SyncObserver>,
    ) -> Result<SyncReport, SyncError> {
        let mut store = lock(&self.store);
        let options = SyncOptions {
            instance_id: &self.instance_id,
            now,
            refresh_preferences,
        };
        let result = sync::sync(&mut store, &self.client, &options, &mut |report| {
            observer.changed(report.into());
        });
        let released = store.release_memory();
        let report = result.map_err(|error| self.sync_error(error))?;
        released.map_err(|error| SyncError::Failed {
            reason: error.to_string(),
        })?;
        Ok(report.into())
    }
}

impl Syncer {
    fn sync_error(&self, error: sync::SyncError) -> SyncError {
        use sync::SyncError as E;
        match error {
            E::Offline => SyncError::Offline,
            E::Cancelled => SyncError::Cancelled,
            E::NeedsLogin => SyncError::NeedsLogin,
            E::WrongOrigin { canonical } => SyncError::WrongOrigin {
                canonical: canonical
                    .and_then(|canonical| acceptable_canonical(&self.origin, &canonical)),
            },
            E::Paused { until } => SyncError::Paused { until },
            E::InstanceChanged => SyncError::InstanceChanged,
            E::ServerTooOld => SyncError::ServerTooOld,
            E::ClientTooOld => SyncError::ClientTooOld,
            E::Api(error) if error.is_code("session_locked") => SyncError::SessionLocked,
            other => SyncError::Failed {
                reason: other.to_string(),
            },
        }
    }
}
