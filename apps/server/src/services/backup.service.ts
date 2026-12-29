// 定期备份到 R2（docs/16-deployment.md 第 8.5 节）。
//
// 一份备份是存储桶里 b/<id>/ 下的若干个分段（每行一条记录的 JSON 文本）加一个清单。
// 备份不是一口气做完的：每一段约 250 KB，是一次独立的调用。定时任务每 10 分钟触发一次，
// 每次触发连续调用自己几十次（ctx.exports），每次调用推进一段，进度记在数据库里。
// 清单最后写。没有清单的备份视为未完成，不能用来恢复。
//
// 备份里没有会话、主密码校验值这些不该被恢复出来的东西，也不复制附件的文件
//（它们已经在同一个存储桶里），只备份附件的元数据和引用关系。
// 私密笔记本的条目是密文；清单里带着解开它们要的 vk_id、盐、KDF 参数和两个必备的密钥槽（同加密导出），
// 备份之后重建过私密笔记本时，用备份时的二级密码或恢复密钥还能解开。
// 验证码器（格式 3 起）的条目也是原样的密文，单独成段放在最后；清单里带着它的 id、两把公钥和恢复密钥槽，
// 验证码器的数据丢了（重置过、D1 恢复到了更早的时候）时由服务端原样写回（restoreOtp）。
import { BACKUP, OTP, SUBREQUESTS } from '../config';
import type { Env } from '../env';
import { AppError } from '../errors';
import type { Clock } from '../infra/clock';
import { fromBase64Url } from '../infra/crypto';
import { isCasFailure } from '../infra/database';
import type { ObjectStore, StoredObject } from '../infra/object-store';
import { isValidSlotSignature } from '../infra/otp-signature';
import {
    backupPrefix,
    type BackupRepository,
    type BackupRow,
    type BackupTrigger,
    CHUNK_FILE,
    chunkName,
    MANIFEST_NAME,
} from '../repositories/backup.repository';
import type { InstanceRepository } from '../repositories/instance.repository';
import type { OtpRepository, OtpRow } from '../repositories/otp.repository';
import type { SyncHead, SyncRepository } from '../repositories/sync.repository';
import type { VaultRepository } from '../repositories/vault.repository';
import { type BackupSettings, resolveBackupSettings, resolveLimits, resolvePreferences } from '../settings';
import { EDITOR_SCHEMA_VERSION, REPORTED_VERSION } from '../version';
import type { InstanceService } from './instance.service';
import type { NotifyService } from './notify.service';
import { checkOtpKeys, isOtpUuid, otpItemEnvelope } from './otp.service';
import type { StorageService } from './storage.service';

const DAY_MS = 24 * 60 * 60 * 1000;

const otpDamaged = () => new AppError(400, 'invalid_request', 'The authenticator in this backup is damaged');

type Stage = 'folders' | 'notes' | 'attachments' | 'references' | 'otp' | 'manifest';

interface Counts {
    folders: number;
    notes: number;
    attachments: number;
    references: number;
    /** 验证码器的条目（格式 3 起） */
    otp_items: number;
}

/** 备份进行到哪了。存在 backups.cursor 里。 */
interface Cursor {
    stage: Stage;
    /** 这张表里上一段最后一行的主键。null 表示从头开始 */
    after: string | null;
    counts: Counts;
    /** 验证码器的条目从第几段开始（它们单独成段）。还没到那一步时为 null */
    otp_from: number | null;
    /**
     * 进入验证码器这一段时的验证码器（otpKeyOf）：没启用是 null。写清单时再读一次，变了（换过密钥、停用后重新启用）
     * 就把这一段退回去重做，分段里的密文和清单里的公钥、槽才对得上。UNKNOWN_OTP_KEY 是升级前开始的、没记下的
     */
    otp_key: string | null;
    /** 验证码器这几段占了多少字节，退回去重做时退掉 */
    otp_bytes: number;
}

/** 升级之前开始的备份，进度里没有 otp_key：不核对 */
const UNKNOWN_OTP_KEY = '?';

const START: Cursor = {
    stage: 'folders',
    after: null,
    counts: { folders: 0, notes: 0, attachments: 0, references: 0, otp_items: 0 },
    otp_from: null,
    otp_key: null,
    otp_bytes: 0,
};

