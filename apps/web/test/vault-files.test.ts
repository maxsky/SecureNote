// 私密附件在一次解锁期间的解密副本（app/features/vault/core/vault-files.ts）：
// 从密文的元数据解出文件名和类型，下载密文、解密、生成 Blob URL；地址的共用和释放；上锁时全部失效。
// 加密包是真的；下载、生成地址和计时器是假的。
import { generateVaultKey } from '@securenote/crypto';
import { describe, expect, it, vi } from 'vitest';
import { expectSameBytes } from './bytes';
import type { SealedUpload } from '../app/features/attachments/core/upload';
import * as codec from '../app/features/attachments/core/vault-attachments';
import type { SealedAttachment, VaultContext } from '../app/features/attachments/core/vault-attachments';
import { ApiError, CLIENT_ERROR } from '../app/features/shell/core/api';
import { VAULT_FILE_IDLE_MS, VaultFiles } from '../app/features/vault/core/vault-files';

const ID = '00000000-0000-7000-8000-000000000a01';
const OTHER = '00000000-0000-7000-8000-000000000a02';
const MIB = 1024 * 1024;

function bytes(length: number, seed = 0): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = (i * 31 + seed + Math.floor(i / 251)) % 256;
    return out;
}

const codeOf = (error: unknown): string | null => (error instanceof ApiError ? error.code : null);

/** 把一个文件加密成服务端会存的样子。 */
async function seal(
    context: VaultContext,
    id: string,
    file: File,
    thumb: Blob | null = null,
): Promise<{ sealed: SealedAttachment; upload: SealedUpload }> {
    const upload = await codec.createSealer(context)(file, id, {
        thumb,
        width: thumb ? 640 : null,
        height: thumb ? 480 : null,
        durationMs: null,
    });
    return {
        upload,
        sealed: { id, meta_enc: upload.metaEnc, wrapped_dek: upload.wrappedDek, nonce_prefix: upload.noncePrefix },
    };
}

async function setup(options: { idleMs?: number } = {}) {
    const context: VaultContext = { vaultKey: generateVaultKey(), instanceId: 'instance-1', vkId: 'vk-1' };
    /** 私密流里有的附件 */
    const known = new Map<string, SealedAttachment>();
    /** 服务端存着的密文 */
    const stored = new Map<string, Blob>();
    const urls = new Map<string, Blob>();
    const revoked: string[] = [];
    const timers = new Map<number, () => void>();
    let nextTimer = 1;
    let nextUrl = 1;
    const download = vi.fn(
        async (id: string, variant: 'body' | 'thumb', onProgress?: (l: number, t: number) => void) => {
            const blob = stored.get(`${variant}:${id}`);
            if (!blob) throw new ApiError('not_found', 404, '不存在');
            onProgress?.(blob.size / 2, blob.size);
            onProgress?.(blob.size, blob.size);
            return blob;
        },
    );
    const refresh = vi.fn(async () => undefined);
    const files = new VaultFiles({
        context,
        sealed: (id) => known.get(id) ?? null,
        refresh,
        download,
        codec: async () => codec,
        createUrl: (blob) => {
            const url = `blob:test/${nextUrl++}`;
            urls.set(url, blob);
            return url;
        },
        revokeUrl: (url) => {
            revoked.push(url);
            urls.delete(url);
        },
        setTimer: (callback) => {
            timers.set(nextTimer, callback);
            return nextTimer++;
        },
        clearTimer: (timer) => void timers.delete(timer as number),
        ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
    });

    /** 往「服务端」放一个附件，并让它出现在私密流里 */
    async function put(id: string, file: File, thumb: Blob | null = null) {
        const { sealed, upload } = await seal(context, id, file, thumb);
        known.set(id, sealed);
        stored.set(`body:${id}`, upload.body);
        if (upload.thumb) stored.set(`thumb:${id}`, upload.thumb);
        return { sealed, upload };
    }
    /** 到点了：把登记的计时器都跑一遍 */
    const fireTimers = () => {
        for (const [id, callback] of [...timers]) {
            timers.delete(id);
            callback();
        }
    };
    return { context, files, known, stored, urls, revoked, timers, download, refresh, put, fireTimers };
}

const IMAGE = () => new File([bytes(5000, 7)], '化验单.png', { type: 'image/png' });

