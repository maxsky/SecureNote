import { type Database, IN_JSON_LIST, jsonList } from '../infra/database';
import { DEAD_FOLDERS, SUBTREE } from './folder.repository';
import { CURRENT_SEQ, type Scope } from './sync.repository';

/** 笔记类型：富文本以 Tiptap JSON 为准，Markdown 笔记以源码为准（docs/13-editor-spec.md 第 0 节）。 */
export type NoteFormat = 'rich' | 'markdown';

/**
 * 笔记的元数据。字段含义见 docs/08-data-model.md 第 5 节。
 * 普通区的有 title 和 excerpt；私密笔记的这两项加密在 meta_enc 里，wrapped_dek 是这篇笔记的密钥（本身也被加密过）。
 */
export interface NoteRow {
    id: string;
    folder_id: string | null;
    title: string | null;
    excerpt: string | null;
    meta_enc: string | null;
    wrapped_dek: string | null;
    format: string;
    pinned: number;
    schema_version: number;
    content_version: number;
    content_size: number;
    created_at: number;
    updated_at: number;
    deleted_at: number | null;
    change_seq: number;
    mutation_id: string | null;
}

/** 笔记的正文。 */
export interface NoteContentRow {
    id: string;
    format: string;
    schema_version: number;
    content_version: number;
    content_size: number;
    doc: string | null;
    markdown: string | null;
    /** 仅私密笔记：整篇正文的密文 */
    content_enc: string | null;
}

/** 可以单独修改的元数据字段。没有出现的字段保持原样。 */
export interface NoteMetaPatch {
    folder_id?: string | null;
    title?: string;
    meta_enc?: string;
    wrapped_dek?: string;
    pinned?: number;
    updated_at?: number;
    deleted_at?: number | null;
}

/** 一次正文保存要写入的内容。 */
export interface NoteContentInput {
    format: NoteFormat;
    doc: string | null;
    /** 私密笔记为 null */
    markdown: string | null;
    excerpt: string | null;
    /** 仅私密笔记 */
    content_enc: string | null;
    /** 仅私密笔记：摘要加密在元数据里，所以保存正文时元数据的密文可以一起换。不带则保持原样 */
    meta_enc: string | null;
    schema_version: number;
    content_size: number;
    updated_at: number;
}

const COLUMNS =
    'id, folder_id, title, excerpt, meta_enc, wrapped_dek, format, pinned, schema_version, content_version, content_size, created_at, updated_at, deleted_at, change_seq, mutation_id';

/** 列表的范围：某个文件夹、根下、或者全部。 */
export type NoteListTarget = { kind: 'folder'; folderId: string } | { kind: 'root' } | { kind: 'all' };

/** 列表的位置：上一页最后一行的排序键。 */
export interface NoteListCursor {
    pinned: number;
    updatedAt: number;
    id: string;
}

/** 回收站和搜索按一个时间倒序，位置是「时间 + id」。 */
export interface TimeCursor {
    at: number;
    id: string;
}

/** 没在回收站里：笔记自己没被删除，它所在的文件夹（及其上级）也没被删除。配合 DEAD_FOLDERS 使用 */
const ALIVE = 'deleted_at IS NULL AND (folder_id IS NULL OR folder_id NOT IN (SELECT id FROM dead))';

export class NoteRepository {
    constructor(private readonly db: Database) {}

    find(scope: Scope, id: string): Promise<NoteRow | null> {
        return this.db.first<NoteRow>(`SELECT ${COLUMNS} FROM notes WHERE id = ?1 AND scope = ?2`, id, scope);
    }

    /** 元数据和正文一起取。 */
    findWithContent(
        scope: Scope,
        id: string,
    ): Promise<(NoteRow & Pick<NoteContentRow, 'doc' | 'markdown' | 'content_enc'>) | null> {
        return this.db.first(
            `SELECT ${COLUMNS.split(', ')
                .map((c) => `n.${c}`)
                .join(', ')}, c.doc, c.markdown, c.content_enc
             FROM notes n LEFT JOIN note_contents c ON c.note_id = n.id
             WHERE n.id = ?1 AND n.scope = ?2`,
            id,
            scope,
        );
    }

