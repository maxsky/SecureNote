// 定时清理（docs/08-data-model.md 第 9、10 节）。Cron 每 10 分钟触发一次，只有每小时的第一次运行它（scheduled.ts）。
//
// 每一项都有上限，一次做不完的留到下一次：定时任务同样受 CPU 和数据库调用次数的限制。
// 各项的频率不同，按触发时刻的 UTC 小时错开，避免把读写集中在同一次运行里。
import { APPLIED_MUTATION_RETENTION_MS, DEVICE, SYNC, TOMBSTONE_RETENTION_MS } from '../config';
import type { Env } from '../env';
import type { Clock } from '../infra/clock';
import type { Database } from '../infra/database';
import { AppliedMutationRepository } from '../repositories/applied-mutation.repository';
import { OtpRepository } from '../repositories/otp.repository';
import { DeviceRepository } from '../repositories/device.repository';
import type { FolderRepository } from '../repositories/folder.repository';
import type { NoteRepository } from '../repositories/note.repository';
import { NOTE_SCOPES, type Scope, SYNC_SCOPES } from '../repositories/sync.repository';
import { resolveLimits } from '../settings';
import type { AttachmentService } from './attachment.service';
import type { BackupService } from './backup.service';
import type { InstanceService } from './instance.service';
import type { MutationService } from './mutation.service';
import type { ShareService } from './share.service';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** 每天做一次的任务在 UTC 几点做。选在凌晨，离每日额度重置不久，额度最宽裕 */
const DAILY_HOUR = 3;
/** 回收站到期清理每隔几个小时做一次 */
const TRASH_EVERY_HOURS = 6;
/** 一次运行最多物理删除多少批（每批最多 SYNC.purgeBatchSize 行） */
const MAX_PURGE_BATCHES = 10;
/** 一次运行最多回收多少条墓碑 */
const MAX_TOMBSTONES = 1000;
/** 一次运行最多回收多少条处理过的变更。每天的写入预算用满时一天约一万多条，这样一天能清完 */
const MAX_APPLIED_MUTATIONS = 20_000;

export interface MaintenanceReport {
    skipped: string | null;
    purgedNotes: number;
    purgedFolders: number;
    tombstonesRemoved: number;
    /** 超过 30 天、回收掉的处理过的变更 */
    appliedMutationsRemoved: number;
    sessionsRemoved: number;
    /** 过期后被中止的上传 */
    uploadsExpired: number;
    /** 没有笔记引用、记录被删除的附件 */
    attachmentsRetired: number;
    /** 真正从存储桶里删除的文件 */
    objectsDeleted: number;
    /** 到期后被删除的分享 */
    sharesExpired: number;
    /** 过期后被删除的验证码器的中转和换密钥的暂存（行数） */
    otpExpired: number;
}

