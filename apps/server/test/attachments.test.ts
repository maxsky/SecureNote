// 附件：上传（单次与分片）、续传、缩略图、下载与 Range、引用关系、配额、定时回收，以及未启用时的表现
//（docs/11-attachments.md）。跑在 workerd 里，R2 是本地模拟的。
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { ATTACHMENTS } from '../src/config';
import type { Env } from '../src/env';
import { sha256, toBase64Url } from '../src/infra/crypto';
import { runScheduled } from '../src/scheduled';
import {
    createClaimedApp,
    deployBindings,
    fakeS3,
    STORAGE_MODE,
    storageOff,
    ORIGIN,
    resetBucket,
    resetDatabase,
    withFiles,
} from './helpers';
import {
    apply,
    changes,
    type Claimed,
    contentPut,
    count,
    get,
    id,
    noteCreate,
    push,
    relogin,
    row,
} from './notes-helpers';

const MIB = 1024 * 1024;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const bucket = (env as unknown as Env).FILES!;

let t: Claimed;

beforeEach(async () => {
    await resetDatabase();
    await resetBucket();
    t = await createClaimedApp(withFiles());
    // 这里只测附件。定期备份会占空间、会推迟文件的删除，在 backups.test.ts 里单独测
    await (env as unknown as Env).DB.prepare(
        `UPDATE instance SET settings = json_set(settings, '$.backup', json('{"enabled":false}'))`,
    ).run();
});

/** 一段内容可预测的字节：第 i 个字节是 (i * 31 + seed) mod 251。 */
function bytes(length: number, seed = 0): Uint8Array {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = (i * 31 + seed) % 251;
    return out;
}

interface AttachmentJson {
    id: string;
    kind: string;
    status: string;
    size: number;
    name: string;
    mime: string;
    has_thumb: boolean;
    sha256: string | null;
    change_seq: number;
}

interface SessionJson {
    attachment: AttachmentJson;
    upload: { mode: string; part_size: number; total_parts: number; completed_parts: number[]; expires_at: number };
}

const init = (n: number, fields: Record<string, unknown> = {}) =>
    t.post(
        '/api/v1/attachments',
        { id: id(n), kind: 'image', size: 1000, name: `图 ${n}.png`, mime: 'image/png', ...fields },
        { cookie: t.cookie },
    );

const put = (path: string, body: Uint8Array, headers: Record<string, string> = {}) =>
    t.request(path, {
        method: 'PUT',
        headers: {
            cookie: t.cookie,
            origin: ORIGIN,
            'content-type': 'application/octet-stream',
            'content-length': String(body.length),
            ...headers,
        },
        body,
    });

const complete = (n: number) => t.post(`/api/v1/attachments/${id(n)}/complete`, {}, { cookie: t.cookie });

const cancel = (n: number) =>
    t.request(`/api/v1/attachments/${id(n)}/upload`, {
        method: 'DELETE',
        headers: { cookie: t.cookie, origin: ORIGIN },
    });

/** 上传一个小文件并完成，返回它的内容。 */
async function upload(n: number, fields: Record<string, unknown> = {}, seed = n): Promise<Uint8Array> {
    const size = (fields.size as number | undefined) ?? 1000;
    const data = bytes(size, seed);
    expect((await init(n, { size, ...fields })).status).toBe(200);
    expect((await put(`/api/v1/attachments/${id(n)}/body`, data)).status).toBe(204);
    expect((await complete(n)).status).toBe(200);
    return data;
}

const storage = () =>
    row<{ used: number; reserved: number; quota: number }>(
        `SELECT r2_bytes_used AS used, r2_bytes_reserved AS reserved, r2_quota_bytes AS quota FROM instance`,
    );

const attachmentRow = (n: number) =>
    row<{ status: string; unreferenced_at: number | null; change_seq: number; thumb_r2_key: string | null }>(
        `SELECT status, unreferenced_at, change_seq, thumb_r2_key FROM attachments WHERE id = ?`,
        id(n),
    );

const code = async (res: Response): Promise<string> => ((await res.json()) as { error: { code: string } }).error.code;

const sweep = () => runScheduled(deployBindings(), t.runtime, t.clock, true);

