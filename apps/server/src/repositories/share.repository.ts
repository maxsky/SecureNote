// 分享（docs/08-data-model.md 第 7 节，docs/12-sharing.md）。
import { type Database, IN_JSON_LIST, jsonList } from '../infra/database';
import { ATTACHMENT_COLUMNS, type AttachmentRow } from './attachment.repository';
import { SUBTREE } from './folder.repository';
import type { Scope } from './sync.repository';

export interface ShareRow {
    id: string;
    note_id: string;
    /** SHA-256(分享令牌)，Base64URL */
    token_hash: string;
    /** 访问密码的校验值。空表示没有密码 */
    password_verifier: string | null;
    expires_at: number;
    /** 访问次数上限。空表示不限 */
    max_views: number | null;
    /** 已经落库的访问次数。近似值 */
    view_count: number;
    created_at: number;
}

/** 列表里的一条分享，带上笔记的标题。 */
export interface ShareListRow extends ShareRow {
    note_title: string | null;
}

/** 被分享的笔记：访客能看到的那些字段。 */
export interface SharedNoteRow {
    title: string | null;
    format: string;
    schema_version: number;
    updated_at: number;
    doc: string | null;
    markdown: string | null;
    /** JSON 数组：这篇笔记引用的附件里，有缩略图的那些的 id */
    thumbnails: string;
}

const COLUMNS = 'id, note_id, token_hash, password_verifier, expires_at, max_views, view_count, created_at';

/** 「还有效」的条件：没到期，访问次数也没到上限。占一个绑定参数：现在的时间 */
const ACTIVE = `expires_at > ? AND (max_views IS NULL OR view_count < max_views)`;

export class ShareRepository {
    constructor(private readonly db: Database) {}

    find(id: string): Promise<ShareRow | null> {
        return this.db.first<ShareRow>(`SELECT ${COLUMNS} FROM shares WHERE id = ?1`, id);
    }

    /**
     * 被分享的笔记的内容。笔记在回收站里、或者不是普通区的笔记时返回 null：
     * 分享在笔记删除的同一批操作里就被删掉了，这里再查一次是为了万无一失。
     */
    findNote(noteId: string): Promise<SharedNoteRow | null> {
        return this.db.first<SharedNoteRow>(
            `SELECT n.title, n.format, n.schema_version, n.updated_at, c.doc, c.markdown,
                    (SELECT json_group_array(a.id)
                     FROM note_attachments r JOIN attachments a ON a.id = r.attachment_id
                     WHERE r.note_id = n.id AND a.status = 'committed' AND a.thumb_r2_key IS NOT NULL) AS thumbnails
             FROM notes n LEFT JOIN note_contents c ON c.note_id = n.id
             WHERE n.id = ?1 AND n.scope = 'normal' AND n.deleted_at IS NULL`,
            noteId,
        );
    }

    /**
     * 通过分享读取附件时的归属校验：这条分享还没到期、笔记没被删除、而且这个附件确实被这篇笔记引用着。
     * 少了任何一条都返回 null。没有这个检查，访客就能拿着一条有效的分享去读任意的附件。
     */
    findAttachment(shareId: string, attachmentId: string, now: number): Promise<AttachmentRow | null> {
        return this.db.first<AttachmentRow>(
            `SELECT ${ATTACHMENT_COLUMNS.split(', ')
                .map((column) => `a.${column}`)
                .join(', ')}
             FROM shares s
             JOIN notes n ON n.id = s.note_id AND n.scope = 'normal' AND n.deleted_at IS NULL
             JOIN note_attachments r ON r.note_id = s.note_id AND r.attachment_id = ?2
             JOIN attachments a ON a.id = r.attachment_id AND a.scope = 'normal' AND a.status = 'committed'
             WHERE s.id = ?1 AND s.expires_at > ?3`,
            shareId,
            attachmentId,
            now,
        );
    }

