//! 连接和登录（src/instance.rs）
#![allow(clippy::unwrap_used)]
mod support;

use std::sync::Arc;
use std::time::Duration;

use securenote_core::api::AccessToken;
use securenote_core::http::{HttpResponse, Transport, TransportError};
use securenote_core::instance::{
    Credentials, LoginError, ProbeError, acceptable_canonical, login, normalize_origin, probe,
};
use serde_json::json;
use support::{FakeServer, INSTANCE, error, meta, reply, server};

const ORIGIN: &str = "https://note.example";

fn transport(fake: &Arc<FakeServer>) -> Arc<dyn Transport> {
    fake.clone()
}

#[test]
fn addresses_are_normalized() {
    for (input, expected) in [
        ("note.example", "https://note.example"),
        ("  HTTPS://Note.Example/app?x=1#y ", "https://note.example"),
        ("https://note.example:8443/", "https://note.example:8443"),
        ("https://note.example:443", "https://note.example"),
        ("http://localhost:8787", "http://localhost:8787"),
        ("http://127.0.0.1", "http://127.0.0.1"),
    ] {
        assert_eq!(normalize_origin(input).as_deref(), Ok(expected), "{input}");
    }
    for input in [
        "http://note.example",
        "http://localhost.evil.example",
        "ftp://note.example",
    ] {
        assert_eq!(
            normalize_origin(input),
            Err(ProbeError::Insecure),
            "{input}"
        );
    }
    for input in [
        "",
        "https://",
        "user:pass@note.example",
        "https://user@note.example",
        "a b",
        "note.example:0",
        "note.example:99999",
        "[::1]:80",
    ] {
        assert_eq!(
            normalize_origin(input),
            Err(ProbeError::InvalidAddress),
            "{input}"
        );
    }
}

#[test]
fn a_canonical_origin_cannot_downgrade_to_http() {
    assert_eq!(
        acceptable_canonical(ORIGIN, "https://other.example"),
        Some("https://other.example".into())
    );
    assert_eq!(acceptable_canonical(ORIGIN, "http://localhost:9"), None);
    assert_eq!(
        acceptable_canonical("http://localhost:1", "http://localhost:9"),
        Some("http://localhost:9".into())
    );
    assert_eq!(acceptable_canonical(ORIGIN, "javascript:alert(1)"), None);
}

#[test]
fn probing_follows_the_canonical_origin() {
    let fake = server();
    let moved = meta(json!({"canonical_origin": "https://new.example"}));
    fake.on("GET /meta", vec![reply(200, moved)]);
    let found = probe(&transport(&fake), ORIGIN, None, None).unwrap();
    assert_eq!(
        (found.origin.as_str(), found.instance_id.as_str()),
        ("https://new.example", INSTANCE)
    );

    // 规范地址上是另一个实例
    fake.on(
        "GET https://new.example/api/v1/meta",
        vec![reply(200, meta(json!({"instance_id": "another-instance"})))],
    );
    assert_eq!(
        probe(&transport(&fake), ORIGIN, None, None).unwrap_err(),
        ProbeError::NotSecureNote
    );
}

#[test]
fn probing_tells_failures_apart() {
    let redirect = |to: &str| {
        Ok(HttpResponse {
            status: 302,
            headers: vec![("Location".into(), to.into())],
            body: Vec::new(),
        })
    };
    let login_page = "https://team.cloudflareaccess.com/cdn-cgi/access/login";
    for (answer, expected) in [
        (
            Err(TransportError::Unreachable("dns".into())),
            ProbeError::Unreachable,
        ),
        (redirect(login_page), ProbeError::AccessRequired),
        (
            redirect("https://elsewhere.example/"),
            ProbeError::NotSecureNote,
        ),
        (reply(403, json!("denied")), ProbeError::AccessRequired),
        (reply(404, json!({})), ProbeError::NotSecureNote),
        (
            reply(200, json!({"claimed": true})),
            ProbeError::NotSecureNote,
        ),
        (
            error(503, "unavailable", json!({})),
            ProbeError::Unavailable,
        ),
        (
            reply(200, meta(json!({"claimed": false}))),
            ProbeError::Unclaimed,
        ),
        (
            reply(200, meta(json!({"instance_id": "../../etc"}))),
            ProbeError::NotSecureNote,
        ),
        (
            reply(200, meta(json!({"server_version": "1.0.0-rc.2"}))),
            ProbeError::ServerTooOld,
        ),
        (
            reply(200, meta(json!({"min_client_version": "9.0.0"}))),
            ProbeError::ClientTooOld,
        ),
        (
            reply(200, meta(json!({"editor_schema_version": 4}))),
            ProbeError::ClientTooOld,
        ),
    ] {
        let fake = server();
        fake.on("GET /meta", vec![answer]);
        assert_eq!(
            probe(&transport(&fake), ORIGIN, None, None).unwrap_err(),
            expected
        );
    }
    let fake = server();
    fake.on("GET /meta", vec![redirect(login_page)]);
    let token = AccessToken {
        client_id: "id".into(),
        client_secret: "secret".into(),
    };
    assert_eq!(
        probe(&transport(&fake), ORIGIN, Some(&token), None).unwrap_err(),
        ProbeError::AccessRejected
    );
    fake.on("GET /meta", vec![reply(200, meta(json!({})))]);
    assert_eq!(
        probe(&transport(&fake), ORIGIN, None, Some("another-instance")).unwrap_err(),
        ProbeError::InstanceChanged
    );
}