describe('显示：下载密文、解密、生成 Blob URL', () => {
    it('得到的地址指向解密后的原文件，类型取自加密的元数据；元数据里有文件名和大小', async () => {
        const t = await setup();
        await t.put(ID, IMAGE());

        expect(await t.files.info(ID)).toMatchObject({ name: '化验单.png', mime: 'image/png', size: 5000 });
        const resolved = await t.files.resolve(ID);
        expect(resolved.url).toBe('blob:test/1');
        const plain = t.urls.get(resolved.url)!;
        expect(plain.type).toBe('image/png');
        expect(new Uint8Array(await plain.arrayBuffer())).toEqual(bytes(5000, 7));
        expect(t.download).toHaveBeenCalledExactlyOnceWith(ID, 'body', expect.any(Function));
        // 下载的是密文：和原文件不一样大（每块多 16 字节的认证标签）
        expect(t.stored.get(`body:${ID}`)!.size).toBe(5000 + 16);
    });

    it('跨多个分块的大文件：逐块解密，进度从下载走到解密完成', async () => {
        const t = await setup();
        const data = bytes(2 * MIB + 123, 3);
        await t.put(ID, new File([data], '录像.mp4', { type: 'video/mp4' }));
        const seen: number[] = [];
        const resolved = await t.files.resolve(ID, 'body', (ratio) => seen.push(ratio));
        expectSameBytes(new Uint8Array(await t.urls.get(resolved.url)!.arrayBuffer()), data);
        expect(seen.length).toBeGreaterThanOrEqual(4);
        expect([...seen].sort((a, b) => a - b)).toEqual(seen);
        expect(seen.at(-1)).toBe(1);
        expect(seen[0]).toBeLessThan(0.7);
    });

    it('缩略图单独下载、单独解密；没有缩略图的附件取不到', async () => {
        const t = await setup();
        const thumb = new Blob([bytes(300, 9)], { type: 'image/webp' });
        await t.put(ID, new File([bytes(4000)], '片段.mp4', { type: 'video/mp4' }), thumb);
        await t.put(OTHER, IMAGE());

        const poster = await t.files.resolve(ID, 'thumb');
        const plain = t.urls.get(poster.url)!;
        expect(plain.type).toBe('image/webp');
        expect(new Uint8Array(await plain.arrayBuffer())).toEqual(bytes(300, 9));
        expect(t.download).toHaveBeenCalledExactlyOnceWith(ID, 'thumb');

        expect(codeOf(await t.files.resolve(OTHER, 'thumb').catch((e: unknown) => e))).toBe('not_found');
        expect(t.download).toHaveBeenCalledTimes(1);
    });

    it('file()：解密出带着文件名和类型的原文件（移出私密笔记本、点文件卡片下载时用）', async () => {
        const t = await setup();
        await t.put(ID, new File([bytes(999, 2)], '合同.pdf', { type: 'application/pdf' }));
        const file = await t.files.file(ID);
        expect(file.name).toBe('合同.pdf');
        expect(file.type).toBe('application/pdf');
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes(999, 2));
        // 不留地址
        expect(t.urls.size).toBe(0);
    });

    it('还不认识的附件（刚在别的设备上传完）：把私密流再拉一次；拉了还没有就是不存在', async () => {
        const t = await setup();
        const { sealed, upload } = await seal(t.context, ID, IMAGE());
        t.stored.set(`body:${ID}`, upload.body);
        t.refresh.mockImplementationOnce(async () => void t.known.set(ID, sealed));
        expect((await t.files.resolve(ID)).url).toBe('blob:test/1');
        expect(t.refresh).toHaveBeenCalledTimes(1);

        expect(codeOf(await t.files.resolve(OTHER).catch((e: unknown) => e))).toBe('not_found');
        expect(t.refresh).toHaveBeenCalledTimes(2);
        // 失败的不留痕迹：之后同步下来了就能用
        await t.put(OTHER, IMAGE());
        expect((await t.files.resolve(OTHER)).url).toBe('blob:test/2');
    });

    it('密文被改过、元数据不属于这个位置：按「无法解密」失败，不给出任何地址', async () => {
        const t = await setup();
        const { upload } = await t.put(ID, IMAGE());
        const cipher = new Uint8Array(await upload.body.arrayBuffer());
        cipher[100]! ^= 1;
        t.stored.set(`body:${ID}`, new Blob([cipher]));
        expect(codeOf(await t.files.resolve(ID).catch((e: unknown) => e))).toBe(CLIENT_ERROR.undecryptable);

        // 把另一个附件的元数据安到这个 id 上
        const { sealed } = await seal(t.context, OTHER, IMAGE());
        t.known.set(OTHER.replace('a02', 'a03'), { ...sealed, id: OTHER.replace('a02', 'a03') });
        expect(codeOf(await t.files.info(OTHER.replace('a02', 'a03')).catch((e: unknown) => e))).toBe(
            CLIENT_ERROR.undecryptable,
        );
        expect(t.urls.size).toBe(0);
    });
});

