// 定时清理：回收站到期、墓碑回收、处理过的变更、过期会话（docs/08-data-model.md 第 9、10 节）。
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { APPLIED_MUTATION_RETENTION_MS, TOMBSTONE_RETENTION_MS } from '../src/config';
import type { Env } from '../src/env';
import { runScheduled } from '../src/scheduled';
import { createClaimedApp, createTestApp, INSTANCE_SECRET, resetDatabase, SETUP_TOKEN } from './helpers';
import {
    apply,
    changes,
    type Claimed,
    contentPut,
    count,
    db,
    folderPut,
    get,
    id,
    mid,
    noteCreate,
    push,
    relogin,
    row,
    seqOf,
} from './notes-helpers';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const bindings = { ...(env as unknown as Env), INSTANCE_SECRET, SETUP_TOKEN };

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    t = await createClaimedApp();
});

/** 跑一遍定时任务。force 为真时不看时刻，全部都做。 */
const run = (force = true) => runScheduled(bindings, t.runtime, t.clock, force);

describe('回收站到期', () => {
    it('超过保留期（默认 30 天）的笔记被物理删除，留下墓碑', async () => {
        await push(t, noteCreate(1), noteCreate(2), noteCreate(3));
        await apply(t, { type: 'note.delete', id: id(1) });
        t.clock.advance(2 * DAY);
        await apply(t, { type: 'note.delete', id: id(2) });

        // 第一篇删了 30 天零一小时，第二篇 28 天
        t.clock.advance(28 * DAY + HOUR);
        const before = await seqOf();
        const report = await run();
        expect(report).toMatchObject({ skipped: null, purgedNotes: 1, purgedFolders: 0 });

        const left = await db.prepare(`SELECT id FROM notes ORDER BY id`).all<{ id: string }>();
        expect(left.results.map((n) => n.id)).toEqual([id(2), id(3)]);
        expect(await count('note_contents')).toBe(2);
        // 别的设备通过同步得知。时钟拨过了一个月，原来的会话早已过期
        await relogin(t);
        expect((await changes(t, before)).deleted).toEqual([{ type: 'note', id: id(1) }]);
    });

    it('没到期的不动；没进回收站的永远不动', async () => {
        await push(t, noteCreate(1), noteCreate(2));
        await apply(t, { type: 'note.delete', id: id(1) });
        t.clock.advance(29 * DAY);
        expect(await run()).toMatchObject({ purgedNotes: 0 });
        t.clock.advance(365 * DAY);
        await run();
        expect((await db.prepare(`SELECT id FROM notes`).all<{ id: string }>()).results.map((n) => n.id)).toEqual([
            id(2),
        ]);
    });

    it('保留期按主人的设置', async () => {
        await t.send(
            'PATCH',
            '/api/v1/instance/settings',
            { limits: { trash_retention_days: 7 } },
            { cookie: t.cookie },
        );
        await apply(t, noteCreate(1));
        await apply(t, { type: 'note.delete', id: id(1) });
        t.clock.advance(6 * DAY);
        expect(await run()).toMatchObject({ purgedNotes: 0 });
        t.clock.advance(DAY + HOUR);
        expect(await run()).toMatchObject({ purgedNotes: 1 });
    });

    it('到期的文件夹连同里面的内容一起删除', async () => {
        await push(
            t,
            folderPut(1),
            folderPut(2, { parent_id: id(1) }),
            noteCreate(10, { folder_id: id(2) }),
            noteCreate(11),
        );
        await apply(t, { type: 'folder.delete', id: id(1) });
        t.clock.advance(31 * DAY);
        const report = await run();
        expect(report).toMatchObject({ purgedFolders: 1 });
        expect(await count('folders')).toBe(0);
        expect((await db.prepare(`SELECT id FROM notes`).all<{ id: string }>()).results.map((n) => n.id)).toEqual([
            id(11),
        ]);
        expect(await count('tombstones')).toBe(3);
    });

    it('一次清不完的留到下一次', async () => {
        // 1,100 篇到期的笔记：一次运行最多清 10 批，每批 100 篇
        await db
            .prepare(
                `INSERT INTO notes (id, scope, title, excerpt, format, pinned, schema_version, content_version,
                                    content_size, created_at, updated_at, deleted_at, change_seq)
                 WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1100)
                 SELECT printf('00000000-0000-7000-9000-%012x', i), 'normal', 't', '', 'markdown', 0, 0, 1, 0, 0, 0, 1, 0 FROM n`,
            )
            .run();
        expect(await run()).toMatchObject({ purgedNotes: 1000 });
        expect(await count('notes')).toBe(100);
        expect(await run()).toMatchObject({ purgedNotes: 100 });
        expect(await count('notes')).toBe(0);
    });
});

