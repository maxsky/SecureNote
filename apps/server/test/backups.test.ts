// 定期备份到 R2：开始、分段推进、清单、轮换、配额、读取与删除、附件随备份保留、从备份放回附件
//（docs/16-deployment.md 第 8.5 节）。
import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { BACKUP, SUBREQUESTS } from '../src/config';
import { createServices, loopbackOf } from '../src/container';
import type { Env } from '../src/env';
import { toBase64Url } from '../src/infra/crypto';
import { internalCallToken } from '../src/infra/secrets';
import { runScheduled } from '../src/scheduled';
import {
    createClaimedApp,
    deployBindings,
    fakeMailer,
    STORAGE_MODE,
    INSTANCE_SECRET,
    KDF,
    ORIGIN,
    PASSWORD,
    resetBucket,
    resetDatabase,
    SALT,
    withFiles,
} from './helpers';
import {
    apply,
    changes,
    type Claimed,
    contentPut,
    count,
    folderPut,
    get,
    id,
    noteCreate,
    push,
    relogin,
    row,
} from './notes-helpers';
import {
    appReauth,
    appSession,
    call,
    enable,
    itemData,
    itemId,
    type OtpChangesJson,
    otpChanges,
    pullAll,
    pushOtp,
    put,
    rekey,
    signSlot,
    unlock,
} from './otp-helpers';
import { createVault, PASSWORD_SLOT, RECOVERY_SLOT, vaultApply, vaultNoteCreate, VK_ID } from './vault-helpers';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const TICK = 10 * 60 * 1000;
const bucket = (env as unknown as Env).FILES!;
const db = (env as unknown as Env).DB;
const bindings = deployBindings();

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    await resetBucket();
    t = await createClaimedApp(withFiles());
});

interface BackupJson {
    id: string;
    status: string;
    triggered_by: string;
    bytes: number;
    note_count: number;
    chunk_count: number;
    error: string | null;
    completed_at: number | null;
}

interface ListJson {
    settings: { enabled: boolean; interval_days: number; keep: number; retain_attachments: boolean };
    backups: BackupJson[];
    total_bytes: number;
    next_backup_at: number | null;
}

/** 定时任务触发一次。时钟先往前拨 10 分钟，和真实的触发间隔一样。 */
async function tick() {
    t.clock.advance(TICK);
    return (await runScheduled(bindings, t.runtime, t.clock)).backup!;
}

/** 一直触发到没有备份在进行为止。返回触发了几次。 */
async function settle(limit = 200): Promise<number> {
    for (let n = 1; n <= limit; n++) {
        await tick();
        if ((await count(`backups WHERE status = 'running'`)) === 0) return n;
    }
    throw new Error('备份一直没有完成');
}

const reauth = () => t.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: t.cookie });

const list = async (): Promise<ListJson> => (await (await get(t, '/api/v1/backups')).json()) as ListJson;

const start = () => t.post('/api/v1/backups', {}, { cookie: t.cookie });

const patchSettings = async (body: unknown) => {
    await reauth();
    return t.send('PATCH', '/api/v1/instance/settings', body, { cookie: t.cookie });
};

const file = (backupId: string, name: string) => get(t, `/api/v1/backups/${backupId}/files/${name}`);

/** 读出一份备份的全部记录，按类型分组。 */
async function readBackup(backupId: string) {
    await reauth();
    const manifest = (await (await file(backupId, 'manifest.json')).json()) as {
        kind: string;
        format: number;
        chunks: string[];
        counts: Record<string, number>;
        instance_id: string;
        seq: Record<string, number>;
        vault: { params: Record<string, unknown>; keyslots: Record<string, unknown>[] } | null;
        otp: Record<string, unknown> | null;
        settings: { limits: Record<string, unknown>; backup: Record<string, unknown> };
    };
    const records: Record<string, Record<string, unknown>[]> = {};
    for (const name of manifest.chunks) {
        const text = await (await file(backupId, name)).text();
        for (const line of text.split('\n')) {
            if (line === '') continue;
            const record = JSON.parse(line) as { type: string };
            (records[record.type] ??= []).push(record);
        }
    }
    return { manifest, records };
}

const storageUsed = async (): Promise<number> =>
    (await row<{ used: number }>(`SELECT r2_bytes_used AS used FROM instance`))?.used ?? -1;

const objectKeys = async (prefix: string): Promise<string[]> =>
    (await bucket.list({ prefix })).objects.map((object) => object.key).sort();

/** 上传一个小附件并完成。 */
async function uploadAttachment(n: number, size = 1000): Promise<void> {
    const data = new Uint8Array(size).fill(n);
    await t.post(
        '/api/v1/attachments',
        { id: id(n), kind: 'image', size, name: `图 ${n}.png`, mime: 'image/png' },
        { cookie: t.cookie },
    );
    await t.request(`/api/v1/attachments/${id(n)}/body`, {
        method: 'PUT',
        headers: { cookie: t.cookie, origin: ORIGIN, 'content-length': String(size) },
        body: data,
    });
    const done = await t.post(`/api/v1/attachments/${id(n)}/complete`, {}, { cookie: t.cookie });
    expect(done.status).toBe(200);
}

describe('未启用 R2', () => {
    it('备份接口都返回 404 attachments_disabled，定时任务什么都不做', async () => {
        await resetDatabase();
        const plain = await createClaimedApp();
        const headers = { cookie: plain.cookie, origin: ORIGIN };
        await plain.post('/api/v1/auth/reauth', { login_auth: PASSWORD }, { cookie: plain.cookie });
        const responses = await Promise.all([
            plain.request('/api/v1/backups', { headers }),
            plain.post('/api/v1/backups', {}, { cookie: plain.cookie }),
            plain.request(`/api/v1/backups/${id(1)}/files/manifest.json`, { headers }),
            plain.request(`/api/v1/backups/${id(1)}`, { method: 'DELETE', headers }),
            plain.request('/api/v1/backups', { method: 'DELETE', headers }),
        ]);
        for (const res of responses) {
            expect(res.status).toBe(404);
            expect(((await res.json()) as { error: { code: string } }).error.code).toBe('attachments_disabled');
        }
        const report = await runScheduled({ ...bindings, FILES: undefined }, plain.runtime, plain.clock);
        expect(report.backup).toMatchObject({ skipped: 'disabled', started: false });
    });
});

