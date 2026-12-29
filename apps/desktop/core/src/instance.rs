//! 连接实例和登录（docs/15-mobile-client.md 第 3 节，规则和 App 的 `connect_service.dart` 一样）。
//! 只做网络和判断；令牌存在哪里由调用方决定。
use std::sync::Arc;
use std::time::Duration;

use serde_json::Value;
use thiserror::Error;

use crate::api::{AccessToken, ApiClient, ApiError, FailureKind};
use crate::crypto::derive_login_auth;
use crate::http::Transport;
use crate::models::{LoginRequest, Meta, Preferences};
use crate::version::{Incompatible, check_compatibility};

#[derive(Debug, Clone, Copy, Error, PartialEq, Eq)]
pub enum ProbeError {
    #[error("bad address")]
    InvalidAddress,
    /// 不是 https（只有本机调试的 localhost、127.0.0.1 可以用 http）
    #[error("insecure address")]
    Insecure,
    #[error("unreachable")]
    Unreachable,
    #[error("not a SecureNote instance")]
    NotSecureNote,
    /// 前面有 Cloudflare Access，要填服务令牌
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
    /// 地址背后换成了另一个实例
    #[error("a different instance")]
    InstanceChanged,
}

#[derive(Debug, Clone)]
pub struct Probe {
    /// 实例的规范地址（输入的不是规范地址时已经换过来了）
    pub origin: String,
    pub instance_id: String,
    pub meta: Meta,
}

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum LoginError {
    #[error("wrong password")]
    WrongPassword,
    /// 实例开着人机验证，没带令牌
    #[error("turnstile token required")]
    TurnstileRequired,
    #[error("turnstile token rejected")]
    TurnstileFailed,
    #[error("turnstile unavailable")]
    TurnstileUnavailable,
    #[error("locked out")]
    LockedOut { retry_after: Option<Duration> },
    #[error("password login disabled")]
    LoginDisabled { retry_after: Option<Duration> },
    #[error("rate limited")]
    RateLimited { retry_after: Option<Duration> },
    /// 服务端下发的 KDF 参数低于安全下限，或者不支持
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

/// 不实现 Debug：里面有口令
pub struct Credentials<'a> {
    pub password: &'a str,
    pub device_name: &'a str,
    pub device_token: Option<&'a str>,
    pub turnstile_token: Option<&'a str>,
}

/// 不实现 Debug：里面是令牌
pub struct Login {
    pub session_token: String,
    pub device_token: Option<String>,
    pub meta: Meta,
    /// 读不到时是默认的，同步时再读
    pub preferences: Preferences,
}

/// 把输入的地址整理成「协议://主机[:端口]」。没写协议时补 https，路径丢掉
pub fn normalize_origin(input: &str) -> Result<String, ProbeError> {
    let text = input.trim();
    let (scheme, rest) = text.split_once("://").unwrap_or(("https", text));
    let scheme = scheme.to_ascii_lowercase();
    let authority = rest
        .split(['/', '?', '#'])
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let (host, port) = match authority.rsplit_once(':') {
        Some((host, port)) if !host.contains(':') => (host, Some(port)),
        _ => (authority.as_str(), None),
    };
    let host_ok = !host.is_empty()
        && !host.starts_with(['.', '-'])
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'));
    // 国际化域名由界面先转成 punycode；IPv6 地址拿不到受信任的证书，不支持
    let port_ok = port.is_none_or(|port| port.parse::<u16>().is_ok_and(|port| port > 0));
    if !host_ok || !port_ok {
        return Err(ProbeError::InvalidAddress);
    }
    let local = matches!(host, "localhost" | "127.0.0.1");
    if scheme != "https" && !(scheme == "http" && local) {
        return Err(ProbeError::Insecure);
    }
    let default_port = if scheme == "https" { "443" } else { "80" };
    Ok(match port.filter(|port| *port != default_port) {
        Some(port) => format!("{scheme}://{host}:{port}"),
        None => format!("{scheme}://{host}"),
    })
}

/// 服务端给的规范地址能不能换过去：要整理得了，而且不能从 https 换成 http
/// （不然改了规范地址的人能让会话令牌发到本机监听那个端口的程序）
pub fn acceptable_canonical(current: &str, canonical: &str) -> Option<String> {
    let target = normalize_origin(canonical).ok()?;
    (!target.starts_with("http://") || current.starts_with("http://")).then_some(target)
}

/// 读实例的 meta，检查能不能用。重新登录时给 `expected_id`，对不上就拒绝
pub fn probe(
    transport: &Arc<dyn Transport>,
    input: &str,
    access: Option<&AccessToken>,
    expected_id: Option<&str>,
) -> Result<Probe, ProbeError> {
    let origin = normalize_origin(input)?;
    let (meta, id) = read_meta(transport, &origin, access)?;
    // 输入的不是规范地址：以后都用规范地址，换过去再读一次，确认是同一个实例
    let found = match meta.canonical_origin.as_deref() {
        Some(canonical) if canonical != origin => {
            let target =
                acceptable_canonical(&origin, canonical).ok_or(ProbeError::NotSecureNote)?;
            let (meta, again) = read_meta(transport, &target, access)?;
            if again != id {
                return Err(ProbeError::NotSecureNote);
            }
            Probe {
                origin: target,
                instance_id: id,
                meta,
            }
        }
        _ => Probe {
            origin,
            instance_id: id,
            meta,
        },
    };
    if expected_id.is_some_and(|expected| expected != found.instance_id) {
        return Err(ProbeError::InstanceChanged);
    }
    match check_compatibility(&found.meta) {
        Ok(()) => Ok(found),
        Err(Incompatible::ServerTooOld) => Err(ProbeError::ServerTooOld),
        Err(Incompatible::ClientTooOld) => Err(ProbeError::ClientTooOld),
    }
}