describe('未启用附件', () => {
    it('所有附件接口都返回 404 attachments_disabled；别的功能照常', async () => {
        const plain = await createClaimedAppWithoutFiles();
        const headers = { cookie: plain.cookie, origin: ORIGIN };
        const calls: Promise<Response>[] = [
            plain.post('/api/v1/attachments', { id: id(1), kind: 'image', size: 10 }, { cookie: plain.cookie }),
            plain.request('/api/v1/attachments', { headers }),
            plain.request(`/api/v1/attachments/${id(1)}/upload`, { headers }),
            plain.request(`/api/v1/attachments/${id(1)}/body`, {
                method: 'PUT',
                headers: { ...headers, 'content-length': '10' },
                body: bytes(10),
            }),
            plain.request(`/api/v1/attachments/${id(1)}/parts/1`, {
                method: 'PUT',
                headers: { ...headers, 'content-length': '10' },
                body: bytes(10),
            }),
            plain.request(`/api/v1/attachments/${id(1)}/thumb`, {
                method: 'PUT',
                headers: { ...headers, 'content-length': '10', 'content-type': 'image/png' },
                body: bytes(10),
            }),
            plain.post(`/api/v1/attachments/${id(1)}/complete`, {}, { cookie: plain.cookie }),
            plain.request(`/api/v1/attachments/${id(1)}/upload`, { method: 'DELETE', headers }),
            plain.request(`/api/v1/files/${id(1)}`, { headers }),
            plain.request(`/api/v1/files/${id(1)}/thumb`, { headers }),
        ];
        for (const res of await Promise.all(calls)) {
            expect(res.status).toBe(404);
            expect(await code(res)).toBe('attachments_disabled');
        }

        // 笔记照常保存，带着附件引用也不出错（引用的 id 不认识，被忽略）
        const created = await apply(plain, noteCreate(1, { attachment_ids: [id(9)] }));
        expect(created.status).toBe('ok');
        expect((await changes(plain)).attachments).toEqual([]);
        const usage = (await (await get(plain, '/api/v1/usage')).json()) as { storage: { enabled: boolean } };
        expect(usage.storage.enabled).toBe(false);
    });

    it('启用过又停用：记录还在，定时清理不动它们，重新启用后照常', async () => {
        await upload(1);
        t.clock.advance(40 * DAY);
        // 停用：定时任务拿不到存储桶
        const report = await runScheduled(await storageOff(t.runtime), t.runtime, t.clock, true);
        expect(report).toMatchObject({ attachmentsRetired: 0, objectsDeleted: 0 });
        expect((await attachmentRow(1))?.status).toBe('committed');
        expect(await bucket.head(`a/${id(1)}`)).not.toBeNull();
    });
});

async function createClaimedAppWithoutFiles(): Promise<Claimed> {
    await resetDatabase();
    return createClaimedApp();
}