describe('设置', () => {
    it('默认：开启，每 7 天一次，保留 3 份，附件随备份保留', async () => {
        const settings = (await (await get(t, '/api/v1/instance/settings')).json()) as {
            backup: ListJson['settings'];
            ranges: Record<string, { min: number; max: number }>;
        };
        expect(settings.backup).toEqual({ enabled: true, interval_days: 7, keep: 3, retain_attachments: true });
        expect(settings.ranges.backup_interval_days).toMatchObject({ min: 1, max: 90 });
        expect(settings.ranges.backup_keep).toMatchObject({ min: 1, max: 30 });
    });

    it('可以修改；超出范围的被拒绝', async () => {
        const ok = await patchSettings({ backup: { interval_days: 1, keep: 5, retain_attachments: false } });
        expect(ok.status).toBe(200);
        expect(((await ok.json()) as { backup: unknown }).backup).toEqual({
            enabled: true,
            interval_days: 1,
            keep: 5,
            retain_attachments: false,
        });
        const bad = await patchSettings({ backup: { interval_days: 0 } });
        expect(bad.status).toBe(400);
        expect((await patchSettings({ backup: { keep: 31 } })).status).toBe(400);
        // 限额和备份的设置互不覆盖
        await patchSettings({ limits: { trash_retention_days: 10 } });
        expect((await list()).settings.keep).toBe(5);
    });
});

describe('一份备份', () => {
    it('手动开始，定时任务推进到完成；清单和分段里是全部的数据', async () => {
        await push(
            t,
            folderPut(1),
            folderPut(2, { parent_id: id(1) }),
            noteCreate(10, { folder_id: id(1), title: '第一篇', markdown: '# 第一篇\n\n正文一' }),
            noteCreate(11, { title: '第二篇' }),
        );
        await apply(t, { type: 'note.delete', id: id(11) });
        await uploadAttachment(20);
        await apply(t, contentPut(10, 1, '带图\n\n![](sn-attachment:x)', { attachment_ids: [id(20)] }));

        const started = await start();
        expect(started.status).toBe(200);
        const backup = (await started.json()) as BackupJson;
        expect(backup).toMatchObject({ status: 'running', triggered_by: 'manual' });
        // 再点一次：还是同一份
        expect(((await (await start()).json()) as BackupJson).id).toBe(backup.id);

        await settle();
        const done = (await list()).backups[0]!;
        expect(done).toMatchObject({ id: backup.id, status: 'complete', note_count: 2, error: null });
        expect(done.completed_at).not.toBeNull();

        const { manifest, records } = await readBackup(backup.id);
        expect(manifest).toMatchObject({ kind: 'securenote-backup', format: BACKUP.format });
        expect(manifest.counts).toEqual({ folders: 2, notes: 2, attachments: 1, references: 1, otp_items: 0 });
        expect(manifest.chunks).toHaveLength(done.chunk_count);
        expect(manifest.settings.backup).toMatchObject({ keep: 3 });
        expect(manifest.seq.normal_end).toBeGreaterThanOrEqual(manifest.seq.normal_start!);

        expect(records.folder!.map((folder) => folder.id).sort()).toEqual([id(1), id(2)]);
        const first = records.note!.find((note) => note.id === id(10))!;
        expect(first).toMatchObject({ title: '第一篇', folder_id: id(1), format: 'markdown', scope: 'normal' });
        expect((first.content as { markdown: string }).markdown).toBe('带图\n\n![](sn-attachment:x)');
        // 回收站里的笔记也在备份里
        expect(records.note!.find((note) => note.id === id(11))!.deleted_at).not.toBeNull();
        expect(records.attachment![0]).toMatchObject({ id: id(20), size: 1000, name: '图 20.png', kind: 'image' });
        expect(records.reference).toEqual([{ type: 'reference', note_id: id(10), attachment_id: id(20) }]);

        // 备份里没有不该被恢复出来的东西
        const everything = JSON.stringify([manifest, records]);
        expect(everything).not.toContain('login_verifier');
        expect(everything).not.toContain('token_hash');
        // 设置里填的附件存储凭据（S3 模式下有）不进备份
        expect(everything).not.toContain('sealed_secret');
        expect(everything).not.toContain('access_key_id');
    });

    it('私密笔记本：条目是密文；清单里带着解开它们要的 vk_id、盐、参数和两个必备的密钥槽，没有校验值', async () => {
        await apply(t, noteCreate(10, { title: '普通' }));
        const before = await start();
        await settle();
        // 还没有创建私密笔记本：清单里是 null
        expect((await readBackup(((await before.json()) as BackupJson).id)).manifest.vault).toBeNull();

        await createVault(t);
        await vaultApply(t, vaultNoteCreate(11));
        const backup = (await (await start()).json()) as BackupJson;
        await settle();
        const { manifest, records } = await readBackup(backup.id);
        expect(manifest.format).toBe(3);
        expect(manifest.vault).toEqual({
            params: { vk_id: VK_ID, kdf_salt: SALT, kdf: KDF },
            keyslots: [
                { id: PASSWORD_SLOT.id, kind: 'password', wrapped_vk: PASSWORD_SLOT.wrapped_vk },
                { id: RECOVERY_SLOT.id, kind: 'recovery', wrapped_vk: RECOVERY_SLOT.wrapped_vk },
            ],
        });
        const sealed = records.note!.find((note) => note.id === id(11))!;
        expect(sealed).toMatchObject({ scope: 'vault', title: null });
        expect((sealed.vault as { wrapped_dek: string }).wrapped_dek).toBeTruthy();
        expect((sealed.content as { content_enc: string }).content_enc).toBeTruthy();
        expect(JSON.stringify(manifest)).not.toContain('verifier');
    });

    it('数据多时分成很多段，每篇笔记恰好出现一次', async () => {
        // 一篇约 180 KB，一段 256 KB 装得下两篇：9 篇分成五段
        const body = '字'.repeat(60_000);
        for (let n = 0; n < 9; n++) {
            await apply(t, noteCreate(100 + n, { markdown: `${n}:${body}`, excerpt: '字' }));
        }
        await start();
        const ticks = await settle();
        // 测试里没有执行上下文、调用不到自己，每次触发只做很少的几段，所以要触发很多次
        expect(ticks).toBeGreaterThan(1);

        const done = (await list()).backups[0]!;
        expect(done.chunk_count).toBeGreaterThan(3);
        const { manifest, records } = await readBackup(done.id);
        expect(manifest.counts.notes).toBe(9);
        expect(records.note!.map((note) => note.id).sort()).toEqual(
            Array.from({ length: 9 }, (_, n) => id(100 + n)).sort(),
        );
        for (const note of records.note!) {
            // 正文完整：以序号开头，后面是那六万个字
            const markdown = (note.content as { markdown: string }).markdown;
            expect(markdown.slice(markdown.indexOf(':') + 1)).toBe(body);
        }
        // 占用的空间就是存储桶里这些文件的大小，计入了已用空间
        const objects = (await bucket.list({ prefix: `b/${done.id}/` })).objects;
        expect(objects).toHaveLength(done.chunk_count + 1);
        expect(done.bytes).toBe(objects.reduce((sum, object) => sum + object.size, 0));
        expect(await storageUsed()).toBe(done.bytes);
    });

    it('同一段被两次调用同时执行：进度和大小只记一次', async () => {
        await push(t, noteCreate(1), noteCreate(2), noteCreate(3));
        await start();
        const token = toBase64Url((await internalCallToken(INSTANCE_SECRET))!);
        const call = () =>
            t.request('/api/v1/internal/backup-step', { method: 'POST', headers: { 'x-internal-token': token } });
        const results = await Promise.all([call(), call(), call()]);
        for (const res of results) expect(res.status).toBe(200);
        await settle();
        const done = (await list()).backups[0]!;
        expect(done.note_count).toBe(3);
        const objects = (await bucket.list({ prefix: `b/${done.id}/` })).objects;
        expect(done.bytes).toBe(objects.reduce((sum, object) => sum + object.size, 0));
        expect(await storageUsed()).toBe(done.bytes);
    });

    it('推进备份的内部接口不带令牌、令牌不对都当作不存在', async () => {
        await start();
        const call = (headers: Record<string, string>) =>
            t.request('/api/v1/internal/backup-step', { method: 'POST', headers });
        expect((await call({})).status).toBe(404);
        expect((await call({ 'x-internal-token': toBase64Url(new Uint8Array(32)) })).status).toBe(404);
        expect((await call({ cookie: t.cookie, origin: ORIGIN })).status).toBe(404);
        expect((await list()).backups[0]!.status).toBe('running');
    });

    it('空的实例也能备份', async () => {
        await start();
        await settle();
        const done = (await list()).backups[0]!;
        expect(done).toMatchObject({ status: 'complete', note_count: 0, chunk_count: 0 });
        const { manifest } = await readBackup(done.id);
        expect(manifest.chunks).toEqual([]);
    });
});

