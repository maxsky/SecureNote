// 私密附件：上传前的加密，以及显示前的解密（docs/11-attachments.md 第 6 节，docs/06-crypto-spec.md 第 5 节）。
//
// 每个附件有自己的密钥（DEK），用 Vault Key 包起来随附件一起存在服务端。
// 文件名、类型、尺寸、时长加密在元数据里；文件内容分块加密；缩略图单独加密。
//
// 这个文件引入了 libsodium，只能由私密笔记本的代码按需加载。
import {
    ENVELOPE_KIND,
    envelopeFromText,
    envelopeToText,
    generateDek,
    generateNoncePrefix,
    openEnvelope,
    openJson,
    sealEnvelope,
    sealJson,
    toBase64Url,
    fromBase64Url,
    unwrapDek,
    wrapDek,
} from '@securenote/crypto';
import type { Sealer } from './upload';
import { type AttachmentKey, decryptToBlob, encryptToBlob, type Progress } from './vault-file-crypto';
import { runFileCrypto } from './vault-file-worker';

/** 分块加解密在 Web Worker 里做（vault-file-worker.ts），Worker 用不了时在主线程做 */
const encryptFile = (file: Blob, key: AttachmentKey, onProgress?: Progress): Promise<Blob> =>
    runFileCrypto({ op: 'encrypt', file, key }, onProgress, () => encryptToBlob(file, key, onProgress));

const decryptFile = (cipher: Blob, type: string, key: AttachmentKey, onProgress?: Progress): Promise<Blob> =>
    runFileCrypto({ op: 'decrypt', cipher, type, key }, onProgress, () => decryptToBlob(cipher, type, key, onProgress));

/** 加解密私密附件要用到的上下文。Vault Key 只在内存里。 */
export interface VaultContext {
    vaultKey: Uint8Array;
    instanceId: string;
    vkId: string;
}

/** 加密在附件元数据里的内容。 */
export interface VaultAttachmentMeta {
    name: string;
    mime: string;
    /** 明文的字节数 */
    size: number;
    width: number | null;
    height: number | null;
    /** 时长，毫秒 */
    duration: number | null;
    /** 缩略图的类型。没有缩略图时为 null */
    thumb_mime: string | null;
}

/** 服务端给的私密附件：只有密文。 */
export interface SealedAttachment {
    id: string;
    meta_enc: string;
    wrapped_dek: string;
    nonce_prefix: string;
}

/** 解开之后的私密附件：元数据，和解它的内容要用的密钥。 */
export interface OpenedAttachment {
    id: string;
    meta: VaultAttachmentMeta;
    dek: Uint8Array;
    noncePrefix: Uint8Array;
}

const aadOf = (context: VaultContext, id: string) => ({
    instanceId: context.instanceId,
    vkId: context.vkId,
    itemId: id,
});

/** 上传私密附件时用的加密步骤，交给 uploadFile 的 seal 选项。 */
export function createSealer(context: VaultContext, onProgress?: Progress): Sealer {
    return async (file, id, info) => {
        const dek = generateDek();
        const noncePrefix = generateNoncePrefix();
        const aad = aadOf(context, id);
        const meta: VaultAttachmentMeta = {
            name: file.name.slice(0, 255),
            mime: file.type || 'application/octet-stream',
            size: file.size,
            width: info.width,
            height: info.height,
            duration: info.durationMs,
            thumb_mime: info.thumb ? info.thumb.type || 'image/jpeg' : null,
        };
        try {
            const body = await encryptFile(
                file,
                { dek, noncePrefix, instanceId: context.instanceId, attachmentId: id },
                onProgress,
            );
            const thumb = info.thumb
                ? new Blob(
                      [
                          (await sealEnvelope(
                              ENVELOPE_KIND.thumbnail,
                              dek,
                              new Uint8Array(await info.thumb.arrayBuffer()),
                              aad,
                          )) as Uint8Array<ArrayBuffer>,
                      ],
                      { type: 'application/octet-stream' },
                  )
                : null;
            return {
                body,
                thumb,
                metaEnc: envelopeToText(await sealJson(ENVELOPE_KIND.attachmentMeta, dek, meta, aad)),
                wrappedDek: envelopeToText(await wrapDek(context.vaultKey, dek, aad)),
                noncePrefix: toBase64Url(noncePrefix),
            };
        } finally {
            dek.fill(0);
        }
    };
}

/** 解开一个私密附件的密钥和元数据。密文被换过或者不属于这个位置时抛出 DecryptError。 */
export async function openAttachment(context: VaultContext, sealed: SealedAttachment): Promise<OpenedAttachment> {
    const aad = aadOf(context, sealed.id);
    const dek = await unwrapDek(context.vaultKey, envelopeFromText(sealed.wrapped_dek), aad);
    const meta = await openJson<VaultAttachmentMeta>(
        ENVELOPE_KIND.attachmentMeta,
        dek,
        envelopeFromText(sealed.meta_enc),
        aad,
    );
    return { id: sealed.id, meta, dek, noncePrefix: fromBase64Url(sealed.nonce_prefix) };
}

/** 解密附件的内容，得到原来的文件。 */
export function openFile(
    context: VaultContext,
    opened: OpenedAttachment,
    cipher: Blob,
    onProgress?: Progress,
): Promise<Blob> {
    return decryptFile(
        cipher,
        opened.meta.mime,
        { dek: opened.dek, noncePrefix: opened.noncePrefix, instanceId: context.instanceId, attachmentId: opened.id },
        onProgress,
    );
}

/** 解密缩略图。 */
export async function openThumb(context: VaultContext, opened: OpenedAttachment, cipher: Blob): Promise<Blob> {
    const bytes = await openEnvelope(
        ENVELOPE_KIND.thumbnail,
        opened.dek,
        new Uint8Array(await cipher.arrayBuffer()),
        aadOf(context, opened.id),
    );
    return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: opened.meta.thumb_mime ?? 'image/jpeg' });
}