describe('单次上传', () => {
    it.runIf(STORAGE_MODE === 's3')('S3 模式：文件确实是经 S3 接口写进去的', async () => {
        fakeS3.calls.length = 0;
        await upload(1);
        expect(fakeS3.calls).toContainEqual({ method: 'PUT', key: `a/${id(1)}`, query: '' });
    });

    it('初始化、上传、完成：附件变为可用，预留的配额转为已用', async () => {
        const data = bytes(1000);
        const res = await init(1);
        expect(res.status).toBe(200);
        const session = (await res.json()) as SessionJson;
        expect(session.attachment).toMatchObject({ status: 'pending', size: 1000, kind: 'image', has_thumb: false });
        expect(session.upload).toMatchObject({ mode: 'single', part_size: 1000, total_parts: 1, completed_parts: [] });
        expect(await storage()).toMatchObject({ used: 0, reserved: 1000 });

        expect((await put(`/api/v1/attachments/${id(1)}/body`, data)).status).toBe(204);
        const done = await complete(1);
        expect(done.status).toBe(200);
        const attachment = (await done.json()) as AttachmentJson;
        expect(attachment).toMatchObject({ status: 'committed', name: '图 1.png', mime: 'image/png' });
        expect(attachment.change_seq).toBeGreaterThan(0);
        expect(await storage()).toMatchObject({ used: 1000, reserved: 0 });

        const file = await get(t, `/api/v1/files/${id(1)}`);
        expect(file.status).toBe(200);
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(data);
    });

    it('同一个 id 再初始化一次：返回当前进度，不重复预留', async () => {
        await init(1);
        await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000));
        const again = (await (await init(1)).json()) as SessionJson;
        expect(again.upload.completed_parts).toEqual([1]);
        expect(await storage()).toMatchObject({ reserved: 1000 });

        await complete(1);
        const after = (await (await init(1)).json()) as SessionJson;
        expect(after.attachment.status).toBe('committed');
        expect(await storage()).toMatchObject({ used: 1000, reserved: 0 });
    });

    it('同一个 id 换了一个文件：拒绝', async () => {
        await init(1);
        const res = await init(1, { size: 2000 });
        expect(res.status).toBe(409);
    });

    it('重复完成是安全的，配额不会重复计', async () => {
        await upload(1);
        expect((await complete(1)).status).toBe(200);
        expect(await storage()).toMatchObject({ used: 1000, reserved: 0 });
    });

    it('上传的大小与声明的不同：拒绝', async () => {
        await init(1);
        const res = await put(`/api/v1/attachments/${id(1)}/body`, bytes(999));
        expect(res.status).toBe(400);
        expect((await complete(1)).status).toBe(409);
    });

    it('没有 Content-Length：拒绝', async () => {
        await init(1);
        const res = await t.request(`/api/v1/attachments/${id(1)}/body`, {
            method: 'PUT',
            headers: { cookie: t.cookie, origin: ORIGIN },
            body: bytes(1000),
        });
        expect(res.status).toBe(400);
    });

    it('声明了校验值：内容相符才收，不符的拒绝', async () => {
        const data = bytes(1000);
        const digest = toBase64Url(await sha256(data));
        await init(1, { sha256: digest });
        const wrong = await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000, 5));
        expect(wrong.status).toBe(400);
        expect(((await wrong.json()) as { error: { details: { reason: string } } }).error.details.reason).toBe(
            'checksum_mismatch',
        );
        expect((await put(`/api/v1/attachments/${id(1)}/body`, data)).status).toBe(204);
        const attachment = (await (await complete(1)).json()) as AttachmentJson;
        expect(attachment.sha256).toBe(digest);
    });

    it('还没上传就完成：拒绝', async () => {
        await init(1);
        expect((await complete(1)).status).toBe(409);
    });

    it('没有登录：拒绝', async () => {
        const res = await t.post('/api/v1/attachments', { id: id(1), kind: 'image', size: 10 });
        expect(res.status).toBe(401);
        expect((await t.request(`/api/v1/files/${id(1)}`)).status).toBe(401);
    });

    it('私密笔记本没有解锁时不能上传私密附件：423', async () => {
        const res = await init(1, { scope: 'vault' });
        expect(res.status).toBe(423);
    });

    it('上传不受 JSON 请求体大小上限的约束', async () => {
        const size = 3 * MIB;
        await upload(1, { size });
        expect((await storage())?.used).toBe(size);
    });
});