describe('调用自己分段推进（ctx.exports）', () => {
    /** 一个假的「自己」：把请求原样交给测试里的应用，记下每次调用的地址 */
    function fakeLoopback(reply?: () => Response) {
        const calls: string[] = [];
        const loopback = {
            fetch: async (input: string, init?: RequestInit) => {
                calls.push(input);
                return reply ? reply() : t.app.request(input, init, bindings);
            },
        } as unknown as Fetcher;
        return { loopback, calls };
    }

    it('一次触发就能连续推进很多段', async () => {
        const body = '字'.repeat(60_000);
        for (let n = 0; n < 9; n++) {
            await apply(t, noteCreate(100 + n, { markdown: `${n}:${body}`, excerpt: '字' }));
        }
        await start();
        const { loopback, calls } = fakeLoopback();
        t.clock.advance(TICK);
        const report = (await runScheduled(bindings, t.runtime, t.clock, false, undefined, loopback)).backup!;
        expect(report).toMatchObject({ skipped: null, completed: true });
        // 每一段都是对内部接口的一次调用，带着内部令牌（不带的话接口会当作不存在，这一轮就失败了）
        expect(calls.length).toBe(report.steps);
        expect(calls.length).toBeGreaterThan(BACKUP.inlineStepsPerTick);
        expect(new Set(calls)).toEqual(new Set([`${ORIGIN}/api/v1/internal/backup-step`]));
        const done = (await list()).backups[0]!;
        expect(done).toMatchObject({ status: 'complete', note_count: 9 });
    });

    it('调用失败：这一轮停下，进度不动，下一次触发接着做', async () => {
        await push(t, noteCreate(1));
        await start();
        const { loopback } = fakeLoopback(() => new Response('boom', { status: 500 }));
        t.clock.advance(TICK);
        const report = (await runScheduled(bindings, t.runtime, t.clock, false, undefined, loopback)).backup!;
        expect(report.skipped).toBe('step_failed');
        expect((await list()).backups[0]!.status).toBe('running');
        await settle();
        expect((await list()).backups[0]!.status).toBe('complete');
    });

    it.runIf(STORAGE_MODE === 's3')('S3 接口：同一次调用里已经用掉的对外请求从这一轮里扣掉', async () => {
        const body = '字'.repeat(60_000);
        for (let n = 0; n < 9; n++) {
            await apply(t, noteCreate(100 + n, { markdown: `${n}:${body}`, excerpt: '字' }));
        }
        await start();
        const { loopback, calls } = fakeLoopback();
        const services = createServices(bindings, t.runtime, t.clock, undefined, loopback);
        // 假装清理已经用掉了 40 个：50 个的上限减去留出的余量，只剩 2 个给备份
        const store = (await services.storage.current())!;
        for (let n = 0; n < 40; n++) await store.size(`nothing/${n}`);
        expect(services.storage.externalRequests()).toBe(40);
        const report = await services.backups.tick();
        expect(report.steps).toBe(SUBREQUESTS.limit - SUBREQUESTS.reserve - 40);
        expect(calls).toHaveLength(report.steps);
        expect(report.completed).toBe(false);

        // 用光了：这一轮一段都不做，下一次触发接着来
        for (let n = 0; n < 10; n++) await store.size(`nothing/${n}`);
        expect((await services.backups.tick()).skipped).toBe('subrequests');
        await settle();
        expect((await list()).backups[0]!.status).toBe('complete');
    });

    it('对外请求的计数：R2 绑定的操作不算，S3 接口的每个操作算一个', async () => {
        const services = createServices(bindings, t.runtime, t.clock);
        if (STORAGE_MODE === 'binding') {
            await (await services.storage.require()).size('nothing');
            expect(services.storage.externalRequests()).toBe(0);
        } else {
            await (await services.storage.require()).size('nothing');
            expect(services.storage.externalRequests()).toBe(1);
        }
    });

    it('运行时提供的入口能调到自己：不需要任何配置', async () => {
        const self = loopbackOf(createExecutionContext());
        expect(self).not.toBeNull();
        // 测试环境的主 Worker 没有配置 INSTANCE_SECRET，内部接口当作不存在；能拿到项目自己的错误格式就说明调到了
        const res = await self!.fetch(`${ORIGIN}/api/v1/internal/backup-step`, { method: 'POST' });
        expect(res.status).toBe(404);
        expect(await res.json()).toMatchObject({ error: { code: 'unknown_endpoint' } });
        expect(loopbackOf(undefined)).toBeNull();
    });
});

