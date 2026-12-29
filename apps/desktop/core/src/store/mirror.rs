//! 把服务端给的数据写进本地，和同步的位置（docs/09-sync-protocol.md 第 4、8 节）。
use rusqlite::{Connection, OptionalExtension, params};

use super::{Store, StoreError};
use crate::models::{Attachment, Deleted, Folder, Note, NoteContent, Preferences, SyncChanges};

/// 拉取到了哪里。`resync` 是正在进行的全量重同步的编号
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Position {
    pub epoch: Option<i64>,
    pub cursor: i64,
    pub resync: Option<i64>,
}

#[derive(Debug, Clone)]
pub struct SyncState {
    pub position: Position,
    pub meta_checked_at: Option<i64>,
    /// 今天的请求额度用完了，这之前不再请求
    pub paused_until: Option<i64>,
    pub last_synced_at: Option<i64>,
    pub poll_interval_sec: i64,
    pub preferences: Preferences,
}

impl Store {
    pub fn sync_state(&self) -> Result<SyncState, StoreError> {
        let (state, preferences) = self.db.query_row(
            "SELECT epoch, cursor, gen, resyncing, meta_checked_at, paused_until, last_synced_at, poll_interval_sec,
                    preferences FROM sync_state",
            [],
            |row| {
                let generation = row.get(2)?;
                let state = SyncState {
                    position: Position {
                        epoch: row.get(0)?,
                        cursor: row.get(1)?,
                        resync: row.get::<_, bool>(3)?.then_some(generation),
                    },
                    meta_checked_at: row.get(4)?,
                    paused_until: row.get(5)?,
                    last_synced_at: row.get(6)?,
                    poll_interval_sec: row.get(7)?,
                    preferences: Preferences::default(),
                };
                Ok((state, row.get::<_, Option<String>>(8)?))
            },
        )?;
        let preferences = preferences
            .map(|json| serde_json::from_str(&json))
            .transpose()?
            .unwrap_or_default();
        Ok(SyncState {
            preferences,
            ..state
        })
    }

    pub fn set_preferences(&self, preferences: &Preferences) -> Result<(), StoreError> {
        self.db.execute(
            "UPDATE sync_state SET preferences = ?1",
            [serde_json::to_string(preferences)?],
        )?;
        Ok(())
    }

    pub fn set_meta_checked(&self, now: i64, poll_interval_sec: i64) -> Result<(), StoreError> {
        self.db.execute(
            "UPDATE sync_state SET meta_checked_at = ?1, poll_interval_sec = ?2",
            [now, poll_interval_sec.clamp(15, 3600)],
        )?;
        Ok(())
    }

    pub fn set_paused_until(&self, until: Option<i64>) -> Result<(), StoreError> {
        self.db
            .execute("UPDATE sync_state SET paused_until = ?1", [until])?;
        Ok(())
    }

    pub fn set_last_synced(&self, now: i64) -> Result<(), StoreError> {
        self.db
            .execute("UPDATE sync_state SET last_synced_at = ?1", [now])?;
        Ok(())
    }

    /// 从头再拉一遍。本地的数据先留着，拉完之后再删掉服务端已经没有的
    pub fn begin_resync(&self) -> Result<Position, StoreError> {
        self.db.execute(
            "UPDATE sync_state SET epoch = NULL, cursor = 0, gen = gen + 1, resyncing = 1",
            [],
        )?;
        Ok(self.sync_state()?.position)
    }

    /// 服务端的数据库被恢复到了过去：从头再拉，已有的正文也都重新下载。
    /// 版本号退回去过，同一个版本号可能是两份内容，比不出新旧。下载到之前还看原来的
    pub fn begin_rewound_resync(&mut self) -> Result<Position, StoreError> {
        let tx = self.db.transaction()?;
        tx.execute("UPDATE note_contents SET version = -1", [])?;
        tx.execute(
            "UPDATE sync_state SET epoch = NULL, cursor = 0, gen = gen + 1, resyncing = 1",
            [],
        )?;
        tx.commit()?;
        Ok(self.sync_state()?.position)
    }

