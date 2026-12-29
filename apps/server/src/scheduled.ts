// 定时任务的入口。Cron 每 10 分钟触发一次：
// - 每小时的第一次触发做定时清理，具体清理什么由 MaintenanceService 按时刻决定；
// - 每一次触发都推进定期备份（没有启用 R2 时什么都不做）；
// - 每一次触发都检查要不要发邮件通知（没有配置发信时什么都不做）。
import { createServices } from './container';
import type { Env } from './env';
import { type Clock, systemClock, utcDay } from './infra/clock';
import type { BackupTickReport } from './services/backup.service';
import type { MaintenanceReport } from './services/maintenance.service';
import type { Runtime } from './runtime';

const TICK_MS = 10 * 60 * 1000;
const TICKS_PER_HOUR = 6;

const IDLE_REPORT: MaintenanceReport = {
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

/**
 * 跑一遍定时清理，并把它消耗的读写行数记进当日用量：
 * 定时任务用的是同一份每日额度，不记的话用量面板和写保护的判断都会偏低。
 */
export async function runScheduled(
    env: Env,
    runtime: Runtime,
    clock: Clock = systemClock,
    force = false,
    outbound?: typeof fetch,
    /** 调用自己的入口，定期备份分段推进时用（ctx.exports.default） */
    loopback: Fetcher | null = null,
): Promise<MaintenanceReport & { backup: BackupTickReport | null; breakerLifted: boolean }> {
    const services = createServices(env, runtime, clock, outbound, loopback);
    try {
        // 清理每小时做一次就够了
        const firstOfHour = Math.floor(clock.now() / TICK_MS) % TICKS_PER_HOUR === 0;
        const report =
            force || firstOfHour ? await services.maintenance.run(force) : { ...IDLE_REPORT, skipped: 'not_due' };
        let backup: BackupTickReport | null = null;
        try {
            backup = await services.backups.tick();
        } catch (err) {
            // 备份出错不应该影响清理的结果被记下来
            console.error('backup tick failed', err instanceof Error ? err.message : 'unknown error');
        }
        // 分享熔断是前一天触发的话，停用封禁规则。没有配置熔断时什么都不做
        let breakerLifted = false;
        try {
            breakerLifted = await services.breaker.tick();
        } catch (err) {
            console.error('share breaker tick failed', err instanceof Error ? err.message : 'unknown error');
        }
        // 邮件通知：写保护、请求预算、数据库和附件存储的预警线。没有配置发信时什么都不做
        try {
            const bytes = Math.max(services.db.meter.databaseBytes ?? 0, runtime.usage.databaseBytes ?? 0);
            await services.notify.checkStates(bytes > 0 ? bytes : null);
        } catch (err) {
            console.error('notify check failed', err instanceof Error ? err.message : 'unknown error');
        }
        // 这一轮排进来的通知（备份出错、熔断解除之类）发完再结束
        await services.notify.drain();
        // 日志里只有数量，没有任何笔记内容（docs/16-deployment.md 第 10 节）
        if (report.skipped !== 'not_due' || (backup && backup.skipped === null)) {
            console.log('scheduled', JSON.stringify({ ...report, backup }));
        }
        return { ...report, backup, breakerLifted };
    } finally {
        const now = clock.now();
        runtime.usage.record(utcDay(now), {
            rowsRead: services.db.meter.rowsRead,
            rowsWritten: services.db.meter.rowsWritten,
        });
        if (services.db.meter.databaseBytes !== null) runtime.usage.databaseBytes = services.db.meter.databaseBytes;
        // 分享的访问次数先落库（它会把自己的读写行数补记进用量），再落用量
        try {
            await services.shares.flushViews();
        } catch (err) {
            console.error('share views flush failed', err instanceof Error ? err.message : 'unknown error');
        }
        try {
            await runtime.usage.flush(services.usageStore, now);
        } catch (err) {
            console.error('usage flush failed', err instanceof Error ? err.message : 'unknown error');
        }
    }
}
