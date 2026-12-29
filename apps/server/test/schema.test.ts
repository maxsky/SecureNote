import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

const db = env.DB;

async function failure(run: () => Promise<unknown>): Promise<string> {
    try {
        await run();
        return '';
    } catch (e) {
        return e instanceof Error ? e.message : String(e);
    }
}

describe('表结构的约束', () => {
    it('迁移之后，预期的表都存在', async () => {
        const { results } = await db
            .prepare(
                `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'd1_%' AND name NOT LIKE '_cf_%'`,
            )
            .all<{ name: string }>();
        expect(results.map((r) => r.name).sort()).toEqual(
            [
                '_cas_guard',
                'applied_mutations',
                'attachments',
                'auth_throttle',
                'backups',
                'folders',
                'instance',
                'known_devices',
                'note_attachments',
                'note_contents',
                'notes',
                'notify_marks',
                'otp',
                'otp_items',
                'otp_rekey_items',
                'otp_rekeys',
                'otp_transfers',
                'passkeys',
                'r2_garbage',
                'sessions',
                'shares',
                'sync_meta',
                'tombstones',
                'uploads',
                'usage_daily',
                'vault',
                'vault_keyslots',
            ].sort(),
        );
    });

    it('同步和列表用到的索引都存在', async () => {
        const { results } = await db
            .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'`)
            .all<{ name: string }>();
        const names = results.map((r) => r.name);
        for (const index of [
            'folders_sync',
            'folders_parent',
            'notes_sync',
            'notes_list',
            'tombstones_sync',
            'attachments_sync',
            'attachments_sweep',
            'note_attachments_rev',
            'r2_garbage_due',
        ]) {
            expect(names, index).toContain(index);
        }
    });

    it('处理过的变更是 WITHOUT ROWID 的表：插入、删除各算 1 行写入，没有另外的索引（D44 的额度估算靠这一点）', async () => {
        const table = await db
            .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'applied_mutations'`)
            .first<{ sql: string }>();
        expect(table?.sql).toMatch(/WITHOUT ROWID$/);
        const inserted = await db
            .prepare(
                `INSERT INTO applied_mutations (mutation_id, scope, entity_type, entity_id, status, change_seq, created_at)
                 VALUES ('m-1', 'normal', 'note', 'n-1', 'ok', 1, 0)`,
            )
            .run();
        expect(inserted.meta.rows_written).toBe(1);
        const removed = await db.prepare(`DELETE FROM applied_mutations WHERE mutation_id = 'm-1'`).run();
        expect(removed.meta.rows_written).toBe(1);
    });

    it('文件夹、笔记、正文的主键不接受 NULL', async () => {
        expect(
            await failure(() =>
                db
                    .prepare(
                        `INSERT INTO folders (id, scope, sort_key, created_at, updated_at, change_seq) VALUES (NULL, 'normal', 'a', 0, 0, 0)`,
                    )
                    .run(),
            ),
        ).toContain('CHECK constraint failed');
        expect(
            await failure(() =>
                db
                    .prepare(
                        `INSERT INTO notes (id, scope, format, schema_version, content_version, content_size, created_at, updated_at, change_seq)
                         VALUES (NULL, 'normal', 'markdown', 0, 1, 0, 0, 0, 0)`,
                    )
                    .run(),
            ),
        ).toContain('CHECK constraint failed');
        expect(await failure(() => db.prepare(`INSERT INTO note_contents (note_id) VALUES (NULL)`).run())).toContain(
            'constraint failed',
        );
    });

    it('没有任何外键：父子关系由代码在同一批语句里维护（docs/08-data-model.md 第 1 节）', async () => {
        const { results } = await db
            .prepare(
                `SELECT m.name AS tbl, f."table" AS parent FROM sqlite_master m, pragma_foreign_key_list(m.name) f
                 WHERE m.type = 'table'`,
            )
            .all<{ tbl: string; parent: string }>();
        expect(results).toEqual([]);
    });

    it('同一个条目只有一个墓碑', async () => {
        const insert = () =>
            db
                .prepare(
                    `INSERT INTO tombstones (scope, entity_type, id, change_seq) VALUES ('normal', 'note', 'x', 1)`,
                )
                .run();
        await insert();
        expect(await failure(insert)).toContain('UNIQUE constraint failed');
        await db.prepare(`DELETE FROM tombstones`).run();
    });

    it('文本主键不接受 NULL', async () => {
        // SQLite 的非整数主键默认允许 NULL，这里确认额外加的约束生效了
        expect(await failure(() => db.prepare(`INSERT INTO sync_meta (scope, seq) VALUES (NULL, 0)`).run())).toContain(
            'CHECK constraint failed',
        );
        expect(
            await failure(() =>
                db
                    .prepare(
                        `INSERT INTO sessions (id, token_hash, kind, device_name, created_at, last_seen_at, expires_at) VALUES (NULL, 'h', 'web', 'd', 1, 1, 2)`,
                    )
                    .run(),
            ),
        ).toContain('CHECK constraint failed');
        expect(await failure(() => db.prepare(`INSERT INTO usage_daily (day) VALUES (NULL)`).run())).toContain(
            'CHECK constraint failed',
        );
        expect(
            await failure(() =>
                db.prepare(`INSERT INTO auth_throttle (bucket, fail_count, updated_at) VALUES (NULL, 1, 1)`).run(),
            ),
        ).toContain('CHECK constraint failed');
    });

    it('同步流只能是 normal 或 vault', async () => {
        expect(
            await failure(() => db.prepare(`INSERT INTO sync_meta (scope, seq) VALUES ('other', 0)`).run()),
        ).toContain('CHECK constraint failed');
    });

    it('instance 表只能有 id 为 1 的那一行', async () => {
        const insert = (id: number) =>
            db
                .prepare(
                    `INSERT INTO instance (id, instance_id, canonical_origin, claimed_at, login_salt, login_kdf, login_verifier, login_changed_at, r2_quota_bytes)
           VALUES (?1, 'i', 'https://example.com', 1, 's', '{}', 'v', 1, 0)`,
                )
                .bind(id)
                .run();
        expect(await failure(() => insert(2))).toContain('CHECK constraint failed');
    });

    it('断言表：插入 1 以外的值会失败，且表始终为空', async () => {
        const message = await failure(() => db.prepare(`INSERT INTO _cas_guard (ok) VALUES (0)`).run());
        // 约束有名字，代码靠这个名字识别「并发断言失败」
        expect(message).toContain('cas_guard');
        const row = await db.prepare(`SELECT COUNT(*) AS n FROM _cas_guard`).first<{ n: number }>();
        expect(row?.n).toBe(0);
    });

    it('断言不成立时，同一批次里的其它写入全部回滚', async () => {
        await db.prepare(`INSERT OR REPLACE INTO sync_meta (scope, seq) VALUES ('normal', 7)`).run();
        const message = await failure(() =>
            db.batch([
                db.prepare(`UPDATE sync_meta SET seq = seq + 1 WHERE scope = 'normal'`),
                // 断言：不存在 seq 为 999 的行，所以试图插入 0
                db.prepare(
                    `INSERT INTO _cas_guard (ok) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM sync_meta WHERE seq = 999)`,
                ),
            ]),
        );
        expect(message).toContain('cas_guard');
        const row = await db.prepare(`SELECT seq FROM sync_meta WHERE scope = 'normal'`).first<{ seq: number }>();
        expect(row?.seq).toBe(7);
    });
});
