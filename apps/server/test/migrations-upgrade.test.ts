// 升级：在有数据的旧库上执行之后的迁移，数据完好，现在的代码能读能写（docs/17-testing.md 第 2 节）。
//
// 每个历史边界（每个迁移之后都可能有实例停在那里）都试一遍：在另一个空库 UPGRADE_DB 上应用到这个边界为止的迁移，
// 把 env.DB 上用现在的接口造好的数据按那时的表和列抄过去，再应用剩下的迁移，核对：
// - 抄过去的每一行、每一列原样还在；
// - 后来加的列取的是它的默认值；
// - 最后的表结构和全新安装的一样；
// - 现在的接口读出来和 env.DB 上一样，还能登录、写入、创建私密笔记本。
// 第一个迁移是 1.1.0 的完整表结构（baseline），之后没有新的迁移时没有边界要试；它自己在已有这些表的库上执行也要试。
// 数据是现在的代码造的（只取那时有的列），所以这里测的是迁移本身。旧版本的代码真实写出来的数据由 yarn e2e:upgrade 覆盖。
import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { runScheduled } from '../src/scheduled';
import {
    createClaimedApp,
    createTestApp,
    deployBindings,
    ORIGIN,
    orphanRows,
    PASSWORD,
    resetBucket,
    resetDatabase,
    sessionCookie,
    withFiles,
} from './helpers';
import { apply, type Claimed, contentPut, get, id, noteCreate, push, richCreate, relogin } from './notes-helpers';
import { appSession, enable, pushOtp, put as otpPut } from './otp-helpers';
import { createVault, status } from './vault-helpers';

const db = (env as unknown as Env).DB;
const upgradeDb = env.UPGRADE_DB;
const MIGRATIONS = env.TEST_MIGRATIONS;
const TICK = 10 * 60 * 1000;

type Row = Record<string, unknown>;

/** 一个库里的表（不含 SQLite、D1 自己的） */
async function tablesOf(database: D1Database): Promise<string[]> {
    const { results } = await database
        .prepare(
            `SELECT name FROM sqlite_master WHERE type = 'table'
             AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name`,
        )
        .all<{ name: string }>();
    return results.map((row) => row.name);
}

interface Column {
    name: string;
    dflt_value: string | null;
}

async function columnsOf(database: D1Database, table: string): Promise<Column[]> {
    const { results } = await database
        .prepare(`SELECT name, dflt_value FROM pragma_table_info(?1)`)
        .bind(table)
        .all<Column>();
    return results;
}

/** 表里的全部行，只取这些列，排好序（按整行的 JSON），方便比较 */
async function rowsOf(database: D1Database, table: string, columns: string[]): Promise<Row[]> {
    const list = columns.map((name) => `"${name}"`).join(', ');
    const { results } = await database.prepare(`SELECT ${list} FROM "${table}"`).all<Row>();
    return results.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

/** 删掉 UPGRADE_DB 里的全部表 */
async function emptyUpgradeDb(): Promise<void> {
    const { results } = await upgradeDb
        .prepare(
            `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'`,
        )
        .all<{ name: string }>();
    for (const { name } of results) await upgradeDb.prepare(`DROP TABLE "${name}"`).run();
}

/** 迁移之后列的默认值（PRAGMA 给出的是 SQL 字面量） */
function defaultOf(literal: string | null): unknown {
    if (literal === null || literal.toUpperCase() === 'NULL') return null;
    if (/^-?\d+(\.\d+)?$/.test(literal)) return Number(literal);
    return literal.replace(/^'(.*)'$/s, '$1').replaceAll("''", "'");
}

/** 要用现在的接口比较的读取 */
async function reads(t: Claimed, noteIds: string[], attachmentIds: string[]): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    const paths = [
        '/api/v1/folders',
        '/api/v1/notes?limit=200',
        '/api/v1/trash',
        '/api/v1/shares',
        '/api/v1/attachments?limit=50',
        '/api/v1/sync/changes?scope=normal&cursor=0',
        '/api/v1/backups',
        '/api/v1/preferences',
        '/api/v1/instance/settings',
        '/api/v1/sessions',
        ...noteIds.map((noteId) => `/api/v1/notes/${noteId}`),
    ];
    for (const path of paths) {
        const res = await get(t, path);
        out[path] = { status: res.status, body: await res.json() };
    }
    for (const attachmentId of attachmentIds) {
        const res = await get(t, `/api/v1/files/${attachmentId}`);
        out[`file ${attachmentId}`] = {
            status: res.status,
            bytes: [...new Uint8Array(await res.arrayBuffer())].join(','),
        };
    }
    return out;
}

