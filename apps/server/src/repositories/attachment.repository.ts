// 附件的元数据、引用关系、配额和待删除的文件（docs/08-data-model.md 第 6 节，docs/11-attachments.md 第 4、5 节）。
import { type Database, IN_JSON_LIST, jsonList } from '../infra/database';
import { CURRENT_SEQ, type Scope } from './sync.repository';

export type AttachmentKind = 'image' | 'video' | 'audio' | 'file';

export interface AttachmentRow {
    id: string;
    scope: string;
    /** pending：上传还没完成。committed：可以使用 */
    status: string;
    kind: string;
    r2_key: string;
    thumb_r2_key: string | null;
    size: number;
    thumb_size: number;
    name: string | null;
    mime: string | null;
    width: number | null;
    height: number | null;
    duration_ms: number | null;
    sha256: string | null;
    /** 仅私密附件：文件名、类型、尺寸等元数据的密文 */
    meta_enc: string | null;
    /** 仅私密附件：这个附件的密钥（被 Vault Key 加密过） */
    wrapped_dek: string | null;
    /** 仅私密附件：分块加密的 nonce 前缀 */
    nonce_prefix: string | null;
    created_at: number;
    committed_at: number | null;
    unreferenced_at: number | null;
    change_seq: number;
}

export interface UploadRow {
    attachment_id: string;
    r2_upload_id: string;
    part_size: number;
    total_parts: number;
    /** JSON 对象：分片序号 → etag */
    parts: string;
    created_at: number;
    expires_at: number;
}

export interface AttachmentReference {
    attachment_id: string;
    note_id: string;
    title: string | null;
}

export interface GarbageRow {
    key: string;
    size: number;
}

export const ATTACHMENT_COLUMNS =
    'id, scope, status, kind, r2_key, thumb_r2_key, size, thumb_size, name, mime, width, height, duration_ms, sha256, meta_enc, wrapped_dek, nonce_prefix, created_at, committed_at, unreferenced_at, change_seq';

export class AttachmentRepository {
    constructor(private readonly db: Database) {}

    find(id: string): Promise<AttachmentRow | null> {
        return this.db.first<AttachmentRow>(`SELECT ${ATTACHMENT_COLUMNS} FROM attachments WHERE id = ?1`, id);
    }

    findUpload(attachmentId: string): Promise<UploadRow | null> {
        return this.db.first<UploadRow>(
            `SELECT attachment_id, r2_upload_id, part_size, total_parts, parts, created_at, expires_at
             FROM uploads WHERE attachment_id = ?1`,
            attachmentId,
        );
    }

    /** 增量拉取：序号大于游标的附件，按序号升序。上传还没完成的不在同步流里。 */
    listSinceStatement(scope: Scope, cursor: number, limit: number): D1PreparedStatement {
        return this.db
            .prepare(
                `SELECT ${ATTACHMENT_COLUMNS} FROM attachments
                 WHERE scope = ?1 AND change_seq > ?2 AND status = 'committed' ORDER BY change_seq, id LIMIT ?3`,
            )
            .bind(scope, cursor, limit);
    }

    /** 最大的若干个附件，设置页用来帮主人腾空间。 */
    listLargest(scope: Scope, limit: number): Promise<AttachmentRow[]> {
        return this.db.all<AttachmentRow>(
            `SELECT ${ATTACHMENT_COLUMNS} FROM attachments
             WHERE scope = ?1 AND status = 'committed' ORDER BY size DESC, id LIMIT ?2`,
            scope,
            limit,
        );
    }

    /** 这些附件各自被哪些笔记引用。 */
    referencesOf(ids: string[]): Promise<AttachmentReference[]> {
        if (ids.length === 0) return Promise.resolve([]);
        return this.db.all<AttachmentReference>(
            `SELECT na.attachment_id, n.id AS note_id, n.title
             FROM note_attachments na JOIN notes n ON n.id = na.note_id
             WHERE na.attachment_id IN ${IN_JSON_LIST}
             ORDER BY na.attachment_id, n.updated_at DESC`,
            jsonList(ids),
        );
    }

    // ---------------------------------------------------------------- 上传