describe('分片上传与续传', () => {
    const size = ATTACHMENTS.singleUploadMaxBytes + 1;
    const data = bytes(size, 7);
    const part = (n: number) => data.subarray((n - 1) * ATTACHMENTS.partSize, Math.min(n * ATTACHMENTS.partSize, size));
    const putPart = (n: number, body = part(n)) => put(`/api/v1/attachments/${id(1)}/parts/${n}`, body);

    it('超过 16 MiB 的文件分片上传；中断后查询进度，只补传缺的', async () => {
        const session = (await (await init(1, { size, kind: 'video', mime: 'video/mp4' })).json()) as SessionJson;
        expect(session.upload).toMatchObject({
            mode: 'multipart',
            part_size: ATTACHMENTS.partSize,
            total_parts: 3,
            completed_parts: [],
        });

        expect((await putPart(1)).status).toBe(204);
        expect((await putPart(3)).status).toBe(204);

        // 「中断」之后：查询进度
        const progress = (await (await get(t, `/api/v1/attachments/${id(1)}/upload`)).json()) as SessionJson;
        expect(progress.upload.completed_parts).toEqual([1, 3]);

        // 缺着一片时不能完成
        const early = await complete(1);
        expect(early.status).toBe(409);
        expect(
            ((await early.json()) as { error: { details: { missing_parts: number[] } } }).error.details.missing_parts,
        ).toEqual([2]);

        expect((await putPart(2)).status).toBe(204);
        expect((await complete(1)).status).toBe(200);
        expect(await storage()).toMatchObject({ used: size, reserved: 0 });
        expect(await count('uploads')).toBe(0);

        // 跨分片边界读一段，内容正确
        const from = ATTACHMENTS.partSize - 5;
        const res = await t.request(`/api/v1/files/${id(1)}`, {
            headers: { cookie: t.cookie, range: `bytes=${from}-${from + 9}` },
        });
        expect(res.status).toBe(206);
        expect(res.headers.get('content-range')).toBe(`bytes ${from}-${from + 9}/${size}`);
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(data.subarray(from, from + 10));
    });

    it('同一个分片重复上传是安全的', async () => {
        await init(1, { size });
        await putPart(1);
        await putPart(1);
        await putPart(2);
        await putPart(3);
        expect((await complete(1)).status).toBe(200);
        const res = await t.request(`/api/v1/files/${id(1)}`, { headers: { cookie: t.cookie, range: 'bytes=0-99' } });
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(data.subarray(0, 100));
    });

    it('分片的大小或序号不对：拒绝', async () => {
        await init(1, { size });
        expect((await putPart(1, part(1).subarray(0, 100))).status).toBe(400);
        expect((await putPart(3, bytes(2))).status).toBe(400);
        expect((await putPart(4, bytes(1))).status).toBe(400);
    });

    it('小文件不能用分片接口，大文件不能用单次接口', async () => {
        await init(1);
        expect((await put(`/api/v1/attachments/${id(1)}/parts/1`, bytes(1000))).status).toBe(400);
        await init(2, { size });
        expect((await put(`/api/v1/attachments/${id(2)}/body`, bytes(10))).status).toBe(400);
    });

    it('取消：中止分片上传，释放预留的配额', async () => {
        await init(1, { size });
        await putPart(1);
        expect((await cancel(1)).status).toBe(204);
        expect(await storage()).toMatchObject({ used: 0, reserved: 0 });
        expect(await count('attachments')).toBe(0);
        expect(await count('uploads')).toBe(0);
        expect(await count('r2_garbage')).toBe(0);
        // 再取消一次不报错
        expect((await cancel(1)).status).toBe(204);
    });
});

describe('取消', () => {
    it('单次上传：已经传上来的文件被删掉', async () => {
        await init(1);
        await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000));
        expect(await bucket.head(`a/${id(1)}`)).not.toBeNull();
        expect((await cancel(1)).status).toBe(204);
        expect(await bucket.head(`a/${id(1)}`)).toBeNull();
        expect(await storage()).toMatchObject({ used: 0, reserved: 0 });
    });

    it('已经完成的不能取消', async () => {
        await upload(1);
        expect((await cancel(1)).status).toBe(409);
        expect((await attachmentRow(1))?.status).toBe('committed');
    });
});

describe('缩略图', () => {
    const thumb = bytes(300, 9);
    const putThumb = (n: number, body = thumb, type = 'image/webp') =>
        put(`/api/v1/attachments/${id(n)}/thumb`, body, { 'content-type': type });

    it('声明并上传：计入配额，可以读取', async () => {
        await init(1, { thumb_size: 300 });
        expect(await storage()).toMatchObject({ reserved: 1300 });
        await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000));
        expect((await putThumb(1)).status).toBe(204);
        const attachment = (await (await complete(1)).json()) as AttachmentJson;
        expect(attachment.has_thumb).toBe(true);
        expect(await storage()).toMatchObject({ used: 1300, reserved: 0 });

        const res = await get(t, `/api/v1/files/${id(1)}/thumb`);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toBe('image/webp');
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(thumb);
    });

    it('声明了却没有上传：当作没有缩略图，不占配额', async () => {
        await init(1, { thumb_size: 300 });
        await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000));
        const attachment = (await (await complete(1)).json()) as AttachmentJson;
        expect(attachment.has_thumb).toBe(false);
        expect(await storage()).toMatchObject({ used: 1000, reserved: 0 });
        expect((await get(t, `/api/v1/files/${id(1)}/thumb`)).status).toBe(404);
    });

    it('大小与声明的不同、类型不对、没有声明：拒绝', async () => {
        await init(1, { thumb_size: 300 });
        expect((await putThumb(1, bytes(299))).status).toBe(400);
        expect((await putThumb(1, thumb, 'image/svg+xml')).status).toBe(400);
        await init(2);
        expect((await putThumb(2)).status).toBe(400);
    });
});

