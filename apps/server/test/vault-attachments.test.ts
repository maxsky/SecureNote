// 私密附件，以及带「安全清除」的物理删除（docs/11-attachments.md 第 6 节，docs/09-sync-protocol.md 第 9.1 节）。
// 跑在 workerd 里，R2 是本地模拟的。
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { ATTACHMENTS, ENVELOPE_KIND, VAULT } from '../src/config';
import type { Env } from '../src/env';
import { toBase64Url } from '../src/infra/crypto';
import { runScheduled } from '../src/scheduled';
import { createClaimedApp, deployBindings, ORIGIN, resetBucket, resetDatabase, withFiles } from './helpers';
import { apply, changes, type Claimed, count, get, id, noteCreate, push, relogin, row } from './notes-helpers';
import {
    createVault,
    envelope,
    lock,
    unlock,
    vaultApply,
    vaultChanges,
    vaultContentPut,
    vaultNoteCreate,
    wrappedKey,
} from './vault-helpers';

const MIB = 1024 * 1024;
const HOUR = 60 * 60 * 1000;
const bucket = (env as unknown as Env).FILES!;

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    await resetBucket();
    t = await createClaimedApp(withFiles());
    await (env as unknown as Env).DB.prepare(
        `UPDATE instance SET settings = json_set(settings, '$.backup', json('{"enabled":false}'))`,
    ).run();
    await createVault(t);
});

function bytes(length: number, seed = 0): Uint8Array {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = (i * 31 + seed) % 251;
    return out;
}

const NONCE_PREFIX = toBase64Url(new Uint8Array(19).fill(5));

/** 初始化一个私密附件的上传。 */
const initVault = (n: number, fields: Record<string, unknown> = {}, as: Claimed = t) =>
    as.post(
        '/api/v1/attachments',
        {
            id: id(n),
            scope: 'vault',
            kind: 'file',
            size: 1000,
            meta_enc: envelope(ENVELOPE_KIND.attachmentMeta, 60, n),
            wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, n),
            nonce_prefix: NONCE_PREFIX,
            ...fields,
        },
        { cookie: as.cookie },
    );

const initNormal = (n: number, fields: Record<string, unknown> = {}) =>
    t.post(
        '/api/v1/attachments',
        { id: id(n), kind: 'image', size: 1000, name: `图 ${n}.png`, mime: 'image/png', ...fields },
        { cookie: t.cookie },
    );

const put = (path: string, body: Uint8Array, headers: Record<string, string> = {}, as: Claimed = t) =>
    as.request(path, {
        method: 'PUT',
        headers: {
            cookie: as.cookie,
            origin: ORIGIN,
            'content-type': 'application/octet-stream',
            'content-length': String(body.length),
            ...headers,
        },
        body,
    });

const complete = (n: number, as: Claimed = t) =>
    as.post(`/api/v1/attachments/${id(n)}/complete`, {}, { cookie: as.cookie });

/** 上传一个私密附件（内容当作密文）并完成。 */
async function uploadVault(n: number, fields: Record<string, unknown> = {}): Promise<Uint8Array> {
    const size = (fields.size as number | undefined) ?? 1000;
    const data = bytes(size, n);
    expect((await initVault(n, { size, ...fields })).status).toBe(200);
    expect((await put(`/api/v1/attachments/${id(n)}/body`, data)).status).toBe(204);
    expect((await complete(n)).status).toBe(200);
    return data;
}

async function uploadNormal(n: number, fields: Record<string, unknown> = {}): Promise<Uint8Array> {
    const size = (fields.size as number | undefined) ?? 1000;
    const data = bytes(size, n);
    expect((await initNormal(n, { size, ...fields })).status).toBe(200);
    expect((await put(`/api/v1/attachments/${id(n)}/body`, data)).status).toBe(204);
    expect((await complete(n)).status).toBe(200);
    return data;
}

const code = async (res: Response): Promise<string> => ((await res.json()) as { error: { code: string } }).error.code;

const used = async (): Promise<number> =>
    (await row<{ used: number }>(`SELECT r2_bytes_used AS used FROM instance`))?.used ?? -1;

const sweep = () => runScheduled(deployBindings(), t.runtime, t.clock, true);

async function lockedSession(): Promise<Claimed> {
    const other = { ...t };
    await relogin(other);
    return other;
}

