// 私密附件在一次解锁期间的解密副本（docs/11-attachments.md 第 6.1 节，docs/14-web-client.md 第 6 节）。
//
// 服务端手里只有密文。要显示一张图片、播放一段视频或者下载一个文件时，这里：
//   取到这个附件的密文元数据（来自私密流）→ 用 Vault Key 解出它自己的密钥和文件名、类型、尺寸
//   → 下载密文 → 分块解密成 Blob → 生成 Blob URL 交给编辑器。
// 解密出来的内容只在内存和 Blob URL 里。同一个附件被几处用到时共用一个地址，都不用了之后过一会儿释放；
// **上锁时全部释放**：地址失效，密钥清零，之后的任何调用都按「未解锁」失败。
//
// 一个实例对应一次解锁，和 vault-library.ts 一样。这个文件不依赖 Vue，也不直接引入加密包：
// 下载、解密、生成地址都由调用方传入，可以单独测试。
import type {
    OpenedAttachment,
    SealedAttachment,
    VaultAttachmentMeta,
    VaultContext,
} from '../../attachments/core/vault-attachments';
import { ApiError, CLIENT_ERROR } from '../../shell/core/api';

/** 解密用到的那几个函数（attachments/core/vault-attachments.ts）。它带着 libsodium，用到时才加载。 */
export type VaultFileCodec = Pick<
    typeof import('../../attachments/core/vault-attachments'),
    'openAttachment' | 'openFile' | 'openThumb'
>;

export type FileVariant = 'body' | 'thumb';

/** 0–1 的进度：下载和解密合在一起。 */
export type FileProgress = (ratio: number) => void;

export interface VaultFilesDeps {
    /** Vault Key、实例 id、Vault Key 的 id。上锁时由持有者清零 */
    context: VaultContext;
    /** 私密流里这个附件的密文元数据。还没有同步下来时为 null */
    sealed(id: string): SealedAttachment | null;
    /** 不认识这个附件时把私密流再拉一次（它可能刚在别的设备上传完） */
    refresh(): Promise<void>;
    /** 下载密文。loaded、total 是字节数 */
    download(
        id: string,
        variant: FileVariant,
        onProgress?: (loaded: number, total: number | null) => void,
    ): Promise<Blob>;
    codec(): Promise<VaultFileCodec>;
    createUrl(blob: Blob): string;
    revokeUrl(url: string): void;
    setTimer(callback: () => void, ms: number): unknown;
    clearTimer(timer: unknown): void;
    /** 一个地址没有人用了之后留多久。不给时用 VAULT_FILE_IDLE_MS */
    idleMs?: number;
}

/**
 * 一个地址没有人用了之后再留这么久。Markdown 的预览每次只替换变化的块，
 * 被换掉的块里的图片马上又要用：立刻释放的话，每敲几个字就要重新下载、解密一遍。
 */
export const VAULT_FILE_IDLE_MS = 60_000;

/** 下载占进度的这一段，剩下的是解密 */
const DOWNLOAD_SHARE = 0.7;

export interface ResolvedFile {
    url: string;
    release(): void;
}

interface UrlEntry {
    /** 解密并生成地址。失败之后这一项就拿掉了，下次重新来 */
    ready: Promise<string>;
    /** 正在用它的地方有几处 */
    users: number;
    timer: unknown;
    url: string | null;
}

const lockedError = (): ApiError => new ApiError('vault_locked', 423, 'The vault is locked');
const missingError = (): ApiError => new ApiError('not_found', 404, 'Attachment not found');
const undecryptable = (): ApiError => new ApiError(CLIENT_ERROR.undecryptable, 0, 'Decryption failed');

export class VaultFiles {
    /** 解开的密钥和元数据 */
    private readonly opened = new Map<string, Promise<OpenedAttachment>>();
    /** 已经解出来的密钥，上锁时清零 */
    private readonly deks = new Set<Uint8Array>();
    /** 生成过的地址，键是「种类:附件 id」 */
    private readonly urls = new Map<string, UrlEntry>();
    /** 刚传上去的附件：密文元数据还没有同步下来，先记在这里 */
    private readonly uploaded = new Map<string, SealedAttachment>();
    /** 刚传上去的附件的原文件：显示它不用再下载、解密一遍 */
    private readonly originals = new Map<string, Blob>();
    private closed = false;

    constructor(private readonly deps: VaultFilesDeps) {}

    // ---------------------------------------------------------------- 上锁

    /** 上锁：全部地址失效，密钥清零，解密出来的内容不留。 */
    close(): void {
        this.closed = true;
        for (const entry of this.urls.values()) {
            if (entry.timer !== null) this.deps.clearTimer(entry.timer);
            if (entry.url !== null) this.deps.revokeUrl(entry.url);
        }
        this.urls.clear();
        for (const dek of this.deks) dek.fill(0);
        this.deks.clear();
        this.opened.clear();
        this.uploaded.clear();
        this.originals.clear();
    }

    private assertOpen(): void {
        if (this.closed) throw lockedError();
    }

    /** 现在有多少个地址还有效。测试和排查用 */
    get liveUrls(): number {
        let count = 0;
        for (const entry of this.urls.values()) if (entry.url !== null) count++;
        return count;
    }

    // ---------------------------------------------------------------- 元数据

    /** 文件名、类型、大小、尺寸。 */
    async info(id: string): Promise<VaultAttachmentMeta> {
        return (await this.open(id)).meta;
    }