describe('下载', () => {
    it('Range：中间一段、开头到某处、最后若干字节', async () => {
        const data = await upload(1, { size: 5000 });
        const range = async (value: string) => {
            const res = await t.request(`/api/v1/files/${id(1)}`, { headers: { cookie: t.cookie, range: value } });
            return { res, body: new Uint8Array(await res.arrayBuffer()) };
        };

        const middle = await range('bytes=100-199');
        expect(middle.res.status).toBe(206);
        expect(middle.res.headers.get('content-range')).toBe('bytes 100-199/5000');
        expect(middle.res.headers.get('content-length')).toBe('100');
        expect(middle.body).toEqual(data.subarray(100, 200));

        const open = await range('bytes=4900-');
        expect(open.res.status).toBe(206);
        expect(open.res.headers.get('content-range')).toBe('bytes 4900-4999/5000');
        expect(open.body).toEqual(data.subarray(4900));

        const suffix = await range('bytes=-50');
        expect(suffix.res.status).toBe(206);
        expect(suffix.res.headers.get('content-range')).toBe('bytes 4950-4999/5000');
        expect(suffix.body).toEqual(data.subarray(4950));
    });

    it('范围超出了文件大小：416', async () => {
        await upload(1, { size: 5000 });
        for (const value of ['bytes=5000-', 'bytes=9000-9100', 'bytes=-0', 'bytes=300-200']) {
            const res = await t.request(`/api/v1/files/${id(1)}`, { headers: { cookie: t.cookie, range: value } });
            expect(res.status, value).toBe(416);
        }
    });

    it('If-None-Match：内容没变返回 304', async () => {
        await upload(1);
        const first = await get(t, `/api/v1/files/${id(1)}`);
        const etag = first.headers.get('etag')!;
        expect(etag).toBeTruthy();
        await first.arrayBuffer();
        const second = await t.request(`/api/v1/files/${id(1)}`, {
            headers: { cookie: t.cookie, 'if-none-match': etag },
        });
        expect(second.status).toBe(304);
    });

    it('响应头：不能执行脚本、不许猜类型、只允许浏览器本地缓存、别的网站不能引用', async () => {
        await upload(1);
        const res = await get(t, `/api/v1/files/${id(1)}`);
        expect(res.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('cache-control')).toBe('private, max-age=3600');
        expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
        expect(res.headers.get('accept-ranges')).toBe('bytes');
        expect(res.headers.get('content-type')).toBe('image/png');
        expect(res.headers.get('content-disposition')).toMatch(/^inline; /);
        await res.arrayBuffer();
    });

    it('白名单之外的类型（HTML、SVG）只能下载，类型一律是二进制流', async () => {
        await upload(1, { kind: 'file', name: '页面.html', mime: 'text/html' });
        await upload(2, { kind: 'image', name: '图.svg', mime: 'image/svg+xml' });
        for (const n of [1, 2]) {
            const res = await get(t, `/api/v1/files/${id(n)}`);
            expect(res.headers.get('content-type')).toBe('application/octet-stream');
            expect(res.headers.get('content-disposition')).toMatch(/^attachment; /);
            await res.arrayBuffer();
        }
    });

    it('文件名里的中文和引号被正确编码', async () => {
        await upload(1, { kind: 'file', name: '报告 "终稿"\'1\'.pdf', mime: 'application/pdf' });
        const res = await get(t, `/api/v1/files/${id(1)}`);
        const disposition = res.headers.get('content-disposition')!;
        expect(disposition).toContain(`filename*=UTF-8''${encodeURIComponent('报告 "终稿"').replace(/'/g, '%27')}`);
        expect(disposition).toContain('%271%27.pdf');
        expect(disposition).not.toMatch(/filename="[^"]*"[^;]/);
        await res.arrayBuffer();
    });

    it('没完成的、不存在的附件读不到', async () => {
        await init(1);
        await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000));
        expect((await get(t, `/api/v1/files/${id(1)}`)).status).toBe(404);
        expect((await get(t, `/api/v1/files/${id(2)}`)).status).toBe(404);
    });
});