describe('地址的共用和释放', () => {
    it('同一个附件被几处用到：只下载、解密一次，共用一个地址', async () => {
        const t = await setup();
        await t.put(ID, IMAGE());
        const [a, b] = await Promise.all([t.files.resolve(ID), t.files.resolve(ID)]);
        const c = await t.files.resolve(ID);
        expect(new Set([a.url, b.url, c.url]).size).toBe(1);
        expect(t.download).toHaveBeenCalledTimes(1);
        expect(t.files.liveUrls).toBe(1);
    });

    it('都不用了之后过一会儿才释放；期间又用到的话接着用，不重新下载', async () => {
        const t = await setup();
        await t.put(ID, IMAGE());
        const a = await t.files.resolve(ID);
        const b = await t.files.resolve(ID);
        a.release();
        expect(t.timers.size).toBe(0);
        b.release();
        // 重复释放不算数
        b.release();
        expect(t.timers.size).toBe(1);
        expect(t.revoked).toEqual([]);

        // Markdown 的预览换掉了那一块，马上又画出来
        const again = await t.files.resolve(ID);
        expect(again.url).toBe(a.url);
        expect(t.timers.size).toBe(0);
        expect(t.download).toHaveBeenCalledTimes(1);

        again.release();
        t.fireTimers();
        expect(t.revoked).toEqual([a.url]);
        expect(t.files.liveUrls).toBe(0);
        // 释放之后再要：重新下载、解密，是一个新的地址
        expect((await t.files.resolve(ID)).url).toBe('blob:test/2');
        expect(t.download).toHaveBeenCalledTimes(2);
    });

    it('默认留一分钟', async () => {
        const waits: number[] = [];
        const t = await setup();
        const files = new VaultFiles({
            context: t.context,
            sealed: (id) => t.known.get(id) ?? null,
            refresh: async () => undefined,
            download: t.download,
            codec: async () => codec,
            createUrl: () => 'blob:test/x',
            revokeUrl: () => undefined,
            setTimer: (_callback, ms) => waits.push(ms),
            clearTimer: () => undefined,
        });
        await t.put(ID, IMAGE());
        (await files.resolve(ID)).release();
        expect(waits).toEqual([VAULT_FILE_IDLE_MS]);
        expect(VAULT_FILE_IDLE_MS).toBe(60_000);
    });

    it('刚传上去的附件：拿着原文件直接显示，不下载；密文的元数据不用等同步', async () => {
        const t = await setup();
        const file = IMAGE();
        const { sealed, upload } = await seal(t.context, ID, file);
        // 私密流里还没有它
        t.files.adopt(sealed, file);
        const resolved = await t.files.resolve(ID);
        expect(t.urls.get(resolved.url)).toBe(file);
        expect(t.download).not.toHaveBeenCalled();
        expect(t.refresh).not.toHaveBeenCalled();
        expect((await t.files.info(ID)).name).toBe('化验单.png');

        // 地址释放之后原文件也不留了：下次走下载、解密
        t.stored.set(`body:${ID}`, upload.body);
        resolved.release();
        t.fireTimers();
        const later = await t.files.resolve(ID);
        expect(t.download).toHaveBeenCalledTimes(1);
        expect(new Uint8Array(await t.urls.get(later.url)!.arrayBuffer())).toEqual(bytes(5000, 7));
    });
});

describe('上锁', () => {
    it('全部地址失效，等着释放的也一样；之后的任何调用都按「未解锁」失败', async () => {
        const t = await setup();
        await t.put(ID, IMAGE(), new Blob([bytes(64)], { type: 'image/webp' }));
        await t.put(OTHER, IMAGE());
        const body = await t.files.resolve(ID);
        const thumb = await t.files.resolve(ID, 'thumb');
        const idle = await t.files.resolve(OTHER);
        idle.release();
        expect(t.files.liveUrls).toBe(3);

        t.files.close();
        expect([...t.revoked].sort()).toEqual([body.url, thumb.url, idle.url].sort());
        expect(t.urls.size).toBe(0);
        expect(t.files.liveUrls).toBe(0);
        expect(t.timers.size).toBe(0);
        // 上锁之后编辑器才来释放：没有关系
        body.release();
        thumb.release();
        t.fireTimers();
        expect(t.revoked).toHaveLength(3);

        for (const call of [() => t.files.resolve(ID), () => t.files.info(ID), () => t.files.file(ID)]) {
            expect(codeOf(await call().catch((e: unknown) => e))).toBe('vault_locked');
        }
        expect(t.urls.size).toBe(0);
    });

    it('正解密到一半时上锁：这一次按「未解锁」失败，不留下地址', async () => {
        const t = await setup();
        await t.put(ID, IMAGE());
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        t.download.mockImplementationOnce(async (id, variant) => {
            await gate;
            return t.stored.get(`${variant}:${id}`)!;
        });
        const pending = t.files.resolve(ID).catch((e: unknown) => e);
        await Promise.resolve();
        t.files.close();
        release();
        expect(codeOf(await pending)).toBe('vault_locked');
        expect(t.urls.size).toBe(0);
        expect(t.files.liveUrls).toBe(0);
    });

    it('上锁时解出来的密钥清零', async () => {
        const t = await setup();
        const { sealed } = await t.put(ID, IMAGE());
        const opened = await codec.openAttachment(t.context, sealed);
        // 同一个密文解出来的是同一把密钥：拿它的值对照
        const expected = new Uint8Array(opened.dek);
        const spy = vi.spyOn(codec, 'openAttachment');
        await t.files.info(ID);
        const held = (await spy.mock.results[0]!.value) as { dek: Uint8Array };
        expect(held.dek).toEqual(expected);
        t.files.close();
        expect(held.dek).toEqual(new Uint8Array(32));
        spy.mockRestore();
    });
});
