//! 只拉取的同步遇到各种情况（src/sync.rs）。正常的数据由和 Dart 版的联合测试覆盖
#![allow(clippy::unwrap_used)]
mod support;

use std::sync::Arc;

use securenote_core::api::ApiClient;
use securenote_core::http::TransportError;
use securenote_core::store::{NoteOrder, NoteScope, Store};
use securenote_core::sync::{SyncError, SyncOptions, SyncReport, fetch_content, sync};
use serde_json::{Value, json};
use support::{FakeServer, INSTANCE, error, meta, reply, server};

const NOW: i64 = 1_800_000_000_000;

struct Setup {
    fake: Arc<FakeServer>,
    store: Store,
    client: ApiClient,
    _dir: tempfile::TempDir,
}

impl Setup {
    fn new() -> Self {
        let fake = server();
        fake.on("GET /meta", vec![reply(200, meta(json!({})))]);
        fake.on(
            "GET /preferences",
            vec![reply(200, json!({"note_sort": "created_asc"}))],
        );
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("store.db"), &[3; 32]).unwrap();
        let client = ApiClient::new(fake.clone(), "https://note.example", None).with_token("t");
        Self {
            fake,
            store,
            client,
            _dir: dir,
        }
    }

    fn sync_at(&mut self, now: i64) -> Result<SyncReport, SyncError> {
        let options = SyncOptions {
            instance_id: INSTANCE,
            now,
            refresh_preferences: false,
        };
        sync(&mut self.store, &self.client, &options, &mut |_| {})
    }

    fn sync(&mut self) -> Result<SyncReport, SyncError> {
        self.sync_at(NOW)
    }

    fn head(&self, epoch: i64, seq: i64) {
        self.fake.on(
            "GET /sync/head",
            vec![reply(
                200,
                json!({"epoch": epoch, "normal": seq, "vault": null}),
            )],
        );
    }

    fn changes(&self, cursor: i64, page: Value) {
        self.fake.on(
            &format!("GET /sync/changes?scope=normal&cursor={cursor}"),
            vec![reply(200, page)],
        );
    }

    fn contents(&self, ids: &[&str], version: i64) {
        let contents: Vec<Value> = ids.iter().map(|id| content(id, version)).collect();
        self.fake.on(
            "POST /sync/contents",
            vec![reply(200, contents_page(contents, &[]))],
        );
    }

    fn titles(&self) -> Vec<String> {
        let rids = self
            .store
            .note_rids(NoteScope::Recent, NoteOrder::UpdatedDesc)
            .unwrap();
        self.store
            .notes(&rids)
            .unwrap()
            .into_iter()
            .map(|note| note.title)
            .collect()
    }

    /// 两篇笔记、一个文件夹，同步好了，游标在 5
    fn synced() -> Self {
        let mut setup = Self::new();
        setup.head(1, 5);
        let folder = json!({"id": "f", "parent_id": null, "name": "f", "sort_key": "a", "created_at": 1,
                            "updated_at": 1, "deleted_at": null, "change_seq": 1});
        let mut first = page(1, 5, vec![note("a", 1, Some("f")), note("b", 1, None)]);
        first["folders"] = json!([folder]);
        setup.changes(0, first);
        setup.contents(&["a", "b"], 1);
        assert_eq!(
            setup.sync().unwrap(),
            SyncReport {
                pulled: 3,
                contents: 2
            }
        );
        setup.fake.requests.lock().unwrap().clear();
        setup
    }
}

fn page(epoch: i64, next: i64, notes: Vec<Value>) -> Value {
    json!({"epoch": epoch, "seq": next, "folders": [], "notes": notes, "attachments": [], "vault_folders": [],
           "deleted": [], "next_cursor": next, "has_more": false})
}

fn note(id: &str, version: i64, folder: Option<&str>) -> Value {
    json!({"id": id, "folder_id": folder, "title": format!("{id}{version}"), "excerpt": "", "format": "markdown",
           "pinned": false, "schema_version": 0, "content_version": version, "content_size": 1, "created_at": 1,
           "updated_at": version, "deleted_at": null, "change_seq": version})
}

fn content(id: &str, version: i64) -> Value {
    json!({"id": id, "format": "markdown", "schema_version": 0, "content_version": version, "doc": null,
           "markdown": format!("body {id} {version}")})
}

fn contents_page(contents: Vec<Value>, remaining: &[&str]) -> Value {
    json!({"contents": contents, "vault_contents": [], "remaining_ids": remaining, "missing_ids": []})
}

