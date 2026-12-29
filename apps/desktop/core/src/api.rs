//! 一个实例的接口客户端：带上会话令牌和 Cloudflare Access 的服务令牌，把出错的响应分成要分别处理的几种
//! （docs/10-api.md 第 1.2 节）。
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use thiserror::Error;

use crate::http::{HttpRequest, HttpResponse, Method, Transport, TransportError};
use crate::models::{
    AuthParams, ContentsRequest, LoginRequest, Meta, Preferences, SessionGrant, SyncChanges,
    SyncContents, SyncHead,
};

const TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FailureKind {
    /// 没有收到响应：断网、超时、证书不对
    Network,
    Cancelled,
    /// 401 `unauthenticated`：会话失效了，要重新登录
    Unauthenticated,
    /// 421 `wrong_origin`：用的不是实例的规范地址
    WrongOrigin,
    /// 服务端按约定的格式返回的其它错误，看 `code`
    Api,
    /// 收到了响应，但不是约定的格式：前面的代理、Access 的登录页等
    Unexpected,
}

#[derive(Debug, Clone, Error)]
#[error("{kind:?} (status {status:?}, code {code:?}): {message}")]
pub struct ApiError {
    pub kind: FailureKind,
    pub status: Option<u16>,
    pub code: Option<String>,
    /// 只用于日志，不给用户看
    pub message: String,
    pub details: Value,
    pub retry_after: Option<Duration>,
}

impl ApiError {
    pub fn unexpected(status: Option<u16>, message: impl Into<String>) -> Self {
        Self {
            kind: FailureKind::Unexpected,
            status,
            code: None,
            message: message.into(),
            details: Value::Null,
            retry_after: None,
        }
    }

    pub fn is_code(&self, code: &str) -> bool {
        self.code.as_deref() == Some(code)
    }

    /// 421 时实例的规范地址
    pub fn canonical_origin(&self) -> Option<&str> {
        self.details["canonical_origin"].as_str()
    }

    fn from_response(response: &HttpResponse) -> Self {
        let status = Some(response.status);
        let header_retry = response
            .header("retry-after")
            .and_then(|value| value.trim().parse().ok());
        let body: Value = serde_json::from_slice(&response.body).unwrap_or(Value::Null);
        let error = &body["error"];
        let Some(code) = error["code"].as_str() else {
            return Self {
                retry_after: header_retry.map(Duration::from_secs),
                ..Self::unexpected(status, format!("HTTP {}", response.status))
            };
        };
        let kind = match (response.status, code) {
            (401, "unauthenticated") => FailureKind::Unauthenticated,
            (421, _) => FailureKind::WrongOrigin,
            _ => FailureKind::Api,
        };
        Self {
            kind,
            status,
            code: Some(code.to_owned()),
            message: error["message"].as_str().unwrap_or_default().to_owned(),
            details: error["details"].clone(),
            retry_after: error["details"]["retry_after"]
                .as_u64()
                .or(header_retry)
                .map(Duration::from_secs),
        }
    }
}

impl From<TransportError> for ApiError {
    fn from(error: TransportError) -> Self {
        let kind = match error {
            TransportError::Unreachable(_) => FailureKind::Network,
            TransportError::Cancelled => FailureKind::Cancelled,
        };
        Self {
            kind,
            ..Self::unexpected(None, error.to_string())
        }
    }
}

/// 实例前面有 Cloudflare Access 时的服务令牌。不实现 Debug
#[derive(Clone)]
pub struct AccessToken {
    pub client_id: String,
    pub client_secret: String,
}

#[derive(Clone)]
pub struct ApiClient {
    transport: Arc<dyn Transport>,
    origin: String,
    token: Option<String>,
    access: Option<AccessToken>,
}

impl ApiClient {
    pub fn new(
        transport: Arc<dyn Transport>,
        origin: impl Into<String>,
        access: Option<AccessToken>,
    ) -> Self {
        Self {
            transport,
            origin: origin.into(),
            token: None,
            access,
        }
    }

    pub fn with_token(mut self, token: impl Into<String>) -> Self {
        self.token = Some(token.into());
        self
    }

    /// 读 meta 的原始响应：连接时要自己分辨是不是 SecureNote
    pub fn meta_response(&self) -> Result<HttpResponse, TransportError> {
        self.send(Method::Get, "/meta", None)
    }

    pub fn meta(&self) -> Result<Meta, ApiError> {
        self.get("/meta")
    }

    pub fn auth_params(&self) -> Result<AuthParams, ApiError> {
        self.get("/auth/params")
    }

    pub fn login(&self, request: &LoginRequest) -> Result<SessionGrant, ApiError> {
        self.post("/auth/login", request)
    }

    pub fn logout(&self) -> Result<(), ApiError> {
        check(self.send(Method::Post, "/auth/logout", None)?).map(drop)
    }

    pub fn preferences(&self) -> Result<Preferences, ApiError> {
        self.get("/preferences")
    }

    pub fn sync_head(&self) -> Result<SyncHead, ApiError> {
        self.get("/sync/head")
    }

    pub fn sync_changes(&self, cursor: i64) -> Result<SyncChanges, ApiError> {
        self.get(&format!("/sync/changes?scope=normal&cursor={cursor}"))
    }

    pub fn sync_contents(&self, ids: &[String]) -> Result<SyncContents, ApiError> {
        self.post(
            "/sync/contents",
            &ContentsRequest {
                scope: "normal",
                ids,
            },
        )
    }

    fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T, ApiError> {
        decode(self.send(Method::Get, path, None)?)
    }

    fn post<T: DeserializeOwned>(&self, path: &str, body: &impl Serialize) -> Result<T, ApiError> {
        let body = serde_json::to_vec(body)
            .map_err(|error| ApiError::unexpected(None, error.to_string()))?;
        decode(self.send(Method::Post, path, Some(body))?)
    }

    fn send(
        &self,
        method: Method,
        path: &str,
        body: Option<Vec<u8>>,
    ) -> Result<HttpResponse, TransportError> {
        let mut headers = vec![("Accept".to_owned(), "application/json".to_owned())];
        if body.is_some() {
            headers.push(("Content-Type".to_owned(), "application/json".to_owned()));
        }
        if let Some(token) = &self.token {
            headers.push(("Authorization".to_owned(), format!("Bearer {token}")));
        }
        if let Some(access) = &self.access {
            headers.push(("CF-Access-Client-Id".to_owned(), access.client_id.clone()));
            headers.push((
                "CF-Access-Client-Secret".to_owned(),
                access.client_secret.clone(),
            ));
        }
        let url = format!("{}/api/v1{path}", self.origin);
        self.transport.send(HttpRequest {
            method,
            url,
            headers,
            body,
            timeout: TIMEOUT,
        })
    }
}

fn check(response: HttpResponse) -> Result<HttpResponse, ApiError> {
    if (200..300).contains(&response.status) {
        Ok(response)
    } else {
        Err(ApiError::from_response(&response))
    }
}

fn decode<T: DeserializeOwned>(response: HttpResponse) -> Result<T, ApiError> {
    let response = check(response)?;
    serde_json::from_slice(&response.body).map_err(|error| {
        ApiError::unexpected(Some(response.status), format!("bad response body: {error}"))
    })
}
