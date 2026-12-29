//! 对真实实例同步一次，把本地库的全部内容、各种列表的顺序和搜索结果打印成 JSON。
//! Dart 那边的联合测试（`apps/mobile/packages/sn_store/test/joint/desktop_test.dart`）用它和 App 的结果逐字段比对。
//!
//! 环境变量：`SN_BASE_URL`；`SN_TOKEN` 会话令牌，没有时用 `SN_PASSWORD` 登录；`SN_DB` 本地库的路径，
//! 可以反复用同一个（增量同步）；`SN_SEARCH` 要搜的词，一行一个；有 `SN_SYNC_ONLY` 时只同步、不导出。
use std::error::Error;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use securenote_core::api::ApiClient;
use securenote_core::http::{HttpRequest, HttpResponse, Method, Transport, TransportError};
use securenote_core::instance::{Credentials, login, probe};
use securenote_core::store::{NoteOrder, NoteScope, Store};
use securenote_core::sync::{SyncOptions, sync};
use serde_json::{Map, Value, json};

struct Ureq(ureq::Agent);

impl Transport for Ureq {
    fn send(&self, request: HttpRequest) -> Result<HttpResponse, TransportError> {
        let method = match request.method {
            Method::Get => "GET",
            Method::Post => "POST",
        };
        let mut builder = ureq::http::Request::builder()
            .method(method)
            .uri(&request.url);
        for (name, value) in &request.headers {
            builder = builder.header(name, value);
        }
        let failed = |error: &dyn std::fmt::Display| TransportError::Unreachable(error.to_string());
        let request = builder
            .body(request.body.unwrap_or_default())
            .map_err(|error| failed(&error))?;
        let mut response = self.0.run(request).map_err(|error| failed(&error))?;
        Ok(HttpResponse {
            status: response.status().as_u16(),
            headers: response
                .headers()
                .iter()
                .map(|(name, value)| {
                    (
                        name.to_string(),
                        String::from_utf8_lossy(value.as_bytes()).into_owned(),
                    )
                })
                .collect(),
            body: response
                .body_mut()
                .read_to_vec()
                .map_err(|error| failed(&error))?,
        })
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let url = std::env::var("SN_BASE_URL")?;
    let config = ureq::Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .build();
    let transport: Arc<dyn Transport> = Arc::new(Ureq(config.into()));
    let found = probe(&transport, &url, None, None)?;
    let token = match std::env::var("SN_TOKEN") {
        Ok(token) => token,
        Err(_) => {
            let password = std::env::var("SN_PASSWORD")?;
            let credentials = Credentials {
                password: &password,
                device_name: "sync_dump",
                device_token: None,
                turnstile_token: None,
            };
            login(
                &transport,
                &found.origin,
                None,
                &found.instance_id,
                &credentials,
            )?
            .session_token
        }
    };
    let client = ApiClient::new(transport, &found.origin, None).with_token(token);
    let mut store = Store::open(&PathBuf::from(std::env::var("SN_DB")?), &[1; 32])?;
    let options = SyncOptions {
        instance_id: &found.instance_id,
        now: i64::try_from(SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis())?,
        refresh_preferences: true,
    };
    let report = sync(&mut store, &client, &options, &mut |_| {})?;

    // 只量同步本身的耗时和内存时不导出
    if std::env::var_os("SN_SYNC_ONLY").is_some() {
        println!("{report:?}");
        return Ok(());
    }

    let ids = |rids: &[i64]| -> Result<Vec<String>, Box<dyn Error>> {
        Ok(store.notes(rids)?.into_iter().map(|note| note.id).collect())
    };
    let folders = store.folders()?;
    let mut scopes = vec![("recent", NoteScope::Recent), ("root", NoteScope::Root)];
    scopes.extend(
        folders
            .iter()
            .map(|folder| (folder.id.as_str(), NoteScope::Folder(&folder.id))),
    );
    let mut lists = Map::new();
    for (place, scope) in scopes {
        for (name, order) in [
            ("updated_desc", NoteOrder::UpdatedDesc),
            ("updated_asc", NoteOrder::UpdatedAsc),
            ("created_desc", NoteOrder::CreatedDesc),
            ("created_asc", NoteOrder::CreatedAsc),
        ] {
            let list = ids(&store.note_rids(scope, order)?)?;
            lists.insert(format!("{place}/{name}"), json!(list));
        }
    }
    let mut searches = Map::new();
    for keyword in std::env::var("SN_SEARCH").unwrap_or_default().lines() {
        searches.insert(
            keyword.to_owned(),
            json!(ids(&store.search(keyword, 100)?.rids)?),
        );
    }
    let output: Value = json!({
        "pulled": report.pulled, "downloaded": report.contents,
        "store": store.dump()?, "lists": lists, "searches": searches,
    });
    println!("{output}");
    Ok(())
}