    /** 没到期的分享，快到期的在前。可以只看某一篇笔记的。 */
    list(now: number, noteId: string | null, limit: number): Promise<ShareListRow[]> {
        const columns = COLUMNS.split(', ')
            .map((column) => `s.${column}`)
            .join(', ');
        return this.db.all<ShareListRow>(
            `SELECT ${columns}, n.title AS note_title
             FROM shares s JOIN notes n ON n.id = s.note_id
             WHERE s.expires_at > ?1 AND (?2 IS NULL OR s.note_id = ?2)
             ORDER BY s.expires_at, s.id LIMIT ?3`,
            now,
            noteId,
            limit,
        );
    }

    /** 当前有效的分享数。 */
    async countActive(now: number): Promise<number> {
        const row = await this.db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM shares WHERE ${ACTIVE}`, now);
        return row?.n ?? 0;
    }

    /**
     * 创建分享的语句。开头两条是断言：笔记此刻还在（没进回收站），有效的分享数还没到上限。
     * 任何一条不成立，整批回滚。
     */
    createStatements(row: ShareRow, now: number, maxActive: number): D1PreparedStatement[] {
        return [
            this.db.assertExists(
                `SELECT 1 FROM notes WHERE id = ?1 AND scope = 'normal' AND deleted_at IS NULL`,
                row.note_id,
            ),
            this.db.assertExists(`SELECT 1 WHERE (SELECT COUNT(*) FROM shares WHERE ${ACTIVE}) < ?`, now, maxActive),
            this.db
                .prepare(`INSERT INTO shares (${COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`)
                .bind(
                    row.id,
                    row.note_id,
                    row.token_hash,
                    row.password_verifier,
                    row.expires_at,
                    row.max_views,
                    row.view_count,
                    row.created_at,
                ),
        ];
    }

    /** 撤销。返回有没有删掉什么。 */
    async remove(id: string): Promise<boolean> {
        const [result] = await this.db.batch([this.db.prepare(`DELETE FROM shares WHERE id = ?1`).bind(id)]);
        return (result?.meta.changes ?? 0) > 0;
    }

    /** 这些笔记的全部分享。笔记进回收站时和那次修改放在同一批里。 */
    deleteByNotesStatement(noteIds: string[]): D1PreparedStatement {
        return this.db.prepare(`DELETE FROM shares WHERE note_id IN ${IN_JSON_LIST}`).bind(jsonList(noteIds));
    }

    /**
     * 这个文件夹和它下面所有文件夹里的笔记的全部分享。文件夹进回收站时用：
     * 删除文件夹只改它自己那一行，里面的笔记并没有逐篇标记为已删除，所以要在这里把它们的分享找出来。
     * 从分享表出发去找（它很小），不扫整个子树的笔记。
     */
    deleteByFolderStatement(scope: Scope, folderId: string): D1PreparedStatement {
        return this.db
            .prepare(
                `${SUBTREE}
                 DELETE FROM shares WHERE id IN (
                     SELECT s.id FROM shares s JOIN notes n ON n.id = s.note_id
                     WHERE n.folder_id IN (SELECT id FROM down)
                 )`,
            )
            .bind(folderId, scope);
    }

    /**
     * 把内存里累计的访问次数加到各个分享上。
     * 到达上限的分享同时把到期时间提前到 graceUntil：正文从此不再提供，
     * 已经打开页面的访客在那之前还能加载图片和视频。
     */
    addViewsStatements(entries: readonly (readonly [string, number])[], graceUntil: number): D1PreparedStatement[] {
        return entries.map(([id, views]) =>
            this.db
                .prepare(
                    `UPDATE shares
                     SET view_count = view_count + ?2,
                         expires_at = CASE
                             WHEN max_views IS NOT NULL AND view_count + ?2 >= max_views THEN MIN(expires_at, ?3)
                             ELSE expires_at
                         END
                     WHERE id = ?1`,
                )
                .bind(id, views, graceUntil),
        );
    }

    /** 删除已经到期的分享，返回删了多少条。访问时每次都会校验有效期，这里只是事后清理。 */
    async deleteExpired(now: number, limit: number): Promise<number> {
        const [result] = await this.db.batch([
            this.db
                .prepare(
                    `DELETE FROM shares WHERE id IN (SELECT id FROM shares WHERE expires_at <= ?1 ORDER BY expires_at LIMIT ?2)`,
                )
                .bind(now, limit),
        ]);
        return result?.meta.changes ?? 0;
    }
}