describe('墓碑回收', () => {
    it('满 90 天的墓碑被回收，之前的游标必须全量重同步', async () => {
        await push(t, noteCreate(1), noteCreate(2), noteCreate(3));
        await apply(t, { type: 'note.purge', id: id(1) });
        const purgedAt = await seqOf();
        t.clock.advance(10 * DAY);
        await relogin(t);
        await apply(t, { type: 'note.purge', id: id(2) });

        // 第一个墓碑满 90 天，第二个才 80 天
        t.clock.advance(TOMBSTONE_RETENTION_MS - 10 * DAY + HOUR);
        const report = await run();
        expect(report.tombstonesRemoved).toBe(1);
        expect(await count('tombstones')).toBe(1);
        expect(await row(`SELECT min_valid_seq FROM sync_meta WHERE scope = 'normal'`)).toEqual({
            min_valid_seq: purgedAt,
        });

        // 游标早于水位的设备错过了那次删除，而墓碑已经没了
        await relogin(t);
        expect((await get(t, `/api/v1/sync/changes?scope=normal&cursor=${purgedAt - 1}`)).status).toBe(410);
        // 正好在水位上的游标不需要那个墓碑
        const page = await changes(t, purgedAt);
        expect(page.deleted).toEqual([{ type: 'note', id: id(2) }]);
        // 新设备从 0 开始，不受影响
        expect((await changes(t, 0)).notes.map((n) => n.id)).toEqual([id(3)]);
    });

    it('没满 90 天的墓碑保留，水位不动', async () => {
        await apply(t, noteCreate(1));
        await apply(t, { type: 'note.purge', id: id(1) });
        t.clock.advance(89 * DAY);
        expect((await run()).tombstonesRemoved).toBe(0);
        expect(await row(`SELECT min_valid_seq FROM sync_meta WHERE scope = 'normal'`)).toEqual({ min_valid_seq: 0 });
    });

    it('水位只进不退', async () => {
        await db.prepare(`UPDATE sync_meta SET min_valid_seq = 50 WHERE scope = 'normal'`).run();
        await apply(t, noteCreate(1));
        await apply(t, { type: 'note.purge', id: id(1) });
        t.clock.advance(TOMBSTONE_RETENTION_MS + HOUR);
        await run();
        expect(await row(`SELECT min_valid_seq FROM sync_meta WHERE scope = 'normal'`)).toEqual({ min_valid_seq: 50 });
    });
});

describe('处理过的变更', () => {
    it('满 30 天的回收，没满的留着；回收之后重发退回到原来的做法', async () => {
        await push(t, noteCreate(1));
        const old = { type: 'note.put_meta', id: id(1), title: '一个月前改的', mutation_id: mid() };
        await apply(t, old);
        t.clock.advance(10 * DAY);
        await relogin(t);
        await apply(t, { ...contentPut(1, 1, '十天后改的'), mutation_id: mid() });
        expect(await count('applied_mutations')).toBe(2);

        t.clock.advance(APPLIED_MUTATION_RETENTION_MS - 10 * DAY + HOUR);
        await relogin(t);
        expect((await run()).appliedMutationsRemoved).toBe(1);
        expect(await row(`SELECT entity_type, content_version FROM applied_mutations`)).toEqual({
            entity_type: 'note',
            content_version: 2,
        });
        // 回收之后，重发的改标题认不出来：照原来的做法再写一次
        await apply(t, { type: 'note.put_meta', id: id(1), title: '别处后改的' });
        await apply(t, old);
        expect((await row<{ title: string }>(`SELECT title FROM notes WHERE id = ?1`, id(1)))?.title).toBe(
            '一个月前改的',
        );
    });

    it('和墓碑一样每天 UTC 3 点清一次', async () => {
        await push(t, noteCreate(1));
        await apply(t, { type: 'note.put_meta', id: id(1), title: '改过' });
        t.clock.advance(APPLIED_MUTATION_RETENTION_MS + HOUR);
        await relogin(t);
        // 走到下一个 UTC 2 点整：这一次会做清理，但不是每天的那几项
        t.clock.advance((2 * HOUR - (t.clock.now() % DAY) + DAY) % DAY || DAY);
        expect(await run(false)).toMatchObject({ skipped: null, appliedMutationsRemoved: 0 });
        t.clock.advance(HOUR);
        expect((await run(false)).appliedMutationsRemoved).toBe(1);
    });
});