fn login_server(kdf: serde_json::Value) -> Arc<FakeServer> {
    let fake = server();
    fake.on(
        "GET /auth/params",
        vec![reply(
            200,
            json!({"salt": "AAECAwQFBgcICQoLDA0ODw", "kdf": kdf}),
        )],
    );
    fake.on(
        "POST /auth/login",
        vec![reply(
            200,
            json!({"session": {}, "token": "session", "device_token": "device"}),
        )],
    );
    fake.on("GET /meta", vec![reply(200, meta(json!({})))]);
    fake.on(
        "GET /preferences",
        vec![reply(
            200,
            json!({"language": "en", "note_sort": "title_asc"}),
        )],
    );
    fake.on("POST /auth/logout", vec![reply(204, json!(null))]);
    fake
}

fn floor() -> serde_json::Value {
    json!({"alg": "argon2id", "memory_kib": 32768, "iterations": 2, "parallelism": 1})
}

fn try_login(fake: &Arc<FakeServer>) -> Result<securenote_core::instance::Login, LoginError> {
    let credentials = Credentials {
        password: "口令",
        device_name: "Mac",
        device_token: None,
        turnstile_token: None,
    };
    login(&transport(fake), ORIGIN, None, INSTANCE, &credentials)
}

#[test]
fn login_sends_only_the_derived_value() {
    let fake = login_server(floor());
    let done = try_login(&fake).unwrap_or_else(|error| panic!("{error}"));
    assert_eq!(
        (done.session_token.as_str(), done.device_token.as_deref()),
        ("session", Some("device"))
    );
    assert_eq!(
        (
            done.preferences.language.as_str(),
            done.preferences.folder_sort.as_str()
        ),
        ("en", "name_asc")
    );
    let requests = fake.requests.lock().unwrap();
    let body = String::from_utf8(requests[1].body.clone().unwrap()).unwrap();
    assert!(
        !body.contains("口令")
            && body.contains("\"client\":\"app\"")
            && !body.contains("turnstile"),
        "{body}"
    );
    assert!(
        requests[0]
            .headers
            .iter()
            .all(|(name, _)| name != "Authorization")
    );
    assert!(
        requests[2]
            .headers
            .contains(&("Authorization".into(), "Bearer session".into()))
    );
}

#[test]
fn login_failures() {
    let weak = json!({"alg": "argon2id", "memory_kib": 1024, "iterations": 2, "parallelism": 1});
    assert_eq!(
        try_login(&login_server(weak)).err(),
        Some(LoginError::BadKdf)
    );

    let fake = login_server(floor());
    fake.on(
        "GET /meta",
        vec![reply(200, meta(json!({"instance_id": "another-instance"})))],
    );
    assert_eq!(try_login(&fake).err(), Some(LoginError::InstanceChanged));
    assert_eq!(
        fake.paths().last().map(String::as_str),
        Some("/auth/logout")
    );

    for (answer, expected) in [
        (
            error(401, "invalid_credentials", json!({})),
            LoginError::WrongPassword,
        ),
        (
            error(400, "turnstile_failed", json!({"reason": "missing"})),
            LoginError::TurnstileRequired,
        ),
        (
            error(400, "turnstile_failed", json!({"reason": "rejected"})),
            LoginError::TurnstileFailed,
        ),
        (
            error(429, "locked_out", json!({"retry_after": 90})),
            LoginError::LockedOut {
                retry_after: Some(Duration::from_secs(90)),
            },
        ),
        (
            Err(TransportError::Unreachable("offline".into())),
            LoginError::Unreachable,
        ),
        (reply(502, json!("bad gateway")), LoginError::Unexpected),
    ] {
        let fake = login_server(floor());
        fake.on("POST /auth/login", vec![answer]);
        assert_eq!(try_login(&fake).err(), Some(expected));
    }
}