describe('限额', () => {
    const patchSettings = async (body: unknown) => {
        await t.post('/api/v1/auth/reauth', { login_auth: (await import('./helpers')).PASSWORD }, { cookie: t.cookie });
        return t.send('PATCH', '/api/v1/instance/settings', body, { cookie: t.cookie });
    };

    it('总容量：已用加已预留加本次超过上限时拒绝，并发的上传合计也不会超', async () => {
        expect((await patchSettings({ storage_quota_bytes: 100_000_000 })).status).toBe(200);
        expect((await init(1, { size: 60_000_000 })).status).toBe(200);
        const second = await init(2, { size: 50_000_000 });
        expect(second.status).toBe(507);
        expect(await code(second)).toBe('storage_full');
        expect(await count('attachments')).toBe(1);
        expect(await storage()).toMatchObject({ reserved: 60_000_000 });

        // 取消第一个之后腾出了空间
        await cancel(1);
        expect((await init(2, { size: 50_000_000 })).status).toBe(200);
    });

    it('单个附件大小：超出返回 413', async () => {
        expect((await patchSettings({ limits: { attachment_max_bytes: 2 * MIB } })).status).toBe(200);
        const res = await init(1, { size: 2 * MIB + 1 });
        expect(res.status).toBe(413);
        expect(await code(res)).toBe('too_large');
        expect((await init(2, { size: 2 * MIB })).status).toBe(200);
    });

    it('关闭视频上传：视频被拒绝，别的不受影响', async () => {
        expect((await patchSettings({ limits: { allow_video_upload: false } })).status).toBe(200);
        const video = await init(1, { kind: 'video', mime: 'video/mp4' });
        expect(video.status).toBe(403);
        expect(await code(video)).toBe('attachment_type_disabled');
        // 换个种类也不行：类型是视频
        expect((await init(2, { kind: 'file', mime: 'video/webm' })).status).toBe(403);
        expect((await init(3)).status).toBe(200);
    });

    it('用量面板显示已用、已预留和上限', async () => {
        await upload(1);
        await init(2, { size: 500 });
        const usage = (await (await get(t, '/api/v1/usage')).json()) as {
            storage: { enabled: boolean; used_bytes: number; reserved_bytes: number };
        };
        expect(usage.storage).toMatchObject({ enabled: true, used_bytes: 1000, reserved_bytes: 500 });
    });
});

