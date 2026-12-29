// 附件：上传、下载、引用之外的全部逻辑（docs/11-attachments.md）。
//
// 文件在 R2 里，元数据和配额在 D1 里，两边没有共同的事务。约定的顺序是：
// - 占用空间之前先在 D1 里预留配额（初始化上传）；
// - 文件写进 R2 之后才在 D1 里把它标成可用（完成上传）；
// - 删除时先删 D1 的记录，文件留到宽限期之后再删。
// 任何一步中断，留下的都是「多占了一点、以后会被清掉」的状态，不会出现「记录在、文件没了」。
import { ATTACHMENTS, ENVELOPE_KIND, THUMB_MIME_TYPES, VAULT } from '../config';
import type { Env } from '../env';
import { AppError } from '../errors';
import type { Clock } from '../infra/clock';
import { isEnvelope } from '../infra/crypto';
import { type Database, isCasFailure } from '../infra/database';
import { ChecksumMismatchError, type ObjectStore, type StoredObject, type StoredPart } from '../infra/object-store';
import {
    type AttachmentKind,
    type AttachmentReference,
    type AttachmentRepository,
    type AttachmentRow,
    objectKeyOf,
    thumbKeyOf,
    type UploadRow,
} from '../repositories/attachment.repository';
import { NOTE_SCOPES, type Scope, type SyncRepository } from '../repositories/sync.repository';
import type { TombstoneRepository } from '../repositories/tombstone.repository';
import { resolveLimits } from '../settings';
import type { InstanceService } from './instance.service';
import type { StorageService } from './storage.service';

export interface InitUploadInput {
    id: string;
    scope: Scope;
    kind: AttachmentKind;
    size: number;
    /** 缩略图的字节数。没有缩略图时为 0 */
    thumbSize: number;
    name: string;
    mime: string;
    width: number | null;
    height: number | null;
    durationMs: number | null;
    /** SHA-256，Base64URL。客户端计算 */
    sha256: string | null;
    /** 仅私密附件：元数据的密文、被加密的密钥、分块加密的 nonce 前缀 */
    metaEnc: string | null;
    wrappedDek: string | null;
    noncePrefix: string | null;
}

/**
 * 私密附件的门：会话处于解锁态时顺延一下，否则抛出 423。
 * 只有碰到私密附件时才会调用它，普通附件的请求不受私密笔记本的状态影响，也不会顺延解锁态。
 */
export type VaultGate = () => Promise<void>;

/** 一次上传进行到哪了。客户端据此决定还要传什么。 */
export interface UploadState {
    mode: 'single' | 'multipart';
    /** 分片的大小。单次上传时就是文件的大小 */
    partSize: number;
    totalParts: number;
    /** 已经传完的分片序号，升序。单次上传时是 [] 或 [1] */
    completedParts: number[];
    expiresAt: number;
}

export interface UploadSession {
    attachment: AttachmentRow;
    upload: UploadState;
}

/** 从备份恢复笔记时，把一个已经被回收的附件放回来。元数据来自备份。 */
export interface RestoreAttachmentInput {
    id: string;
    scope: Scope;
    kind: AttachmentKind;
    size: number;
    name: string;
    mime: string;
    width: number | null;
    height: number | null;
    durationMs: number | null;
    sha256: string | null;
    createdAt: number | null;
    /**
     * 仅私密附件：元数据的密文、被加密的密钥、分块加密的 nonce 前缀。备份之后重建过私密笔记本时，
     * 客户端用现在的 Vault Key 把密钥重新包过、元数据重新加密过（文件的分块不绑定 Vault Key，不用动）
     */
    metaEnc: string | null;
    wrappedDek: string | null;
    noncePrefix: string | null;
    /**
     * 缩略图要不要一起放回来。私密附件的缩略图绑定着当时的 Vault Key，重建过之后解不开，客户端传 false：
     * 缩略图的文件留在待删除的清单里，照常被清掉
     */
    keepThumb: boolean;
}

export interface SweepReport {
    uploadsExpired: number;
    attachmentsRetired: number;
    objectsDeleted: number;
}

/** 列出最大的附件：只对普通附件做 */
const NORMAL: Scope = 'normal';

