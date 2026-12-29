//! 本地库的结构。每次改表在 [`MIGRATIONS`] 末尾加一段，`user_version` 记着做到第几段。
//!
//! 表是服务端的镜像，只读版没有待推送队列。全文索引照 App 的做法（docs/15-mobile-client.md 第 4.3 节）：
//! FTS5 的 trigram 分词，contentless-delete 表只存索引，不另存一份正文。
use rusqlite::Connection;

const MIGRATIONS: &[&str] = &["
CREATE TABLE folders (
    id TEXT PRIMARY KEY NOT NULL,
    parent_id TEXT,
    name TEXT NOT NULL,
    sort_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    change_seq INTEGER NOT NULL,
    seen_gen INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX folders_parent ON folders (parent_id);

-- rid 是显式的整数主键：全文索引和界面上的列表都按它关联
CREATE TABLE notes (
    rid INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    folder_id TEXT,
    title TEXT NOT NULL,
    excerpt TEXT NOT NULL,
    format TEXT NOT NULL,
    pinned INTEGER NOT NULL,
    schema_version INTEGER NOT NULL,
    content_version INTEGER NOT NULL,
    content_size INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    change_seq INTEGER NOT NULL,
    seen_gen INTEGER NOT NULL
);
CREATE INDEX notes_list_updated ON notes (pinned, updated_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX notes_list_created ON notes (pinned, created_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX notes_folder_updated ON notes (folder_id, pinned, updated_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX notes_folder_created ON notes (folder_id, pinned, created_at DESC, id) WHERE deleted_at IS NULL;

-- 没有这一行，或者 version 比笔记的 content_version 旧，就是还没下载到最新的
CREATE TABLE note_contents (
    note_id TEXT PRIMARY KEY NOT NULL,
    format TEXT NOT NULL,
    doc TEXT,
    markdown TEXT NOT NULL,
    schema_version INTEGER NOT NULL,
    version INTEGER NOT NULL
);

CREATE TABLE attachments (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    size INTEGER NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    width INTEGER,
    height INTEGER,
    duration_ms INTEGER,
    sha256 TEXT,
    has_thumb INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    change_seq INTEGER NOT NULL,
    seen_gen INTEGER NOT NULL
) WITHOUT ROWID;

CREATE VIRTUAL TABLE note_fts USING fts5(title, body, content='', contentless_delete=1, tokenize='trigram');
CREATE TRIGGER notes_fts_insert AFTER INSERT ON notes BEGIN
    INSERT INTO note_fts (rowid, title, body)
    VALUES (NEW.rid, NEW.title, COALESCE((SELECT markdown FROM note_contents WHERE note_id = NEW.id), ''));
END;
CREATE TRIGGER notes_fts_update AFTER UPDATE OF title ON notes WHEN NEW.title IS NOT OLD.title BEGIN
    UPDATE note_fts
       SET title = NEW.title, body = COALESCE((SELECT markdown FROM note_contents WHERE note_id = NEW.id), '')
     WHERE rowid = NEW.rid;
END;
CREATE TRIGGER notes_fts_delete AFTER DELETE ON notes BEGIN
    DELETE FROM note_fts WHERE rowid = OLD.rid;
END;
CREATE TRIGGER contents_fts_insert AFTER INSERT ON note_contents BEGIN
    UPDATE note_fts SET title = (SELECT title FROM notes WHERE id = NEW.note_id), body = NEW.markdown
     WHERE rowid = (SELECT rid FROM notes WHERE id = NEW.note_id);
END;
CREATE TRIGGER contents_fts_update AFTER UPDATE OF markdown ON note_contents
WHEN NEW.markdown IS NOT OLD.markdown BEGIN
    UPDATE note_fts SET title = (SELECT title FROM notes WHERE id = NEW.note_id), body = NEW.markdown
     WHERE rowid = (SELECT rid FROM notes WHERE id = NEW.note_id);
END;

-- 只有一行。resyncing 为 1 时正在全量重同步，gen 是这一轮的编号
CREATE TABLE sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    epoch INTEGER,
    cursor INTEGER NOT NULL DEFAULT 0,
    gen INTEGER NOT NULL DEFAULT 0,
    resyncing INTEGER NOT NULL DEFAULT 0,
    meta_checked_at INTEGER,
    paused_until INTEGER,
    last_synced_at INTEGER,
    poll_interval_sec INTEGER NOT NULL DEFAULT 60,
    preferences TEXT
);
INSERT INTO sync_state (id) VALUES (1);
"];

/// 库的版本比程序新时返回 false（装回了旧版本），由调用方报错
pub fn migrate(db: &mut Connection) -> rusqlite::Result<bool> {
    let done: i64 = db.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let mut version = 0;
    for sql in MIGRATIONS {
        version += 1;
        if version <= done {
            continue;
        }
        let tx = db.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", version)?;
        tx.commit()?;
    }
    Ok(done <= version)
}