fn read_meta(
    transport: &Arc<dyn Transport>,
    origin: &str,
    access: Option<&AccessToken>,
) -> Result<(Meta, String), ProbeError> {
    let client = ApiClient::new(transport.clone(), origin, access.cloned());
    let response = client
        .meta_response()
        .map_err(|_| ProbeError::Unreachable)?;
    let body: Value = serde_json::from_slice(&response.body).unwrap_or(Value::Null);
    let is_api_error = body["error"]["code"].is_string();
    match response.status {
        200 => {}
        503 if is_api_error => return Err(ProbeError::Unavailable),
        status @ (300..=399 | 401 | 403) if !is_api_error => {
            let location = response.header("location").unwrap_or_default();
            let to_access = status >= 400
                || location.contains("cloudflareaccess.com")
                || location.contains("/cdn-cgi/access/");
            return Err(match (to_access, access) {
                (false, _) => ProbeError::NotSecureNote,
                (true, None) => ProbeError::AccessRequired,
                (true, Some(_)) => ProbeError::AccessRejected,
            });
        }
        _ => return Err(ProbeError::NotSecureNote),
    }
    let meta: Meta = serde_json::from_value(body).map_err(|_| ProbeError::NotSecureNote)?;
    if !meta.claimed {
        return Err(ProbeError::Unclaimed);
    }
    let id = meta
        .instance_id
        .clone()
        .filter(|id| is_instance_id(id))
        .ok_or(ProbeError::NotSecureNote)?;
    Ok((meta, id))
}

/// 实例 id 会用在本地的目录名里，只收约定的写法
fn is_instance_id(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// 用主密码登录。登录之后再读一次 meta 核对是不是同一个实例。会用掉约 64 MiB 内存、零点几秒
pub fn login(
    transport: &Arc<dyn Transport>,
    origin: &str,
    access: Option<&AccessToken>,
    expected_id: &str,
    credentials: &Credentials,
) -> Result<Login, LoginError> {
    let client = ApiClient::new(transport.clone(), origin, access.cloned());
    let params = client.auth_params().map_err(login_error)?;
    let auth = derive_login_auth(credentials.password, &params.salt, &params.kdf)
        .map_err(|_| LoginError::BadKdf)?;
    let grant = client
        .login(&LoginRequest {
            login_auth: &auth,
            device_name: credentials.device_name,
            client: "app",
            turnstile_token: credentials.turnstile_token,
            device_token: credentials.device_token,
        })
        .map_err(login_error)?;
    let session_token = grant.token.ok_or(LoginError::Unexpected)?;
    let client = client.with_token(&session_token);
    let meta = client.meta().map_err(login_error)?;
    if meta.instance_id.as_deref() != Some(expected_id) {
        // 刚建的会话不要留在那边；吊销不了也只能这样，会话会自己过期
        let _ = client.logout();
        return Err(LoginError::InstanceChanged);
    }
    Ok(Login {
        session_token,
        device_token: grant
            .device_token
            .or_else(|| credentials.device_token.map(str::to_owned)),
        meta,
        preferences: client.preferences().unwrap_or_default(),
    })
}

/// 在服务端吊销会话。会话本来就失效了也算成功
pub fn logout(client: &ApiClient) -> Result<(), ApiError> {
    match client.logout() {
        Err(error) if error.kind != FailureKind::Unauthenticated => Err(error),
        _ => Ok(()),
    }
}

fn login_error(error: ApiError) -> LoginError {
    let retry_after = error.retry_after;
    match (error.kind, error.code.as_deref()) {
        (FailureKind::Network | FailureKind::Cancelled, _) => LoginError::Unreachable,
        (_, Some("invalid_credentials")) => LoginError::WrongPassword,
        (_, Some("turnstile_failed")) if error.details["reason"] == "missing" => {
            LoginError::TurnstileRequired
        }
        (_, Some("turnstile_failed")) => LoginError::TurnstileFailed,
        (_, Some("turnstile_unavailable")) => LoginError::TurnstileUnavailable,
        (_, Some("locked_out")) => LoginError::LockedOut { retry_after },
        (_, Some("login_disabled")) => LoginError::LoginDisabled { retry_after },
        (_, Some("rate_limited")) => LoginError::RateLimited { retry_after },
        (_, Some("not_found")) => LoginError::Unclaimed,
        (_, Some("unknown_endpoint")) => LoginError::ServerTooOld,
        _ if error.status == Some(503) => LoginError::Unavailable,
        _ => LoginError::Unexpected,
    }
}
