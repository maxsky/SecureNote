//! 界面用的查询：笔记列表、搜索（规则和 App 的 `queries.dart` 一样）。
//!
//! 列表给界面的是一串行号（每个 8 字节），滚到哪里再按行号取那几行，五千篇也不用把标题、摘要都放进内存。
//! 按标题排要按拼音，由界面用系统的排序做：给它行号和标题，排好后只留行号。
//!
//! 「没进回收站」：自己没删，所在的文件夹和它的上级也都没删。
use std::collections::HashSet;

use rusqlite::{ToSql, params_from_iter};

use super::{Store, StoreError};
use crate::models::Folder;

/// 列表列哪一处的笔记
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NoteScope<'a> {
    /// 所有文件夹里的
    Recent,
    /// 最外层：没放进文件夹的
    Root,
    Folder(&'a str),
}

/// 按时间排的几种，和偏好 `note_sort` 对应。按标题排的见 [`Store::note_titles`]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoteOrder {
    UpdatedDesc,
    UpdatedAsc,
    CreatedDesc,
    CreatedAsc,
}

/// 列表里的一行
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteItem {
    pub rid: i64,
    pub id: String,
    pub folder_id: Option<String>,
    pub title: String,
    pub excerpt: String,
    pub format: String,
    pub pinned: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchHits {
    pub rids: Vec<i64>,
    /// 还有更多没列出来
    pub more: bool,
}

/// 进了回收站的文件夹和它们下面的所有文件夹
const DEAD: &str = "WITH RECURSIVE dead (id) AS (
    SELECT id FROM folders WHERE deleted_at IS NOT NULL
    UNION SELECT f.id FROM folders f JOIN dead d ON f.parent_id = d.id
)";

const ALIVE: &str = "n.deleted_at IS NULL AND (n.folder_id IS NULL OR n.folder_id NOT IN dead)";

impl Store {
    /// 没进回收站的文件夹，不排序
    pub fn live_folders(&self) -> Result<Vec<Folder>, StoreError> {
        let sql = format!("{DEAD} SELECT id FROM dead");
        let dead = self
            .db
            .prepare_cached(&sql)?
            .query_map([], |row| row.get(0))?
            .collect::<Result<HashSet<String>, _>>()?;
        let mut folders = self.folders()?;
        folders.retain(|folder| !dead.contains(&folder.id));
        Ok(folders)
    }

    /// 某一处的笔记，置顶的在前。「最新」不看置顶，也不看 `order`：固定最近编辑的在前
    pub fn note_rids(
        &self,
        scope: NoteScope<'_>,
        order: NoteOrder,
    ) -> Result<Vec<i64>, StoreError> {
        let folder = match scope {
            NoteScope::Recent => return self.recent_rids(),
            NoteScope::Root => None,
            NoteScope::Folder(folder) => Some(folder),
        };
        // 置顶的和其余的分两次查，各自用索引排好，再接起来
        let sql = list_sql(folder.is_some(), order);
        let mut statement = self.db.prepare_cached(&sql)?;
        let mut rids = Vec::new();
        for pinned in [true, false] {
            let mut args: Vec<&dyn ToSql> = vec![&pinned];
            if let Some(folder) = &folder {
                args.push(folder);
            }
            for rid in statement.query_map(args.as_slice(), |row| row.get(0))? {
                rids.push(rid?);
            }
        }
        Ok(rids)
    }

    /// 所有文件夹里的，最近编辑的在前
    fn recent_rids(&self) -> Result<Vec<i64>, StoreError> {
        let mut statement = self.db.prepare_cached(&recent_sql())?;
        let mut rows: Vec<(i64, String, i64)> = Vec::new();
        for pinned in [true, false] {
            for row in
                statement.query_map([pinned], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
            {
                rows.push(row?);
            }
        }
        // 两段各自有序，合起来再排一次
        rows.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        Ok(rows.into_iter().map(|(_, _, rid)| rid).collect())
    }

    /// 最外层（`folder_id` 为空）或某个文件夹里的笔记的行号、id、标题、是否置顶，不排序
    pub fn note_titles(
        &self,
        folder_id: Option<&str>,
    ) -> Result<Vec<(i64, String, String, bool)>, StoreError> {
        let place = if folder_id.is_some() {
            "folder_id = ?1"
        } else {
            "folder_id IS NULL"
        };
        let sql = format!(
            "SELECT rid, id, title, pinned FROM notes WHERE deleted_at IS NULL AND {place}"
        );
        let titles = self
            .db
            .prepare_cached(&sql)?
            .query_map(params_from_iter(folder_id), |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
            })?
            .collect::<Result<_, _>>()?;
        Ok(titles)
    }