#[test]
fn nothing_new_costs_one_request() {
    let mut setup = Setup::synced();
    assert_eq!(setup.sync_at(NOW + 60_000).unwrap(), SyncReport::default());
    assert_eq!(setup.fake.paths(), ["/sync/head"]);
    // 过了一小时：再核对一次 meta、读一次偏好
    setup.sync_at(NOW + 3_600_000).unwrap();
    assert_eq!(
        setup.fake.paths()[1..],
        ["/meta", "/sync/head", "/preferences"]
    );
    let state = setup.store.sync_state().unwrap();
    assert_eq!(state.preferences.note_sort, "created_asc");
    assert_eq!(state.last_synced_at, Some(NOW + 3_600_000));
}

#[test]
fn changes_and_tombstones_are_applied() {
    let mut setup = Setup::synced();
    setup.head(1, 7);
    let mut changes = page(1, 7, vec![note("b", 2, None)]);
    changes["deleted"] = json!([{"type": "folder", "id": "f"}, {"type": "a_new_kind", "id": "x"}]);
    setup.changes(5, changes);
    setup.contents(&["b"], 2);
    assert_eq!(
        setup.sync().unwrap(),
        SyncReport {
            pulled: 3,
            contents: 1
        }
    );
    assert_eq!(setup.titles(), ["b2", "a1"]);
    assert_eq!(setup.store.search("body b 2", 9).unwrap().rids.len(), 1);
    assert_eq!(setup.store.search("body b 1", 9).unwrap().rids.len(), 0);
    let rids = setup
        .store
        .note_rids(NoteScope::Recent, NoteOrder::UpdatedDesc)
        .unwrap();
    assert!(
        setup
            .store
            .notes(&rids)
            .unwrap()
            .iter()
            .all(|note| note.folder_id.is_none())
    );
}

/// 游标失效、纪元变了、服务端的序号倒退：都从头再拉，服务端没有的从本地删掉
#[test]
fn full_resync_drops_what_the_server_no_longer_has() {
    for case in ["expired", "epoch", "rewound"] {
        let mut setup = Setup::synced();
        let (epoch, seq) = match case {
            "expired" => (1, 9),
            "epoch" => (2, 9),
            _ => (1, 3),
        };
        setup.head(epoch, seq);
        setup.fake.on(
            "GET /sync/changes?scope=normal&cursor=5",
            vec![error(410, "cursor_expired", json!({}))],
        );
        setup.changes(
            0,
            page(epoch, seq, vec![note("b", 1, None), note("c", 1, None)]),
        );
        setup.contents(&["c"], 1);
        setup.sync().unwrap();
        let mut titles = setup.titles();
        titles.sort();
        assert_eq!(titles, ["b1", "c1"], "{case}");
        assert!(
            setup.store.folders().unwrap().is_empty()
                && setup.store.content("a").unwrap().is_none(),
            "{case}"
        );
        assert_eq!(
            setup.store.search("body a", 9).unwrap().rids.len(),
            0,
            "{case}"
        );
        let position = setup.store.sync_state().unwrap().position;
        assert_eq!(
            (position.epoch, position.cursor, position.resync),
            (Some(epoch), seq, None),
            "{case}"
        );
    }
}

/// 服务端恢复到了过去：版本号一样甚至更小的正文也要换成服务端现在的
#[test]
fn a_rewound_server_replaces_contents() {
    for (epoch, seq) in [(2, 9), (1, 3)] {
        let mut setup = Setup::synced();
        let mut old = content("b", 1);
        old["markdown"] = json!("the restored body");
        setup.head(epoch, seq);
        setup.changes(0, page(epoch, seq, vec![note("b", 1, None)]));
        setup.fake.on(
            "POST /sync/contents",
            vec![reply(200, contents_page(vec![old], &[]))],
        );
        setup.sync().unwrap();
        let now = setup.store.content("b").unwrap().unwrap();
        assert_eq!(
            (now.markdown.as_str(), now.content_version),
            ("the restored body", 1)
        );
    }
}