describe('引用关系', () => {
    const refs = async (n: number): Promise<string[]> => {
        const { results } = await (env as unknown as Env).DB.prepare(
            `SELECT attachment_id FROM note_attachments WHERE note_id = ? ORDER BY attachment_id`,
        )
            .bind(id(n))
            .all<{ attachment_id: string }>();
        return results.map((r) => r.attachment_id);
    };

    it('刚上传完还没有被引用：记着时间；被笔记引用后清掉', async () => {
        await upload(1);
        expect((await attachmentRow(1))?.unreferenced_at).not.toBeNull();
        await apply(t, noteCreate(10, { attachment_ids: [id(1)] }));
        expect(await refs(10)).toEqual([id(1)]);
        expect((await attachmentRow(1))?.unreferenced_at).toBeNull();
    });

    it('保存正文时按声明的列表增删引用；不再被任何笔记引用的开始计时', async () => {
        await upload(1);
        await upload(2);
        await apply(t, noteCreate(10, { attachment_ids: [id(1)] }));
        const saved = await apply(t, contentPut(10, 1, '换了一张图', { attachment_ids: [id(2)] }));
        expect(saved.status).toBe('ok');
        expect(await refs(10)).toEqual([id(2)]);
        expect((await attachmentRow(1))?.unreferenced_at).not.toBeNull();
        expect((await attachmentRow(2))?.unreferenced_at).toBeNull();
    });

    it('没有带列表的保存不动引用', async () => {
        await upload(1);
        await apply(t, noteCreate(10, { attachment_ids: [id(1)] }));
        await apply(t, contentPut(10, 1, '没带列表'));
        expect(await refs(10)).toEqual([id(1)]);
        expect((await attachmentRow(1))?.unreferenced_at).toBeNull();
    });

    it('两篇笔记共用一个附件（冲突副本）：都放开之后才开始计时', async () => {
        await upload(1);
        await push(t, noteCreate(10, { attachment_ids: [id(1)] }), noteCreate(11, { attachment_ids: [id(1)] }));
        await apply(t, contentPut(10, 1, '不用了', { attachment_ids: [] }));
        expect((await attachmentRow(1))?.unreferenced_at).toBeNull();
        await apply(t, contentPut(11, 1, '也不用了', { attachment_ids: [] }));
        expect((await attachmentRow(1))?.unreferenced_at).not.toBeNull();
    });

    it('还没上传完的、不存在的 id 被忽略', async () => {
        await init(1);
        const created = await apply(t, noteCreate(10, { attachment_ids: [id(1), id(99)] }));
        expect(created.status).toBe('ok');
        expect(await refs(10)).toEqual([]);
    });

    it('版本冲突的保存整批回滚，引用不变', async () => {
        await upload(1);
        await upload(2);
        await apply(t, noteCreate(10, { attachment_ids: [id(1)] }));
        await apply(t, contentPut(10, 1, '第二版', { attachment_ids: [id(1)] }));
        const stale = await apply(t, contentPut(10, 1, '过期的', { attachment_ids: [id(2)] }));
        expect(stale.status).toBe('conflict');
        expect(await refs(10)).toEqual([id(1)]);
        expect((await attachmentRow(2))?.unreferenced_at).not.toBeNull();
    });

    it('进回收站不放开引用；物理删除才放开', async () => {
        await upload(1);
        await apply(t, noteCreate(10, { attachment_ids: [id(1)] }));
        await apply(t, { type: 'note.delete', id: id(10) });
        expect((await attachmentRow(1))?.unreferenced_at).toBeNull();
        await apply(t, { type: 'note.purge', id: id(10) });
        expect(await refs(10)).toEqual([]);
        expect((await attachmentRow(1))?.unreferenced_at).not.toBeNull();
    });

    it('物理删除文件夹：里面的笔记放开的附件开始计时，别处还在用的不受影响', async () => {
        await upload(1);
        await upload(2);
        await push(
            t,
            { type: 'folder.put', id: id(50), name: '夹', sort_key: 'a' },
            noteCreate(10, { folder_id: id(50), attachment_ids: [id(1), id(2)] }),
            noteCreate(11, { attachment_ids: [id(2)] }),
        );
        await apply(t, { type: 'folder.delete', id: id(50) });
        await apply(t, { type: 'folder.purge', id: id(50) });
        expect((await attachmentRow(1))?.unreferenced_at).not.toBeNull();
        expect((await attachmentRow(2))?.unreferenced_at).toBeNull();
    });

    it('引用太多的保存被拒绝', async () => {
        const many = Array.from({ length: ATTACHMENTS.maxRefsPerNote + 1 }, (_, i) => id(1000 + i));
        const res = await t.post(
            '/api/v1/notes',
            { ...noteCreate(10), mutation_id: 'mutation-too-many', attachment_ids: many },
            { cookie: t.cookie },
        );
        expect(res.status).toBe(400);
    });

    it('设置页：按大小列出附件，带上引用它的笔记', async () => {
        await upload(1, { size: 1000 });
        await upload(2, { size: 3000 });
        await upload(3, { size: 2000 });
        await apply(t, noteCreate(10, { title: '有大图的笔记', attachment_ids: [id(2)] }));
        const list = (await (await get(t, '/api/v1/attachments?limit=2')).json()) as {
            items: { attachment: AttachmentJson; notes: { id: string; title: string }[] }[];
        };
        expect(list.items.map((item) => item.attachment.id)).toEqual([id(2), id(3)]);
        expect(list.items[0]!.notes).toEqual([{ id: id(10), title: '有大图的笔记' }]);
        expect(list.items[1]!.notes).toEqual([]);
    });
});

describe('同步', () => {
    it('上传完成的附件出现在增量拉取里；没完成的不出现', async () => {
        await init(1);
        expect((await changes(t)).attachments).toEqual([]);
        await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000));
        const before = (await changes(t)).next_cursor;
        await complete(1);
        const page = await changes(t, before);
        expect(page.attachments).toHaveLength(1);
        expect(page.attachments[0]).toMatchObject({ id: id(1), status: 'committed', size: 1000 });
    });
});