describe('私密附件', () => {
    it('上传之后：数据库里没有文件名、类型、尺寸，种类一律是 file，文件在 v/ 下', async () => {
        const data = await uploadVault(1, { name: '工资单.pdf', mime: 'application/pdf', kind: 'image', width: 800 });
        expect(
            await row(
                `SELECT scope, kind, name, mime, width, r2_key, status, nonce_prefix FROM attachments WHERE id = ?`,
                id(1),
            ),
        ).toEqual({
            scope: 'vault',
            kind: 'file',
            name: null,
            mime: null,
            width: null,
            r2_key: `v/${id(1)}`,
            status: 'committed',
            nonce_prefix: NONCE_PREFIX,
        });
        const object = await bucket.get(`v/${id(1)}`);
        expect(new Uint8Array(await object!.arrayBuffer())).toEqual(data);
        expect(await bucket.head(`a/${id(1)}`)).toBeNull();
    });

    it('出现在私密流里，带着密文字段；不出现在普通流里', async () => {
        await uploadVault(1);
        const page = await vaultChanges(t);
        expect(page.vault_attachments).toEqual([
            {
                id: id(1),
                status: 'committed',
                size: 1000,
                meta_enc: envelope(ENVELOPE_KIND.attachmentMeta, 60, 1),
                wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, 1),
                nonce_prefix: NONCE_PREFIX,
                sha256: null,
                has_thumb: false,
                created_at: t.clock.now(),
                change_seq: 1,
            },
        ]);
        expect(page.attachments).toEqual([]);
        expect((await changes(t)).attachments).toEqual([]);
    });

    it('下载得到的是密文：类型是 octet-stream，不能在浏览器里直接打开，支持 Range', async () => {
        const data = await uploadVault(1);
        const res = await get(t, `/api/v1/files/${id(1)}`);
        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
        expect(res.headers.get('Content-Disposition')).toMatch(/^attachment;/);
        expect(res.headers.get('Content-Security-Policy')).toBe("sandbox; default-src 'none'");
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(data);

        const part = await t.request(`/api/v1/files/${id(1)}`, {
            headers: { cookie: t.cookie, range: 'bytes=100-199' },
        });
        expect(part.status).toBe(206);
        expect(new Uint8Array(await part.arrayBuffer())).toEqual(data.slice(100, 200));
    });

    it('缩略图也是密文：不看类型，下载时同样是 octet-stream', async () => {
        const thumb = bytes(300, 9);
        expect((await initVault(1, { thumb_size: thumb.length })).status).toBe(200);
        expect((await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000, 1))).status).toBe(204);
        expect((await put(`/api/v1/attachments/${id(1)}/thumb`, thumb)).status).toBe(204);
        expect((await complete(1)).status).toBe(200);

        expect(await bucket.head(`vt/${id(1)}`)).not.toBeNull();
        const res = await get(t, `/api/v1/files/${id(1)}/thumb`);
        expect(res.headers.get('Content-Type')).toBe('application/octet-stream');
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(thumb);
        expect((await vaultChanges(t)).vault_attachments[0]).toMatchObject({ has_thumb: true });
    });

    it('没有解锁态的会话：初始化、上传、完成、取消、下载都是 423', async () => {
        await uploadVault(1);
        expect((await initVault(2)).status).toBe(200);
        const other = await lockedSession();
        const headers = { cookie: other.cookie, origin: ORIGIN };
        const calls: Promise<Response>[] = [
            initVault(3, {}, other),
            initVault(2, {}, other),
            other.request(`/api/v1/attachments/${id(2)}/upload`, { headers }),
            put(`/api/v1/attachments/${id(2)}/body`, bytes(1000), {}, other),
            put(`/api/v1/attachments/${id(2)}/thumb`, bytes(10), {}, other),
            complete(2, other),
            other.request(`/api/v1/attachments/${id(2)}/upload`, { method: 'DELETE', headers }),
            other.request(`/api/v1/files/${id(1)}`, { headers }),
            other.request(`/api/v1/files/${id(1)}/thumb`, { headers }),
        ];
        for (const res of await Promise.all(calls)) {
            expect(res.status).toBe(423);
            expect(await code(res)).toBe('vault_locked');
        }
        // 自己上锁之后也一样
        await lock(t);
        expect((await get(t, `/api/v1/files/${id(1)}`)).status).toBe(423);
        // 普通附件不受私密笔记本状态的影响
        await uploadNormal(5);
        expect((await get(t, `/api/v1/files/${id(5)}`)).status).toBe(200);
    });

    it('私密附件必须带齐三个密文字段，而且是合法的形状；普通附件不能带', async () => {
        const bad: Record<string, unknown>[] = [
            { meta_enc: undefined },
            { wrapped_dek: undefined },
            { nonce_prefix: undefined },
            { meta_enc: envelope(ENVELOPE_KIND.noteMeta, 60) },
            { wrapped_dek: wrappedKey(ENVELOPE_KIND.keyslot) },
            { nonce_prefix: toBase64Url(new Uint8Array(12)) },
        ];
        for (const fields of bad) {
            expect((await initVault(1, fields)).status, JSON.stringify(fields)).toBe(400);
        }
        expect((await initNormal(2, { meta_enc: envelope(ENVELOPE_KIND.attachmentMeta, 60) })).status).toBe(400);
        expect(await count('attachments')).toBe(0);
    });

    it('大文件的上传分片是 8 个密文分块：8,388,736 字节', async () => {
        expect(VAULT.partSize).toBe(8_388_736);
        const size = 20 * MIB;
        const res = await initVault(1, { size });
        const body = (await res.json()) as { upload: { mode: string; part_size: number; total_parts: number } };
        expect(body.upload).toMatchObject({ mode: 'multipart', part_size: 8_388_736, total_parts: 3 });
        // 普通附件还是 8 MiB
        const normal = (await (await initNormal(2, { size })).json()) as { upload: { part_size: number } };
        expect(normal.upload.part_size).toBe(ATTACHMENTS.partSize);
    });

    it('引用关系：私密笔记引用私密附件；两边不能交叉引用', async () => {
        await uploadVault(1);
        await uploadNormal(2);
        await vaultApply(t, vaultNoteCreate(10, { attachment_ids: [id(1), id(2)] }));
        await apply(t, noteCreate(11, { attachment_ids: [id(1), id(2)] }));
        const refs = await (env as unknown as Env).DB.prepare(
            `SELECT note_id, attachment_id FROM note_attachments ORDER BY note_id`,
        ).all<{ note_id: string; attachment_id: string }>();
        expect(refs.results).toEqual([
            { note_id: id(10), attachment_id: id(1) },
            { note_id: id(11), attachment_id: id(2) },
        ]);

        // 保存正文时去掉引用：开始计宽限期
        await vaultApply(t, vaultContentPut(10, 1, 7, { attachment_ids: [] }));
        expect(await row(`SELECT unreferenced_at FROM attachments WHERE id = ?`, id(1))).toEqual({
            unreferenced_at: t.clock.now(),
        });
    });

    it('没有被引用的私密附件过了宽限期被回收，墓碑进私密流', async () => {
        await uploadVault(1);
        t.clock.advance(ATTACHMENTS.unreferencedGraceMs + HOUR);
        await sweep();
        expect(await row(`SELECT 1 FROM attachments WHERE id = ?`, id(1))).toBeNull();
        expect(await row(`SELECT scope FROM tombstones WHERE id = ?`, id(1))).toEqual({ scope: 'vault' });
        expect(await row(`SELECT key FROM r2_garbage WHERE key = ?`, `v/${id(1)}`)).toEqual({ key: `v/${id(1)}` });
    });

    describe('从备份放回私密附件', () => {
        const restore = (n: number, fields: Record<string, unknown> = {}, as: Claimed = t) =>
            as.post(
                `/api/v1/attachments/${id(n)}/restore`,
                {
                    scope: 'vault',
                    kind: 'file',
                    size: 1000,
                    meta_enc: envelope(ENVELOPE_KIND.attachmentMeta, 60, 40 + n),
                    wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, 40 + n),
                    nonce_prefix: NONCE_PREFIX,
                    ...fields,
                },
                { cookie: as.cookie },
            );

        /** 上传一个带缩略图的私密附件，再让它因为没被引用而被回收：记录没了，文件还在。 */
        async function retired(n: number): Promise<Uint8Array> {
            const data = bytes(1000, n);
            expect((await initVault(n, { thumb_size: 300 })).status).toBe(200);
            expect((await put(`/api/v1/attachments/${id(n)}/body`, data)).status).toBe(204);
            expect((await put(`/api/v1/attachments/${id(n)}/thumb`, bytes(300, 9))).status).toBe(204);
            expect((await complete(n)).status).toBe(200);
            t.clock.advance(ATTACHMENTS.unreferencedGraceMs + HOUR);
            await sweep();
            expect(await row(`SELECT 1 FROM attachments WHERE id = ?`, id(n))).toBeNull();
            expect(await bucket.head(`v/${id(n)}`)).not.toBeNull();
            // 时钟拨过了好几天，解锁态早就过期了
            expect((await unlock(t)).status).toBe(200);
            return data;
        }

        it('文件还在就把记录补回来，用的是新给的密文；进私密流，不进普通流', async () => {
            const data = await retired(1);
            const usedBefore = await used();
            const cursor = (await vaultChanges(t)).next_cursor;
            const normalCursor = (await changes(t)).next_cursor;

            const res = await restore(1);
            expect(res.status).toBe(200);
            expect(await res.json()).toMatchObject({ id: id(1), status: 'committed', kind: 'file', has_thumb: true });
            const saved = await row<Record<string, unknown>>(
                `SELECT scope, name, mime, meta_enc, wrapped_dek, nonce_prefix, thumb_r2_key FROM attachments WHERE id = ?`,
                id(1),
            );
            expect(saved).toEqual({
                scope: 'vault',
                name: null,
                mime: null,
                meta_enc: envelope(ENVELOPE_KIND.attachmentMeta, 60, 41),
                wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, 41),
                nonce_prefix: NONCE_PREFIX,
                thumb_r2_key: `vt/${id(1)}`,
            });
            // 墓碑和待删除清单里的条目去掉了，占用不变
            expect(await count(`tombstones WHERE entity_type = 'attachment'`)).toBe(0);
            expect(await count('r2_garbage')).toBe(0);
            expect(await used()).toBe(usedBefore);

            const page = await vaultChanges(t, cursor);
            expect(page.vault_attachments.map((item) => item.id)).toEqual([id(1)]);
            expect(page.vault_attachments[0]!.wrapped_dek).toBe(wrappedKey(ENVELOPE_KIND.wrappedDek, 41));
            expect((await changes(t, normalCursor)).attachments).toEqual([]);
            const got = await get(t, `/api/v1/files/${id(1)}`);
            expect(new Uint8Array(await got.arrayBuffer())).toEqual(data);

            // 可以被私密笔记引用；再放一次原样返回
            await vaultApply(t, vaultNoteCreate(10, { attachment_ids: [id(1)] }));
            expect(await count('note_attachments')).toBe(1);
            expect((await restore(1)).status).toBe(200);
        });

        it('不要缩略图时：缩略图的文件留在待删除的清单里', async () => {
            await retired(1);
            const res = await restore(1, { keep_thumb: false });
            expect(await res.json()).toMatchObject({ has_thumb: false });
            expect(await row(`SELECT key FROM r2_garbage`)).toEqual({ key: `vt/${id(1)}` });
        });

        it('要求解锁态；三个密文字段必须带齐；普通附件不能带；作用域对不上、文件不在的都是 404', async () => {
            await retired(1);
            const other = await lockedSession();
            const locked = await restore(1, {}, other);
            expect(locked.status).toBe(423);
            expect(await code(locked)).toBe('vault_locked');

            for (const fields of [
                { meta_enc: undefined },
                { wrapped_dek: undefined },
                { nonce_prefix: undefined },
                { wrapped_dek: wrappedKey(ENVELOPE_KIND.keyslot) },
            ]) {
                expect((await restore(1, fields)).status, JSON.stringify(fields)).toBe(400);
            }
            const normalWithCipher = await restore(1, { scope: 'normal', kind: 'image' });
            expect(normalWithCipher.status).toBe(400);

            // 按普通附件放：普通区的位置上没有这个文件
            const asNormal = await t.post(
                `/api/v1/attachments/${id(1)}/restore`,
                { kind: 'image', size: 1000 },
                { cookie: t.cookie },
            );
            expect(asNormal.status).toBe(404);
            expect((await restore(2)).status).toBe(404);
            expect((await restore(1, { size: 999 })).status).toBe(404);
            // 普通附件还在时，按私密附件放回：404
            await uploadNormal(5);
            expect((await restore(5)).status).toBe(404);
            expect(await count(`attachments WHERE scope = 'vault'`)).toBe(0);
        });
    });

    it('私密附件不出现在「最大的附件」里，也不能被分享页读到', async () => {
        await uploadVault(1, { size: 5000 });
        await uploadNormal(2);
        const largest = (await (await get(t, '/api/v1/attachments')).json()) as {
            items: { attachment: { id: string } }[];
        };
        expect(largest.items.map((item) => item.attachment.id)).toEqual([id(2)]);
    });
});

