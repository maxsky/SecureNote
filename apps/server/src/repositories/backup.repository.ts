// 定期备份的记录，以及把各张表读成备份分段的查询（docs/16-deployment.md 第 8.5 节）。
//
// 读取的写法有两个实测得来的讲究：
// - 翻页只沿主键走。条件里带上作用域之类的过滤，SQLite 会改用别的索引，读取行数能差出两个数量级。
//   确实需要过滤的列前面加一元加号，让它不参与选索引。
// - 让 SQL 直接产出 JSON 文本，Worker 只负责拼接转存，不解析。一个 json_object() 最多 32 个参数，
//   列多的表把一部分列放进嵌套的对象里。
import { type Database, isCasFailure } from '../infra/database';

export type BackupTrigger = 'schedule' | 'manual';

export interface BackupRow {
    id: string;
    status: string;
    triggered_by: string;
    started_at: number;
    completed_at: number | null;
    normal_seq: number;
    vault_seq: number;
    /** 验证码器的流（M13 加的） */
    otp_seq: number;
    cursor: string | null;
    chunk_count: number;
    bytes: number;
    note_count: number;
    error: string | null;
}

/** 一段备份数据：若干行，每行是一个 JSON 对象的文本。last 是最后一行的主键，下一段从它之后开始。 */
export interface BackupLines {
    lines: string[];
    last: string | null;
}

const COLUMNS =
    'id, status, triggered_by, started_at, completed_at, normal_seq, vault_seq, otp_seq, cursor, chunk_count, bytes, note_count, error';

interface LineRow {
    k: string;
    line: string;
}

const toLines = (rows: LineRow[]): BackupLines => ({
    lines: rows.map((row) => row.line),
    last: rows.length > 0 ? rows[rows.length - 1]!.k : null,
});

export class BackupRepository {
    constructor(private readonly db: Database) {}

    find(id: string): Promise<BackupRow | null> {
        return this.db.first<BackupRow>(`SELECT ${COLUMNS} FROM backups WHERE id = ?1`, id);
    }

    /** 全部备份，新的在前。 */
    list(): Promise<BackupRow[]> {
        return this.db.all<BackupRow>(`SELECT ${COLUMNS} FROM backups ORDER BY started_at DESC, id DESC`);
    }

    running(): Promise<BackupRow | null> {
        return this.db.first<BackupRow>(
            `SELECT ${COLUMNS} FROM backups WHERE status = 'running' ORDER BY started_at LIMIT 1`,
        );
    }

    latestComplete(): Promise<BackupRow | null> {
        return this.db.first<BackupRow>(
            `SELECT ${COLUMNS} FROM backups WHERE status = 'complete' ORDER BY started_at DESC LIMIT 1`,
        );
    }

    /** 还在的备份里最早的开始时间（完成的和进行中的）。没有备份时为 null。 */
    async oldestStartedAt(): Promise<number | null> {
        const row = await this.db.first<{ at: number | null }>(
            `SELECT MIN(started_at) AS at FROM backups WHERE status IN ('complete', 'running')`,
        );
        return row?.at ?? null;
    }

    /** 全部备份占用的字节数，包括没完成的（它们的文件也在存储桶里）。 */
    async totalBytes(): Promise<number> {
        const row = await this.db.first<{ total: number }>(`SELECT COALESCE(SUM(bytes), 0) AS total FROM backups`);
        return row?.total ?? 0;
    }

    /** 估算一份备份有多大：全部正文的字节数。只在没有上一份备份可参考时用，它要读一遍笔记表。 */
    async contentBytes(): Promise<number> {
        const row = await this.db.first<{ total: number }>(`SELECT COALESCE(SUM(content_size), 0) AS total FROM notes`);
        return row?.total ?? 0;
    }