    /**
     * 列出笔记的元数据：置顶的在前，再按编辑时间倒序。多取一行，调用方据此判断有没有下一页。
     * 列某个文件夹或根下时走列表索引；列全部时要扫一遍笔记表，读取行数等于笔记总数。
     */
    list(scope: Scope, target: NoteListTarget, cursor: NoteListCursor | null, limit: number): Promise<NoteRow[]> {
        const params: unknown[] = [];
        let prefix = '';
        let where: string;
        if (target.kind === 'all') {
            prefix = DEAD_FOLDERS;
            where = `scope = ? AND ${ALIVE}`;
            params.push(scope, scope);
        } else if (target.kind === 'root') {
            where = 'scope = ? AND folder_id IS NULL AND deleted_at IS NULL';
            params.push(scope);
        } else {
            where = 'scope = ? AND folder_id = ? AND deleted_at IS NULL';
            params.push(scope, target.folderId);
        }
        if (cursor) {
            where += ' AND (pinned < ? OR (pinned = ? AND (updated_at < ? OR (updated_at = ? AND id > ?))))';
            params.push(cursor.pinned, cursor.pinned, cursor.updatedAt, cursor.updatedAt, cursor.id);
        }
        params.push(limit + 1);
        return this.db.all<NoteRow>(
            `${prefix} SELECT ${COLUMNS} FROM notes WHERE ${where} ORDER BY pinned DESC, updated_at DESC, id LIMIT ?`,
            ...params,
        );
    }

    /** 直接被删除的笔记（它所在的文件夹不在回收站里），最近删除的在前。多取一行。 */
    listTrashed(scope: Scope, cursor: TimeCursor | null, limit: number): Promise<NoteRow[]> {
        const params: unknown[] = [scope, scope];
        let where = `scope = ? AND deleted_at IS NOT NULL AND (folder_id IS NULL OR folder_id NOT IN (SELECT id FROM dead))`;
        if (cursor) {
            where += ' AND (deleted_at < ? OR (deleted_at = ? AND id > ?))';
            params.push(cursor.at, cursor.at, cursor.id);
        }
        params.push(limit + 1);
        return this.db.all<NoteRow>(
            `${DEAD_FOLDERS} SELECT ${COLUMNS} FROM notes WHERE ${where} ORDER BY deleted_at DESC, id LIMIT ?`,
            ...params,
        );
    }

    /**
     * 搜索标题和正文，最近编辑的在前。多取一行。
     *
     * 用 instr() 而不是 LIKE：LIKE 的模式不能超过 50 字节，中文关键词很容易超（docs/19-decisions.md 的 D1）。
     * lower() 只转换英文字母，所以英文不区分大小写，中文不受影响。
     * 正文只扫正文表一遍，命中的 id 再回到笔记表取元数据，读取行数约为笔记数的两倍。
     * 私密笔记的 markdown 列是空的，自然搜不到。
     *
     * `bodyOnly` 为真时只搜正文：客户端在本地有全部笔记的标题，标题那一半它自己搜，
     * 服务端就不用为了比对标题再把笔记表扫一遍。
     */
    search(
        scope: Scope,
        keyword: string,
        cursor: TimeCursor | null,
        limit: number,
        bodyOnly = false,
    ): Promise<NoteRow[]> {
        const inBody = 'id IN (SELECT note_id FROM note_contents WHERE instr(lower(markdown), lower(?)) > 0)';
        const params: unknown[] = bodyOnly ? [scope, scope, keyword] : [scope, scope, keyword, keyword];
        let where = bodyOnly
            ? `scope = ? AND ${ALIVE} AND ${inBody}`
            : `scope = ? AND ${ALIVE} AND (instr(lower(title), lower(?)) > 0 OR ${inBody})`;
        if (cursor) {
            where += ' AND (updated_at < ? OR (updated_at = ? AND id > ?))';
            params.push(cursor.at, cursor.at, cursor.id);
        }
        params.push(limit + 1);
        return this.db.all<NoteRow>(
            `${DEAD_FOLDERS} SELECT ${COLUMNS} FROM notes WHERE ${where} ORDER BY updated_at DESC, id LIMIT ?`,
            ...params,
        );
    }