describe('定期', () => {
    it('没有备份时第一次触发就开始；之后到周期才做下一份；数据没变则跳过', async () => {
        await apply(t, noteCreate(1));
        const first = await tick();
        expect(first.started).toBe(true);
        await settle();
        expect((await list()).backups).toHaveLength(1);
        expect((await list()).backups[0]).toMatchObject({ status: 'complete', triggered_by: 'schedule' });

        // 没到周期
        t.clock.advance(6 * DAY);
        expect((await tick()).started).toBe(false);

        // 到了周期，但数据没有任何变化
        t.clock.advance(2 * DAY);
        expect((await tick()).started).toBe(false);
        await relogin(t);
        expect((await list()).backups).toHaveLength(1);

        // 有了变化
        await apply(t, noteCreate(2));
        expect((await tick()).started).toBe(true);
        await settle();
        expect((await list()).backups).toHaveLength(2);
    });

    it('下次备份时间：上一份的开始时间加周期', async () => {
        await apply(t, noteCreate(1));
        await tick();
        await settle();
        const overview = await list();
        const startedAt = (await row<{ started_at: number }>(`SELECT started_at FROM backups`))!.started_at;
        expect(overview.next_backup_at).toBe(startedAt + 7 * DAY);
        await patchSettings({ backup: { enabled: false } });
        expect((await list()).next_backup_at).toBeNull();
    });

    it('关掉定期备份后不再自动开始，手动的仍然可以', async () => {
        await patchSettings({ backup: { enabled: false } });
        await apply(t, noteCreate(1));
        expect((await tick()).started).toBe(false);
        expect((await start()).status).toBe(200);
        await settle();
        expect((await list()).backups[0]!.status).toBe('complete');
    });

    it('超出保留份数：新的一份完成后删掉最旧的，文件和占用一起消失', async () => {
        await patchSettings({ backup: { keep: 2, interval_days: 1 } });
        const ids: string[] = [];
        for (let n = 1; n <= 3; n++) {
            await relogin(t);
            await apply(t, noteCreate(n));
            await start();
            await settle();
            ids.unshift((await list()).backups[0]!.id);
            t.clock.advance(DAY);
        }
        // 轮换一次只删几份，多触发一次确保做完
        await tick();
        const overview = await list();
        expect(overview.backups.map((backup) => backup.id)).toEqual(ids.slice(0, 2));
        expect(await objectKeys(`b/${ids[2]}/`)).toEqual([]);
        expect(await objectKeys(`b/${ids[0]}/`)).not.toEqual([]);
        expect(await storageUsed()).toBe(overview.total_bytes);
        expect(overview.total_bytes).toBe(overview.backups.reduce((sum, backup) => sum + backup.bytes, 0));
    });

    it('节流或写保护时暂停', async () => {
        await apply(t, noteCreate(1));
        const day = new Date(t.clock.now() + TICK).toISOString().slice(0, 10);
        await db
            .prepare(
                `INSERT INTO usage_daily (day, requests) VALUES (?1, 70000)
                 ON CONFLICT (day) DO UPDATE SET requests = 70000`,
            )
            .bind(day)
            .run();
        const report = await tick();
        expect(report).toMatchObject({ skipped: 'throttled', started: false });
        expect(await count('backups')).toBe(0);
    });

    it('空间不够放下一份：跳过并记下一条，不反复记；手动开始报 507', async () => {
        await apply(t, noteCreate(1));
        await db.prepare(`UPDATE instance SET r2_bytes_used = r2_quota_bytes - 1000`).run();
        expect(await tick()).toMatchObject({ started: false, skipped: 'storage_full' });
        await tick();
        await tick();
        const overview = await list();
        expect(overview.backups).toHaveLength(1);
        expect(overview.backups[0]).toMatchObject({ status: 'failed', error: 'storage_full' });

        const manual = await start();
        expect(manual.status).toBe(507);

        // 腾出空间之后恢复正常
        await db.prepare(`UPDATE instance SET r2_bytes_used = 0`).run();
        expect((await tick()).started).toBe(true);
    });

    it('一份备份三天还没做完：放弃它，删掉文件，退回占用的空间', async () => {
        const body = '字'.repeat(60_000);
        for (let n = 0; n < 8; n++) await apply(t, noteCreate(100 + n, { markdown: body, excerpt: '字' }));
        await start();
        await tick();
        const running = (await list()).backups[0]!;
        expect(running.status).toBe('running');
        expect(await storageUsed()).toBeGreaterThan(0);

        await patchSettings({ backup: { enabled: false } });
        t.clock.advance(3 * DAY + HOUR);
        await tick();
        const after = (await list()).backups[0]!;
        expect(after).toMatchObject({ id: running.id, status: 'failed', error: 'stalled', bytes: 0 });
        expect(await objectKeys(`b/${running.id}/`)).toEqual([]);
        expect(await storageUsed()).toBe(0);
    });
});