/** 验证码器是哪一份：id 加根公钥。换密钥不改 id，所以要带上公钥 */
const otpKeyOf = (otp: { otp_id: string; root_public_key: string } | null): string | null =>
    otp ? `${otp.otp_id}.${otp.root_public_key}` : null;

/** 每个阶段的记录计入 counts 的哪一项 */
const COUNTED: Record<Exclude<Stage, 'manifest'>, keyof Counts> = {
    folders: 'folders',
    notes: 'notes',
    attachments: 'attachments',
    references: 'references',
    otp: 'otp_items',
};

const NEXT_STAGE: Record<Exclude<Stage, 'manifest'>, Stage> = {
    folders: 'notes',
    notes: 'attachments',
    attachments: 'references',
    references: 'otp',
    otp: 'manifest',
};

function parseCursor(text: string | null): Cursor {
    if (!text) return START;
    try {
        const parsed = JSON.parse(text) as Partial<Cursor>;
        if (parsed.stage && parsed.stage in { ...NEXT_STAGE, manifest: 1 }) {
            return {
                stage: parsed.stage,
                after: parsed.after ?? null,
                counts: { ...START.counts, ...parsed.counts },
                otp_from: parsed.otp_from ?? null,
                otp_key:
                    parsed.otp_key !== undefined ? parsed.otp_key : parsed.otp_from != null ? UNKNOWN_OTP_KEY : null,
                otp_bytes: parsed.otp_bytes ?? 0,
            };
        }
    } catch {
        // 落到下面
    }
    return START;
}

/** 清单里验证码器的一节（格式 3 起）。都是公钥、id 和密文，服务端恢复时原样写回 */
export interface BackupOtp {
    otp_id: string;
    sign_alg: string;
    root_public_key: string;
    recovery_public_key: string;
    recovery_slot: string;
    /** 根签名私钥对恢复密钥槽的签名。写回时用清单里的根签名公钥核对，对不上或没有就写 null */
    recovery_slot_signature?: string | null;
    created_at: number;
    rekeyed_at: number | null;
    /** 条目从第几段开始，一直到最后一段 */
    first_chunk: number;
    items: number;
}

/** 服务端恢复验证码器的进度：下一次从第几段接着读。done 为真时已经写回，可以在 App 里解锁了 */
export interface OtpRestoreProgress {
    done: boolean;
    nextChunk: number | null;
    items: number;
}

/** 让另一次调用去推进一段。调用不到自己时为 null，那时在当前的调用里直接做。 */
export type StepCaller = (origin: string) => Promise<{ done: boolean }>;

export interface BackupTickReport {
    /** 这次为什么什么都没做。做了事情时为 null */
    skipped: string | null;
    started: boolean;
    steps: number;
    completed: boolean;
    removed: number;
}

export interface BackupOverview {
    settings: BackupSettings;
    backups: BackupRow[];
    totalBytes: number;
    /** 下一次定期备份最早什么时候开始。没有开启定期备份时为 null */
    nextBackupAt: number | null;
}