/** 上传一个附件并完成 */
async function upload(t: Claimed, n: number, kind: 'image' | 'file', size = 1000): Promise<void> {
    const data = new Uint8Array(size).map((_, i) => (i * 7 + n) % 251);
    const name = kind === 'image' ? `图 ${n}.png` : `文件 ${n}.pdf`;
    const mime = kind === 'image' ? 'image/png' : 'application/pdf';
    const init = await t.post('/api/v1/attachments', { id: id(n), kind, size, name, mime }, { cookie: t.cookie });
    expect(init.status).toBe(200);
    const put = await t.request(`/api/v1/attachments/${id(n)}/body`, {
        method: 'PUT',
        headers: {
            cookie: t.cookie,
            origin: ORIGIN,
            'content-type': 'application/octet-stream',
            'content-length': String(size),
        },
        body: data,
    });
    expect(put.status).toBe(204);
    expect((await t.post(`/api/v1/attachments/${id(n)}/complete`, {}, { cookie: t.cookie })).status).toBe(200);
}

let t: Claimed;
/** env.DB 上用现在的接口读出来的结果，升级后的库要和它一样 */
let expected: Record<string, unknown>;
const NOTE_IDS = [10, 11, 12].map(id);
const ATTACHMENT_IDS = [50, 51].map(id);

beforeAll(async () => {
    await resetDatabase();
    await resetBucket();
    t = await createClaimedApp(withFiles());
    // 文件夹：两层，另有一个进了回收站
    await push(t, { type: 'folder.put', id: id(1), name: '工作', sort_key: 'a1' });
    await push(t, { type: 'folder.put', id: id(2), name: '项目', sort_key: 'a2', parent_id: id(1) });
    await push(t, { type: 'folder.put', id: id(3), name: '旧的', sort_key: 'a3' });
    await apply(t, { type: 'folder.delete', id: id(3) });
    // 附件：一张图片被笔记引用，一个文件没被引用
    await upload(t, 50, 'image');
    await upload(t, 51, 'file', 3000);
    // 笔记：富文本（带图片、在文件夹里）、置顶的 Markdown、改过一次正文的、在回收站里的、彻底删掉的（留下墓碑）
    await apply(t, richCreate(10, { folder_id: id(1), attachment_ids: [id(50)] }));
    await apply(t, noteCreate(11, { folder_id: id(2), pinned: true, markdown: '# 公式\n\n$E = mc^2$\n' }));
    await apply(t, noteCreate(12));
    await apply(t, contentPut(12, 1, '改过一次的正文'));
    await apply(t, noteCreate(13));
    await apply(t, { type: 'note.delete', id: id(13) });
    await apply(t, noteCreate(14));
    await apply(t, { type: 'note.delete', id: id(14) });
    await apply(t, { type: 'note.purge', id: id(14) });
    // 分享：一个带访问密码，一个不带
    expect(
        (
            await t.post(
                `/api/v1/notes/${id(10)}/shares`,
                { expires_in_hours: 24, password: '分享密码' },
                { cookie: t.cookie },
            )
        ).status,
    ).toBe(200);
    expect(
        (await t.post(`/api/v1/notes/${id(11)}/shares`, { expires_in_hours: 168 }, { cookie: t.cookie })).status,
    ).toBe(200);
    // 验证码器：启用、两条条目。
    // 时钟先走一秒：会话列表按登录时间排，同一时刻登录的两个会话先后不定
    t.clock.advance(1000);
    const phone = await appSession(t, '手机');
    await enable(t, phone);
    await pushOtp(t, phone, otpPut(1, 0), otpPut(2, 0));
    // 偏好
    expect(
        (await t.send('PATCH', '/api/v1/preferences', { external_media_normal: 'never' }, { cookie: t.cookie })).status,
    ).toBe(200);
    // 一份手动备份，定时任务把它做完
    expect((await t.post('/api/v1/backups', {}, { cookie: t.cookie })).status).toBe(200);
    for (let n = 0; n < 100; n++) {
        t.clock.advance(TICK);
        await runScheduled(deployBindings(), t.runtime, t.clock);
        const row = await db
            .prepare(`SELECT COUNT(*) AS n FROM backups WHERE status = 'running'`)
            .first<{ n: number }>();
        if (row?.n === 0) break;
    }
    // 第二个会话
    const first = t.cookie;
    await relogin(t);
    t.cookie = first;

    expected = await reads(t, NOTE_IDS, ATTACHMENT_IDS);
});