    /**
     * 初始化上传：预留配额，写入 pending 行。
     * 第一条是断言：已用 + 已预留 + 本次 ≤ 上限。不成立时整批回滚，这样并发的上传合计也不会超限。
     */
    reserveStatements(row: AttachmentRow): D1PreparedStatement[] {
        const total = row.size + row.thumb_size;
        return [
            this.db.assertExists(
                `SELECT 1 FROM instance WHERE id = 1 AND r2_bytes_used + r2_bytes_reserved + ?1 <= r2_quota_bytes`,
                total,
            ),
            this.db.prepare(`UPDATE instance SET r2_bytes_reserved = r2_bytes_reserved + ?1 WHERE id = 1`).bind(total),
            this.db
                .prepare(
                    `INSERT INTO attachments (id, scope, status, kind, r2_key, thumb_r2_key, size, thumb_size, name, mime,
                                              width, height, duration_ms, sha256, created_at, change_seq,
                                              meta_enc, wrapped_dek, nonce_prefix)
                     VALUES (?1, ?2, 'pending', ?3, ?4, NULL, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 0, ?14, ?15, ?16)`,
                )
                .bind(
                    row.id,
                    row.scope,
                    row.kind,
                    row.r2_key,
                    row.size,
                    row.thumb_size,
                    row.name,
                    row.mime,
                    row.width,
                    row.height,
                    row.duration_ms,
                    row.sha256,
                    row.created_at,
                    row.meta_enc,
                    row.wrapped_dek,
                    row.nonce_prefix,
                ),
        ];
    }

    /**
     * 记下分片上传的会话。同一个附件已经有会话时不覆盖；附件已经不是待上传（取消了、过期被清掉了）时也不写。
     * 返回是否写入了。
     */
    async insertUpload(row: Omit<UploadRow, 'parts'>): Promise<boolean> {
        const [result] = await this.db.batch([
            this.db
                .prepare(
                    `INSERT OR IGNORE INTO uploads (attachment_id, r2_upload_id, part_size, total_parts, parts, created_at, expires_at)
                     SELECT ?1, ?2, ?3, ?4, '{}', ?5, ?6
                     WHERE EXISTS (SELECT 1 FROM attachments WHERE id = ?1 AND status = 'pending')`,
                )
                .bind(
                    row.attachment_id,
                    row.r2_upload_id,
                    row.part_size,
                    row.total_parts,
                    row.created_at,
                    row.expires_at,
                ),
        ]);
        return (result?.meta.changes ?? 0) > 0;
    }