    /// 写一页变更，和新的游标在同一个事务里
    pub fn apply_changes(&mut self, page: &SyncChanges) -> Result<Position, StoreError> {
        let tx = self.db.transaction()?;
        let generation: i64 = tx.query_row("SELECT gen FROM sync_state", [], |row| row.get(0))?;
        for folder in &page.folders {
            put_folder(&tx, folder, generation)?;
        }
        for note in &page.notes {
            put_note(&tx, note, generation)?;
        }
        for attachment in &page.attachments {
            put_attachment(&tx, attachment, generation)?;
        }
        for deleted in &page.deleted {
            remove(&tx, deleted)?;
        }
        tx.execute(
            "UPDATE sync_state SET cursor = ?1, epoch = ?2",
            [page.next_cursor, page.epoch],
        )?;
        tx.commit()?;
        Ok(self.sync_state()?.position)
    }

    /// 全量重同步拉完了：这一轮没见到的就是服务端已经没有的
    pub fn finish_resync(&mut self) -> Result<(), StoreError> {
        let tx = self.db.transaction()?;
        tx.execute_batch(
            "UPDATE folders SET parent_id = NULL
              WHERE parent_id IN (SELECT id FROM folders WHERE seen_gen <> (SELECT gen FROM sync_state));
             UPDATE notes SET folder_id = NULL
              WHERE folder_id IN (SELECT id FROM folders WHERE seen_gen <> (SELECT gen FROM sync_state));
             DELETE FROM folders WHERE seen_gen <> (SELECT gen FROM sync_state);
             DELETE FROM note_contents
              WHERE note_id IN (SELECT id FROM notes WHERE seen_gen <> (SELECT gen FROM sync_state));
             DELETE FROM notes WHERE seen_gen <> (SELECT gen FROM sync_state);
             DELETE FROM attachments WHERE seen_gen <> (SELECT gen FROM sync_state);
             UPDATE sync_state SET resyncing = 0;",
        )?;
        tx.commit()?;
        Ok(())
    }