    /** 这个作用域里的若干篇笔记，不管在不在回收站里。重建私密笔记本时分批取。 */
    async idsInScope(scope: Scope, limit: number): Promise<string[]> {
        const rows = await this.db.all<{ id: string }>(
            `SELECT id FROM notes WHERE scope = ?1 ORDER BY id LIMIT ?2`,
            scope,
            limit,
        );
        return rows.map((row) => row.id);
    }

    /** 进回收站已经超过保留期的笔记。 */
    async expiredIds(scope: Scope, before: number, limit: number): Promise<string[]> {
        const rows = await this.db.all<{ id: string }>(
            `SELECT id FROM notes WHERE scope = ?1 AND deleted_at IS NOT NULL AND deleted_at < ?2 ORDER BY deleted_at LIMIT ?3`,
            scope,
            before,
            limit,
        );
        return rows.map((row) => row.id);
    }

    /** 增量拉取：序号大于游标的行，按序号升序。只有元数据。 */
    listSinceStatement(scope: Scope, cursor: number, limit: number): D1PreparedStatement {
        return this.db
            .prepare(
                `SELECT ${COLUMNS} FROM notes WHERE scope = ?1 AND change_seq > ?2 ORDER BY change_seq, id LIMIT ?3`,
            )
            .bind(scope, cursor, limit);
    }

    /** 一批笔记的正文大小和版本。批量取正文之前先用它决定这一页放哪几篇。 */
    sizes(scope: Scope, ids: string[]): Promise<Pick<NoteRow, 'id' | 'content_size'>[]> {
        return this.db.all(
            `SELECT id, content_size FROM notes WHERE scope = ? AND id IN ${IN_JSON_LIST}`,
            scope,
            jsonList(ids),
        );
    }

    contents(scope: Scope, ids: string[]): Promise<NoteContentRow[]> {
        return this.db.all<NoteContentRow>(
            `SELECT n.id, n.format, n.schema_version, n.content_version, n.content_size, c.doc, c.markdown, c.content_enc
             FROM notes n LEFT JOIN note_contents c ON c.note_id = n.id
             WHERE n.scope = ? AND n.id IN ${IN_JSON_LIST}`,
            scope,
            jsonList(ids),
        );
    }

    /** 一个文件夹（连同它下面所有的文件夹）里的笔记。物理删除文件夹时分批取。 */
    async idsInSubtree(scope: Scope, folderId: string, limit: number): Promise<string[]> {
        const rows = await this.db.all<{ id: string }>(
            `${SUBTREE} SELECT id FROM notes WHERE scope = ? AND folder_id IN (SELECT id FROM down) ORDER BY id LIMIT ?`,
            folderId,
            scope,
            scope,
            limit,
        );
        return rows.map((row) => row.id);
    }

    // ---------------------------------------------------------------- 断言

    assertExistsStatement(scope: Scope, id: string): D1PreparedStatement {
        return this.db.assertExists(`SELECT 1 FROM notes WHERE id = ?1 AND scope = ?2`, id, scope);
    }

    /** 这个 id 还没有被任何笔记占用。 */
    assertAbsentStatement(id: string): D1PreparedStatement {
        return this.db.assertNotExists(`SELECT 1 FROM notes WHERE id = ?1`, id);
    }

    /** 正文的并发控制：这篇笔记当前的版本号等于客户端的基准版本。 */
    assertVersionStatement(scope: Scope, id: string, baseContentVersion: number): D1PreparedStatement {
        return this.db.assertExists(
            `SELECT 1 FROM notes WHERE id = ?1 AND scope = ?2 AND content_version = ?3`,
            id,
            scope,
            baseContentVersion,
        );
    }

    // ---------------------------------------------------------------- 写入

