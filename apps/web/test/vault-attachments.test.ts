// 私密附件的上传和解密（app/features/attachments/core/vault-attachments.ts，以及 upload.ts 里的 seal 选项）。
import type { Attachment, AttachmentInit, UploadSession } from '@securenote/api-contract';
import { cipherSize, DecryptError, generateVaultKey } from '@securenote/crypto';
import { describe, expect, it } from 'vitest';
import { expectSameBytes } from './bytes';
import type { AttachmentsGateway } from '../app/features/attachments/core/attachments.gateway';
import { type UploadDeps, uploadFile } from '../app/features/attachments/core/upload';
import {
    createSealer,
    openAttachment,
    openFile,
    openThumb,
    type VaultContext,
} from '../app/features/attachments/core/vault-attachments';

const MIB = 1024 * 1024;

function bytes(length: number, seed = 0): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(length);
    for (let i = 0; i < length; i++) out[i] = (i * 31 + seed + Math.floor(i / 251)) % 256;
    return out;
}

const context = (): VaultContext => ({ vaultKey: generateVaultKey(), instanceId: 'instance-1', vkId: 'vk-1' });

/** 一个把收到的东西都记下来的假服务端。 */
function fakeServer(partSize = 8 * (MIB + 16)) {
    const state = {
        init: null as AttachmentInit | null,
        body: new Map<number, Blob>(),
        thumb: null as Blob | null,
        completed: false,
    };
    const attachment = (): Attachment => ({
        id: state.init!.id,
        kind: 'file',
        status: state.completed ? 'committed' : 'pending',
        size: state.init!.size,
        name: '',
        mime: 'application/octet-stream',
        width: null,
        height: null,
        duration_ms: null,
        sha256: null,
        has_thumb: state.thumb !== null,
        created_at: 1,
        change_seq: 1,
    });
    const session = (): UploadSession => {
        const size = state.init!.size;
        const multipart = size > 16 * MIB;
        return {
            attachment: attachment(),
            upload: {
                mode: multipart ? 'multipart' : 'single',
                part_size: multipart ? partSize : size,
                total_parts: multipart ? Math.ceil(size / partSize) : 1,
                completed_parts: [],
                expires_at: 9,
            },
        };
    };
    const gateway: AttachmentsGateway = {
        init: (body) => {
            state.init = body;
            return Promise.resolve(session());
        },
        getUpload: () => Promise.resolve(session()),
        putBody: (_id, body) => (state.body.set(1, body), Promise.resolve()),
        putPart: (_id, part, body) => (state.body.set(part, body), Promise.resolve()),
        putThumb: (_id, body) => ((state.thumb = body), Promise.resolve()),
        complete: () => ((state.completed = true), Promise.resolve(attachment())),
        cancel: () => Promise.resolve(),
        listLargest: () => Promise.resolve([]),
        restore: () => Promise.reject(new Error('用不到')),
    };
    /** 传上来的各个分片按顺序拼起来 */
    const stored = (): Blob => new Blob([...state.body.entries()].sort((a, b) => a[0] - b[0]).map(([, blob]) => blob));
    return { gateway, state, stored };
}

const deps = (gateway: AttachmentsGateway, thumb: Blob | null = null): UploadDeps => ({
    gateway,
    newId: () => '00000000-0000-7000-8000-0000000000aa',
    limits: () => Promise.resolve({ attachment_max_bytes: 100 * MIB, allow_video_upload: true }),
    hash: () => Promise.reject(new Error('私密附件不应该算明文的哈希')),
    inspect: () => Promise.resolve({ thumb, width: 640, height: 480, durationMs: null }),
    sleep: () => Promise.resolve(),
    isOnline: () => true,
    waitOnline: () => Promise.resolve(),
});

const read = async (blob: Blob): Promise<Uint8Array> => new Uint8Array(await blob.arrayBuffer());