describe('过期的会话', () => {
    it('过期的会话被清掉，没过期的保留', async () => {
        // 再登录一个 App 会话，它的闲置期限比 Web 长得多
        await t.post('/api/v1/auth/login', {
            login_auth: 'AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE',
            device_name: 'App',
            client: 'app',
        });
        expect(await count('sessions')).toBe(2);
        // 8 天之后 Web 会话（闲置 7 天）已经过期
        t.clock.advance(8 * DAY);
        const report = await run();
        expect(report.sessionsRemoved).toBe(1);
        expect(await row(`SELECT kind FROM sessions`)).toEqual({ kind: 'app' });
    });
});

describe('什么时候做什么', () => {
    // 测试里的时钟从 UTC 12:00 开始
    const expire = async () => {
        await push(t, noteCreate(1), noteCreate(2));
        await apply(t, { type: 'note.delete', id: id(1) });
        await apply(t, { type: 'note.purge', id: id(2) });
    };

    it('回收站每 6 个小时清一次', async () => {
        await expire();
        t.clock.advance(31 * DAY + HOUR);
        // 13 点：不清
        expect(await run(false)).toMatchObject({ purgedNotes: 0 });
        t.clock.advance(5 * HOUR);
        // 18 点：清
        expect(await run(false)).toMatchObject({ purgedNotes: 1 });
    });

    it('墓碑和过期会话每天 UTC 3 点清一次', async () => {
        await expire();
        t.clock.advance(TOMBSTONE_RETENTION_MS);
        // 12 点：不清
        expect((await run(false)).tombstonesRemoved).toBe(0);
        t.clock.advance(15 * HOUR);
        // 次日 3 点：清
        expect((await run(false)).tombstonesRemoved).toBeGreaterThan(0);
    });

    it('写保护期间什么都不做，留到额度恢复之后', async () => {
        await expire();
        t.clock.advance(31 * DAY);
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await db.prepare(`INSERT INTO usage_daily (day, rows_written) VALUES (?1, 80000)`).bind(day).run();
        expect(await run()).toMatchObject({ skipped: 'write_protected', purgedNotes: 0 });
        expect(await count('notes')).toBe(1);
        // 第二天额度恢复
        t.clock.advance(DAY);
        expect(await run()).toMatchObject({ skipped: null, purgedNotes: 1 });
    });

    it('实例还没认领时什么都不做', async () => {
        await resetDatabase();
        const fresh = createTestApp();
        expect(await runScheduled(bindings, fresh.runtime, fresh.clock, true)).toMatchObject({ skipped: 'unclaimed' });
    });

    it('定时任务消耗的读写行数计入当日用量', async () => {
        await expire();
        t.clock.advance(31 * DAY);
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        expect(await row(`SELECT rows_written FROM usage_daily WHERE day = ?1`, day)).toBeNull();
        await run();
        const usage = await row<{ rows_written: number; rows_read: number; requests: number }>(
            `SELECT rows_written, rows_read, requests FROM usage_daily WHERE day = ?1`,
            day,
        );
        expect(usage!.rows_written).toBeGreaterThan(0);
        expect(usage!.rows_read).toBeGreaterThan(0);
        // 它不是一次接口请求
        expect(usage!.requests).toBe(0);
    });
});

describe('触发的节奏', () => {
    it('每 10 分钟触发一次，清理只在每小时的第一次做', async () => {
        await push(t, noteCreate(1));
        await apply(t, { type: 'note.delete', id: id(1) });
        // 拨到 31 天后某个小时的 06:10：过了保留期，但这一次触发不是整点
        t.clock.advance(31 * DAY + 18 * HOUR + 10 * 60 * 1000);
        expect(await runScheduled(bindings, t.runtime, t.clock)).toMatchObject({ skipped: 'not_due', purgedNotes: 0 });
        expect(await count('notes')).toBe(1);
        // 下一个整点（07:00 不做回收站清理，12:00 做）
        t.clock.advance(50 * 60 * 1000 + 5 * HOUR);
        expect(await runScheduled(bindings, t.runtime, t.clock)).toMatchObject({ skipped: null, purgedNotes: 1 });
    });
});