    /// 本地没有正文、或者正文落后的笔记，最近编辑的在前
    pub fn stale_content_ids(&self) -> Result<Vec<String>, StoreError> {
        let mut statement = self.db.prepare(
            "SELECT n.id FROM notes n LEFT JOIN note_contents c ON c.note_id = n.id
              WHERE n.content_version > 0 AND (c.note_id IS NULL OR c.version < n.content_version)
              ORDER BY n.updated_at DESC, n.id",
        )?;
        let ids = statement
            .query_map([], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        Ok(ids)
    }

    /// 写下载到的正文，返回写了几篇。下载期间笔记被删掉了的不写；比本地旧的不写（两处同时在下载）
    pub fn put_contents(&mut self, contents: &[NoteContent]) -> Result<usize, StoreError> {
        let tx = self.db.transaction()?;
        let mut stored = 0;
        {
            let mut statement = tx.prepare_cached(
                "INSERT INTO note_contents (note_id, format, doc, markdown, schema_version, version)
                 SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE EXISTS (SELECT 1 FROM notes WHERE id = ?1)
                 ON CONFLICT (note_id) DO UPDATE SET format = excluded.format, doc = excluded.doc,
                    markdown = excluded.markdown, schema_version = excluded.schema_version, version = excluded.version
                  WHERE excluded.version >= version",
            )?;
            for content in contents {
                stored += statement.execute(params![
                    content.id,
                    content.format,
                    content.doc,
                    content.markdown,
                    content.schema_version,
                    content.content_version,
                ])?;
            }
        }
        tx.commit()?;
        Ok(stored)
    }

    /// 本机的正文是第几版。还没下载到的为空
    pub fn content_version(&self, note_id: &str) -> Result<Option<i64>, StoreError> {
        Ok(self
            .db
            .query_row(
                "SELECT version FROM note_contents WHERE note_id = ?1",
                [note_id],
                |row| row.get(0),
            )
            .optional()?)
    }

    pub fn content(&self, note_id: &str) -> Result<Option<NoteContent>, StoreError> {
        let content = self
            .db
            .query_row(
                "SELECT note_id, format, schema_version, version, doc, markdown FROM note_contents WHERE note_id = ?1",
                [note_id],
                |row| {
                    Ok(NoteContent {
                        id: row.get(0)?,
                        format: row.get(1)?,
                        schema_version: row.get(2)?,
                        content_version: row.get(3)?,
                        doc: row.get(4)?,
                        markdown: row.get(5)?,
                    })
                },
            )
            .optional()?;
        Ok(content)
    }

    /// 全部文件夹，含回收站里的，不排序
    pub fn folders(&self) -> Result<Vec<Folder>, StoreError> {
        let mut statement = self.db.prepare(
            "SELECT id, parent_id, name, sort_key, created_at, updated_at, deleted_at, change_seq FROM folders",
        )?;
        let folders = statement
            .query_map([], |row| {
                Ok(Folder {
                    id: row.get(0)?,
                    parent_id: row.get(1)?,
                    name: row.get(2)?,
                    sort_key: row.get(3)?,
                    created_at: row.get(4)?,
                    updated_at: row.get(5)?,
                    deleted_at: row.get(6)?,
                    change_seq: row.get(7)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        Ok(folders)
    }

    pub fn attachment(&self, id: &str) -> Result<Option<Attachment>, StoreError> {
        let sql = format!("SELECT {ATTACHMENT_COLUMNS} FROM attachments WHERE id = ?1");
        Ok(self.db.query_row(&sql, [id], read_attachment).optional()?)
    }

    /// 测试用：本地库的全部内容，字段名和接口一样
    #[cfg(any(test, feature = "testing"))]
    pub fn dump(&self) -> Result<serde_json::Value, StoreError> {
        let mut statement = self.db.prepare(
            "SELECT id, folder_id, title, excerpt, format, pinned, schema_version, content_version, content_size,
                    created_at, updated_at, deleted_at, change_seq FROM notes ORDER BY id",
        )?;
        let notes: Vec<Note> = statement
            .query_map([], |row| {
                Ok(Note {
                    id: row.get(0)?,
                    folder_id: row.get(1)?,
                    title: row.get(2)?,
                    excerpt: row.get(3)?,
                    format: row.get(4)?,
                    pinned: row.get(5)?,
                    schema_version: row.get(6)?,
                    content_version: row.get(7)?,
                    content_size: row.get(8)?,
                    created_at: row.get(9)?,
                    updated_at: row.get(10)?,
                    deleted_at: row.get(11)?,
                    change_seq: row.get(12)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        let sql = format!("SELECT {ATTACHMENT_COLUMNS} FROM attachments ORDER BY id");
        let attachments: Vec<Attachment> = self
            .db
            .prepare(&sql)?
            .query_map([], read_attachment)?
            .collect::<Result<_, _>>()?;
        let ids: Vec<String> = self
            .db
            .prepare("SELECT note_id FROM note_contents ORDER BY note_id")?
            .query_map([], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        let mut contents = Vec::new();
        for id in &ids {
            contents.extend(self.content(id)?);
        }
        let mut folders = self.folders()?;
        folders.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(serde_json::json!({
            "folders": folders, "notes": notes, "attachments": attachments, "contents": contents,
        }))
    }
}

fn put_folder(db: &Connection, folder: &Folder, generation: i64) -> rusqlite::Result<()> {
    db.prepare_cached(
        "INSERT INTO folders (id, parent_id, name, sort_key, created_at, updated_at, deleted_at, change_seq, seen_gen)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT (id) DO UPDATE SET parent_id = excluded.parent_id, name = excluded.name,
            sort_key = excluded.sort_key, created_at = excluded.created_at, updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at, change_seq = excluded.change_seq, seen_gen = excluded.seen_gen",
    )?
    .execute(params![
        folder.id,
        folder.parent_id,
        folder.name,
        folder.sort_key,
        folder.created_at,
        folder.updated_at,
        folder.deleted_at,
        folder.change_seq,
        generation,
    ])?;
    Ok(())
}

fn put_note(db: &Connection, note: &Note, generation: i64) -> rusqlite::Result<()> {
    // 用 DO UPDATE 而不是 REPLACE：rid 不能变，全文索引按它关联
    db.prepare_cached(
        "INSERT INTO notes (id, folder_id, title, excerpt, format, pinned, schema_version, content_version,
                            content_size, created_at, updated_at, deleted_at, change_seq, seen_gen)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
         ON CONFLICT (id) DO UPDATE SET folder_id = excluded.folder_id, title = excluded.title,
            excerpt = excluded.excerpt, format = excluded.format, pinned = excluded.pinned,
            schema_version = excluded.schema_version, content_version = excluded.content_version,
            content_size = excluded.content_size, created_at = excluded.created_at, updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at, change_seq = excluded.change_seq, seen_gen = excluded.seen_gen",
    )?
    .execute(params![
        note.id,
        note.folder_id,
        note.title,
        note.excerpt,
        note.format,
        note.pinned,
        note.schema_version,
        note.content_version,
        note.content_size,
        note.created_at,
        note.updated_at,
        note.deleted_at,
        note.change_seq,
        generation,
    ])?;
    Ok(())
}

const ATTACHMENT_COLUMNS: &str = "id, kind, status, size, name, mime, width, height, duration_ms, sha256, has_thumb, created_at, change_seq";

fn read_attachment(row: &rusqlite::Row) -> rusqlite::Result<Attachment> {
    Ok(Attachment {
        id: row.get(0)?,
        kind: row.get(1)?,
        status: row.get(2)?,
        size: row.get(3)?,
        name: row.get(4)?,
        mime: row.get(5)?,
        width: row.get(6)?,
        height: row.get(7)?,
        duration_ms: row.get(8)?,
        sha256: row.get(9)?,
        has_thumb: row.get(10)?,
        created_at: row.get(11)?,
        change_seq: row.get(12)?,
    })
}

fn put_attachment(db: &Connection, item: &Attachment, generation: i64) -> rusqlite::Result<()> {
    db.prepare_cached(
        "INSERT OR REPLACE INTO attachments (id, kind, status, size, name, mime, width, height, duration_ms, sha256,
                                             has_thumb, created_at, change_seq, seen_gen)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
    )?
    .execute(params![
        item.id,
        item.kind,
        item.status,
        item.size,
        item.name,
        item.mime,
        item.width,
        item.height,
        item.duration_ms,
        item.sha256,
        item.has_thumb,
        item.created_at,
        item.change_seq,
        generation,
    ])?;
    Ok(())
}

/// 服务端物理删除了的条目（墓碑）。文件夹里剩下的先放到根下，它们在服务端的位置由之后的拉取对齐
fn remove(db: &Connection, deleted: &Deleted) -> rusqlite::Result<()> {
    let statements: &[&str] = match deleted.kind.as_str() {
        "folder" => &[
            "UPDATE folders SET parent_id = NULL WHERE parent_id = ?1",
            "UPDATE notes SET folder_id = NULL WHERE folder_id = ?1",
            "DELETE FROM folders WHERE id = ?1",
        ],
        "note" => &[
            "DELETE FROM note_contents WHERE note_id = ?1",
            "DELETE FROM notes WHERE id = ?1",
        ],
        "attachment" => &["DELETE FROM attachments WHERE id = ?1"],
        // 以后的版本新加的种类：本地没有它的表
        _ => &[],
    };
    for sql in statements {
        db.prepare_cached(sql)?.execute([&deleted.id])?;
    }
    Ok(())
}