describe('在有数据的旧库上执行之后的迁移', () => {
    it('准备的数据覆盖了每张有数据的表', async () => {
        const empty: string[] = [];
        for (const table of await tablesOf(db)) {
            const row = await db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).first<{ n: number }>();
            if (row?.n === 0) empty.push(table);
        }
        // 这些表在这份数据里本来就是空的：没有进行中的上传、私密笔记本、Passkey、发信失败、限流的记录、
        // 换密钥的暂存、换手机的中转……
        expect(empty.sort()).toEqual(
            [
                '_cas_guard',
                'auth_throttle',
                'notify_marks',
                'otp_rekey_items',
                'otp_rekeys',
                'otp_transfers',
                'passkeys',
                'r2_garbage',
                'uploads',
                'vault',
                'vault_keyslots',
            ].sort(),
        );
    });

    it('1.1.0 的库（表都在，没有 baseline 的记录）执行 baseline：数据和结构都不变', async () => {
        await emptyUpgradeDb();
        await applyD1Migrations(upgradeDb, MIGRATIONS.slice(0, 1));
        await upgradeDb.prepare(`INSERT INTO sync_meta (scope, seq) VALUES ('normal', 7)`).run();
        const state = async () => ({
            schema: (await upgradeDb.prepare(`SELECT type, name, sql FROM sqlite_master ORDER BY type, name`).all())
                .results,
            rows: await rowsOf(upgradeDb, 'sync_meta', ['scope', 'seq', 'min_valid_seq']),
        });
        const before = await state();
        await upgradeDb
            .prepare(`UPDATE d1_migrations SET name = '20261216124143_otp_slot_signature/migration.sql'`)
            .run();
        await applyD1Migrations(upgradeDb, MIGRATIONS.slice(0, 1));
        expect(await state()).toEqual(before);
    });

    it('表是更早的结构时，baseline 报错，不会当成升级好了', async () => {
        await emptyUpgradeDb();
        await applyD1Migrations(upgradeDb, MIGRATIONS.slice(0, 1));
        await upgradeDb.prepare(`ALTER TABLE otp DROP COLUMN recovery_slot_signature`).run();
        await upgradeDb.prepare(`DELETE FROM d1_migrations`).run();
        await expect(applyD1Migrations(upgradeDb, MIGRATIONS.slice(0, 1))).rejects.toThrow(/recovery_slot_signature/);
    });

    for (let applied = 1; applied < MIGRATIONS.length; applied++) {
        const boundary = MIGRATIONS[applied - 1]!.name.split('/')[0]!;
        it(`停在 ${boundary} 的库：数据原样还在，新列是默认值`, async () => {
            await emptyUpgradeDb();
            await applyD1Migrations(upgradeDb, MIGRATIONS.slice(0, applied));

            // 按那时的表和列把数据抄过去
            const columnsByTable: Record<string, string[]> = {};
            const inserts: D1PreparedStatement[] = [];
            for (const table of await tablesOf(upgradeDb)) {
                const columns = (await columnsOf(upgradeDb, table)).map((column) => column.name);
                columnsByTable[table] = columns;
                const list = columns.map((name) => `"${name}"`).join(', ');
                const marks = columns.map((_, i) => `?${i + 1}`).join(', ');
                for (const row of await rowsOf(db, table, columns)) {
                    inserts.push(
                        upgradeDb
                            .prepare(`INSERT INTO "${table}" (${list}) VALUES (${marks})`)
                            .bind(...columns.map((name) => row[name])),
                    );
                }
            }
            await upgradeDb.batch(inserts);
            const old: Record<string, { columns: string[]; rows: Row[] }> = {};
            for (const [table, columns] of Object.entries(columnsByTable)) {
                old[table] = { columns, rows: await rowsOf(upgradeDb, table, columns) };
            }

            await applyD1Migrations(upgradeDb, MIGRATIONS);

            for (const [table, before] of Object.entries(old)) {
                expect(await rowsOf(upgradeDb, table, before.columns), table).toEqual(before.rows);
                for (const column of await columnsOf(upgradeDb, table)) {
                    if (before.columns.includes(column.name)) continue;
                    const values = (await rowsOf(upgradeDb, table, [column.name])).map((row) => row[column.name]);
                    expect(new Set(values), `${table}.${column.name}`).toEqual(
                        new Set(values.length > 0 ? [defaultOf(column.dflt_value)] : []),
                    );
                }
            }
            const schema = async (database: D1Database) =>
                (
                    await database
                        .prepare(
                            `SELECT type, name, sql FROM sqlite_master
                             WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY type, name`,
                        )
                        .all()
                ).results;
            expect(await schema(upgradeDb)).toEqual(await schema(db));
            expect(await orphanRows(upgradeDb)).toEqual([]);

            // 现在的代码读写升级后的库
            const u: Claimed = {
                ...createTestApp({ DB: upgradeDb, ...withFiles() }),
                cookie: t.cookie,
                device: t.device,
            };
            u.clock.advance(t.clock.now() - u.clock.now());
            expect(await reads(u, NOTE_IDS, ATTACHMENT_IDS)).toEqual(expected);

            // 能登录（主密码的校验值还对）、写入、用升级后才有的功能
            const login = await u.post('/api/v1/auth/login', {
                login_auth: PASSWORD,
                device_name: '升级后',
                client: 'web',
            });
            expect(login.status).toBe(200);
            u.cookie = sessionCookie(login);
            expect((await apply(u, richCreate(20))).status).toBe('ok');
            await createVault(u);
            expect((await status(u)).exists).toBe(true);
            expect(await orphanRows(upgradeDb)).toEqual([]);
        });
    }
});