    /**
     * 刚传上去的附件：把它的密文元数据和原文件交过来，马上就能显示，不用等同步，也不用再下载解密。
     * 原文件只留到它的地址被释放为止。
     */
    adopt(sealed: SealedAttachment, original: Blob): void {
        if (this.closed) return;
        this.uploaded.set(sealed.id, sealed);
        this.originals.set(sealed.id, original);
    }

    private open(id: string): Promise<OpenedAttachment> {
        this.assertOpen();
        const known = this.opened.get(id);
        if (known) return known;
        const opening = (async () => {
            let sealed = this.uploaded.get(id) ?? this.deps.sealed(id);
            if (!sealed) {
                await this.deps.refresh().catch(() => undefined);
                this.assertOpen();
                sealed = this.deps.sealed(id);
            }
            if (!sealed) throw missingError();
            const codec = await this.deps.codec();
            this.assertOpen();
            let attachment: OpenedAttachment;
            try {
                attachment = await codec.openAttachment(this.deps.context, sealed);
            } catch {
                // 密文被换过，或者不属于这个位置
                throw undecryptable();
            }
            if (this.closed) {
                attachment.dek.fill(0);
                throw lockedError();
            }
            this.deks.add(attachment.dek);
            return attachment;
        })();
        this.opened.set(id, opening);
        opening.catch(() => {
            if (this.opened.get(id) === opening) this.opened.delete(id);
        });
        return opening;
    }

    // ---------------------------------------------------------------- 内容

    /** 解密出文件的内容。不留副本：每次调用都重新下载、解密（刚传上去的那些除外）。 */
    async blob(id: string, onProgress?: FileProgress): Promise<Blob> {
        const original = this.originals.get(id);
        if (original) {
            this.assertOpen();
            onProgress?.(1);
            return original;
        }
        const attachment = await this.open(id);
        const cipher = await this.deps.download(id, 'body', (loaded, total) => {
            if (total) onProgress?.(Math.min(1, loaded / total) * DOWNLOAD_SHARE);
        });
        this.assertOpen();
        const codec = await this.deps.codec();
        let plain: Blob;
        try {
            plain = await codec.openFile(this.deps.context, attachment, cipher, (done, total) =>
                onProgress?.(DOWNLOAD_SHARE + (1 - DOWNLOAD_SHARE) * (total > 0 ? done / total : 1)),
            );
        } catch {
            // 上锁的那一刻密钥被清零了：算上锁，不算文件坏了
            this.assertOpen();
            throw undecryptable();
        }
        this.assertOpen();
        return plain;
    }

    /** 解密出原来的文件，带着文件名和类型。移出私密笔记本、点文件卡片下载时用。 */
    async file(id: string, onProgress?: FileProgress): Promise<File> {
        const [meta, blob] = [await this.info(id), await this.blob(id, onProgress)];
        return new File([blob], meta.name || 'file', { type: meta.mime });
    }

    private async thumb(id: string): Promise<Blob> {
        const attachment = await this.open(id);
        if (attachment.meta.thumb_mime === null) throw missingError();
        const cipher = await this.deps.download(id, 'thumb');
        this.assertOpen();
        const codec = await this.deps.codec();
        try {
            return await codec.openThumb(this.deps.context, attachment, cipher);
        } catch {
            this.assertOpen();
            throw undecryptable();
        }
    }

    // ---------------------------------------------------------------- 地址

    /**
     * 一个可以交给 <img>、<video> 的地址。用完调用 release；同一个附件的地址是共用的，
     * 都释放之后过一会儿才真正失效。onProgress 只在这一次真的要下载、解密时被调用。
     */
    async resolve(id: string, variant: FileVariant = 'body', onProgress?: FileProgress): Promise<ResolvedFile> {
        this.assertOpen();
        const key = `${variant}:${id}`;
        let entry = this.urls.get(key);
        if (!entry) {
            const created: UrlEntry = { ready: Promise.resolve(''), users: 0, timer: null, url: null };
            created.ready = (variant === 'thumb' ? this.thumb(id) : this.blob(id, onProgress)).then((blob) => {
                this.assertOpen();
                created.url = this.deps.createUrl(blob);
                return created.url;
            });
            this.urls.set(key, created);
            created.ready.catch(() => {
                if (this.urls.get(key) === created) this.urls.delete(key);
            });
            entry = created;
        }
        const held = entry;
        held.users += 1;
        if (held.timer !== null) {
            this.deps.clearTimer(held.timer);
            held.timer = null;
        }
        let released = false;
        const release = (): void => {
            if (released) return;
            released = true;
            this.unhold(key, held, id);
        };
        try {
            return { url: await held.ready, release };
        } catch (error) {
            release();
            throw error;
        }
    }

    private unhold(key: string, entry: UrlEntry, id: string): void {
        entry.users -= 1;
        if (entry.users > 0 || this.urls.get(key) !== entry) return;
        entry.timer = this.deps.setTimer(() => {
            entry.timer = null;
            if (entry.users > 0 || this.urls.get(key) !== entry) return;
            this.urls.delete(key);
            if (entry.url !== null) this.deps.revokeUrl(entry.url);
            // 原文件也不留了：下次要用就走下载、解密
            if (key.startsWith('body:')) this.originals.delete(id);
        }, this.deps.idleMs ?? VAULT_FILE_IDLE_MS);
    }
}