/// 重同步到一半断了：本地的先都留着，下次接着拉完才删
#[test]
fn an_interrupted_resync_continues() {
    let mut setup = Setup::synced();
    setup.head(2, 9);
    let mut first = page(2, 6, vec![note("b", 1, None)]);
    first["has_more"] = json!(true);
    setup.changes(0, first);
    let next = "GET /sync/changes?scope=normal&cursor=6";
    setup.fake.on(
        next,
        vec![Err(TransportError::Unreachable("offline".into()))],
    );
    assert!(matches!(setup.sync(), Err(SyncError::Offline)));
    assert_eq!(setup.titles().len(), 2);
    setup.changes(6, page(2, 9, vec![]));
    setup.sync().unwrap();
    assert_eq!(setup.titles(), ["b1"]);
}

#[test]
fn failures_keep_the_local_data() {
    type Check = fn(&SyncError) -> bool;
    let cases: [(_, Check); 5] = [
        (error(401, "unauthenticated", json!({})), |error| {
            matches!(error, SyncError::NeedsLogin)
        }),
        (
            error(
                421,
                "wrong_origin",
                json!({"canonical_origin": "https://new.example"}),
            ),
            |error| matches!(error, SyncError::WrongOrigin { canonical: Some(to) } if to == "https://new.example"),
        ),
        (error(404, "unknown_endpoint", json!({})), |error| {
            matches!(error, SyncError::ServerTooOld)
        }),
        (reply(302, json!("login page")), |error| {
            matches!(error, SyncError::Api(_))
        }),
        (Err(TransportError::Cancelled), |error| {
            matches!(error, SyncError::Cancelled)
        }),
    ];
    for (answer, check) in cases {
        let mut setup = Setup::synced();
        setup.fake.on("GET /sync/head", vec![answer]);
        let error = setup.sync().unwrap_err();
        assert!(check(&error), "{error:?}");
        assert_eq!(setup.titles().len(), 2);
    }
    let mut setup = Setup::synced();
    setup.fake.on(
        "GET /meta",
        vec![reply(200, meta(json!({"instance_id": "another-instance"})))],
    );
    assert!(matches!(
        setup.sync_at(NOW + 3_600_000),
        Err(SyncError::InstanceChanged)
    ));
}

#[test]
fn an_exhausted_budget_pauses_requests() {
    let mut setup = Setup::synced();
    setup.fake.on(
        "GET /sync/head",
        vec![error(503, "budget_exhausted", json!({"retry_after": 600}))],
    );
    let until = NOW + 600_000;
    assert!(matches!(setup.sync(), Err(SyncError::Paused { until: at }) if at == until));
    setup.fake.requests.lock().unwrap().clear();
    assert!(matches!(
        setup.sync_at(until - 1),
        Err(SyncError::Paused { .. })
    ));
    assert!(setup.fake.paths().is_empty());
    setup.head(1, 5);
    setup.sync_at(until).unwrap();
}

/// 服务端出了问题时停下来报错，不无限地请求
#[test]
fn a_misbehaving_server_cannot_cause_an_endless_loop() {
    let mut setup = Setup::synced();
    setup.head(1, 9);
    let mut stuck = page(1, 5, vec![]);
    stuck["has_more"] = json!(true);
    setup.changes(5, stuck);
    assert!(matches!(setup.sync(), Err(SyncError::Api(_))));

    let mut setup = Setup::new();
    setup.head(1, 9);
    setup.fake.on(
        "GET /sync/changes?scope=normal&cursor=0",
        vec![error(410, "cursor_expired", json!({}))],
    );
    assert!(matches!(setup.sync(), Err(SyncError::Api(_))));

    setup.changes(0, page(1, 9, vec![note("a", 1, None)]));
    setup.fake.on(
        "POST /sync/contents",
        vec![reply(200, contents_page(vec![], &["a"]))],
    );
    assert!(matches!(setup.sync(), Err(SyncError::Api(_))));
}

#[test]
fn contents_arrive_in_several_pages_and_never_go_backwards() {
    let mut setup = Setup::new();
    setup.head(1, 5);
    setup.changes(0, page(1, 5, vec![note("a", 2, None), note("b", 2, None)]));
    let pages = vec![
        reply(200, contents_page(vec![content("a", 2)], &["b"])),
        reply(
            200,
            contents_page(vec![content("b", 2), content("purged", 1)], &[]),
        ),
    ];
    setup.fake.on("POST /sync/contents", pages);
    assert_eq!(setup.sync().unwrap().contents, 2);
    assert!(setup.store.content("purged").unwrap().is_none());

    setup.contents(&["a"], 1);
    let kept = fetch_content(&mut setup.store, &setup.client, "a")
        .unwrap()
        .unwrap();
    assert_eq!(kept.content_version, 2);
}