    /** 新建一篇笔记：元数据一行，正文一行。版本号从 1 开始。 */
    insertStatements(
        scope: Scope,
        note: Pick<NoteRow, 'id' | 'folder_id' | 'title' | 'meta_enc' | 'wrapped_dek' | 'pinned' | 'created_at'>,
        content: NoteContentInput,
        mutationId: string,
    ): D1PreparedStatement[] {
        return [
            this.db
                .prepare(
                    `INSERT INTO notes (id, scope, folder_id, title, excerpt, meta_enc, wrapped_dek, format, pinned,
                                        schema_version, content_version, content_size, created_at, updated_at,
                                        change_seq, mutation_id)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ${CURRENT_SEQ}, ?)`,
                )
                .bind(
                    note.id,
                    scope,
                    note.folder_id,
                    note.title,
                    content.excerpt,
                    note.meta_enc,
                    note.wrapped_dek,
                    content.format,
                    note.pinned,
                    content.schema_version,
                    content.content_size,
                    note.created_at,
                    content.updated_at,
                    scope,
                    mutationId,
                ),
            this.db
                .prepare(`INSERT INTO note_contents (note_id, doc, markdown, content_enc) VALUES (?1, ?2, ?3, ?4)`)
                .bind(note.id, content.doc, content.markdown, content.content_enc),
        ];
    }

    /** 只改 patch 里出现的元数据字段，并写入新的序号。 */
    updateMetaStatement(scope: Scope, id: string, patch: NoteMetaPatch, mutationId: string): D1PreparedStatement {
        const sets: string[] = [];
        const params: unknown[] = [];
        for (const [column, value] of Object.entries(patch)) {
            if (value === undefined) continue;
            sets.push(`${column} = ?`);
            params.push(value);
        }
        sets.push(`change_seq = ${CURRENT_SEQ}`, 'mutation_id = ?');
        params.push(scope, mutationId, id, scope);
        return this.db.prepare(`UPDATE notes SET ${sets.join(', ')} WHERE id = ? AND scope = ?`).bind(...params);
    }

    /** 保存正文：版本号加 1，同时改写类型、大小、摘要和正文。 */
    updateContentStatements(
        scope: Scope,
        id: string,
        content: NoteContentInput,
        mutationId: string,
    ): D1PreparedStatement[] {
        return [
            this.db
                .prepare(
                    `UPDATE notes
                     SET content_version = content_version + 1, format = ?, content_size = ?, schema_version = ?,
                         excerpt = ?, meta_enc = COALESCE(?, meta_enc), updated_at = ?, mutation_id = ?,
                         change_seq = ${CURRENT_SEQ}
                     WHERE id = ? AND scope = ?`,
                )
                .bind(
                    content.format,
                    content.content_size,
                    content.schema_version,
                    content.excerpt,
                    content.meta_enc,
                    content.updated_at,
                    mutationId,
                    scope,
                    id,
                    scope,
                ),
            this.db
                .prepare(`UPDATE note_contents SET doc = ?2, markdown = ?3, content_enc = ?4 WHERE note_id = ?1`)
                .bind(id, content.doc, content.markdown, content.content_enc),
        ];
    }

    /** 把还留在这些文件夹里的笔记改放到根下。物理删除文件夹时用，见 MutationService.purgeFolder。 */
    detachFromFoldersStatement(scope: Scope, folderIds: string[]): D1PreparedStatement {
        return this.db
            .prepare(
                `UPDATE notes SET folder_id = NULL, change_seq = ${CURRENT_SEQ}
                 WHERE scope = ? AND folder_id IN ${IN_JSON_LIST}`,
            )
            .bind(scope, scope, jsonList(folderIds));
    }

    /** 物理删除一批笔记，连同正文。附件引用和分享由调用方在同一批里删（MutationService.deleteNotesStatements）。 */
    deleteStatements(scope: Scope, ids: string[]): D1PreparedStatement[] {
        const list = jsonList(ids);
        return [
            this.db
                .prepare(
                    `DELETE FROM note_contents
                     WHERE note_id IN (SELECT id FROM notes WHERE scope = ? AND id IN ${IN_JSON_LIST})`,
                )
                .bind(scope, list),
            this.db.prepare(`DELETE FROM notes WHERE scope = ? AND id IN ${IN_JSON_LIST}`).bind(scope, list),
        ];
    }
}