const scopeOf = (row: Pick<AttachmentRow, 'scope'>): Scope => (row.scope === 'vault' ? 'vault' : 'normal');
/** 私密附件一个上传分片正好是 8 个密文分块，这样分片的边界和分块的边界对得上 */
const partSizeOf = (row: Pick<AttachmentRow, 'scope'>): number =>
    row.scope === 'vault' ? VAULT.partSize : ATTACHMENTS.partSize;

const partsOf = (upload: UploadRow): Map<number, string> => {
    try {
        const parsed = JSON.parse(upload.parts) as Record<string, unknown>;
        return new Map(
            Object.entries(parsed)
                .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
                .map(([n, etag]) => [Number(n), etag]),
        );
    } catch {
        return new Map();
    }
};

export class AttachmentService {
    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly db: Database,
        private readonly storage: StorageService,
        private readonly attachments: AttachmentRepository,
        private readonly sync: SyncRepository,
        private readonly tombstones: TombstoneRepository,
        private readonly instance: InstanceService,
    ) {}

    /** 实例有没有启用附件（有没有可用的存储）。 */
    enabled(): Promise<boolean> {
        return this.storage.enabled();
    }

    // ---------------------------------------------------------------- 上传

    /**
     * 初始化上传：检查限额，预留配额，决定单次上传还是分片。
     * 同一个 id 再来一次（响应丢了、页面刷新后续传）返回当前的进度，不重复预留。
     */
    async init(input: InitUploadInput, gate: VaultGate): Promise<UploadSession> {
        const store = await this.files();
        const vault = input.scope === 'vault';
        if (vault) {
            await gate();
            // 私密附件的文件名、类型、尺寸都在密文里，服务端只知道密文有多大
            this.assertVaultFields(input);
        } else if (input.metaEnc !== null || input.wrappedDek !== null || input.noncePrefix !== null) {
            throw new AppError(400, 'invalid_request', 'Normal attachments cannot carry ciphertext fields');
        }

        const instance = await this.instance.getCached();
        const limits = resolveLimits(instance?.settings, this.env);
        const hardMax = ATTACHMENTS.partSize * ATTACHMENTS.maxParts;
        const maxBytes = Math.min(limits.attachment_max_bytes, hardMax);
        if (input.size > maxBytes) {
            throw new AppError(413, 'too_large', 'The file exceeds the per-attachment size limit', {
                max_bytes: maxBytes,
            });
        }
        if (input.thumbSize > ATTACHMENTS.thumbMaxBytes) {
            throw new AppError(413, 'too_large', 'The thumbnail is too large', {
                max_bytes: ATTACHMENTS.thumbMaxBytes,
            });
        }
        // 私密附件是什么类型服务端看不到，「不允许上传视频」这一条由客户端在加密之前检查
        if (!vault && !limits.allow_video_upload && (input.kind === 'video' || input.mime.startsWith('video/'))) {
            throw new AppError(403, 'attachment_type_disabled', 'Video uploads are disabled on this instance');
        }

        let row = await this.attachments.find(input.id);
        if (row) {
            if (row.scope !== input.scope) throw new AppError(404, 'not_found', 'Attachment not found');
            if (row.size !== input.size || (!vault && row.kind !== input.kind)) {
                throw new AppError(409, 'conflict', 'This attachment id is already used by another file');
            }
            if (row.status !== 'pending') return { attachment: row, upload: await this.stateOf(row, store) };
        } else {
            // 用过的 id 不能复活，否则别的设备会把新文件当成已删除的那个
            if (await this.tombstones.find('attachment', input.id)) {
                throw new AppError(410, 'gone', 'This attachment has been deleted');
            }
            row = {
                id: input.id,
                scope: input.scope,
                status: 'pending',
                // 私密附件的种类也不告诉服务端，一律记成 file
                kind: vault ? 'file' : input.kind,
                r2_key: objectKeyOf(input.id, input.scope),
                thumb_r2_key: null,
                size: input.size,
                thumb_size: input.thumbSize,
                name: vault ? null : input.name,
                mime: vault ? null : input.mime,
                width: vault ? null : input.width,
                height: vault ? null : input.height,
                duration_ms: vault ? null : input.durationMs,
                sha256: input.sha256,
                meta_enc: input.metaEnc,
                wrapped_dek: input.wrappedDek,
                nonce_prefix: input.noncePrefix,
                created_at: this.clock.now(),
                committed_at: null,
                unreferenced_at: null,
                change_seq: 0,
            };
            try {
                await this.db.batch(this.attachments.reserveStatements(row));
            } catch (err) {
                if (isCasFailure(err)) {
                    throw new AppError(507, 'storage_full', 'The attachment storage limit has been reached', {
                        needed_bytes: input.size + input.thumbSize,
                    });
                }
                // 同一个 id 的两个初始化请求同时到达：另一个已经写进去了，按续传处理
                const raced = await this.attachments.find(input.id);
                if (!raced) throw err;
                row = raced;
            }
        }

        await this.ensureMultipart(row, store);
        return { attachment: row, upload: await this.stateOf(row, store) };
    }

    /** 查询上传的进度，续传时用。 */
    async getUpload(id: string, gate: VaultGate): Promise<UploadSession> {
        const store = await this.files();
        const row = await this.requireRow(id, gate);
        if (row.status === 'pending') await this.ensureMultipart(row, store);
        return { attachment: row, upload: await this.stateOf(row, store) };
    }

    /** 小文件单次上传。重复上传是安全的，后一次覆盖前一次。 */
    async putBody(id: string, body: ReadableStream<Uint8Array>, length: number, gate: VaultGate): Promise<void> {
        const store = await this.files();
        const row = await this.requirePending(id, gate);
        if (isMultipart(row)) throw new AppError(400, 'invalid_request', 'This file must be uploaded in parts');
        if (length !== row.size) {
            throw new AppError(400, 'invalid_request', 'The upload size differs from the size declared at init', {
                expected_bytes: row.size,
            });
        }
        try {
            await store.put(row.r2_key, body, length, { sha256: row.sha256 });
        } catch (err) {
            if (err instanceof ChecksumMismatchError) {
                throw new AppError(400, 'invalid_request', 'The file content does not match the declared checksum', {
                    reason: 'checksum_mismatch',
                });
            }
            throw err;
        }
    }

    /** 上传一个分片。重复上传同一个分片是安全的。 */
    async putPart(
        id: string,
        partNumber: number,
        body: ReadableStream<Uint8Array>,
        length: number,
        gate: VaultGate,
    ): Promise<void> {
        const store = await this.files();
        const row = await this.requirePending(id, gate);
        const upload = await this.attachments.findUpload(id);
        if (!upload) throw new AppError(400, 'invalid_request', 'This file is not a multipart upload');
        if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > upload.total_parts) {
            throw new AppError(400, 'invalid_request', 'Part number out of range', { total_parts: upload.total_parts });
        }
        const expected =
            partNumber < upload.total_parts ? upload.part_size : row.size - upload.part_size * (upload.total_parts - 1);
        if (length !== expected) {
            throw new AppError(400, 'invalid_request', 'Wrong part size', { expected_bytes: expected });
        }
        const etag = await store.uploadPart(row.r2_key, upload.r2_upload_id, partNumber, body, length);
        await this.attachments.recordPart(id, partNumber, etag);
    }

    /**
     * 上传缩略图。大小必须等于初始化时声明的（配额是按那个数预留的）。
     * 私密附件的缩略图是密文，不看类型。
     */
    async putThumb(
        id: string,
        body: ReadableStream<Uint8Array>,
        length: number,
        contentType: string,
        gate: VaultGate,
    ): Promise<void> {
        const store = await this.files();
        const row = await this.requirePending(id, gate);
        if (row.thumb_size === 0) throw new AppError(400, 'invalid_request', 'No thumbnail was declared at init');
        if (length !== row.thumb_size) {
            throw new AppError(400, 'invalid_request', 'The thumbnail size differs from the size declared at init', {
                expected_bytes: row.thumb_size,
            });
        }
        const vault = row.scope === 'vault';
        if (!vault && !THUMB_MIME_TYPES.has(contentType)) {
            throw new AppError(400, 'invalid_request', 'Thumbnails must be JPEG, PNG or WebP');
        }
        await store.put(thumbKeyOf(row.r2_key), body, length, {
            contentType: vault ? 'application/octet-stream' : contentType,
        });
    }

    /**
     * 完成上传：确认文件已经完整地在 R2 里，然后把附件标成可用，预留的配额转为已用。
     * 重复调用是安全的。
     */
    async complete(id: string, gate: VaultGate): Promise<AttachmentRow> {
        const store = await this.files();
        const row = await this.requireRow(id, gate);
        if (row.status !== 'pending') return row;

        let size: number | null;
        const upload = await this.attachments.findUpload(id);
        if (upload) {
            const done = partsOf(upload);
            const missing: number[] = [];
            const parts: StoredPart[] = [];
            for (let n = 1; n <= upload.total_parts; n++) {
                const etag = done.get(n);
                if (etag === undefined) missing.push(n);
                else parts.push({ partNumber: n, etag });
            }
            if (missing.length > 0) {
                throw new AppError(409, 'conflict', 'Some parts have not been uploaded yet', {
                    missing_parts: missing.slice(0, 100),
                });
            }
            try {
                size = await store.completeMultipart(row.r2_key, upload.r2_upload_id, parts);
            } catch {
                // 上一次调用已经在 R2 里完成了，只是没来得及写数据库：对象在就继续
                size = await store.size(row.r2_key);
            }
        } else {
            size = await store.size(row.r2_key);
        }
        if (size === null) throw new AppError(409, 'conflict', 'The file has not been uploaded yet');
        if (size !== row.size) {
            // 不应该发生（每次上传都核对了长度）。发生了就整个作废，让客户端重来
            await this.discard(row, store);
            throw new AppError(
                400,
                'invalid_request',
                'The uploaded file size differs from the declared size; upload again',
                {
                    expected_bytes: row.size,
                },
            );
        }

        // 声明了缩略图却没有传上来（或者传的不对）：当作没有缩略图，不让它挡住正文
        let keepThumb = false;
        if (row.thumb_size > 0) {
            keepThumb = (await store.size(thumbKeyOf(row.r2_key))) === row.thumb_size;
            if (!keepThumb) await store.delete([thumbKeyOf(row.r2_key)]);
        }

        const now = this.clock.now();
        try {
            const results = await this.db.batch([
                this.attachments.assertPendingStatement(id),
                this.sync.bumpStatement(scopeOf(row)),
                ...this.attachments.commitStatements(scopeOf(row), row, keepThumb, now),
            ]);
            return {
                ...row,
                status: 'committed',
                committed_at: now,
                unreferenced_at: now,
                thumb_r2_key: keepThumb ? thumbKeyOf(row.r2_key) : null,
                thumb_size: keepThumb ? row.thumb_size : 0,
                change_seq: this.sync.seqFrom(results[1]),
            };
        } catch (err) {
            if (!isCasFailure(err)) throw err;
            // 另一个请求抢先完成了
            return this.requireRow(id, gate);
        }
    }

    /** 取消一次没完成的上传，释放预留的配额。已经不存在时什么都不做。 */
    async cancel(id: string, gate: VaultGate): Promise<void> {
        const store = await this.files();
        const row = await this.attachments.find(id);
        if (!row) return;
        if (row.scope === 'vault') await gate();
        if (row.status !== 'pending') {
            throw new AppError(
                409,
                'conflict',
                'The upload is already complete. Remove an unneeded attachment from the note and it will be collected automatically',
            );
        }
        await this.discard(row, store);
    }

    /**
     * 把一个已经被回收的附件放回来（从备份恢复笔记时用）。
     * 只有文件还在存储桶里才行：记录删除之后文件还会留一段时间，开启了「附件随备份保留」时留得更久。
     * 附件还在（没有被回收过）时直接返回它。私密附件要求解锁态，并且要带上它的几项密文。
     */
    async restore(input: RestoreAttachmentInput, gate: VaultGate): Promise<AttachmentRow> {
        const store = await this.files();
        const vault = input.scope === 'vault';
        if (vault) {
            await gate();
            this.assertVaultFields(input);
        } else if (input.metaEnc !== null || input.wrappedDek !== null || input.noncePrefix !== null) {
            throw new AppError(400, 'invalid_request', 'Normal attachments cannot carry ciphertext fields');
        }
        const existing = await this.attachments.find(input.id);
        if (existing) {
            if (existing.scope !== input.scope) throw new AppError(404, 'not_found', 'Attachment not found');
            if (existing.status !== 'pending') return existing;
            throw new AppError(409, 'conflict', 'This attachment is being uploaded');
        }
        const key = objectKeyOf(input.id, input.scope);
        if ((await store.size(key)) !== input.size) {
            throw new AppError(404, 'not_found', "This attachment's file is gone and cannot be restored");
        }
        const thumbSize = input.keepThumb ? await store.size(thumbKeyOf(key)) : null;
        const now = this.clock.now();
        const row: AttachmentRow = {
            id: input.id,
            scope: input.scope,
            status: 'committed',
            // 私密附件的种类、文件名、类型、尺寸都在密文里
            kind: vault ? 'file' : input.kind,
            r2_key: key,
            thumb_r2_key: thumbSize === null ? null : thumbKeyOf(key),
            size: input.size,
            thumb_size: thumbSize ?? 0,
            name: vault ? null : input.name,
            mime: vault ? null : input.mime,
            width: vault ? null : input.width,
            height: vault ? null : input.height,
            duration_ms: vault ? null : input.durationMs,
            sha256: input.sha256,
            meta_enc: input.metaEnc,
            wrapped_dek: input.wrappedDek,
            nonce_prefix: input.noncePrefix,
            created_at: input.createdAt ?? now,
            committed_at: now,
            // 放回来的时候还没有笔记引用它：随后恢复的笔记会引用，没有的话过了宽限期再被回收
            unreferenced_at: now,
            change_seq: 0,
        };
        try {
            const results = await this.db.batch([
                this.sync.bumpStatement(input.scope),
                ...this.attachments.reviveStatements(row, now),
            ]);
            return { ...row, change_seq: this.sync.seqFrom(results[0]) };
        } catch (err) {
            if (!isCasFailure(err)) throw err;
            // 另一个请求抢先放回来了
            return this.requireRow(input.id, async () => undefined);
        }
    }

    /** 私密附件的几项密文：必须都有，而且确实是对应种类的信封。 */
    private assertVaultFields(input: {
        metaEnc: string | null;
        wrappedDek: string | null;
        noncePrefix: string | null;
    }): void {
        if (
            !input.metaEnc ||
            !isEnvelope(
                input.metaEnc,
                ENVELOPE_KIND.attachmentMeta,
                VAULT.envelopeMinChars,
                VAULT.attachmentMetaEncChars,
            ) ||
            !input.wrappedDek ||
            !isEnvelope(input.wrappedDek, ENVELOPE_KIND.wrappedDek, VAULT.wrappedKeyChars, VAULT.wrappedKeyChars) ||
            !input.noncePrefix ||
            !new RegExp(`^[A-Za-z0-9_-]{${VAULT.noncePrefixChars}}$`).test(input.noncePrefix)
        ) {
            throw new AppError(400, 'invalid_request', 'Vault attachments need meta_enc, wrapped_dek and nonce_prefix');
        }
    }

    // ---------------------------------------------------------------- 读取

    /**
     * 打开附件或它的缩略图。请求头里的 Range 和 If-None-Match 交给 R2 处理。
     * 返回的 object 没有 body 表示内容没变（304）。
     */
    async open(
        id: string,
        variant: 'body' | 'thumb',
        headers: Headers,
        gate: VaultGate,
    ): Promise<{ attachment: AttachmentRow; object: StoredObject }> {
        await this.files();
        const row = await this.attachments.find(id);
        if (!row || row.status !== 'committed') throw new AppError(404, 'not_found', 'Attachment not found');
        // 没有解锁态的会话连密文都拿不到
        if (row.scope === 'vault') await gate();
        return this.openRow(row, variant, headers);
    }

    /**
     * 同上，但附件的记录由调用方给出。分享页读附件时用：它在查记录的同时做了归属校验
     * （这个附件确实属于被分享的那篇笔记），不能再按 id 另查一次。
     */
    async openRow(
        row: AttachmentRow,
        variant: 'body' | 'thumb',
        headers: Headers,
    ): Promise<{ attachment: AttachmentRow; object: StoredObject }> {
        const store = await this.files();
        const key = variant === 'thumb' ? row.thumb_r2_key : row.r2_key;
        if (!key) throw new AppError(404, 'not_found', 'This attachment has no thumbnail');

        const size = variant === 'thumb' ? row.thumb_size : row.size;
        if (!isSatisfiable(headers.get('Range'), size)) {
            throw new AppError(416, 'invalid_request', 'The requested range exceeds the file size', { size });
        }
        const object = await store.get(key, headers);
        // 记录在、文件不在：存储桶被换过或被手动清空了
        if (!object) throw new AppError(404, 'not_found', 'The attachment file does not exist');
        return { attachment: row, object };
    }

    /** 最大的若干个附件，以及各自被哪些笔记引用。 */
    async listLargest(limit: number): Promise<{ attachment: AttachmentRow; references: AttachmentReference[] }[]> {
        await this.files();
        const rows = await this.attachments.listLargest(NORMAL, limit);
        const references = await this.attachments.referencesOf(rows.map((row) => row.id));
        return rows.map((attachment) => ({
            attachment,
            references: references.filter((reference) => reference.attachment_id === attachment.id),
        }));
    }

    // ---------------------------------------------------------------- 定时回收

    /**
     * 定时任务调用。三件事，各有上限，做不完的留到下一次：
     * 1. 过期的上传：中止并释放预留的配额。
     * 2. 过了宽限期仍然没有被引用的附件：删除记录、写墓碑，文件记进待删除的清单。
     * 3. 清单里到期的文件：真正从 R2 删除，扣减已用的配额。
     *
     * keptSince：开启了「附件随备份保留」时，是最旧的一份备份的开始时间；在它之后才被删除的文件先不删。
     */
    async sweep(keptSince: number | null): Promise<SweepReport> {
        const report: SweepReport = { uploadsExpired: 0, attachmentsRetired: 0, objectsDeleted: 0 };
        const store = await this.storage.current();
        // 没有启用附件（或者停用了）时什么都不做：记录留着，重新绑定存储桶后一切照旧
        if (!store) return report;
        const now = this.clock.now();

        for (const row of await this.attachments.expiredPending(
            now - ATTACHMENTS.uploadTtlMs,
            (await this.storage.source()) === 's3' ? ATTACHMENTS.sweepUploadsS3 : ATTACHMENTS.sweepUploads,
        )) {
            await this.discard(row, store);
            report.uploadsExpired++;
        }

        const before = now - ATTACHMENTS.unreferencedGraceMs;
        for (const scope of NOTE_SCOPES) {
            const stale = await this.attachments.unreferenced(scope, before, ATTACHMENTS.sweepBatch);
            if (stale.length === 0) continue;
            const results = await this.db.batch([
                this.sync.bumpStatement(scope),
                ...this.attachments.retireStatements(
                    scope,
                    stale.map((row) => row.id),
                    before,
                    now,
                ),
            ]);
            report.attachmentsRetired += results[results.length - 1]?.meta.changes ?? 0;
        }

        const garbage = await this.attachments.dueGarbage(now - ATTACHMENTS.objectGraceMs, keptSince, 1000);
        if (garbage.length > 0) {
            // 先删文件再删清单：中途失败的话清单还在，下一次重删一遍，不会漏
            await store.delete(garbage.map((row) => row.key));
            await this.attachments.removeGarbage(garbage);
            report.objectsDeleted = garbage.length;
        }
        return report;
    }

    /**
     * 立刻删掉这几个文件。只删待删除清单里确实有的：清单是「这个文件已经没有记录在用」的凭据，
     * 不在清单里的 key 一律不碰。安全清除时用（见 MutationService.purgeNote）。
     * 没有启用附件时什么都不做，文件留在清单里，重新绑定存储桶之后由定时任务删除。
     */
    async shred(keys: string[]): Promise<void> {
        const store = await this.storage.current();
        if (!store) return;
        const garbage = await this.attachments.garbageByKeys(keys);
        if (garbage.length === 0) return;
        await store.delete(garbage.map((row) => row.key));
        await this.attachments.removeGarbage(garbage);
    }

    /** 每天对账一次：按实际的行重新汇总已用和已预留的空间。extraUsed 是备份占用的空间。 */
    async reconcile(extraUsed: number): Promise<void> {
        if (await this.storage.enabled()) await this.attachments.reconcile(extraUsed);
    }

    // ---------------------------------------------------------------- 内部

    private files(): Promise<ObjectStore> {
        return this.storage.require();
    }

    private async requireRow(id: string, gate: VaultGate): Promise<AttachmentRow> {
        const row = await this.attachments.find(id);
        if (row) {
            if (row.scope === 'vault') await gate();
            return row;
        }
        if (await this.tombstones.find('attachment', id))
            throw new AppError(410, 'gone', 'This attachment has been deleted');
        throw new AppError(404, 'not_found', 'Attachment not found');
    }

    private async requirePending(id: string, gate: VaultGate): Promise<AttachmentRow> {
        const row = await this.requireRow(id, gate);
        if (row.status !== 'pending') throw new AppError(409, 'conflict', 'This attachment has already been uploaded');
        return row;
    }

    /** 大文件需要一个分片上传的会话。没有就建一个；两个请求同时建时只留先写进数据库的那个。 */
    private async ensureMultipart(row: AttachmentRow, store: ObjectStore): Promise<void> {
        if (!isMultipart(row) || (await this.attachments.findUpload(row.id))) return;
        const uploadId = await store.createMultipart(row.r2_key);
        const now = this.clock.now();
        const inserted = await this.attachments.insertUpload({
            attachment_id: row.id,
            r2_upload_id: uploadId,
            part_size: partSizeOf(row),
            total_parts: Math.ceil(row.size / partSizeOf(row)),
            created_at: now,
            expires_at: row.created_at + ATTACHMENTS.uploadTtlMs,
        });
        if (!inserted) await store.abortMultipart(row.r2_key, uploadId);
    }

    private async stateOf(row: AttachmentRow, store: ObjectStore): Promise<UploadState> {
        const expiresAt = row.created_at + ATTACHMENTS.uploadTtlMs;
        const committed = row.status !== 'pending';
        if (!isMultipart(row)) {
            const uploaded = committed || (await store.size(row.r2_key)) === row.size;
            return {
                mode: 'single',
                partSize: row.size,
                totalParts: 1,
                completedParts: uploaded ? [1] : [],
                expiresAt,
            };
        }
        const totalParts = Math.ceil(row.size / partSizeOf(row));
        const upload = committed ? null : await this.attachments.findUpload(row.id);
        const completedParts = committed
            ? Array.from({ length: totalParts }, (_, index) => index + 1)
            : upload
              ? [...partsOf(upload).keys()].filter((n) => n >= 1 && n <= totalParts).sort((a, b) => a - b)
              : [];
        return { mode: 'multipart', partSize: partSizeOf(row), totalParts, completedParts, expiresAt };
    }

    /** 作废一次没完成的上传：中止分片会话，删掉已经传上来的文件，释放预留的配额。 */
    private async discard(row: AttachmentRow, store: ObjectStore): Promise<void> {
        const upload = await this.attachments.findUpload(row.id);
        try {
            await this.db.batch(this.attachments.discardStatements(row));
        } catch (err) {
            // 已经不是 pending 了（被别的请求完成或取消）：不能动它的文件，也不重复释放配额
            if (isCasFailure(err)) return;
            throw err;
        }
        // 数据库里已经没有它了，再去删文件。这一步失败也没关系，文件在待删除的清单里
        const keys = [row.r2_key, thumbKeyOf(row.r2_key)];
        if (upload) await store.abortMultipart(row.r2_key, upload.r2_upload_id);
        await store.delete(keys);
        await this.attachments.removeGarbage(keys.map((key) => ({ key, size: 0 })));
    }
}

const isMultipart = (row: Pick<AttachmentRow, 'size'>): boolean => row.size > ATTACHMENTS.singleUploadMaxBytes;

/**
 * Range 请求头能不能满足。只判断「起点在文件之外」和「要最后 0 个字节」这两种明确不行的情况，
 * 其余的（包括写法不规范的）交给 R2：它会按规范处理，或者当作没有 Range。
 */
function isSatisfiable(range: string | null, size: number): boolean {
    const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
    if (!match) return true;
    const [, start, end] = match;
    if (start === '') return end === '' || Number(end) > 0;
    return Number(start) < size && (end === '' || Number(end) >= Number(start));
}