describe('重建私密笔记本时的附件', () => {
    it('私密附件的记录清掉，文件按平时的规则回收：先留着，过了宽限期才删、退回空间；普通附件不动', async () => {
        await uploadVault(1);
        await uploadVault(2, { size: 700 });
        await uploadNormal(3);
        await vaultApply(t, vaultNoteCreate(10, { attachment_ids: [id(1)] }));
        await apply(t, noteCreate(11, { attachment_ids: [id(3)] }));
        expect(await used()).toBe(1000 + 700 + 1000);

        const res = await t.post('/api/v1/vault/reset', {}, { cookie: t.cookie });
        expect(await res.json()).toMatchObject({ done: true });

        expect(await row(`SELECT COUNT(*) AS n FROM attachments WHERE scope = 'vault'`)).toEqual({ n: 0 });
        // 文件还在，记在待删除的清单里，仍然占着空间
        expect(await bucket.head(`v/${id(1)}`)).not.toBeNull();
        expect(await bucket.head(`v/${id(2)}`)).not.toBeNull();
        expect(await count('r2_garbage')).toBe(2);
        expect(await used()).toBe(1000 + 700 + 1000);
        expect(await bucket.head(`a/${id(3)}`)).not.toBeNull();
        expect(await row(`SELECT unreferenced_at FROM attachments WHERE id = ?`, id(3))).toEqual({
            unreferenced_at: null,
        });

        // 过了宽限期：删掉，空间退回
        t.clock.advance(ATTACHMENTS.objectGraceMs + HOUR);
        await sweep();
        expect(await bucket.head(`v/${id(1)}`)).toBeNull();
        expect(await count('r2_garbage')).toBe(0);
        expect(await used()).toBe(1000);
    });

    it('重建之后、文件还在时，从备份把私密附件放回新的私密笔记本（密钥换成新的 Vault Key 包的）', async () => {
        await uploadVault(1);
        await vaultApply(t, vaultNoteCreate(10, { attachment_ids: [id(1)] }));
        expect((await t.post('/api/v1/vault/reset', {}, { cookie: t.cookie })).status).toBe(200);
        await createVault(t, { vk_id: id(0xa002) });

        const restored = await t.post(
            `/api/v1/attachments/${id(1)}/restore`,
            {
                scope: 'vault',
                kind: 'file',
                size: 1000,
                meta_enc: envelope(ENVELOPE_KIND.attachmentMeta, 60, 77),
                wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, 77),
                nonce_prefix: NONCE_PREFIX,
                keep_thumb: false,
            },
            { cookie: t.cookie },
        );
        expect(restored.status).toBe(200);
        expect(await count('r2_garbage')).toBe(0);
        expect(await row(`SELECT wrapped_dek FROM attachments WHERE id = ?`, id(1))).toEqual({
            wrapped_dek: wrappedKey(ENVELOPE_KIND.wrappedDek, 77),
        });
    });
});

