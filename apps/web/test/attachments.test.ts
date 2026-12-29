// 上传一个文件的流程：限额检查、单次与分片、续传、断网重试、失败后的清理、进度。
import type { Attachment, AttachmentInit, UploadSession } from '@securenote/api-contract';
import { describe, expect, it, vi } from 'vitest';
import type { AttachmentsGateway } from '../app/features/attachments/core/attachments.gateway';
import { describeUploadError } from '../app/features/attachments/core/texts';
import {
    kindOf,
    PART_CONCURRENCY,
    RETRY_DELAYS_MS,
    type UploadDeps,
    uploadFile,
    UploadRejected,
} from '../app/features/attachments/core/upload';
import { ApiError, CLIENT_ERROR } from '../app/features/shell/core/api';

const MIB = 1024 * 1024;
const PART = 8 * MIB;

/** 一个只有大小、没有真实内容的文件：分片上传的测试不需要真的分配几十兆内存。 */
function fakeFile(size: number, name = '文件.bin', type = 'application/octet-stream'): File {
    const slice = (start: number, end: number) => ({ size: end - start, start, end, type }) as unknown as Blob;
    return { size, name, type, slice } as unknown as File;
}

const network = () => new ApiError(CLIENT_ERROR.network, 0, '');

function setup(options: { completed?: number[]; limits?: UploadDeps['limits'] } = {}) {
    const calls: string[] = [];
    const inits: AttachmentInit[] = [];
    const parts: { part: number; size: number; start: number }[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    let online = true;
    const sleeps: number[] = [];
    /** 每个分片的上传由它决定结果，默认成功 */
    let onPart: (part: number, attempt: number) => Promise<void> = async () => undefined;
    const attempts = new Map<number, number>();

    const attachmentOf = (init: AttachmentInit, status: 'pending' | 'committed'): Attachment => ({
        id: init.id,
        kind: init.kind,
        status,
        size: init.size,
        name: init.name ?? '',
        mime: init.mime ?? '',
        width: init.width ?? null,
        height: init.height ?? null,
        duration_ms: init.duration_ms ?? null,
        sha256: init.sha256 ?? null,
        has_thumb: false,
        created_at: 0,
        change_seq: status === 'committed' ? 5 : 0,
    });
    const sessionOf = (init: AttachmentInit, completed: number[]): UploadSession => {
        const multipart = init.size > 16 * MIB;
        return {
            attachment: attachmentOf(init, 'pending'),
            upload: {
                mode: multipart ? 'multipart' : 'single',
                part_size: multipart ? PART : init.size,
                total_parts: multipart ? Math.ceil(init.size / PART) : 1,
                completed_parts: completed,
                expires_at: 0,
            },
        };
    };

    const gateway: AttachmentsGateway = {
        init: vi.fn(async (body) => {
            calls.push('init');
            inits.push(body);
            return sessionOf(body, options.completed ?? []);
        }),
        getUpload: vi.fn(async () => {
            calls.push('getUpload');
            return sessionOf(inits[0]!, []);
        }),
        putBody: vi.fn(async (_id, body, track) => {
            calls.push('body');
            track?.onProgress?.(body.size / 2);
            track?.onProgress?.(body.size);
        }),
        putPart: vi.fn(async (_id, part, body, track) => {
            const attempt = (attempts.get(part) ?? 0) + 1;
            attempts.set(part, attempt);
            inFlight++;
            maxInFlight = Math.max(maxInFlight, inFlight);
            try {
                track?.onProgress?.(body.size / 2);
                await Promise.resolve();
                await onPart(part, attempt);
                parts.push({ part, size: body.size, start: (body as unknown as { start: number }).start });
            } finally {
                inFlight--;
            }
        }),
        putThumb: vi.fn(async () => void calls.push('thumb')),
        complete: vi.fn(async () => {
            calls.push('complete');
            return attachmentOf(inits[0]!, 'committed');
        }),
        cancel: vi.fn(async () => void calls.push('cancel')),
        listLargest: vi.fn(async () => []),
        restore: vi.fn(),
    };

    const deps: UploadDeps = {
        gateway,
        newId: () => '00000000-0000-7000-8000-000000000001',
        limits: options.limits ?? (async () => ({ attachment_max_bytes: 2048 * MIB, allow_video_upload: true })),
        hash: vi.fn(async () => 'hash'),
        inspect: vi.fn(async () => ({ thumb: null, width: null, height: null, durationMs: null })),
        sleep: async (ms) => void sleeps.push(ms),
        isOnline: () => online,
        waitOnline: vi.fn(async () => {
            online = true;
        }),
    };

    return {
        gateway,
        deps,
        calls,
        inits,
        parts,
        sleeps,
        attempts,
        maxInFlight: () => maxInFlight,
        setOnline: (value: boolean) => (online = value),
        onPart: (next: typeof onPart) => (onPart = next),
    };
}

describe('附件的种类', () => {
    it('浏览器能直接显示或播放的才算图片、视频、音频，其余都是普通文件', () => {
        expect(kindOf('image/png')).toBe('image');
        expect(kindOf('IMAGE/JPEG')).toBe('image');
        expect(kindOf('video/mp4')).toBe('video');
        expect(kindOf('audio/mpeg')).toBe('audio');
        // 可以内嵌脚本，或者浏览器显示不了
        expect(kindOf('image/svg+xml')).toBe('file');
        expect(kindOf('image/heic')).toBe('file');
        expect(kindOf('video/quicktime')).toBe('file');
        expect(kindOf('application/pdf')).toBe('file');
        expect(kindOf('')).toBe('file');
    });
});

describe('上传之前的检查', () => {
    it('超过单个附件的上限：不发任何请求', async () => {
        const t = setup({ limits: async () => ({ attachment_max_bytes: MIB, allow_video_upload: true }) });
        const error = await uploadFile(fakeFile(MIB + 1), t.deps).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(UploadRejected);
        expect((error as UploadRejected).reason).toBe('too_large');
        expect(t.calls).toEqual([]);
        expect(describeUploadError(error, 'a.bin')).toContain('大小上限（1 MB）');
    });

    it('关闭了视频上传：视频不发请求，别的照常', async () => {
        const t = setup({ limits: async () => ({ attachment_max_bytes: 100 * MIB, allow_video_upload: false }) });
        const error = await uploadFile(fakeFile(1000, 'a.mp4', 'video/mp4'), t.deps).catch((e: unknown) => e);
        expect((error as UploadRejected).reason).toBe('video_disabled');
        // 浏览器播放不了的视频按普通文件算，但它仍然是视频
        expect(
            (
                (await uploadFile(fakeFile(1000, 'a.mov', 'video/quicktime'), t.deps).catch(
                    (e: unknown) => e,
                )) as UploadRejected
            ).reason,
        ).toBe('video_disabled');
        expect(t.calls).toEqual([]);
        await uploadFile(fakeFile(1000, 'a.png', 'image/png'), t.deps);
        expect(t.calls).toEqual(['init', 'body', 'complete']);
    });

    it('空文件不上传', async () => {
        const t = setup();
        const error = await uploadFile(fakeFile(0), t.deps).catch((e: unknown) => e);
        expect((error as UploadRejected).reason).toBe('empty');
    });

    it('读不到限额时照常上传，由服务端检查', async () => {
        const t = setup({ limits: () => Promise.reject(new Error('读不到')) });
        await uploadFile(fakeFile(1000), t.deps);
        expect(t.calls).toEqual(['init', 'body', 'complete']);
    });
});

describe('小文件', () => {
    it('算哈希、取尺寸和缩略图，一次传完', async () => {
        const t = setup();
        const thumb = { size: 300, type: 'image/webp' } as Blob;
        t.deps.inspect = async () => ({ thumb, width: 640, height: 480, durationMs: null });
        const progress: number[] = [];
        const attachment = await uploadFile(fakeFile(5000, '照片.png', 'image/png'), t.deps, {
            onProgress: (ratio) => progress.push(ratio),
        });
        expect(attachment.status).toBe('committed');
        expect(t.calls).toEqual(['init', 'body', 'thumb', 'complete']);
        expect(t.inits[0]).toMatchObject({
            kind: 'image',
            size: 5000,
            thumb_size: 300,
            name: '照片.png',
            mime: 'image/png',
            width: 640,
            height: 480,
            sha256: 'hash',
            scope: 'normal',
        });
        expect(progress.at(-1)).toBe(1);
        expect([...progress].sort((a, b) => a - b)).toEqual(progress);
    });

    it('缩略图传不上去不妨碍附件本身', async () => {
        const t = setup();
        t.deps.inspect = async () => ({ thumb: { size: 10 } as Blob, width: 1, height: 1, durationMs: null });
        t.gateway.putThumb = vi.fn(() => Promise.reject(network()));
        const attachment = await uploadFile(fakeFile(5000, 'a.png', 'image/png'), t.deps);
        expect(attachment.status).toBe('committed');
        expect(t.calls).not.toContain('cancel');
    });

    it('服务端说这个 id 已经传完了：不再传', async () => {
        const t = setup();
        t.gateway.init = vi.fn(async (body) => ({
            attachment: { ...(await t.gateway.complete(body.id)), id: body.id },
            upload: { mode: 'single' as const, part_size: 1, total_parts: 1, completed_parts: [1], expires_at: 0 },
        }));
        t.inits.push({ id: 'x', kind: 'file', size: 5000 } as AttachmentInit);
        await uploadFile(fakeFile(5000), t.deps);
        expect(t.gateway.putBody).not.toHaveBeenCalled();
    });
});

describe('大文件', () => {
    const size = 3 * PART + 12345;

    it('按服务端给的分片大小切开，最后一片是余下的部分；大文件不算哈希', async () => {
        const t = setup();
        const progress: number[] = [];
        await uploadFile(fakeFile(size), t.deps, { onProgress: (ratio) => progress.push(ratio) });
        expect(t.parts.sort((a, b) => a.part - b.part)).toEqual([
            { part: 1, size: PART, start: 0 },
            { part: 2, size: PART, start: PART },
            { part: 3, size: PART, start: 2 * PART },
            { part: 4, size: 12345, start: 3 * PART },
        ]);
        expect(t.inits[0]!.sha256).toBeNull();
        expect(t.deps.hash).not.toHaveBeenCalled();
        expect(t.calls.at(-1)).toBe('complete');
        expect(progress.at(-1)).toBe(1);
    });

    it(`同时最多传 ${PART_CONCURRENCY} 个分片`, async () => {
        const t = setup();
        await uploadFile(fakeFile(6 * PART), t.deps);
        expect(t.maxInFlight()).toBe(PART_CONCURRENCY);
    });

    it('续传：已经传完的分片跳过，进度从它们算起', async () => {
        const t = setup({ completed: [1, 3] });
        const progress: number[] = [];
        await uploadFile(fakeFile(size), t.deps, { onProgress: (ratio) => progress.push(ratio) });
        expect(t.parts.map((p) => p.part).sort()).toEqual([2, 4]);
        expect(progress[0]).toBeCloseTo((2 * PART) / size, 5);
    });

    it('连不上服务器：隔一会儿重试，间隔逐次拉长；别的分片不受影响', async () => {
        const t = setup();
        t.onPart(async (part, attempt) => {
            if (part === 2 && attempt <= 3) throw network();
        });
        await uploadFile(fakeFile(size), t.deps);
        expect(t.attempts.get(2)).toBe(4);
        expect(t.sleeps).toEqual(RETRY_DELAYS_MS.slice(0, 3));
        expect(t.parts.map((p) => p.part).sort()).toEqual([1, 2, 3, 4]);
        expect(t.calls).not.toContain('cancel');
    });

    it('浏览器报告离线：等网络恢复再传，不消耗重试次数', async () => {
        const t = setup();
        t.onPart(async (part, attempt) => {
            if (part === 1 && attempt === 1) {
                t.setOnline(false);
                throw network();
            }
        });
        await uploadFile(fakeFile(size), t.deps);
        expect(t.deps.waitOnline).toHaveBeenCalledOnce();
        expect(t.sleeps).toEqual([]);
        expect(t.attempts.get(1)).toBe(2);
    });

    it('一直连不上：重试用完后放弃，取消这次上传，把预留的配额退回去', async () => {
        const t = setup();
        t.onPart(async (part) => {
            if (part === 2) throw network();
        });
        const error = await uploadFile(fakeFile(size, '视频.mp4', 'video/mp4'), t.deps).catch((e: unknown) => e);
        expect((error as ApiError).code).toBe(CLIENT_ERROR.network);
        expect(t.attempts.get(2)).toBe(RETRY_DELAYS_MS.length + 1);
        expect(t.calls).toContain('cancel');
        expect(t.calls).not.toContain('complete');
        expect(describeUploadError(error, '视频.mp4')).toContain('连接服务器失败');
    });

    it('服务端明确拒绝（空间满了）：不重试，直接放弃', async () => {
        const t = setup();
        t.gateway.init = vi.fn(() => Promise.reject(new ApiError('storage_full', 507, '')));
        const error = await uploadFile(fakeFile(size), t.deps).catch((e: unknown) => e);
        expect((error as ApiError).code).toBe('storage_full');
        expect(t.gateway.init).toHaveBeenCalledOnce();
        // 初始化都没成功，没有什么可取消的
        expect(t.calls).not.toContain('cancel');
        expect(describeUploadError(error, 'a.bin')).toContain('总容量已达上限');
    });

    it('完成时服务端说还缺分片：按它说的补传，再完成一次', async () => {
        const t = setup({ completed: [1, 2, 3] });
        let completes = 0;
        t.gateway.complete = vi.fn(async () => {
            completes++;
            if (completes === 1) throw new ApiError('conflict', 409, '', { missing_parts: [1, 2, 3] });
            return { id: 'x', status: 'committed' } as Attachment;
        });
        // 重新查询进度时，服务端只认第 4 片
        const session = await t.gateway.init({ id: 'x', kind: 'file', size } as AttachmentInit);
        t.gateway.getUpload = vi.fn(async () => ({
            ...session,
            upload: { ...session.upload, completed_parts: [4] },
        }));
        await uploadFile(fakeFile(size), t.deps);
        expect(t.gateway.getUpload).toHaveBeenCalledOnce();
        expect(t.parts.map((p) => p.part).sort()).toEqual([1, 2, 3, 4]);
        expect(completes).toBe(2);
    });
});