    /// 按行号取几行，顺序和给的一样；已经没有了的跳过
    pub fn notes(&self, rids: &[i64]) -> Result<Vec<NoteItem>, StoreError> {
        let mut statement = self.db.prepare_cached(
            "SELECT rid, id, folder_id, title, excerpt, format, pinned, created_at, updated_at FROM notes
              WHERE rid = ?1",
        )?;
        let mut items = Vec::with_capacity(rids.len());
        for rid in rids {
            for item in statement.query_map([rid], |row| {
                Ok(NoteItem {
                    rid: row.get(0)?,
                    id: row.get(1)?,
                    folder_id: row.get(2)?,
                    title: row.get(3)?,
                    excerpt: row.get(4)?,
                    format: row.get(5)?,
                    pinned: row.get(6)?,
                    created_at: row.get(7)?,
                    updated_at: row.get(8)?,
                })
            })? {
                items.push(item?);
            }
        }
        Ok(items)
    }

    /// 搜索标题和正文，最近编辑的在前，不看置顶。三个字以上用全文索引，一两个字的逐篇找；英文不分大小写。
    /// 正文还没下载下来的只搜得到标题
    pub fn search(&self, keyword: &str, limit: usize) -> Result<SearchHits, StoreError> {
        let needle = keyword.trim();
        if needle.is_empty() {
            return Ok(SearchHits {
                rids: Vec::new(),
                more: false,
            });
        }
        let (sql, argument) = if needle.chars().count() >= 3 {
            // 整个关键词当作一个短语：引号里的双引号写两遍
            let phrase = format!("\"{}\"", needle.replace('"', "\"\""));
            let sql = format!(
                "{DEAD} SELECT n.rid FROM note_fts JOIN notes n ON n.rid = note_fts.rowid
                  WHERE note_fts MATCH ?1 AND {ALIVE} ORDER BY n.updated_at DESC, n.id LIMIT ?2"
            );
            (sql, phrase)
        } else {
            let sql = format!(
                "{DEAD} SELECT n.rid FROM notes n LEFT JOIN note_contents c ON c.note_id = n.id
                  WHERE {ALIVE} AND (instr(lower(n.title), ?1) > 0 OR instr(lower(c.markdown), ?1) > 0)
                  ORDER BY n.updated_at DESC, n.id LIMIT ?2"
            );
            (sql, needle.to_lowercase())
        };
        // 多取一篇，知道后面还有没有
        let fetch = i64::try_from(limit).unwrap_or(i64::MAX).saturating_add(1);
        let mut rids: Vec<i64> = self
            .db
            .prepare_cached(&sql)?
            .query_map((argument, fetch), |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        let more = rids.len() > limit;
        rids.truncate(limit);
        Ok(SearchHits { rids, more })
    }
}

/// ?1 是否置顶，?2 文件夹。索引是（…, 时间 DESC, id）：正着读是降序，倒着读是升序
fn list_sql(in_folder: bool, order: NoteOrder) -> String {
    let place = if in_folder {
        "folder_id = ?2"
    } else {
        "folder_id IS NULL"
    };
    let order_by = match order {
        NoteOrder::UpdatedDesc => "updated_at DESC, id",
        NoteOrder::UpdatedAsc => "updated_at, id DESC",
        NoteOrder::CreatedDesc => "created_at DESC, id",
        NoteOrder::CreatedAsc => "created_at, id DESC",
    };
    format!(
        "SELECT rid FROM notes WHERE deleted_at IS NULL AND pinned = ?1 AND {place} ORDER BY {order_by}"
    )
}

/// 「最新」：?1 是否置顶
fn recent_sql() -> String {
    format!(
        "{DEAD} SELECT updated_at, id, rid FROM notes WHERE deleted_at IS NULL AND pinned = ?1
          AND (folder_id IS NULL OR folder_id NOT IN dead) ORDER BY updated_at DESC, id"
    )
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::models::SyncChanges;
    use crate::store::tests::temp_store;

    fn folder(id: &str, parent: Option<&str>, deleted: bool) -> serde_json::Value {
        json!({"id": id, "parent_id": parent, "name": id, "sort_key": "a", "created_at": 1, "updated_at": 1,
               "deleted_at": deleted.then_some(5), "change_seq": 1})
    }

    fn note(
        id: &str,
        folder: Option<&str>,
        title: &str,
        time: i64,
        pinned: bool,
    ) -> serde_json::Value {
        json!({"id": id, "folder_id": folder, "title": title, "excerpt": "", "format": "markdown", "pinned": pinned,
               "schema_version": 0, "content_version": 1, "content_size": 1, "created_at": 100 - time,
               "updated_at": time, "deleted_at": null, "change_seq": 1})
    }

    fn sample() -> (tempfile::TempDir, Store) {
        let (dir, mut store) = temp_store();
        let page: SyncChanges = serde_json::from_value(json!({
            "epoch": 1, "seq": 1, "next_cursor": 1, "has_more": false, "attachments": [], "deleted": [],
            "folders": [folder("live", None, false), folder("dead", None, true), folder("under", Some("dead"), false)],
            "notes": [
                note("a", None, "购物清单", 10, false),
                note("b", Some("live"), "Meeting Notes", 20, false),
                note("c", Some("live"), "置顶 \"引号\"", 5, true),
                note("d", Some("under"), "上级在回收站", 30, false),
            ],
        }))
        .unwrap();
        store.apply_changes(&page).unwrap();
        let contents = [
            ("a", "牛奶和鸡蛋"),
            ("b", "Quarterly PLAN"),
            ("d", "牛奶和鸡蛋"),
        ]
        .map(|(id, markdown)| {
            serde_json::from_value(
                json!({"id": id, "format": "markdown", "schema_version": 0, "content_version": 1,
                                          "doc": null, "markdown": markdown}),
            )
            .unwrap()
        });
        assert_eq!(store.put_contents(&contents).unwrap(), 3);
        (dir, store)
    }

    fn ids(store: &Store, rids: &[i64]) -> Vec<String> {
        store
            .notes(rids)
            .unwrap()
            .into_iter()
            .map(|note| note.id)
            .collect()
    }

    #[test]
    fn lists_are_ordered_and_skip_the_trash() {
        let (_dir, store) = sample();
        let list = |scope, order| ids(&store, &store.note_rids(scope, order).unwrap());
        let live = NoteScope::Folder("live");
        assert_eq!(list(live, NoteOrder::UpdatedDesc), ["c", "b"]);
        assert_eq!(list(live, NoteOrder::CreatedAsc), ["c", "b"]);
        assert_eq!(list(NoteScope::Root, NoteOrder::UpdatedDesc), ["a"]);
        // 「最新」不看置顶，也不看排序的偏好
        for order in [
            NoteOrder::UpdatedDesc,
            NoteOrder::UpdatedAsc,
            NoteOrder::CreatedAsc,
        ] {
            assert_eq!(list(NoteScope::Recent, order), ["b", "a", "c"]);
        }
        assert_eq!(store.note_titles(None).unwrap().len(), 1);
        assert_eq!(store.note_titles(Some("live")).unwrap().len(), 2);
        let folders = store.live_folders().unwrap();
        let names: Vec<_> = folders.iter().map(|folder| folder.id.as_str()).collect();
        assert_eq!(names, ["live"], "被删的和它下面的都不算");
    }

    #[test]
    fn search_finds_titles_and_bodies() {
        let (_dir, store) = sample();
        let search = |keyword| ids(&store, &store.search(keyword, 50).unwrap().rids);
        assert_eq!(search("牛奶"), ["a"]);
        assert_eq!(search("奶和鸡"), ["a"]);
        assert_eq!(search("购物清"), ["a"]);
        assert_eq!(search("quarterly plan"), ["b"]);
        assert_eq!(search("PL"), ["b"]);
        assert_eq!(search("\"引号\""), ["c"]);
        assert_eq!(search("\""), ["c"]);
        for nothing in ["", "  ", "没有的词", "%", "a OR b"] {
            assert_eq!(search(nothing), [""; 0], "{nothing:?}");
        }
        let hits = store.search("n", 1).unwrap();
        assert_eq!((hits.rids.len(), hits.more), (1, false));
        let hits = store.search("e", 0).unwrap();
        assert_eq!((hits.rids.len(), hits.more), (0, true));
    }

    #[test]
    fn list_queries_are_sorted_by_an_index() {
        let (_dir, store) = sample();
        let explain = |sql: &str, args: &[&dyn ToSql]| {
            let plan: Vec<String> = store
                .db
                .prepare(&format!("EXPLAIN QUERY PLAN {sql}"))
                .unwrap()
                .query_map(args, |row| row.get(3))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();
            assert!(
                !plan
                    .iter()
                    .any(|line| line.contains("TEMP B-TREE FOR ORDER BY")),
                "{sql}: {plan:?}"
            );
        };
        explain(&recent_sql(), &[&true]);
        for order in [
            NoteOrder::UpdatedDesc,
            NoteOrder::UpdatedAsc,
            NoteOrder::CreatedDesc,
            NoteOrder::CreatedAsc,
        ] {
            for in_folder in [false, true] {
                let args: &[&dyn ToSql] = if in_folder {
                    &[&true, &"live"]
                } else {
                    &[&true]
                };
                explain(&list_sql(in_folder, order), args);
            }
        }
    }
}