    /**
     * 记下一个分片的 etag。用一条语句在数据库里改 JSON：
     * 客户端会同时上传几个分片，读出来改完再写回去的话，后写的会盖掉先写的。
     */
    async recordPart(attachmentId: string, partNumber: number, etag: string): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(`UPDATE uploads SET parts = json_set(parts, ?2, ?3) WHERE attachment_id = ?1`)
                .bind(attachmentId, `$."${partNumber}"`, etag),
        ]);
    }

    /**
     * 完成上传：状态改为 committed，进入同步流，预留转为已用。
     * 刚完成时还没有被任何笔记引用，所以 unreferenced_at 就是此刻；之后一直没被引用的话，过了宽限期会被回收。
     * 缩略图没有传上来时（keepThumb 为假）不占配额。
     * 调用方在同一批里、这些语句之前放上「仍是 pending」的断言和序号加 1。
     */
    commitStatements(scope: Scope, row: AttachmentRow, keepThumb: boolean, now: number): D1PreparedStatement[] {
        const reserved = row.size + row.thumb_size;
        const used = row.size + (keepThumb ? row.thumb_size : 0);
        return [
            this.db
                .prepare(
                    `UPDATE attachments
                     SET status = 'committed', committed_at = ?2, unreferenced_at = ?2, thumb_r2_key = ?3,
                         thumb_size = ?4, change_seq = ${CURRENT_SEQ}
                     WHERE id = ?1`,
                )
                .bind(row.id, now, keepThumb ? thumbKeyOf(row.r2_key) : null, keepThumb ? row.thumb_size : 0, scope),
            this.db
                .prepare(
                    `UPDATE instance
                     SET r2_bytes_reserved = MAX(0, r2_bytes_reserved - ?1), r2_bytes_used = r2_bytes_used + ?2
                     WHERE id = 1`,
                )
                .bind(reserved, used),
            this.db.prepare(`DELETE FROM uploads WHERE attachment_id = ?1`).bind(row.id),
        ];
    }

    /**
     * 取消或过期：删掉 pending 行，释放预留的配额。行已经不是 pending 时整批回滚。
     * 可能已经传上来的文件记进待删除的清单（大小记 0：它们占的是预留的配额，不是已用的）。
     * 调用方随后立刻去删；万一没删成，定时任务会按清单再删一次，不会留下没人管的文件。
     */
    discardStatements(row: AttachmentRow): D1PreparedStatement[] {
        return [
            this.assertPendingStatement(row.id),
            this.db
                .prepare(`INSERT OR REPLACE INTO r2_garbage (key, size, deleted_at) VALUES (?1, 0, 0), (?2, 0, 0)`)
                .bind(row.r2_key, thumbKeyOf(row.r2_key)),
            this.db.prepare(`DELETE FROM uploads WHERE attachment_id = ?1`).bind(row.id),
            this.db.prepare(`DELETE FROM attachments WHERE id = ?1 AND status = 'pending'`).bind(row.id),
            this.db
                .prepare(`UPDATE instance SET r2_bytes_reserved = MAX(0, r2_bytes_reserved - ?1) WHERE id = 1`)
                .bind(row.size + row.thumb_size),
        ];
    }

    assertPendingStatement(id: string): D1PreparedStatement {
        return this.db.assertExists(`SELECT 1 FROM attachments WHERE id = ?1 AND status = 'pending'`, id);
    }

    // ---------------------------------------------------------------- 引用

    /**
     * 把一篇笔记的引用改成 ids。放在保存正文的那个批次里，与正文一起生效或一起回滚。
     * 只有已经上传完成、属于同一个作用域的附件才会被引用；不认识的 id 被忽略。
     */
    syncReferencesStatements(scope: Scope, noteId: string, ids: string[], now: number): D1PreparedStatement[] {
        const list = jsonList(ids);
        return [
            // 这篇笔记不再引用、别的笔记也没引用的：开始计宽限期
            this.db
                .prepare(
                    `UPDATE attachments SET unreferenced_at = ?1
                     WHERE unreferenced_at IS NULL
                       AND id IN (SELECT attachment_id FROM note_attachments
                                  WHERE note_id = ?2 AND attachment_id NOT IN ${IN_JSON_LIST})
                       AND NOT EXISTS (SELECT 1 FROM note_attachments o
                                       WHERE o.attachment_id = attachments.id AND o.note_id <> ?2)`,
                )
                .bind(now, noteId, list),
            this.db
                .prepare(`DELETE FROM note_attachments WHERE note_id = ?1 AND attachment_id NOT IN ${IN_JSON_LIST}`)
                .bind(noteId, list),
            this.db
                .prepare(
                    `INSERT INTO note_attachments (note_id, attachment_id)
                     SELECT ?1, id FROM attachments
                     WHERE id IN ${IN_JSON_LIST} AND scope = ?3 AND status = 'committed'
                       AND id NOT IN (SELECT attachment_id FROM note_attachments WHERE note_id = ?1)`,
                )
                .bind(noteId, list, scope),
            // 被重新引用的（例如撤销了删除）：不再回收
            this.db
                .prepare(
                    `UPDATE attachments SET unreferenced_at = NULL
                     WHERE unreferenced_at IS NOT NULL AND status = 'committed'
                       AND id IN ${IN_JSON_LIST} AND scope = ?`,
                )
                .bind(list, scope),
        ];
    }

    /** 只被这一篇笔记引用的附件。安全清除时用：这篇笔记删掉之后它们就没人用了。 */
    exclusiveTo(scope: Scope, noteId: string): Promise<AttachmentRow[]> {
        return this.db.all<AttachmentRow>(
            `SELECT ${ATTACHMENT_COLUMNS} FROM attachments
             WHERE scope = ?1 AND status = 'committed'
               AND id IN (SELECT attachment_id FROM note_attachments WHERE note_id = ?2)
               AND NOT EXISTS (SELECT 1 FROM note_attachments o
                               WHERE o.attachment_id = attachments.id AND o.note_id <> ?2)`,
            scope,
            noteId,
        );
    }

    /**
     * 这些笔记即将被物理删除：它们独占的附件开始计宽限期，引用关系删除。
     * 必须放在删除笔记的语句之前：先从引用关系里算出哪些附件受影响，再删引用。
     */
    releaseByNotesStatements(noteIds: string[], now: number): D1PreparedStatement[] {
        const list = jsonList(noteIds);
        return [
            this.db
                .prepare(
                    `UPDATE attachments SET unreferenced_at = ?1
                     WHERE unreferenced_at IS NULL
                       AND id IN (SELECT attachment_id FROM note_attachments WHERE note_id IN ${IN_JSON_LIST})
                       AND NOT EXISTS (SELECT 1 FROM note_attachments o
                                       WHERE o.attachment_id = attachments.id
                                         AND o.note_id NOT IN ${IN_JSON_LIST})`,
                )
                .bind(now, list, list),
            this.db.prepare(`DELETE FROM note_attachments WHERE note_id IN ${IN_JSON_LIST}`).bind(list),
        ];
    }

    // ---------------------------------------------------------------- 从备份恢复附件

    /**
     * 把一个已经被回收、但文件还在的附件放回来（从备份恢复笔记时用）。
     * 墓碑和待删除清单里的条目一并去掉；它重新进入同步流，别的设备会把它当成新出现的附件。
     * 调用方在同一批里先把序号加 1。
     */
    reviveStatements(row: AttachmentRow, now: number): D1PreparedStatement[] {
        const keys = [row.r2_key, ...(row.thumb_r2_key ? [row.thumb_r2_key] : [])];
        return [
            this.db.assertNotExists(`SELECT 1 FROM attachments WHERE id = ?1`, row.id),
            this.db
                .prepare(
                    `INSERT INTO attachments (id, scope, status, kind, r2_key, thumb_r2_key, size, thumb_size, name, mime,
                                              width, height, duration_ms, sha256, meta_enc, wrapped_dek, nonce_prefix,
                                              created_at, committed_at, unreferenced_at, change_seq)
                     VALUES (?, ?, 'committed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                             (SELECT seq FROM sync_meta WHERE scope = ?))`,
                )
                .bind(
                    row.id,
                    row.scope,
                    row.kind,
                    row.r2_key,
                    row.thumb_r2_key,
                    row.size,
                    row.thumb_size,
                    row.name,
                    row.mime,
                    row.width,
                    row.height,
                    row.duration_ms,
                    row.sha256,
                    row.meta_enc,
                    row.wrapped_dek,
                    row.nonce_prefix,
                    row.created_at,
                    now,
                    now,
                    row.scope,
                ),
            this.db.prepare(`DELETE FROM tombstones WHERE entity_type = 'attachment' AND id = ?1`).bind(row.id),
            // 清单里有它（正常情况）：占用已经算在已用空间里了，原样转回附件名下。
            // 清单里没有（文件是别的途径留下来的）：把占用补上
            this.db
                .prepare(
                    `UPDATE instance SET r2_bytes_used = r2_bytes_used + ?1
                         - (SELECT COALESCE(SUM(size), 0) FROM r2_garbage WHERE key IN ${IN_JSON_LIST})
                     WHERE id = 1`,
                )
                .bind(row.size + row.thumb_size, jsonList(keys)),
            this.db.prepare(`DELETE FROM r2_garbage WHERE key IN ${IN_JSON_LIST}`).bind(jsonList(keys)),
        ];
    }

    // ---------------------------------------------------------------- 回收

    /** 过期的上传：开始得太久、一直没完成的。 */
    expiredPending(before: number, limit: number): Promise<AttachmentRow[]> {
        return this.db.all<AttachmentRow>(
            `SELECT ${ATTACHMENT_COLUMNS} FROM attachments
             WHERE status = 'pending' AND created_at < ?1 ORDER BY created_at LIMIT ?2`,
            before,
            limit,
        );
    }

    /** 过了宽限期仍然没有被引用的附件。 */
    unreferenced(scope: Scope, before: number, limit: number): Promise<AttachmentRow[]> {
        return this.db.all<AttachmentRow>(
            `SELECT ${ATTACHMENT_COLUMNS} FROM attachments
             WHERE status = 'committed' AND unreferenced_at IS NOT NULL AND unreferenced_at < ?1 AND scope = ?2
             ORDER BY unreferenced_at LIMIT ?3`,
            before,
            scope,
            limit,
        );
    }

    /**
     * 回收一批附件：写墓碑，把文件记进待删除的清单，删除记录。文件此刻还在，也还占着配额。
     * 没有外键，指向它们的行（笔记的引用、分片上传的会话）在删记录之前显式删掉；
     * 按条件它们本不该还有引用，这里删一次，不留下指向不存在的附件的行。
     * 这几条语句用同一个条件，条件里带着「仍然过了宽限期没有被引用」：
     * 读出来之后、执行之前又被引用的不会被删，也不会留下墓碑。
     * 调用方在同一批里先把序号加 1。最后一条语句的影响行数就是实际回收的个数。
     *
     * garbageAt 是记进清单的「删除时间」，文件要等它过了宽限期才真正删除。
     * 安全清除时传 0：这些文件不用等，下一次清理就可以删。
     */
    retireStatements(
        scope: Scope,
        ids: string[],
        before: number,
        now: number,
        garbageAt: number = now,
    ): D1PreparedStatement[] {
        const list = jsonList(ids);
        const due = `status = 'committed' AND unreferenced_at IS NOT NULL AND unreferenced_at < ? AND scope = ? AND id IN ${IN_JSON_LIST}`;
        return [
            this.db
                .prepare(
                    `INSERT INTO tombstones (scope, entity_type, id, change_seq, created_at)
                     SELECT scope, 'attachment', id, ${CURRENT_SEQ}, ? FROM attachments WHERE ${due}
                     ON CONFLICT (entity_type, id) DO UPDATE
                     SET scope = excluded.scope, change_seq = excluded.change_seq, created_at = excluded.created_at`,
                )
                .bind(scope, now, before, scope, list),
            this.db
                .prepare(
                    `INSERT OR REPLACE INTO r2_garbage (key, size, deleted_at)
                     SELECT r2_key, size, ? FROM attachments WHERE ${due}
                     UNION ALL
                     SELECT thumb_r2_key, thumb_size, ? FROM attachments WHERE thumb_r2_key IS NOT NULL AND ${due}`,
                )
                .bind(garbageAt, before, scope, list, garbageAt, before, scope, list),
            this.db
                .prepare(
                    `DELETE FROM note_attachments WHERE attachment_id IN (SELECT id FROM attachments WHERE ${due})`,
                )
                .bind(before, scope, list),
            this.db
                .prepare(`DELETE FROM uploads WHERE attachment_id IN (SELECT id FROM attachments WHERE ${due})`)
                .bind(before, scope, list),
            this.db.prepare(`DELETE FROM attachments WHERE ${due}`).bind(before, scope, list),
        ];
    }

    /**
     * 可以真正删除的文件：记录删除已满宽限期。
     * keptSince 不为空时，还要求它在最旧的一份备份开始之前就删了
     * ——备份里有它的记录的话，从那份备份恢复出来的笔记还要用这个文件。
     */
    dueGarbage(before: number, keptSince: number | null, limit: number): Promise<GarbageRow[]> {
        return this.db.all<GarbageRow>(
            `SELECT key, size FROM r2_garbage
             WHERE deleted_at < ?1 AND (?2 IS NULL OR deleted_at <= ?2) ORDER BY deleted_at LIMIT ?3`,
            before,
            keptSince,
            limit,
        );
    }

    /** 清单里这几个 key 对应的行。不在清单里的不返回。 */
    garbageByKeys(keys: string[]): Promise<GarbageRow[]> {
        if (keys.length === 0) return Promise.resolve([]);
        return this.db.all<GarbageRow>(`SELECT key, size FROM r2_garbage WHERE key IN ${IN_JSON_LIST}`, jsonList(keys));
    }

    /** 文件已经从 R2 删除：去掉清单里的行，扣减已用的配额。 */
    async removeGarbage(rows: GarbageRow[]): Promise<void> {
        if (rows.length === 0) return;
        const total = rows.reduce((sum, row) => sum + row.size, 0);
        await this.db.batch([
            this.db
                .prepare(`DELETE FROM r2_garbage WHERE key IN ${IN_JSON_LIST}`)
                .bind(jsonList(rows.map((row) => row.key))),
            ...(total > 0
                ? [
                      this.db
                          .prepare(`UPDATE instance SET r2_bytes_used = MAX(0, r2_bytes_used - ?1) WHERE id = 1`)
                          .bind(total),
                  ]
                : []),
        ]);
    }

    /**
     * 对账：按实际的行重新汇总已用和已预留的空间，修正累计中的误差。
     * extraUsed 是不在这两张表里的占用（备份）。一条语句，读到的是同一个时刻。
     */
    async reconcile(extraUsed: number): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(
                    `UPDATE instance SET
                         r2_bytes_used = ?1
                             + (SELECT COALESCE(SUM(size + thumb_size), 0) FROM attachments WHERE status = 'committed')
                             + (SELECT COALESCE(SUM(size), 0) FROM r2_garbage),
                         r2_bytes_reserved =
                               (SELECT COALESCE(SUM(size + thumb_size), 0) FROM attachments WHERE status = 'pending')
                     WHERE id = 1`,
                )
                .bind(extraUsed),
        ]);
    }
}

/**
 * R2 里的 key（docs/08-data-model.md 第 11 节）：普通区附件是 a/<id>，缩略图是 at/<id>；
 * 私密附件是 v/<id>，缩略图是 vt/<id>。key 里没有文件名和任何可读的信息。
 */
export const objectKeyOf = (id: string, scope: Scope = 'normal'): string => `${scope === 'vault' ? 'v' : 'a'}/${id}`;
export const thumbKeyOf = (objectKey: string): string => objectKey.replace(/^([av])\//, '$1t/');
