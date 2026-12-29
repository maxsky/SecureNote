//! 假的服务端：按「方法 路径」排好的一串响应，要多少给多少，最后一个重复用。
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use securenote_core::http::{HttpRequest, HttpResponse, Method, Transport, TransportError};
use serde_json::{Value, json};

#[derive(Default)]
pub struct FakeServer {
    replies: Mutex<HashMap<String, Vec<Result<HttpResponse, TransportError>>>>,
    pub requests: Mutex<Vec<HttpRequest>>,
}

pub fn reply(status: u16, body: Value) -> Result<HttpResponse, TransportError> {
    Ok(HttpResponse {
        status,
        headers: Vec::new(),
        body: body.to_string().into_bytes(),
    })
}

pub fn error(status: u16, code: &str, details: Value) -> Result<HttpResponse, TransportError> {
    reply(
        status,
        json!({"error": {"code": code, "message": "", "details": details}}),
    )
}

impl FakeServer {
    /// `route` 形如 `GET https://note.example/api/v1/meta`，或者只写 `GET /meta`（任何地址）
    pub fn on(&self, route: &str, replies: Vec<Result<HttpResponse, TransportError>>) -> &Self {
        self.replies
            .lock()
            .unwrap()
            .insert(route.to_owned(), replies);
        self
    }

    pub fn paths(&self) -> Vec<String> {
        self.requests
            .lock()
            .unwrap()
            .iter()
            .map(|request| short(&request.url).to_owned())
            .collect()
    }
}

fn short(url: &str) -> &str {
    url.split_once("/api/v1").map_or(url, |(_, path)| path)
}

impl Transport for FakeServer {
    fn send(&self, request: HttpRequest) -> Result<HttpResponse, TransportError> {
        let method = if request.method == Method::Get {
            "GET"
        } else {
            "POST"
        };
        let keys = [
            format!("{method} {}", request.url),
            format!("{method} {}", short(&request.url)),
        ];
        self.requests.lock().unwrap().push(request);
        let mut replies = self.replies.lock().unwrap();
        let key = keys
            .iter()
            .find(|key| replies.contains_key(*key))
            .unwrap_or_else(|| panic!("unexpected {keys:?}"));
        let queue = replies.get_mut(key).unwrap();
        if queue.len() > 1 {
            queue.remove(0)
        } else {
            queue[0].clone()
        }
    }
}

pub const INSTANCE: &str = "0190a000-test-instance";

pub fn server() -> Arc<FakeServer> {
    Arc::new(FakeServer::default())
}

pub fn meta(change: Value) -> Value {
    let mut meta = json!({
        "claimed": true, "title": "SecureNote", "instance_id": INSTANCE, "canonical_origin": null,
        "server_version": "1.1.0", "min_client_version": "1.0.0", "editor_schema_version": 3,
        "capabilities": ["attachments", "something_new"], "state": "normal", "turnstile_site_key": null,
        "client_hints": {"autosave_max_interval_sec": 30, "sync_poll_interval_sec": 60}, "a_new_field": 1,
    });
    meta.as_object_mut()
        .unwrap()
        .extend(change.as_object().unwrap().clone());
    meta
}