describe('读取和删除', () => {
    async function oneBackup(): Promise<string> {
        await apply(t, noteCreate(1));
        await start();
        await settle();
        return (await list()).backups[0]!.id;
    }

    it('读取备份的文件需要再次验证身份', async () => {
        const backupId = await oneBackup();
        t.clock.advance(HOUR);
        expect((await file(backupId, 'manifest.json')).status).toBe(403);
        await reauth();
        const res = await file(backupId, 'manifest.json');
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toContain('application/json');
        expect(res.headers.get('cache-control')).toBe('no-store');
        await res.text();
        const chunk = await file(backupId, '00000.ndjson');
        expect(chunk.status).toBe(200);
        expect(chunk.headers.get('content-type')).toContain('application/x-ndjson');
        await chunk.text();
    });

    it('不存在的文件、不合法的文件名、没完成的备份：404', async () => {
        const backupId = await oneBackup();
        await reauth();
        expect((await file(backupId, '00099.ndjson')).status).toBe(404);
        expect((await file(backupId, '..%2Fa%2Fx')).status).toBe(404);
        expect((await file(backupId, 'other.json')).status).toBe(404);
        expect((await file(id(999), 'manifest.json')).status).toBe(404);

        await relogin(t);
        await apply(t, noteCreate(2));
        const running = (await (await start()).json()) as BackupJson;
        await reauth();
        expect((await file(running.id, 'manifest.json')).status).toBe(404);
    });

    it('删除一份：需要再次验证；文件和占用一起消失', async () => {
        const backupId = await oneBackup();
        const del = () =>
            t.request(`/api/v1/backups/${backupId}`, {
                method: 'DELETE',
                headers: { cookie: t.cookie, origin: ORIGIN },
            });
        t.clock.advance(HOUR);
        expect((await del()).status).toBe(403);
        await reauth();
        expect((await del()).status).toBe(204);
        expect((await list()).backups).toEqual([]);
        expect(await objectKeys('b/')).toEqual([]);
        expect(await storageUsed()).toBe(0);
        expect((await del()).status).toBe(404);
    });

    it('删除全部', async () => {
        await oneBackup();
        await relogin(t);
        await apply(t, noteCreate(2));
        await start();
        await settle();
        expect((await list()).backups).toHaveLength(2);
        await reauth();
        const res = await t.request('/api/v1/backups', {
            method: 'DELETE',
            headers: { cookie: t.cookie, origin: ORIGIN },
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ removed: 2 });
        expect(await objectKeys('b/')).toEqual([]);
        expect(await storageUsed()).toBe(0);
    });

    it('每日对账把备份占用的空间算在内', async () => {
        await oneBackup();
        const bytes = (await list()).total_bytes;
        await db.prepare(`UPDATE instance SET r2_bytes_used = 5`).run();
        await runScheduled(bindings, t.runtime, t.clock, true);
        expect(await storageUsed()).toBe(bytes);
    });
});

describe('附件随备份保留', () => {
    /** 上传一个附件，做一份备份，然后让附件被回收（记录删除）。 */
    async function retiredAfterBackup(): Promise<string> {
        await uploadAttachment(20);
        await apply(t, noteCreate(10, { attachment_ids: [id(20)] }));
        await start();
        await settle();
        const backupId = (await list()).backups[0]!.id;
        await apply(t, contentPut(10, 1, '图删了', { attachment_ids: [] }));
        t.clock.advance(25 * HOUR);
        await runScheduled(bindings, t.runtime, t.clock, true);
        expect(await count('attachments')).toBe(0);
        return backupId;
    }

    const forceSweep = () => runScheduled(bindings, t.runtime, t.clock, true);

    it('开启时：备份之后才删除的附件，文件留到那份备份被删掉之后', async () => {
        await patchSettings({ backup: { enabled: false } });
        const backupId = await retiredAfterBackup();
        t.clock.advance(30 * DAY);
        await forceSweep();
        expect(await bucket.head(`a/${id(20)}`)).not.toBeNull();

        await relogin(t);
        await reauth();
        await t.request(`/api/v1/backups/${backupId}`, {
            method: 'DELETE',
            headers: { cookie: t.cookie, origin: ORIGIN },
        });
        await forceSweep();
        expect(await bucket.head(`a/${id(20)}`)).toBeNull();
    });

    it('关闭时：照常 7 天后删除', async () => {
        await patchSettings({ backup: { enabled: false, retain_attachments: false } });
        await retiredAfterBackup();
        t.clock.advance(8 * DAY);
        await forceSweep();
        expect(await bucket.head(`a/${id(20)}`)).toBeNull();
    });

    it('从备份放回附件：文件还在就把记录补回来，重新进入同步流', async () => {
        await patchSettings({ backup: { enabled: false } });
        const backupId = await retiredAfterBackup();
        const { records } = await readBackup(backupId);
        const saved = records.attachment![0]! as Record<string, unknown>;
        const usedBefore = await storageUsed();
        const cursor = (await changes(t)).next_cursor;

        const restore = (n: number, body: Record<string, unknown>) =>
            t.post(`/api/v1/attachments/${id(n)}/restore`, body, { cookie: t.cookie });
        const res = await restore(20, {
            kind: saved.kind,
            size: saved.size,
            name: saved.name,
            mime: saved.mime,
            created_at: saved.created_at,
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ id: id(20), status: 'committed', name: '图 20.png' });

        // 墓碑和待删除清单里的条目都去掉了，占用不变
        expect(await count(`tombstones WHERE entity_type = 'attachment'`)).toBe(0);
        expect(await count('r2_garbage')).toBe(0);
        expect(await storageUsed()).toBe(usedBefore);
        const page = await changes(t, cursor);
        expect(page.attachments.map((attachment) => (attachment as { id: string }).id)).toEqual([id(20)]);

        // 可以读，也可以被笔记重新引用
        const got = await get(t, `/api/v1/files/${id(20)}`);
        expect(got.status).toBe(200);
        await got.arrayBuffer();
        await apply(t, contentPut(10, 2, '图回来了', { attachment_ids: [id(20)] }));
        expect(await count('note_attachments')).toBe(1);

        // 再放一次：本来就在，原样返回
        expect((await restore(20, { kind: 'image', size: 1000 })).status).toBe(200);
        // 文件不在的：404
        expect((await restore(21, { kind: 'image', size: 1000 })).status).toBe(404);
        // 大小对不上的：404
        await db.prepare(`DELETE FROM note_attachments`).run();
        await db.prepare(`DELETE FROM attachments`).run();
        expect((await restore(20, { kind: 'image', size: 999 })).status).toBe(404);
    });
});