export class BackupService {
    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly storage: StorageService,
        private readonly backups: BackupRepository,
        private readonly instances: InstanceRepository,
        private readonly vaults: VaultRepository,
        private readonly otps: OtpRepository,
        private readonly sync: SyncRepository,
        private readonly instance: InstanceService,
        private readonly notify: NotifyService,
        private readonly callStep: StepCaller | null,
    ) {}

    // ---------------------------------------------------------------- 接口用到的

    async overview(): Promise<BackupOverview> {
        await this.files();
        const instance = await this.instances.find();
        const settings = resolveBackupSettings(instance?.settings);
        const backups = await this.backups.list();
        const latest = backups.find((row) => row.status === 'complete');
        return {
            settings,
            backups,
            totalBytes: backups.reduce((sum, row) => sum + row.bytes, 0),
            nextBackupAt: settings.enabled
                ? latest
                    ? latest.started_at + settings.interval_days * DAY_MS
                    : this.clock.now()
                : null,
        };
    }

    /**
     * 立即开始一份备份。已经有一份在进行时返回那一份。
     * 手动开始的不看周期，也不看数据有没有变化；空间不够时拒绝。
     */
    async startManual(): Promise<BackupRow> {
        await this.files();
        const running = await this.backups.running();
        if (running) return running;
        const started = await this.begin('manual', await this.sync.head());
        if (!started) throw new AppError(507, 'storage_full', 'Not enough storage for a new backup');
        return started;
    }

    /** 读取备份的一个文件：清单，或者某一个分段。只有完成的备份才能读。 */
    async openFile(id: string, name: string): Promise<StoredObject & { body: ReadableStream<Uint8Array> }> {
        const store = await this.files();
        if (name !== MANIFEST_NAME && !CHUNK_FILE.test(name)) {
            throw new AppError(404, 'not_found', 'The backup has no such file');
        }
        const backup = await this.backups.find(id);
        if (!backup || backup.status !== 'complete') throw new AppError(404, 'not_found', 'Backup not found');
        const object = await store.get(backupPrefix(id) + name);
        if (!object?.body) throw new AppError(404, 'not_found', 'The backup has no such file');
        return { ...object, body: object.body };
    }

    /**
     * 从一份备份原样写回验证码器（格式 3 起，docs/16-deployment.md 第 8.5 节）。只在现在没有启用时可以：
     * 正在用的验证码器不能被旧的盖掉，要先在 App 里停用或重置。
     * 一次读一段；done 为假时用 next_chunk 再请求一次。最后一步才写验证码器那一行，没做完之前 App 看不到它。
     */
    async restoreOtp(id: string, from: number | null): Promise<OtpRestoreProgress> {
        const store = await this.files();
        const backup = await this.backups.find(id);
        if (!backup || backup.status !== 'complete') throw new AppError(404, 'not_found', 'Backup not found');
        if (await this.otps.find()) {
            throw new AppError(409, 'otp_exists', 'Disable or reset the authenticator in the app before restoring it');
        }
        const manifest = JSON.parse(await this.readText(store, backupPrefix(id) + MANIFEST_NAME)) as {
            format?: number;
            chunks?: string[];
            otp?: BackupOtp | null;
        };
        const otp = manifest.otp;
        const chunks = Array.isArray(manifest.chunks) ? manifest.chunks : [];
        if ((manifest.format ?? 0) < 3 || !otp) {
            throw new AppError(404, 'not_found', 'This backup does not contain the authenticator');
        }
        try {
            checkOtpKeys({
                otpId: otp.otp_id,
                rootPublicKey: otp.root_public_key,
                recoveryPublicKey: otp.recovery_public_key,
                recoverySlot: otp.recovery_slot,
            });
        } catch {
            throw otpDamaged();
        }
        // 清单里原样写进 otp 那一行的几项也核对：只有存储桶里的清单被改过才会不对
        const isCount = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
        if (
            otp.sign_alg !== OTP.signAlg ||
            !isCount(otp.created_at) ||
            !(otp.rekeyed_at === null || isCount(otp.rekeyed_at)) ||
            !isCount(otp.items) ||
            !isCount(otp.first_chunk) ||
            otp.first_chunk > chunks.length ||
            !chunks.slice(otp.first_chunk).every((name) => typeof name === 'string' && CHUNK_FILE.test(name))
        ) {
            throw otpDamaged();
        }
        const first = otp.first_chunk;
        const index = from ?? first;
        if (index < first || index > chunks.length) throw new AppError(400, 'invalid_request', 'No such chunk');
        try {
            return await this.restoreOtpChunk(store, id, otp, chunks, index, from === null);
        } catch (err) {
            if (!isCasFailure(err)) throw err;
            // 中途有人启用了验证码器（清掉了写回的条目），或者另一次写回（同一份或别的备份）撞在一起。从头再来
            throw new AppError(409, 'conflict', 'The authenticator changed during the restore; start again');
        }
    }

    /** 写回的一步：第一步先清空，然后写第 index 段；读完最后一段时写验证码器那一行。 */
    private async restoreOtpChunk(
        store: ObjectStore,
        id: string,
        otp: BackupOtp,
        chunks: string[],
        index: number,
        first: boolean,
    ): Promise<OtpRestoreProgress> {
        if (first) await this.otps.clearForRestore();

        if (index < chunks.length) {
            const items: { id: string; version: number; data: string; size: number }[] = [];
            const text = await this.readText(store, backupPrefix(id) + chunks[index]);
            for (const line of text.split('\n')) {
                if (line.trim() === '') continue;
                const record = JSON.parse(line) as { type?: unknown; id?: unknown; version?: unknown; data?: unknown };
                if (record.type !== 'otp_item') continue;
                const envelope = typeof record.data === 'string' ? otpItemEnvelope(record.data) : null;
                if (
                    typeof record.id !== 'string' ||
                    !isOtpUuid(record.id) ||
                    typeof record.version !== 'number' ||
                    !Number.isSafeInteger(record.version) ||
                    record.version < 1 ||
                    !envelope
                ) {
                    throw otpDamaged();
                }
                items.push({
                    id: record.id,
                    version: record.version,
                    data: record.data as string,
                    size: envelope.length,
                });
            }
            if (items.length > 0) await this.otps.restoreItems(id, items, this.clock.now());
            if (index + 1 < chunks.length) return { done: false, nextChunk: index + 1, items: otp.items };
        }

        // 条目都来自这份备份、条数对得上才写（otp.repository.ts 的 finishRestore）
        await this.otps.finishRestore(
            id,
            {
                otpId: otp.otp_id,
                signAlg: otp.sign_alg,
                rootPublicKey: otp.root_public_key,
                recoveryPublicKey: otp.recovery_public_key,
                recoverySlot: otp.recovery_slot,
                recoverySlotSignature: await this.checkedSlotSignature(otp),
                now: otp.created_at,
                rekeyedAt: otp.rekeyed_at,
            },
            otp.items,
        );
        return { done: true, nextChunk: null, items: otp.items };
    }

    /** 清单里槽的签名：用清单里的根签名公钥核对过的才写回，对不上或没有就是 null（App 解锁后会补上）。 */
    private async checkedSlotSignature(otp: BackupOtp): Promise<string | null> {
        const signature = otp.recovery_slot_signature;
        if (typeof signature !== 'string') return null;
        const rootKey = fromBase64Url(otp.root_public_key);
        const slot = fromBase64Url(otp.recovery_slot);
        if (!rootKey || !slot) return null;
        return (await isValidSlotSignature(rootKey, otp.otp_id, slot, signature)) ? signature : null;
    }

    private async readText(store: ObjectStore, key: string): Promise<string> {
        const object = await store.get(key);
        if (!object?.body) throw new AppError(404, 'not_found', 'The backup has no such file');
        return new Response(object.body).text();
    }

    /** 删除一份备份：先删文件，再删记录。 */
    async remove(id: string): Promise<void> {
        const store = await this.files();
        const backup = await this.backups.find(id);
        if (!backup) throw new AppError(404, 'not_found', 'Backup not found');
        await this.destroy(backup, store);
    }

    async removeAll(): Promise<number> {
        const store = await this.files();
        const all = await this.backups.list();
        for (const backup of all) await this.destroy(backup, store);
        return all.length;
    }

    // ---------------------------------------------------------------- 定时任务用到的

    /**
     * 已删除的附件的文件要留到什么时候之后：开启了「附件随备份保留」时，是还在的备份里最早的开始时间
     * ——在它之后才被删除的附件，那份备份里还有它的记录，从那份备份恢复的笔记还要用它的文件。
     */
    async keptSince(): Promise<number | null> {
        if (!(await this.storage.enabled())) return null;
        const instance = await this.instance.getCached();
        if (!resolveBackupSettings(instance?.settings).retain_attachments) return null;
        return this.backups.oldestStartedAt();
    }

    /** 全部备份占用的空间，对账用。 */
    async totalBytes(): Promise<number> {
        return (await this.storage.enabled()) ? this.backups.totalBytes() : 0;
    }

    /**
     * 定时任务每次触发时调用：到期了就开始一份新的备份，有进行中的就往前推进，做完了就轮换。
     */
    async tick(): Promise<BackupTickReport> {
        const report: BackupTickReport = { skipped: null, started: false, steps: 0, completed: false, removed: 0 };
        const store = await this.storage.current();
        if (!store) return { ...report, skipped: 'disabled' };
        const instance = await this.instance.getCached();
        if (!instance) return { ...report, skipped: 'unclaimed' };
        // 节流或写保护时暂停：备份要消耗请求数和写入行，这时候应该把额度留给主人
        const state = (await this.instance.budgetStatus()).state;
        if (state !== 'normal') return { ...report, skipped: state };

        const settings = resolveBackupSettings(instance.settings);
        const now = this.clock.now();
        let running = await this.backups.running();
        if (running && now - running.started_at > BACKUP.stallMs) {
            await this.abandon(running, store, 'stalled');
            await this.notify.send({ kind: 'backup_abandoned', startedAt: running.started_at });
            running = null;
        }

        if (!running && settings.enabled) {
            const latest = await this.backups.latestComplete();
            if (!latest || now - latest.started_at >= settings.interval_days * DAY_MS) {
                const head = await this.sync.head();
                // 上次备份之后数据没有任何变化：不重复占用空间
                const changed =
                    !latest ||
                    head.normal !== latest.normal_seq ||
                    head.vault !== latest.vault_seq ||
                    head.otp !== latest.otp_seq;
                if (changed) {
                    running = await this.begin('schedule', head);
                    report.started = running !== null;
                    if (!running) report.skipped = 'storage_full';
                }
            }
        }

        if (running) {
            // 每一段是一次调用自己，算一个对外请求；走 S3 接口时，这次调用里清理之类已经用掉的也要扣掉
            const budget = SUBREQUESTS.limit - SUBREQUESTS.reserve - this.storage.externalRequests();
            const max = this.callStep ? Math.max(0, Math.min(BACKUP.stepsPerTick, budget)) : BACKUP.inlineStepsPerTick;
            if (max === 0) report.skipped = 'subrequests';
            const origin = instance.canonical_origin;
            try {
                for (; report.steps < max && !report.completed; report.steps++) {
                    const result = this.callStep ? await this.callStep(origin) : await this.step();
                    report.completed = result.done;
                }
            } catch {
                // 这一段没做成（存储桶暂时不可用、调用失败）：进度没有动，下一次触发时从同一段重来。
                // 同一份备份出错到第三次时发邮件通知
                report.skipped = 'step_failed';
                await this.notify.backupFailed(running.id, running.started_at);
            }
        }

        // 轮换放在最后，而且只在没有备份在进行时做：新的一份完成之后才删旧的
        if (!running || report.completed) report.removed = await this.rotate(settings.keep, store);
        return report;
    }

    /**
     * 推进一段：从上次停下的地方接着读，凑够一段的大小就写成一个文件，记下新的进度。
     * 各张表都读完之后写清单，备份完成。返回是否已经完成。
     *
     * 同一段被执行两次是安全的：文件名由段的序号决定，后一次覆盖前一次；进度只会被记一次。
     */
    async step(): Promise<{ done: boolean }> {
        const store = await this.storage.current();
        if (!store) return { done: true };
        const backup = await this.backups.running();
        if (!backup) return { done: true };

        let cursor = parseCursor(backup.cursor);
        const lines: string[] = [];
        let size = 0;
        let notes = 0;
        while (cursor.stage !== 'manifest' && size < BACKUP.chunkBytes) {
            if (cursor.stage === 'otp' && cursor.otp_from === null) {
                // 验证码器的条目单独成段：前面还有别的记录时先把这一段写掉，下一次从新的一段开始。
                // 这样服务端恢复时只读最后这几段（清单里的 otp.first_chunk）
                if (lines.length > 0) break;
                cursor = {
                    ...cursor,
                    otp_from: backup.chunk_count,
                    otp_key: otpKeyOf(await this.otps.find()),
                    otp_bytes: 0,
                };
            }
            const part = await this.read(cursor, BACKUP.chunkBytes - size);
            size += part.bytes;
            lines.push(...part.lines);
            if (cursor.stage === 'notes') notes += part.lines.length;
            cursor = part.next;
        }

        let chunkCount = backup.chunk_count;
        let stored = backup.cursor;
        if (lines.length > 0 || cursor.stage !== parseCursor(backup.cursor).stage) {
            let bytes = 0;
            if (lines.length > 0) {
                bytes = await store.putText(
                    backupPrefix(backup.id) + chunkName(backup.chunk_count),
                    lines.join('\n') + '\n',
                    'application/x-ndjson',
                );
                chunkCount++;
                // 验证码器的条目单独成段：otp_from 定下之后写的段都是它的
                if (cursor.otp_from !== null) cursor = { ...cursor, otp_bytes: cursor.otp_bytes + bytes };
            }
            stored = JSON.stringify(cursor);
            const advanced = await this.backups.advance(backup.id, backup.cursor, stored, {
                chunks: lines.length > 0 ? 1 : 0,
                bytes,
                notes,
            });
            // 另一次调用已经推进过这一段了：这次到此为止，下一次从新的进度接着做
            if (!advanced) return { done: false };
        }
        if (cursor.stage !== 'manifest') return { done: false };

        // 验证码器这一段读的是哪一份，清单就写哪一份。读完之后换过密钥、停用后重新启用的，分段里是旧的密文（全部或前面一部分），
        // 配上新的公钥和槽就解不开：退回去重做这一段。停用了的照旧写 null
        const otp = await this.otps.find();
        if (otp && cursor.otp_key !== UNKNOWN_OTP_KEY && otpKeyOf(otp) !== cursor.otp_key) {
            await this.redoOtp(backup, stored, cursor, chunkCount, store);
            return { done: false };
        }
        return { done: await this.finish(backup, stored, cursor, chunkCount, store, otp) };
    }

    /** 把验证码器这一段退回去重做：段数退回 otp_from，删掉那几段，占用退掉。 */
    private async redoOtp(
        backup: BackupRow,
        stored: string | null,
        cursor: Cursor,
        chunkCount: number,
        store: ObjectStore,
    ): Promise<void> {
        const from = cursor.otp_from ?? chunkCount;
        const restart: Cursor = {
            ...cursor,
            stage: 'otp',
            after: null,
            counts: { ...cursor.counts, otp_items: 0 },
            otp_from: null,
            otp_key: null,
            otp_bytes: 0,
        };
        // 先改进度再删文件：进度没改成（另一次调用已经写完清单、或者已经退过了）就什么都不删
        if (!(await this.backups.rewind(backup.id, stored, JSON.stringify(restart), from, cursor.otp_bytes))) return;
        const keys: string[] = [];
        for (let index = from; index < chunkCount; index++) keys.push(backupPrefix(backup.id) + chunkName(index));
        if (keys.length > 0) await store.delete(keys);
    }

    // ---------------------------------------------------------------- 内部

    private async files(): Promise<ObjectStore> {
        const store = await this.storage.current();
        if (!store)
            throw new AppError(
                404,
                'attachments_disabled',
                'Attachment storage is not enabled on this instance, so there are no scheduled backups',
            );
        return store;
    }

    /**
     * 从 cursor 的位置读一批记录，最多 budget 字节（笔记至少读一篇）。
     * 返回这批记录、它们大约多少字节、读完之后的位置。
     * 字节数是估计的：笔记按正文的字节数算（中文一个字三个字节，不能按字符数算），别的记录按文本长度算。
     */
    private async read(cursor: Cursor, budget: number): Promise<{ lines: string[]; bytes: number; next: Cursor }> {
        const advance = (
            stage: Exclude<Stage, 'manifest'>,
            lines: string[],
            last: string | null,
            more: boolean,
            bytes = lines.reduce((sum, line) => sum + line.length + 1, 0),
        ) => ({
            lines,
            bytes,
            next: {
                ...cursor,
                stage: more ? stage : NEXT_STAGE[stage],
                after: more ? last : null,
                counts: { ...cursor.counts, [COUNTED[stage]]: cursor.counts[COUNTED[stage]] + lines.length },
            } satisfies Cursor,
        });

        switch (cursor.stage) {
            case 'folders': {
                const page = await this.backups.foldersAfter(cursor.after, BACKUP.rowsPerChunk);
                return advance('folders', page.lines, page.last, page.lines.length === BACKUP.rowsPerChunk);
            }
            case 'notes': {
                // 先只看大小，决定这一段放到哪一篇为止，再把这几篇连同正文读出来
                const sizes = await this.backups.noteSizesAfter(cursor.after, BACKUP.notesPerChunk);
                if (sizes.length === 0) return advance('notes', [], null, false);
                let taken = 0;
                let total = 0;
                while (taken < sizes.length && (taken === 0 || total + sizes[taken]!.content_size <= budget)) {
                    total += sizes[taken]!.content_size;
                    taken++;
                }
                const page = await this.backups.notesBetween(cursor.after, sizes[taken - 1]!.id);
                const more = taken < sizes.length || sizes.length === BACKUP.notesPerChunk;
                // 每篇另算几百字节的元数据
                return advance('notes', page.lines, sizes[taken - 1]!.id, more, total + page.lines.length * 400);
            }
            case 'attachments': {
                const page = await this.backups.attachmentsAfter(cursor.after, BACKUP.rowsPerChunk);
                return advance('attachments', page.lines, page.last, page.lines.length === BACKUP.rowsPerChunk);
            }
            case 'references': {
                const page = await this.backups.referencesAfter(cursor.after, BACKUP.referencesPerChunk);
                return advance('references', page.lines, page.last, page.lines.length === BACKUP.referencesPerChunk);
            }
            case 'otp': {
                const page = await this.backups.otpItemsAfter(cursor.after, BACKUP.otpItemsPerRead, budget);
                // 按字节截断过，拿不准后面还有没有：有拿到就当还有，下一次读到空的才算完
                return advance('otp', page.lines, page.last, page.lines.length > 0);
            }
            case 'manifest':
                return { lines: [], bytes: 0, next: cursor };
        }
    }

    /**
     * 私密笔记本的密钥材料：和加密导出带走的相同（GET /vault/keyslots），都是密文或公开的参数，
     * 不含校验值和 Passkey 的槽。没有创建私密笔记本时为 null。
     */
    private async vaultKeys() {
        const [vault, keyslots] = await Promise.all([this.vaults.find(), this.vaults.listRequiredSlots()]);
        if (!vault) return null;
        return {
            params: {
                vk_id: vault.vk_id,
                kdf_salt: vault.kdf_salt,
                kdf: JSON.parse(vault.kdf_params) as unknown,
            },
            keyslots: keyslots.map((slot) => ({ id: slot.id, kind: slot.kind, wrapped_vk: slot.wrapped_vk })),
        };
    }

    /**
     * 验证码器的一节：id、两把公钥、恢复密钥槽和它的签名（都是公开的或密文），条目从第几段开始。没有启用时为 null。
     * 备份期间停用、重置过的，条目可能已经写进分段里了，但这里为 null，这份备份就恢复不了验证码器。
     */
    private otpSection(otp: OtpRow | null, from: number | null, chunkCount: number, items: number): BackupOtp | null {
        if (!otp) return null;
        return {
            otp_id: otp.otp_id,
            sign_alg: otp.sign_alg,
            root_public_key: otp.root_public_key,
            recovery_public_key: otp.recovery_public_key,
            recovery_slot: otp.recovery_slot,
            recovery_slot_signature: otp.recovery_slot_signature,
            created_at: otp.created_at,
            rekeyed_at: otp.rekeyed_at,
            first_chunk: from ?? chunkCount,
            items,
        };
    }

    /** 写清单，把备份标成完成。返回是否完成（另一次调用在这期间把进度退回去了时为 false）。 */
    private async finish(
        backup: BackupRow,
        stored: string | null,
        cursor: Cursor,
        chunkCount: number,
        store: ObjectStore,
        otpRow: OtpRow | null,
    ): Promise<boolean> {
        const counts = cursor.counts;
        const instance = await this.instances.find();
        const head = await this.sync.head();
        const vault = await this.vaultKeys();
        const otp = this.otpSection(otpRow, cursor.otp_from, chunkCount, counts.otp_items);
        const now = this.clock.now();
        const manifest = {
            kind: 'securenote-backup',
            format: BACKUP.format,
            backup_id: backup.id,
            instance_id: instance?.instance_id ?? null,
            triggered_by: backup.triggered_by,
            started_at: backup.started_at,
            completed_at: now,
            // 备份不是某一瞬间的快照：进行期间被修改的笔记，备份里可能是修改前或修改后的版本
            seq: {
                normal_start: backup.normal_seq,
                vault_start: backup.vault_seq,
                otp_start: backup.otp_seq,
                normal_end: head.normal,
                vault_end: head.vault,
                otp_end: head.otp,
            },
            chunks: Array.from({ length: chunkCount }, (_, index) => chunkName(index)),
            counts,
            vault,
            otp,
            server_version: REPORTED_VERSION,
            editor_schema_version: EDITOR_SCHEMA_VERSION,
            settings: {
                limits: resolveLimits(instance?.settings, this.env),
                storage_quota_bytes: instance?.r2_quota_bytes ?? null,
                backup: resolveBackupSettings(instance?.settings),
                preferences: resolvePreferences(instance?.settings),
            },
        };
        const bytes = await store.putText(
            backupPrefix(backup.id) + MANIFEST_NAME,
            JSON.stringify(manifest),
            'application/json',
        );
        return this.backups.complete(backup.id, stored, now, bytes);
    }

    /**
     * 开始一份备份。先估算它有多大，空间不够时不开始：定期的记下一条「被跳过」，手动的由调用方报错。
     * 返回开始了的那一份；没能开始时返回 null。
     */
    private async begin(trigger: BackupTrigger, head: SyncHead): Promise<BackupRow | null> {
        const now = this.clock.now();
        const row = {
            id: crypto.randomUUID(),
            triggered_by: trigger,
            started_at: now,
            normal_seq: head.normal,
            vault_seq: head.vault,
            otp_seq: head.otp,
        };

        const latest = await this.backups.latestComplete();
        // 有上一份就按它的大小估（留两成余量），没有就按全部正文的大小估
        const estimate = (latest ? Math.ceil(latest.bytes * 1.2) : await this.backups.contentBytes()) + 64 * 1024;
        const instance = await this.instances.find();
        const free = instance
            ? instance.r2_quota_bytes - instance.r2_bytes_used - instance.r2_bytes_reserved
            : Number.POSITIVE_INFINITY;
        if (estimate > free) {
            if (trigger === 'schedule') {
                // 每 10 分钟会再试一次，但「被跳过」只记一条，不刷屏
                const newest = (await this.backups.list())[0];
                if (!(newest && newest.status === 'failed' && newest.error === 'storage_full')) {
                    await this.backups.recordFailure(row, 'storage_full');
                }
                // 邮件同样只在第一次被跳过时发，空间够了、备份开始之后再被跳过才再发
                if (instance) {
                    await this.notify.enter({
                        kind: 'backup_skipped',
                        usedBytes: instance.r2_bytes_used,
                        quotaBytes: instance.r2_quota_bytes,
                    });
                }
            }
            return null;
        }

        if (!(await this.backups.start(row))) return this.backups.running();
        await this.notify.leave('backup_skipped');
        return this.backups.find(row.id);
    }

    /** 轮换：删掉超出保留份数的备份，以及放了很久的失败记录。一次只删几份，剩下的留给下一次。 */
    private async rotate(keep: number, store: ObjectStore): Promise<number> {
        const surplus = await this.backups.surplus(keep);
        const stale = await this.backups.staleFailures(this.clock.now() - BACKUP.failureRetentionMs);
        const doomed = [...surplus, ...stale].slice(0, BACKUP.removalsPerTick);
        for (const backup of doomed) await this.destroy(backup, store);
        return doomed.length;
    }

    /** 放弃一份没做完的备份：删掉它的文件，记成失败。 */
    private async abandon(backup: BackupRow, store: ObjectStore, error: string): Promise<void> {
        await this.deleteFiles(backup, store);
        await this.backups.fail(backup, this.clock.now(), error);
    }

    private async destroy(backup: BackupRow, store: ObjectStore): Promise<void> {
        await this.deleteFiles(backup, store);
        await this.backups.remove(backup);
    }

    /** 删除一份备份在存储桶里的全部文件。文件名由段数决定，不需要列目录。 */
    private async deleteFiles(backup: BackupRow, store: ObjectStore): Promise<void> {
        const prefix = backupPrefix(backup.id);
        // 多算一段：某一段可能写了文件却没来得及记进段数
        const keys = [prefix + MANIFEST_NAME];
        for (let index = 0; index <= backup.chunk_count; index++) keys.push(prefix + chunkName(index));
        for (let offset = 0; offset < keys.length; offset += 1000) {
            await store.delete(keys.slice(offset, offset + 1000));
        }
    }
}