describe('上传私密附件', () => {
    it('服务端收到的只有密文：没有文件名、类型、尺寸，种类是 file，大小是密文的大小', async () => {
        const ctx = context();
        const server = fakeServer();
        const data = bytes(300_000, 4);
        const thumb = new Blob([bytes(900, 9)], { type: 'image/webp' });
        const file = new File([data], '工资单 2026.png', { type: 'image/png' });

        await uploadFile(file, deps(server.gateway, thumb), { seal: createSealer(ctx) });

        const init = server.state.init!;
        expect(init).toMatchObject({ scope: 'vault', kind: 'file', size: cipherSize(data.length) });
        // 明文的那几项都是空的
        expect(init).toMatchObject({
            name: '',
            mime: 'application/octet-stream',
            width: null,
            height: null,
            duration_ms: null,
            sha256: null,
        });
        const sent = JSON.stringify(init);
        expect(sent).not.toContain('工资单');
        expect(sent).not.toContain('image/png');
        expect(server.state.completed).toBe(true);

        // 传上去的内容和缩略图里看不到明文
        const stored = await read(server.stored());
        expect(stored.length).toBe(cipherSize(data.length));
        expect(Buffer.from(stored).includes(Buffer.from(data.subarray(0, 64)))).toBe(false);
        expect(Buffer.from(await read(server.state.thumb!)).includes(Buffer.from(bytes(900, 9).subarray(0, 64)))).toBe(
            false,
        );
        expect(init.thumb_size).toBe(server.state.thumb!.size);

        // 用同一把 Vault Key 能完整地解回来
        const opened = await openAttachment(ctx, { ...init, id: init.id } as never);
        expect(opened.meta).toEqual({
            name: '工资单 2026.png',
            mime: 'image/png',
            size: 300_000,
            width: 640,
            height: 480,
            duration: null,
            thumb_mime: 'image/webp',
        });
        const plain = await openFile(ctx, opened, server.stored());
        expect(plain.type).toBe('image/png');
        expect(await read(plain)).toEqual(data);
        const plainThumb = await openThumb(ctx, opened, server.state.thumb!);
        expect(plainThumb.type).toBe('image/webp');
        expect(await read(plainThumb)).toEqual(bytes(900, 9));
    });

    it('大文件：按服务端给的分片大小（8 个密文分块）上传，拼起来能解开', async () => {
        const ctx = context();
        const server = fakeServer();
        const data = bytes(17 * MIB + 123, 2);
        const file = new File([data], '录像.mp4', { type: 'video/mp4' });
        await uploadFile(file, deps(server.gateway), { seal: createSealer(ctx) });

        expect([...server.state.body.keys()].sort()).toEqual([1, 2, 3]);
        expect(server.state.body.get(1)!.size).toBe(8 * (MIB + 16));
        const opened = await openAttachment(ctx, server.state.init as never);
        expectSameBytes(await read(await openFile(ctx, opened, server.stored())), data);
    });

    it('换了 Vault Key、换了附件 id、换了实例：解不开', async () => {
        const ctx = context();
        const server = fakeServer();
        await uploadFile(new File([bytes(1000)], 'a.txt', { type: 'text/plain' }), deps(server.gateway), {
            seal: createSealer(ctx),
        });
        const sealed = server.state.init as never as {
            id: string;
            meta_enc: string;
            wrapped_dek: string;
            nonce_prefix: string;
        };
        await expect(openAttachment({ ...ctx, vaultKey: generateVaultKey() }, sealed)).rejects.toBeInstanceOf(
            DecryptError,
        );
        await expect(openAttachment({ ...ctx, instanceId: 'other' }, sealed)).rejects.toBeInstanceOf(DecryptError);
        await expect(
            openAttachment(ctx, { ...sealed, id: '00000000-0000-7000-8000-0000000000bb' }),
        ).rejects.toBeInstanceOf(DecryptError);
        // 把另一个附件的密文内容接到这个附件上：元数据解得开，内容解不开
        const opened = await openAttachment(ctx, sealed);
        const other = fakeServer();
        await uploadFile(
            new File([bytes(1000)], 'a.txt'),
            { ...deps(other.gateway), newId: () => '00000000-0000-7000-8000-0000000000cc' },
            {
                seal: createSealer(ctx),
            },
        );
        await expect(openFile(ctx, opened, other.stored())).rejects.toBeInstanceOf(DecryptError);
    });

    it('普通附件不受影响：不加密，照常带着文件名和类型', async () => {
        const server = fakeServer();
        const normalDeps = { ...deps(server.gateway), hash: () => Promise.resolve('h'.repeat(43)) };
        await uploadFile(new File([bytes(500)], 'a.png', { type: 'image/png' }), normalDeps);
        expect(server.state.init).toMatchObject({
            scope: 'normal',
            kind: 'image',
            name: 'a.png',
            mime: 'image/png',
            size: 500,
        });
        expect(server.state.init).not.toHaveProperty('meta_enc');
        expect(await read(server.stored())).toEqual(bytes(500));
    });
});