describe('邮件通知', () => {
    let mail: ReturnType<typeof fakeMailer>;
    beforeEach(() => {
        mail = fakeMailer();
    });

    /** 定时任务触发一次，部署里配好了发信。可以换掉调用自己的入口，模拟每一段都失败 */
    async function mailTick(loopback: Fetcher | null = null) {
        t.clock.advance(TICK);
        return (await runScheduled({ ...bindings, ...mail.bindings }, t.runtime, t.clock, false, undefined, loopback))
            .backup!;
    }

    it('同一份备份出错到第三次发一封；之后接着做完', async () => {
        await push(t, noteCreate(1));
        await start();
        const failing = { fetch: async () => new Response('boom', { status: 500 }) } as unknown as Fetcher;
        for (let n = 0; n < 2; n++) expect((await mailTick(failing)).skipped).toBe('step_failed');
        expect(mail.state.sent).toHaveLength(0);
        await mailTick(failing);
        expect(mail.subjects()).toEqual(['定期备份出错 · SecureNote']);
        await mailTick(failing);
        expect(mail.state.sent).toHaveLength(1);
        await settle();
        expect((await list()).backups[0]!.status).toBe('complete');
    });

    it('空间不够被跳过：只在第一次发；备份能开始之后，再被跳过才再发', async () => {
        await apply(t, noteCreate(1));
        await db.prepare(`UPDATE instance SET r2_bytes_used = r2_quota_bytes - 1000`).run();
        for (let n = 0; n < 3; n++) expect(await mailTick()).toMatchObject({ skipped: 'storage_full' });
        // 用掉的空间也过了总容量的 80%，所以还有一封「附件存储快满了」
        expect(mail.subjects().sort()).toEqual([
            '定期备份因空间不足被跳过 · SecureNote',
            '附件存储快满了 · SecureNote',
        ]);
        await db.prepare(`UPDATE instance SET r2_bytes_used = 0`).run();
        expect((await mailTick()).started).toBe(true);
        expect(await count('notify_marks')).toBe(0);
    });

    it('三天还没做完、被放弃：发一封', async () => {
        const body = '字'.repeat(60_000);
        for (let n = 0; n < 8; n++) await apply(t, noteCreate(100 + n, { markdown: body, excerpt: '字' }));
        await start();
        await tick();
        await patchSettings({ backup: { enabled: false } });
        t.clock.advance(3 * DAY + HOUR);
        await mailTick();
        expect(mail.subjects()).toEqual(['定期备份已放弃 · SecureNote']);
    });
});