    /**
     * 开始一份备份。条件里带着「没有进行中的备份」：两个请求同时开始时只有一个能写进去。
     * 返回是否写入了。
     */
    async start(
        row: Pick<BackupRow, 'id' | 'triggered_by' | 'started_at' | 'normal_seq' | 'vault_seq' | 'otp_seq'>,
    ): Promise<boolean> {
        const [result] = await this.db.batch([
            this.db
                .prepare(
                    `INSERT INTO backups (id, status, triggered_by, started_at, normal_seq, vault_seq, otp_seq, cursor)
                     SELECT ?1, 'running', ?2, ?3, ?4, ?5, ?6, NULL
                     WHERE NOT EXISTS (SELECT 1 FROM backups WHERE status = 'running')`,
                )
                .bind(row.id, row.triggered_by, row.started_at, row.normal_seq, row.vault_seq, row.otp_seq),
        ]);
        return (result?.meta.changes ?? 0) > 0;
    }

    /** 记下一次被跳过或没能开始的备份，设置页据此提示。 */
    async recordFailure(
        row: Pick<BackupRow, 'id' | 'triggered_by' | 'started_at' | 'normal_seq' | 'vault_seq' | 'otp_seq'>,
        error: string,
    ): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(
                    `INSERT INTO backups (id, status, triggered_by, started_at, completed_at, normal_seq, vault_seq, otp_seq, error)
                     VALUES (?1, 'failed', ?2, ?3, ?3, ?4, ?5, ?6, ?7)`,
                )
                .bind(row.id, row.triggered_by, row.started_at, row.normal_seq, row.vault_seq, row.otp_seq, error),
        ]);
    }

    /**
     * 一段写完了：推进进度，累计大小，并把它计入已用的存储空间。
     * 开头断言进度还是原来的那个：同一段被重复执行（上一次写完文件、没来得及记账，或者两次调用撞在一起）时只记一次。
     * 返回这一次有没有记上。
     */
    async advance(
        id: string,
        from: string | null,
        to: string,
        delta: { chunks: number; bytes: number; notes: number },
    ): Promise<boolean> {
        try {
            await this.db.batch([
                this.db.assertExists(
                    `SELECT 1 FROM backups WHERE id = ?1 AND status = 'running' AND cursor IS ?2`,
                    id,
                    from,
                ),
                this.db
                    .prepare(
                        `UPDATE backups
                         SET cursor = ?2, chunk_count = chunk_count + ?3, bytes = bytes + ?4, note_count = note_count + ?5
                         WHERE id = ?1`,
                    )
                    .bind(id, to, delta.chunks, delta.bytes, delta.notes),
                this.db
                    .prepare(`UPDATE instance SET r2_bytes_used = r2_bytes_used + ?1 WHERE id = 1`)
                    .bind(delta.bytes),
            ]);
            return true;
        } catch (err) {
            if (isCasFailure(err)) return false;
            throw err;
        }
    }

    /**
     * 清单写完了：备份完成。bytes 是清单文件的大小。进度必须还是写清单之前读到的 cursor：
     * 另一次调用在这期间把它退回去重做了（rewind）的，不算完成，返回 false。
     */
    async complete(id: string, cursor: string | null, now: number, bytes: number): Promise<boolean> {
        try {
            await this.db.batch([
                this.db.assertExists(
                    `SELECT 1 FROM backups WHERE id = ?1 AND status = 'running' AND cursor IS ?2`,
                    id,
                    cursor,
                ),
                this.db
                    .prepare(
                        `UPDATE backups SET status = 'complete', completed_at = ?2, bytes = bytes + ?3, cursor = NULL
                         WHERE id = ?1`,
                    )
                    .bind(id, now, bytes),
                this.db.prepare(`UPDATE instance SET r2_bytes_used = r2_bytes_used + ?1 WHERE id = 1`).bind(bytes),
            ]);
            return true;
        } catch (err) {
            if (isCasFailure(err)) return false;
            throw err;
        }
    }

    /**
     * 退回去重做一段：进度改成 to，段数改成 chunkCount，退掉 bytes 字节的占用。进度必须还是 from。
     * 返回是否退成了。之后由调用方删掉多出来的分段。
     */
    async rewind(id: string, from: string | null, to: string, chunkCount: number, bytes: number): Promise<boolean> {
        try {
            await this.db.batch([
                this.db.assertExists(
                    `SELECT 1 FROM backups WHERE id = ?1 AND status = 'running' AND cursor IS ?2`,
                    id,
                    from,
                ),
                this.db
                    .prepare(`UPDATE backups SET cursor = ?2, chunk_count = ?3, bytes = bytes - ?4 WHERE id = ?1`)
                    .bind(id, to, chunkCount, bytes),
                this.db
                    .prepare(`UPDATE instance SET r2_bytes_used = MAX(0, r2_bytes_used - ?1) WHERE id = 1`)
                    .bind(bytes),
            ]);
            return true;
        } catch (err) {
            if (isCasFailure(err)) return false;
            throw err;
        }
    }

    /** 放弃一份没做完的备份。它的文件已经删掉了，占用的空间一并退回。 */
    async fail(row: Pick<BackupRow, 'id' | 'bytes'>, now: number, error: string): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(
                    `UPDATE instance SET r2_bytes_used = MAX(0, r2_bytes_used - ?2)
                     WHERE id = 1 AND EXISTS (SELECT 1 FROM backups WHERE id = ?1 AND status = 'running')`,
                )
                .bind(row.id, row.bytes),
            this.db
                .prepare(
                    `UPDATE backups SET status = 'failed', completed_at = ?2, error = ?3, bytes = 0, chunk_count = 0
                     WHERE id = ?1 AND status = 'running'`,
                )
                .bind(row.id, now, error),
        ]);
    }

    /** 文件已经从存储桶里删掉了：去掉记录，扣减已用的空间。 */
    async remove(row: Pick<BackupRow, 'id' | 'bytes'>): Promise<void> {
        await this.db.batch([
            this.db
                .prepare(
                    `UPDATE instance SET r2_bytes_used = MAX(0, r2_bytes_used - ?2)
                     WHERE id = 1 AND EXISTS (SELECT 1 FROM backups WHERE id = ?1)`,
                )
                .bind(row.id, row.bytes),
            this.db.prepare(`DELETE FROM backups WHERE id = ?1`).bind(row.id),
        ]);
    }

    /** 超出保留份数的备份：完成的里面，排在第 keep 份之后的。 */
    surplus(keep: number): Promise<BackupRow[]> {
        return this.db.all<BackupRow>(
            `SELECT ${COLUMNS} FROM backups WHERE status = 'complete'
             ORDER BY started_at DESC, id DESC LIMIT -1 OFFSET ?1`,
            keep,
        );
    }

    /** 失败的记录里早于这个时间的。它们只是给设置页看的提示，留一阵就清掉。 */
    staleFailures(before: number): Promise<BackupRow[]> {
        return this.db.all<BackupRow>(
            `SELECT ${COLUMNS} FROM backups WHERE status = 'failed' AND started_at < ?1`,
            before,
        );
    }

    // ---------------------------------------------------------------- 读出要备份的数据

    foldersAfter(after: string | null, limit: number): Promise<BackupLines> {
        return this.db
            .all<LineRow>(
                `SELECT id AS k, json_object(
                     'type', 'folder', 'id', id, 'scope', scope, 'parent_id', parent_id, 'name', name,
                     'sort_key', sort_key, 'created_at', created_at, 'updated_at', updated_at, 'deleted_at', deleted_at,
                     'vault', json_object('meta_enc', meta_enc, 'wrapped_dek', wrapped_dek)) AS line
                 FROM folders WHERE id > ?1 ORDER BY id LIMIT ?2`,
                after ?? '',
                limit,
            )
            .then(toLines);
    }

    /** 接下来的若干篇笔记各有多大。只读元数据表，用来决定这一段放哪几篇。 */
    noteSizesAfter(after: string | null, limit: number): Promise<{ id: string; content_size: number }[]> {
        return this.db.all<{ id: string; content_size: number }>(
            `SELECT id, content_size FROM notes WHERE id > ?1 ORDER BY id LIMIT ?2`,
            after ?? '',
            limit,
        );
    }

    /** 主键在 (after, upTo] 之间的笔记，连同正文。 */
    notesBetween(after: string | null, upTo: string): Promise<BackupLines> {
        return this.db
            .all<LineRow>(
                `SELECT n.id AS k, json_object(
                     'type', 'note', 'id', n.id, 'scope', n.scope, 'folder_id', n.folder_id, 'title', n.title,
                     'excerpt', n.excerpt, 'format', n.format, 'pinned', n.pinned, 'schema_version', n.schema_version,
                     'content_version', n.content_version, 'created_at', n.created_at, 'updated_at', n.updated_at,
                     'deleted_at', n.deleted_at,
                     'vault', json_object('meta_enc', n.meta_enc, 'wrapped_dek', n.wrapped_dek),
                     'content', json_object('doc', c.doc, 'markdown', c.markdown, 'content_enc', c.content_enc)) AS line
                 FROM notes n LEFT JOIN note_contents c ON c.note_id = n.id
                 WHERE n.id > ?1 AND n.id <= ?2 ORDER BY n.id`,
                after ?? '',
                upTo,
            )
            .then(toLines);
    }

    /** 上传完成的附件的元数据。文件本身不进备份，它们已经在同一个存储桶里。 */
    attachmentsAfter(after: string | null, limit: number): Promise<BackupLines> {
        return this.db
            .all<LineRow>(
                `SELECT id AS k, json_object(
                     'type', 'attachment', 'id', id, 'scope', scope, 'kind', kind, 'size', size,
                     'has_thumb', thumb_r2_key IS NOT NULL, 'thumb_size', thumb_size, 'name', name, 'mime', mime,
                     'width', width, 'height', height, 'duration_ms', duration_ms, 'sha256', sha256,
                     'created_at', created_at,
                     'vault', json_object('meta_enc', meta_enc, 'wrapped_dek', wrapped_dek, 'nonce_prefix', nonce_prefix)
                 ) AS line
                 FROM attachments WHERE id > ?1 AND +status = 'committed' ORDER BY id LIMIT ?2`,
                after ?? '',
                limit,
            )
            .then(toLines);
    }

    /** 笔记与附件的引用关系。主键是两列，位置写成「笔记 id|附件 id」。 */
    referencesAfter(after: string | null, limit: number): Promise<BackupLines> {
        const [noteId = '', attachmentId = ''] = (after ?? '|').split('|');
        return this.db
            .all<LineRow>(
                `SELECT note_id || '|' || attachment_id AS k,
                        json_object('type', 'reference', 'note_id', note_id, 'attachment_id', attachment_id) AS line
                 FROM note_attachments
                 WHERE (note_id, attachment_id) > (?1, ?2) ORDER BY note_id, attachment_id LIMIT ?3`,
                noteId,
                attachmentId,
                limit,
            )
            .then(toLines);
    }

    /**
     * 验证码器的条目（M13）：原样的信封和版本号，按 id 翻页。服务端解不开，恢复时原样写回。
     * 一条最大约 5.5 KB 的文本，按条数读会让一段超出预算，所以在 SQL 里按累计的字节数截断：
     * 最多看 limit 条，取到累计超过 budget 字节为止（至少一条）。
     */
    otpItemsAfter(after: string | null, limit: number, budget: number): Promise<BackupLines> {
        return this.db
            .all<LineRow>(
                `SELECT id AS k, json_object('type', 'otp_item', 'id', id, 'version', version, 'data', data) AS line
                 FROM (SELECT id, version, data, size,
                              SUM(size) OVER (ORDER BY id ROWS UNBOUNDED PRECEDING) AS running
                       FROM otp_items WHERE id > ?1 ORDER BY id LIMIT ?2)
                 WHERE running <= ?3 OR running = size ORDER BY id`,
                after ?? '',
                limit,
                // size 是信封的字节数，写成 Base64URL 再加上 JSON 的外壳约多三分之一
                Math.floor((budget * 3) / 4),
            )
            .then(toLines);
    }
}

/** 备份在存储桶里的位置（docs/08-data-model.md 第 11 节）。 */
export const backupPrefix = (id: string): string => `b/${id}/`;
export const MANIFEST_NAME = 'manifest.json';
export const chunkName = (index: number): string => `${String(index).padStart(5, '0')}.ndjson`;

/** 分段文件名的样子（chunkName 的结果） */
export const CHUNK_FILE = /^\d{5}\.ndjson$/;
