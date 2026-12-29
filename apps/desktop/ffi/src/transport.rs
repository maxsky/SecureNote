//! 网络由 Swift 的 URLSession 实现，见 `securenote_core::http::Transport` 的约定（不跟随重定向、不存 cookie）。
use std::sync::Arc;

use securenote_core::http;

#[derive(uniffi::Record)]
pub struct Header {
    pub name: String,
    pub value: String,
}

/// 里面有会话令牌，不要写进日志
#[derive(uniffi::Record)]
pub struct HttpRequest {
    pub is_post: bool,
    pub url: String,
    pub headers: Vec<Header>,
    pub body: Option<Vec<u8>>,
    pub timeout_ms: u64,
}

#[derive(uniffi::Record)]
pub struct HttpResponse {
    pub status: u16,
    pub headers: Vec<Header>,
    pub body: Vec<u8>,
}

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum TransportError {
    #[error("unreachable: {reason}")]
    Unreachable { reason: String },
    #[error("cancelled")]
    Cancelled,
}

impl From<uniffi::UnexpectedUniFFICallbackError> for TransportError {
    fn from(error: uniffi::UnexpectedUniFFICallbackError) -> Self {
        Self::Unreachable {
            reason: error.reason,
        }
    }
}

/// 发一个请求，等到响应收完再返回。在后台线程里调
#[uniffi::export(with_foreign)]
pub trait HttpTransport: Send + Sync {
    fn send(&self, request: HttpRequest) -> Result<HttpResponse, TransportError>;
}

struct Adapter(Arc<dyn HttpTransport>);

impl http::Transport for Adapter {
    fn send(&self, request: http::HttpRequest) -> Result<http::HttpResponse, http::TransportError> {
        let response = self
            .0
            .send(HttpRequest {
                is_post: request.method == http::Method::Post,
                url: request.url,
                headers: request
                    .headers
                    .into_iter()
                    .map(|(name, value)| Header { name, value })
                    .collect(),
                body: request.body,
                timeout_ms: u64::try_from(request.timeout.as_millis()).unwrap_or(u64::MAX),
            })
            .map_err(|error| match error {
                TransportError::Unreachable { reason } => http::TransportError::Unreachable(reason),
                TransportError::Cancelled => http::TransportError::Cancelled,
            })?;
        Ok(http::HttpResponse {
            status: response.status,
            headers: response
                .headers
                .into_iter()
                .map(|header| (header.name, header.value))
                .collect(),
            body: response.body,
        })
    }
}

pub(crate) fn adapt(transport: Arc<dyn HttpTransport>) -> Arc<dyn http::Transport> {
    Arc::new(Adapter(transport))
}