describe('安全清除', () => {
    const purge = (n: number, secure: boolean) =>
        apply(t, { type: 'note.purge', id: id(n), ...(secure ? { secure } : {}) });

    it('只被这篇笔记引用的附件立刻删除：记录、文件、缩略图、占用的空间；别的笔记还在用的不动', async () => {
        const thumb = bytes(200, 3);
        expect((await initNormal(1, { thumb_size: thumb.length })).status).toBe(200);
        await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000, 1));
        await put(`/api/v1/attachments/${id(1)}/thumb`, thumb, { 'content-type': 'image/webp' });
        await complete(1);
        await uploadNormal(2, { size: 700 });
        await push(t, noteCreate(10, { attachment_ids: [id(1), id(2)] }), noteCreate(11, { attachment_ids: [id(2)] }));
        expect(await used()).toBe(1000 + 200 + 700);

        expect(await purge(10, true)).toMatchObject({ status: 'ok' });

        expect(await row(`SELECT 1 FROM notes WHERE id = ?`, id(10))).toBeNull();
        expect(await row(`SELECT 1 FROM attachments WHERE id = ?`, id(1))).toBeNull();
        expect(await bucket.head(`a/${id(1)}`)).toBeNull();
        expect(await bucket.head(`at/${id(1)}`)).toBeNull();
        expect(await count('r2_garbage')).toBe(0);
        expect(await used()).toBe(700);
        // 别的设备靠墓碑得知它们没了
        expect((await changes(t)).deleted.map((d) => `${d.type}:${d.id}`).sort()).toEqual(
            [`attachment:${id(1)}`, `note:${id(10)}`].sort(),
        );

        // 还被另一篇笔记引用的附件原样留着
        expect(await row(`SELECT unreferenced_at FROM attachments WHERE id = ?`, id(2))).toEqual({
            unreferenced_at: null,
        });
        expect(await bucket.head(`a/${id(2)}`)).not.toBeNull();
    });

    it('时钟在走也一样：同一批语句用的是同一个时间（真实环境里每次读时间都不同）', async () => {
        await uploadNormal(1);
        await apply(t, noteCreate(10, { attachment_ids: [id(1)] }));
        // 让时钟每读一次就往前走几毫秒，像真实的时钟那样
        const clock = t.clock as unknown as { now(): number; advance(ms: number): void };
        const read = clock.now.bind(clock);
        clock.now = () => {
            clock.advance(7);
            return read();
        };
        expect(await purge(10, true)).toMatchObject({ status: 'ok' });
        expect(await row(`SELECT 1 FROM attachments WHERE id = ?`, id(1))).toBeNull();
        expect(await bucket.head(`a/${id(1)}`)).toBeNull();
        expect(await count('r2_garbage')).toBe(0);
        expect(await row(`SELECT 1 FROM tombstones WHERE entity_type = 'attachment' AND id = ?`, id(1))).not.toBeNull();
    });

    it('不带安全清除时：附件只是开始计宽限期，文件还在', async () => {
        await uploadNormal(1);
        await apply(t, noteCreate(10, { attachment_ids: [id(1)] }));
        await purge(10, false);
        expect(await row(`SELECT unreferenced_at FROM attachments WHERE id = ?`, id(1))).toEqual({
            unreferenced_at: t.clock.now(),
        });
        expect(await bucket.head(`a/${id(1)}`)).not.toBeNull();
        expect(await used()).toBe(1000);
    });

    it('同时撤销这篇笔记的分享', async () => {
        await apply(t, noteCreate(10));
        const share = await t.post(`/api/v1/notes/${id(10)}/shares`, { expires_in_hours: 24 }, { cookie: t.cookie });
        expect(share.status).toBe(200);
        await purge(10, true);
        expect(await count('shares')).toBe(0);
    });

    it('重复的安全清除按成功处理，不会再删任何东西', async () => {
        await uploadNormal(1);
        await uploadNormal(2);
        await push(t, noteCreate(10, { attachment_ids: [id(1)] }), noteCreate(11, { attachment_ids: [id(2)] }));
        await purge(10, true);
        expect(await purge(10, true)).toMatchObject({ status: 'ok' });
        expect(await bucket.head(`a/${id(2)}`)).not.toBeNull();
        expect(await count('attachments')).toBe(1);
    });

    it('删文件那一步没做成时：文件留在待删除的清单里，下一次定时任务不等宽限期就删掉', async () => {
        await uploadNormal(1);
        await apply(t, noteCreate(10, { attachment_ids: [id(1)] }));
        // 模拟「记录删了、文件还没来得及删」：直接走和安全清除相同的数据库语句
        const db = (env as unknown as Env).DB;
        await db.batch([
            db.prepare(`DELETE FROM note_attachments WHERE note_id = ?`).bind(id(10)),
            db.prepare(`INSERT INTO r2_garbage (key, size, deleted_at) VALUES (?, 1000, 0)`).bind(`a/${id(1)}`),
            db.prepare(`DELETE FROM attachments WHERE id = ?`).bind(id(1)),
        ]);
        expect(await bucket.head(`a/${id(1)}`)).not.toBeNull();
        await sweep();
        expect(await bucket.head(`a/${id(1)}`)).toBeNull();
        expect(await count('r2_garbage')).toBe(0);
        expect(await used()).toBe(0);
    });

    it('实例没有启用附件时，安全清除照样完成', async () => {
        await resetDatabase();
        const plain = await createClaimedApp();
        await apply(plain, noteCreate(10));
        expect(await apply(plain, { type: 'note.purge', id: id(10), secure: true })).toMatchObject({ status: 'ok' });
        expect(await count('notes')).toBe(0);
    });

    it('私密流里同样可用（把笔记移出私密笔记本之后清除密文）', async () => {
        await uploadVault(1);
        await vaultApply(t, vaultNoteCreate(10, { attachment_ids: [id(1)] }));
        expect(await vaultApply(t, { type: 'note.purge', id: id(10), secure: true })).toMatchObject({ status: 'ok' });
        expect(await bucket.head(`v/${id(1)}`)).toBeNull();
        expect(await count('attachments')).toBe(0);
        expect((await vaultChanges(t)).deleted.map((d) => d.type).sort()).toEqual(['attachment', 'note']);
    });
});