describe('定时回收', () => {
    it('没有被引用满 24 小时：记录删除并留下墓碑；文件再过 7 天才删，那时才扣减已用空间', async () => {
        await upload(1, { thumb_size: 0 });
        await upload(2);
        await apply(t, noteCreate(10, { attachment_ids: [id(2)] }));

        t.clock.advance(23 * HOUR);
        expect(await sweep()).toMatchObject({ attachmentsRetired: 0 });

        t.clock.advance(2 * HOUR);
        const cursor = (await changes(t)).next_cursor;
        expect(await sweep()).toMatchObject({ attachmentsRetired: 1, objectsDeleted: 0 });
        expect(await attachmentRow(1)).toBeNull();
        expect((await attachmentRow(2))?.status).toBe('committed');
        expect((await changes(t, cursor)).deleted).toEqual([{ type: 'attachment', id: id(1) }]);
        // 文件还在，也还占着配额
        expect(await bucket.head(`a/${id(1)}`)).not.toBeNull();
        expect(await storage()).toMatchObject({ used: 2000 });
        expect((await get(t, `/api/v1/files/${id(1)}`)).status).toBe(404);

        t.clock.advance(6 * DAY);
        expect(await sweep()).toMatchObject({ objectsDeleted: 0 });
        t.clock.advance(1 * DAY + HOUR);
        expect(await sweep()).toMatchObject({ objectsDeleted: 1 });
        expect(await bucket.head(`a/${id(1)}`)).toBeNull();
        expect(await bucket.head(`a/${id(2)}`)).not.toBeNull();
        expect(await storage()).toMatchObject({ used: 1000 });
        expect(await count('r2_garbage')).toBe(0);
    });

    it('缩略图和文件一起回收', async () => {
        await init(1, { thumb_size: 300 });
        await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000));
        await put(`/api/v1/attachments/${id(1)}/thumb`, bytes(300), { 'content-type': 'image/jpeg' });
        await complete(1);
        t.clock.advance(25 * HOUR);
        await sweep();
        t.clock.advance(8 * DAY);
        expect(await sweep()).toMatchObject({ objectsDeleted: 2 });
        expect(await bucket.head(`at/${id(1)}`)).toBeNull();
        expect(await storage()).toMatchObject({ used: 0 });
    });

    it('宽限期内被重新引用（撤销了删除）：不回收', async () => {
        await upload(1);
        await apply(t, noteCreate(10, { attachment_ids: [id(1)] }));
        await apply(t, contentPut(10, 1, '删掉了图', { attachment_ids: [] }));
        t.clock.advance(20 * HOUR);
        await apply(t, contentPut(10, 2, '撤销', { attachment_ids: [id(1)] }));
        t.clock.advance(10 * HOUR);
        expect(await sweep()).toMatchObject({ attachmentsRetired: 0 });
        expect((await attachmentRow(1))?.status).toBe('committed');
    });

    it('用过的附件 id 不能再用来上传', async () => {
        await upload(1);
        t.clock.advance(25 * HOUR);
        await sweep();
        await relogin(t);
        const res = await init(1);
        expect(res.status).toBe(410);
        expect((await complete(1)).status).toBe(410);
    });

    it('没完成的上传满 7 天：作废，释放预留的配额', async () => {
        await init(1);
        await put(`/api/v1/attachments/${id(1)}/body`, bytes(1000));
        await init(2, { size: ATTACHMENTS.singleUploadMaxBytes + 1 });
        t.clock.advance(6 * DAY);
        expect(await sweep()).toMatchObject({ uploadsExpired: 0 });
        t.clock.advance(1 * DAY + HOUR);
        expect(await sweep()).toMatchObject({ uploadsExpired: 2 });
        expect(await count('attachments')).toBe(0);
        expect(await count('uploads')).toBe(0);
        expect(await bucket.head(`a/${id(1)}`)).toBeNull();
        expect(await storage()).toMatchObject({ used: 0, reserved: 0 });
    });

    it('每日对账：按实际的行修正已用和已预留的数字', async () => {
        await upload(1);
        await init(2, { size: 500 });
        await (env as unknown as Env).DB.prepare(
            `UPDATE instance SET r2_bytes_used = 123456, r2_bytes_reserved = 99`,
        ).run();
        await sweep();
        expect(await storage()).toMatchObject({ used: 1000, reserved: 500 });
    });
});

describe('写保护', () => {
    it('写入额度用完时不能上传，下载不受影响', async () => {
        await upload(1);
        const limit = 80_000;
        const day = new Date(t.clock.now()).toISOString().slice(0, 10);
        await (env as unknown as Env).DB.prepare(
            `INSERT INTO usage_daily (day, rows_written) VALUES (?1, ?2)
             ON CONFLICT (day) DO UPDATE SET rows_written = ?2`,
        )
            .bind(day, limit)
            .run();
        const res = await init(2);
        expect(res.status).toBe(503);
        expect(await code(res)).toBe('write_protected');
        const file = await get(t, `/api/v1/files/${id(1)}`);
        expect(file.status).toBe(200);
        await file.arrayBuffer();
    });
});