describe('验证码器（格式 3）', () => {
    const restore = async (backupId: string, fromChunk?: number) =>
        t.post(`/api/v1/backups/${backupId}/otp-restore`, fromChunk === undefined ? {} : { from_chunk: fromChunk }, {
            cookie: t.cookie,
        });

    /** 一直请求到恢复完成，返回请求了几次 */
    async function restoreAll(backupId: string): Promise<number> {
        await reauth();
        let from: number | undefined;
        for (let n = 1; n <= 50; n++) {
            const res = await restore(backupId, from);
            expect(res.status, await res.clone().text()).toBe(200);
            const progress = (await res.json()) as { done: boolean; next_chunk?: number };
            if (progress.done) return n;
            from = progress.next_chunk;
        }
        throw new Error('恢复一直没有完成');
    }

    it('条目原样放在最后、单独成段；清单里有 id、两把公钥、恢复密钥槽和从第几段开始', async () => {
        await apply(t, noteCreate(10, { title: '普通' }));
        const phone = await appSession(t);
        const otp = await enable(t, phone);
        // 一条 4096 字节的记录约 5.5 KB 的文本，150 条要分成好几段
        for (let n = 0; n < 150; n += 10) {
            await pushOtp(
                t,
                phone,
                ...Array.from({ length: 10 }, (_, i) => ({ ...put(n + i + 1, 0), data: itemData(n + i + 1, 16) })),
            );
        }
        const backup = (await (await start()).json()) as BackupJson;
        await settle();
        const { manifest, records } = await readBackup(backup.id);
        expect(manifest.counts.otp_items).toBe(150);
        expect(manifest.seq.otp_end).toBe(150);
        expect(manifest.otp).toMatchObject({
            otp_id: otp.otpId,
            sign_alg: 'ed25519',
            root_public_key: otp.root.publicKey,
            recovery_public_key: otp.recovery.publicKey,
            recovery_slot: otp.slot,
            recovery_slot_signature: await signSlot(otp.root, otp.otpId, otp.slot),
            rekeyed_at: null,
            items: 150,
        });
        const first = manifest.otp!.first_chunk as number;
        expect(manifest.chunks.length - first).toBeGreaterThanOrEqual(3);
        expect(records.otp_item).toHaveLength(150);
        expect(records.otp_item![0]).toEqual({ type: 'otp_item', id: itemId(1), version: 1, data: itemData(1, 16) });
        // 从 first_chunk 起的每一段只有验证码器的条目，之前的段里没有
        await reauth();
        for (const [index, name] of manifest.chunks.entries()) {
            const types = new Set(
                (await (await file(backup.id, name)).text())
                    .split('\n')
                    .filter(Boolean)
                    .map((line) => (JSON.parse(line) as { type: string }).type),
            );
            if (index >= first) expect(types).toEqual(new Set(['otp_item']));
            else expect(types.has('otp_item')).toBe(false);
        }
    });

    it('只有验证码器变了也会再做一份定期备份', async () => {
        await apply(t, noteCreate(10));
        await settle();
        expect((await list()).backups).toHaveLength(1);
        t.clock.advance(8 * DAY);
        await relogin(t);
        const phone = await appSession(t);
        await enable(t, phone);
        await pushOtp(t, phone, put(1, 0));
        await settle();
        expect((await list()).backups.filter((backup) => backup.status === 'complete')).toHaveLength(2);
    });

    it('重置之后从备份原样写回：手机用原来的根签名解锁，条目、版本都和备份时一样，旧游标失效', async () => {
        const phone = await appSession(t);
        const otp = await enable(t, phone);
        for (let n = 0; n < 60; n += 10) {
            await pushOtp(
                t,
                phone,
                ...Array.from({ length: 10 }, (_, i) => ({ ...put(n + i + 1, 0), data: itemData(n + i + 1, 16) })),
            );
        }
        await pushOtp(t, phone, put(1, 1, 999));
        const backup = (await (await start()).json()) as BackupJson;
        await settle();
        // 定时任务推进期间时钟走了好几个 10 分钟，解锁态早过期了
        expect((await unlock(t, phone, otp)).status).toBe(200);
        const before = await pullAll(t, phone);

        // 没停用时不能恢复
        await reauth();
        let res = await restore(backup.id);
        expect(res.status).toBe(409);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe('otp_exists');

        await appReauth(t, phone);
        expect((await call(t, phone, 'POST', '/api/v1/otp/reset')).status).toBe(204);
        const requests = await restoreAll(backup.id);
        expect(requests).toBeGreaterThan(1);

        const status = (await (await call(t, phone, 'GET', '/api/v1/otp')).json()) as {
            enabled: boolean;
            otp: { otp_id: string; root_public_key: string };
        };
        expect(status).toMatchObject({
            enabled: true,
            otp: { otp_id: otp.otpId, root_public_key: otp.root.publicKey },
        });
        expect((await unlock(t, phone, otp)).status).toBe(200);
        // 槽的签名用清单里的根签名公钥核对过，一起写回
        expect(
            ((await (await call(t, phone, 'GET', '/api/v1/otp')).json()) as Record<string, unknown>)
                .recovery_slot_signature,
        ).toBe(await signSlot(otp.root, otp.otpId, otp.slot));
        const after = await pullAll(t, phone);
        expect(after.items).toEqual(before.items);
        expect(after.items.get(itemId(1))).toBe(2);
        // 恢复之前的游标失效，从 0 重新拉
        expect((await otpChanges(t, phone, before.cursor)).status).toBe(410);
        const page = (await (await otpChanges(t, phone, 0)).json()) as OtpChangesJson;
        expect(page.items.find((item) => item.id === itemId(1))!.data).toBe(itemData(999));
        // 恢复之后照常推送
        expect((await pushOtp(t, phone, put(1, 2, 5)))[0]).toMatchObject({ status: 'ok', version: 3 });
    });

    it('备份读到验证码器这一段的中间换了密钥：这一段重做，清单和分段都是换过之后的', async () => {
        const phone = await appSession(t);
        const otp = await enable(t, phone);
        // 60 条、每条约 5.5 KB 的文本，验证码器这一段要分两段以上
        const big = (n: number, seed: number) => ({ ...put(n, 0), data: itemData(seed, 16) });
        for (let n = 0; n < 60; n += 10) {
            await pushOtp(t, phone, ...Array.from({ length: 10 }, (_, i) => big(n + i + 1, n + i + 1)));
        }
        const backup = (await (await start()).json()) as BackupJson;
        // 一段一段推进，停在验证码器这一段的中间：已经写了一段条目，还没读完
        const token = toBase64Url((await internalCallToken(INSTANCE_SECRET))!);
        const step = () =>
            t.request('/api/v1/internal/backup-step', { method: 'POST', headers: { 'x-internal-token': token } });
        const cursorOf = async () =>
            JSON.parse(
                (await row<{ cursor: string }>(`SELECT cursor FROM backups WHERE id = ?`, backup.id))!.cursor,
            ) as {
                stage: string;
                counts: { otp_items: number };
            };
        for (let n = 0; ; n++) {
            expect(n).toBeLessThan(50);
            expect((await step()).status).toBe(200);
            const cursor = await cursorOf();
            if (cursor.stage === 'otp' && cursor.counts.otp_items > 0) break;
        }
        const partial = (await row<{ chunk_count: number }>(
            `SELECT chunk_count FROM backups WHERE id = ?`,
            backup.id,
        ))!;

        // 这时主人在 App 里换了密钥：全部条目换成新的密文
        expect((await unlock(t, phone, otp)).status).toBe(200);
        const fresh = Array.from({ length: 60 }, (_, i) => ({
            id: itemId(i + 1),
            version: 2,
            data: itemData(500 + i, 16),
        }));
        const next = await rekey(t, phone, otp, fresh);

        await settle();
        const done = (await list()).backups.find((item) => item.id === backup.id)!;
        expect(done.status).toBe('complete');
        const { manifest, records } = await readBackup(backup.id);
        expect(manifest.otp).toMatchObject({
            root_public_key: next.root.publicKey,
            recovery_slot: next.slot,
            items: 60,
        });
        expect(manifest.counts.otp_items).toBe(60);
        expect(records.otp_item).toHaveLength(60);
        expect(new Set(records.otp_item!.map((item) => item.data))).toEqual(new Set(fresh.map((item) => item.data)));
        // 重做时退掉了之前那几段：存储桶里的文件、记下的大小和占用都对得上
        expect(manifest.chunks.length).toBeGreaterThanOrEqual(partial.chunk_count);
        const objects = (await bucket.list({ prefix: `b/${backup.id}/` })).objects;
        expect(objects).toHaveLength(done.chunk_count + 1);
        expect(done.bytes).toBe(objects.reduce((sum, object) => sum + object.size, 0));
        expect(await storageUsed()).toBe(done.bytes);

        // 写回之后用新的根签名解锁，条目都解得开（这里看得到的是密文和版本号都是换过之后的）
        await appReauth(t, phone);
        expect((await call(t, phone, 'POST', '/api/v1/otp/reset')).status).toBe(204);
        await restoreAll(backup.id);
        expect((await unlock(t, phone, next)).status).toBe(200);
        const page = (await (await otpChanges(t, phone, 0)).json()) as OtpChangesJson;
        expect(page.items.map((item) => item.data).sort()).toEqual(fresh.map((item) => item.data).sort());
    });

    it('清单里槽的签名对不上：只写回槽，签名写 null（App 解锁后再补）', async () => {
        const phone = await appSession(t);
        const otp = await enable(t, phone);
        await pushOtp(t, phone, put(1, 0));
        const backup = (await (await start()).json()) as BackupJson;
        await settle();
        // 改掉存储桶里清单的签名（拿到 R2 访问密钥的人能这样做）：换成恢复签名私钥签的
        const key = `b/${backup.id}/manifest.json`;
        const manifest = JSON.parse(await (await bucket.get(key))!.text()) as { otp: Record<string, unknown> };
        manifest.otp.recovery_slot_signature = await signSlot(otp.recovery, otp.otpId, otp.slot);
        await bucket.put(key, JSON.stringify(manifest));

        await appReauth(t, phone);
        expect((await call(t, phone, 'POST', '/api/v1/otp/reset')).status).toBe(204);
        expect(await restoreAll(backup.id)).toBe(1);
        expect(await row(`SELECT recovery_slot, recovery_slot_signature FROM otp`)).toEqual({
            recovery_slot: otp.slot,
            recovery_slot_signature: null,
        });
    });

    it('清单里原样写进去的几项被改过：400，什么都不写', async () => {
        const phone = await appSession(t);
        await enable(t, phone);
        await pushOtp(t, phone, put(1, 0));
        const backup = (await (await start()).json()) as BackupJson;
        await settle();
        await appReauth(t, phone);
        expect((await call(t, phone, 'POST', '/api/v1/otp/reset')).status).toBe(204);

        type Manifest = { chunks: string[]; otp: Record<string, unknown> };
        const key = `b/${backup.id}/manifest.json`;
        const original = await (await bucket.get(key))!.text();
        const tampered: [string, (manifest: Manifest) => void][] = [
            ['签名算法', (m) => void (m.otp.sign_alg = 'rsa')],
            ['启用时间', (m) => void (m.otp.created_at = '2026-12-01')],
            ['换密钥时间', (m) => void (m.otp.rekeyed_at = 1.5)],
            ['条数', (m) => void (m.otp.items = -1)],
            ['起始段', (m) => void (m.otp.first_chunk = m.chunks.length + 1)],
            ['分段的文件名', (m) => void (m.chunks[m.chunks.length - 1] = '../../x/00000.ndjson')],
        ];
        await reauth();
        for (const [what, change] of tampered) {
            const manifest = JSON.parse(original) as Manifest;
            change(manifest);
            await bucket.put(key, JSON.stringify(manifest));
            expect((await restore(backup.id)).status, what).toBe(400);
        }
        expect(await count('otp')).toBe(0);
        expect(await count('otp_items')).toBe(0);

        await bucket.put(key, original);
        expect(await restoreAll(backup.id)).toBe(1);
        expect(await count('otp')).toBe(1);
    });

    it('写回的几次请求绑在同一份备份上：中途换一份带 from_chunk 的 409，接着原来那份能做完', async () => {
        const phone = await appSession(t);
        const otp = await enable(t, phone);
        // 每份 60 条、每条约 5.5 KB 的文本，验证码器要分两段以上
        for (let n = 0; n < 60; n += 10) {
            await pushOtp(
                t,
                phone,
                ...Array.from({ length: 10 }, (_, i) => ({ ...put(n + i + 1, 0), data: itemData(n + i + 1, 16) })),
            );
        }
        const older = (await (await start()).json()) as BackupJson;
        await settle();
        expect((await unlock(t, phone, otp)).status).toBe(200);
        for (let n = 0; n < 60; n += 10) {
            await pushOtp(
                t,
                phone,
                ...Array.from({ length: 10 }, (_, i) => ({ ...put(n + i + 1, 1), data: itemData(500 + n + i, 16) })),
            );
        }
        const newer = (await (await start()).json()) as BackupJson;
        await settle();
        const olderFirst = (await readBackup(older.id)).manifest.otp!.first_chunk as number;

        await appReauth(t, phone);
        expect((await call(t, phone, 'POST', '/api/v1/otp/reset')).status).toBe(204);
        await reauth();
        // 新的那份写了第一段，再拿旧的那份的第二段来拼：不行
        const progress = (await (await restore(newer.id)).json()) as { done: boolean; next_chunk: number };
        expect(progress.done).toBe(false);
        const res = await restore(older.id, olderFirst + 1);
        expect(res.status).toBe(409);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe('conflict');
        expect(await count('otp')).toBe(0);

        // 新的那份接着做完，条目全是它的
        let from: number | undefined = progress.next_chunk;
        while (from !== undefined) {
            const next = (await (await restore(newer.id, from)).json()) as { done: boolean; next_chunk?: number };
            from = next.done ? undefined : next.next_chunk;
        }
        expect((await unlock(t, phone, otp)).status).toBe(200);
        const page = (await (await otpChanges(t, phone, 0)).json()) as OtpChangesJson;
        expect(page.items).toHaveLength(60);
        expect(page.items.every((item) => item.version === 2)).toBe(true);
        // 写回途中记的来源在最后一步清掉
        expect(await row(`SELECT COUNT(*) AS n FROM otp_items WHERE mutation_id IS NOT NULL`)).toEqual({ n: 0 });
    });

    it('没有验证码器的备份：404；要再次验证；网页和 App 的会话都能触发', async () => {
        await apply(t, noteCreate(10));
        const backup = (await (await start()).json()) as BackupJson;
        await settle();
        t.clock.advance(6 * 60 * 1000);
        expect((await restore(backup.id)).status).toBe(403);
        await reauth();
        expect((await restore(backup.id)).status).toBe(404);

        const phone = await appSession(t);
        await enable(t, phone);
        await pushOtp(t, phone, put(1, 0));
        const second = (await (await start()).json()) as BackupJson;
        await settle();
        await appReauth(t, phone);
        expect((await call(t, phone, 'POST', '/api/v1/otp/reset')).status).toBe(204);
        const res = await call(t, phone, 'POST', `/api/v1/backups/${second.id}/otp-restore`, {});
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ done: true, items: 1 });
    });

    it('恢复到一半有人启用了验证码器：最后一步 409，不会把两份混在一起', async () => {
        const phone = await appSession(t);
        await enable(t, phone);
        for (let n = 0; n < 60; n += 10) {
            await pushOtp(
                t,
                phone,
                ...Array.from({ length: 10 }, (_, i) => ({ ...put(n + i + 1, 0), data: itemData(n + i + 1, 16) })),
            );
        }
        const backup = (await (await start()).json()) as BackupJson;
        await settle();
        await appReauth(t, phone);
        expect((await call(t, phone, 'POST', '/api/v1/otp/reset')).status).toBe(204);
        await reauth();
        const res = await restore(backup.id);
        const progress = (await res.json()) as { done: boolean; next_chunk: number };
        expect(progress.done).toBe(false);
        const other = await enable(t, phone, '4e8f1b63-0d52-4f9c-b7e4-6c3f9a2d1b08');
        expect((await restore(backup.id, progress.next_chunk)).status).toBe(409);
        const status = (await (await call(t, phone, 'GET', '/api/v1/otp')).json()) as { otp: { otp_id: string } };
        expect(status.otp.otp_id).toBe(other.otpId);
        expect(await count('otp_items')).toBe(0);
    });
});