export class MaintenanceService {
    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly db: Database,
        private readonly folders: FolderRepository,
        private readonly notes: NoteRepository,
        private readonly mutations: MutationService,
        private readonly instance: InstanceService,
        private readonly attachments: AttachmentService,
        private readonly backups: BackupService,
        private readonly shares: ShareService,
    ) {}

    /**
     * 跑一遍这个时刻该做的清理。`force` 为真时不看小时，全部都做（测试和手动触发用）。
     * 返回做了什么，只用于日志，里面没有任何笔记内容。
     */
    async run(force = false): Promise<MaintenanceReport> {
        const report: MaintenanceReport = {
            skipped: null,
            purgedNotes: 0,
            purgedFolders: 0,
            tombstonesRemoved: 0,
            appliedMutationsRemoved: 0,
            sessionsRemoved: 0,
            uploadsExpired: 0,
            attachmentsRetired: 0,
            objectsDeleted: 0,
            sharesExpired: 0,
            otpExpired: 0,
        };
        const instance = await this.instance.getCached();
        if (!instance) return { ...report, skipped: 'unclaimed' };
        // 写入额度用完时不再消耗：清理晚一天做没有任何影响
        if ((await this.instance.budgetStatus()).state === 'write_protected') {
            return { ...report, skipped: 'write_protected' };
        }

        const now = this.clock.now();
        const hour = Math.floor((now % DAY_MS) / HOUR_MS);

        // 到期的分享每次都清：访问时本来就会校验有效期，这里只是把没用的行删掉，没有到期的就什么都不写
        report.sharesExpired = await this.shares.sweep();
        // 验证码器过期的中转（5 分钟）和换密钥的暂存（30 分钟）同样每次都清，表里通常是空的
        report.otpExpired = await new OtpRepository(this.db).removeExpired(now);

        if (force || hour % TRASH_EVERY_HOURS === 0) {
            const retentionDays = resolveLimits(instance.settings, this.env).trash_retention_days;
            await this.emptyExpiredTrash(now - retentionDays * DAY_MS, report);
            // 附件的回收排在回收站之后：刚被物理删除的笔记放开的附件，从此刻开始计宽限期
            Object.assign(report, await this.attachments.sweep(await this.backups.keptSince()));
        }
        if (force || hour === DAILY_HOUR) {
            report.tombstonesRemoved = await this.collectTombstones(now - TOMBSTONE_RETENTION_MS);
            report.appliedMutationsRemoved = await new AppliedMutationRepository(this.db).removeBefore(
                now - APPLIED_MUTATION_RETENTION_MS,
                MAX_APPLIED_MUTATIONS,
            );
            report.sessionsRemoved = await this.removeStaleRows(now);
            await this.attachments.reconcile(await this.backups.totalBytes());
        }
        return report;
    }

    /** 回收站到期：物理删除，写墓碑。文件夹连同里面的内容一起删。 */
    private async emptyExpiredTrash(before: number, report: MaintenanceReport): Promise<void> {
        let batches = 0;
        for (const scope of NOTE_SCOPES) {
            while (batches < MAX_PURGE_BATCHES) {
                const ids = await this.notes.expiredIds(scope, before, SYNC.purgeBatchSize);
                if (ids.length === 0) break;
                await this.mutations.purgeNotes(scope, ids);
                report.purgedNotes += ids.length;
                batches++;
            }
            // 文件夹一个一个删：每个都可能带着很多内容
            const folderIds = await this.folders.expiredIds(scope, before, MAX_PURGE_BATCHES);
            for (const id of folderIds) {
                if (batches >= MAX_PURGE_BATCHES) return;
                const result = await this.mutations.purgeFolder(scope, { mutationId: crypto.randomUUID(), id });
                // 每次调用最多做 SYNC.purgeBatchesPerRequest 批；没删完的下一次运行接着删
                batches += result.hasMore ? SYNC.purgeBatchesPerRequest : 1;
                if (!result.hasMore) report.purgedFolders++;
            }
        }
    }

    /**
     * 回收满 90 天的墓碑，并把「最早还有效的游标」推进到被回收的最大序号。
     * 之后带着更早的游标来拉取的设备会被要求全量重同步：它错过的那些删除已经无从得知了。
     * 两条语句在同一批里，水位和删除要么都发生，要么都不发生。
     */
    private async collectTombstones(before: number): Promise<number> {
        let removed = 0;
        // 墓碑按全部的流回收，验证码器的也在里面（M13）
        for (const scope of SYNC_SCOPES) {
            const expired = `SELECT rowid FROM tombstones WHERE scope = ?1 AND created_at < ?2 ORDER BY change_seq LIMIT ?3`;
            const [, result] = await this.db.batch([
                this.db
                    .prepare(
                        `UPDATE sync_meta
                         SET min_valid_seq = MAX(min_valid_seq, COALESCE(
                             (SELECT MAX(change_seq) FROM tombstones WHERE rowid IN (${expired})), 0))
                         WHERE scope = ?1`,
                    )
                    .bind(scope, before, MAX_TOMBSTONES),
                this.db
                    .prepare(`DELETE FROM tombstones WHERE rowid IN (${expired})`)
                    .bind(scope, before, MAX_TOMBSTONES),
            ]);
            removed += result?.meta.changes ?? 0;
        }
        return removed;
    }

    /**
     * 过期的会话、早已失效的失败计数、三个月前的用量记录，以及很久没用来登录的设备。它们留着没有害处，只是占地方。
     * 设备放在会话之后删：还有会话挂在上面的不删。
     */
    private async removeStaleRows(now: number): Promise<number> {
        const [sessions] = await this.db.batch([
            this.db.prepare(`DELETE FROM sessions WHERE expires_at < ?1`).bind(now),
            new DeviceRepository(this.db).purgeStatement(now - DEVICE.maxAgeMs),
            this.db
                .prepare(
                    `DELETE FROM auth_throttle WHERE updated_at < ?1 AND (locked_until IS NULL OR locked_until < ?2)`,
                )
                .bind(now - DAY_MS, now),
            this.db
                .prepare(`DELETE FROM usage_daily WHERE day < ?1`)
                .bind(new Date(now - 90 * DAY_MS).toISOString().slice(0, 10)),
        ]);
        return sessions?.meta.changes ?? 0;
    }
}
