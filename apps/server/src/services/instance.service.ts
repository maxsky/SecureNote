// 实例级的设置与用量：可配置的限额、每日预算的状态、规范源。
// 设计见 docs/03-quota-budget.md 第 7 节和 docs/07-auth.md 第 11 节。
import { DEFAULT_R2_QUOTA_BYTES } from '../config';
import type { Env } from '../env';
import type { Database } from '../infra/database';
import { AppError } from '../errors';
import { type Clock, utcDay } from '../infra/clock';
import type { InstanceRepository, InstanceRow } from '../repositories/instance.repository';
import type { UsageRepository, UsageRow } from '../repositories/usage.repository';
import type { CachedInstance, Runtime, UsageStore } from '../runtime';
import type { StorageService } from './storage.service';
import {
    BACKUP_RANGES,
    type BackupSettings,
    CLOUDFLARE_DAILY_LIMITS,
    type Limits,
    limitRanges,
    mergeBackupPatch,
    mergeLimitPatch,
    mergePreferencePatch,
    type Preferences,
    type Range,
    resolveBackupSettings,
    resolveLimits,
    resolvePreferences,
    storageQuotaRange,
    validateBackupPatch,
    validateLimitPatch,
    mergeTurnstile,
    type TurnstileConfig,
} from '../settings';

/** 正常 / 节流 / 写保护。含义见 docs/03-quota-budget.md 第 7.3 节。 */
export type InstanceState = 'normal' | 'throttled' | 'write_protected';

/** 用量达到预算的这个比例时进入节流 */
const THROTTLE_RATIO = 0.8;
/** 节流时下发给客户端的节奏 */
const THROTTLED_HINTS = { autosave_max_interval_sec: 120, sync_poll_interval_sec: 600 } as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ClientHints {
    autosave_max_interval_sec: number;
    sync_poll_interval_sec: number;
}

export interface BudgetStatus {
    state: InstanceState;
    /** 每日请求预算是否已用完。用完后非核心接口暂停，核心读写不受影响 */
    requestsExhausted: boolean;
    /** 每日读取行预算是否已用完。用完后停用搜索和后台同步 */
    rowsReadExhausted: boolean;
    usage: UsageRow;
    limits: Limits;
    clientHints: ClientHints;
    /** 下一次重置（UTC 零点）的时间 */
    resetsAt: number;
}

export interface SettingsView {
    limits: Limits;
    backup: BackupSettings;
    storage_quota_bytes: number;
    ranges: Record<string, Range>;
}

export interface SettingsPatch {
    limits?: Partial<Limits>;
    backup?: Partial<BackupSettings>;
    storage_quota_bytes?: number;
}

export class InstanceService {
    private readonly usageStore: UsageStore;

    constructor(
        private readonly env: Env,
        private readonly db: Database,
        private readonly clock: Clock,
        private readonly runtime: Runtime,
        private readonly instances: InstanceRepository,
        private readonly usage: UsageRepository,
        private readonly storage: StorageService,
    ) {
        this.usageStore = { read: (day) => usage.find(day), add: (day, delta) => usage.add(day, delta) };
    }

    /** 已认领的实例的基本信息，带短时缓存。未认领时返回 null。 */
    getCached(): Promise<CachedInstance | null> {
        return this.runtime.getInstance(() => this.instances.find(), this.clock.now());
    }

    /**
     * 当前的预算状态。每个写请求和 meta 接口都会用到，所以实例信息和当日用量都走缓存。
     * 实例未认领时按默认限额计算。
     */
    async budgetStatus(): Promise<BudgetStatus> {
        const now = this.clock.now();
        const instance = await this.getCached();
        const limits = resolveLimits(instance?.settings, this.env);
        const usage = await this.runtime.usage.current(this.usageStore, utcDay(now), now);

        const writeRatio = usage.rows_written / limits.daily_rows_written;
        const requestRatio = usage.requests / limits.daily_requests;
        let state: InstanceState = 'normal';
        if (writeRatio >= 1) state = 'write_protected';
        else if (writeRatio >= THROTTLE_RATIO || requestRatio >= THROTTLE_RATIO) state = 'throttled';

        const configured: ClientHints = {
            autosave_max_interval_sec: limits.autosave_max_interval_sec,
            sync_poll_interval_sec: limits.sync_poll_interval_sec,
        };
        // 节流时把间隔拉长，但不会比主人自己设的更短
        const clientHints: ClientHints =
            state === 'normal'
                ? configured
                : {
                      autosave_max_interval_sec: Math.max(
                          configured.autosave_max_interval_sec,
                          THROTTLED_HINTS.autosave_max_interval_sec,
                      ),
                      sync_poll_interval_sec: Math.max(
                          configured.sync_poll_interval_sec,
                          THROTTLED_HINTS.sync_poll_interval_sec,
                      ),
                  };

        return {
            state,
            requestsExhausted: requestRatio >= 1,
            rowsReadExhausted: usage.rows_read >= limits.daily_rows_read,
            usage,
            limits,
            clientHints,
            resetsAt: Math.floor(now / DAY_MS) * DAY_MS + DAY_MS,
        };
    }

    /** 写保护期间拒绝数据写入。读取不受影响。 */
    async assertWritable(): Promise<void> {
        const status = await this.budgetStatus();
        if (status.state === 'write_protected') {
            throw new AppError(503, 'write_protected', "Today's write budget is used up; writes are paused", {
                retry_after: Math.ceil((status.resetsAt - this.clock.now()) / 1000),
            });
        }
    }

    /**
     * 每日请求预算用完后，非核心的接口（搜索、同步探测、缩略图）暂停，主人打开和保存笔记不受影响。
     * 搜索最费读取，读取行预算用完时也暂停（docs/03-quota-budget.md 第 7.3 节）。
     */
    async assertBudget(options: { rowsRead: boolean }): Promise<void> {
        const status = await this.budgetStatus();
        const reason = status.requestsExhausted
            ? 'requests'
            : options.rowsRead && status.rowsReadExhausted
              ? 'rows_read'
              : null;
        if (reason === null) return;
        throw new AppError(
            503,
            'budget_exhausted',
            "Today's budget is used up; this feature is paused until 00:00 UTC",
            {
                retry_after: Math.ceil((status.resetsAt - this.clock.now()) / 1000),
                budget: reason,
            },
        );
    }

    /**
     * 数据库是否已经到了容量上限。到了之后拒绝新建和让正文变大的保存，删除和缩小不受影响
     * （docs/03-quota-budget.md 第 7 节）。
     * 大小取自最近一次查询结果里附带的数值；这个 Worker 实例还没有查询过时不知道，按没满算。
     */
    async isDatabaseFull(): Promise<boolean> {
        const bytes = this.runtime.usage.databaseBytes;
        if (bytes === null) return false;
        const instance = await this.getCached();
        return bytes >= resolveLimits(instance?.settings, this.env).db_max_bytes;
    }

    /** 当前生效的限额（走缓存）。 */
    async limits(): Promise<Limits> {
        const instance = await this.getCached();
        return resolveLimits(instance?.settings, this.env);
    }

    // ---------------------------------------------------------------- 设置

    async getSettings(): Promise<SettingsView> {
        return this.viewOf(await this.requireInstance());
    }

    /** 修改限额。超出可设范围（含部署级封顶）的值会让整个请求被拒绝。 */
    async updateSettings(patch: SettingsPatch): Promise<SettingsView> {
        const instance = await this.requireInstance();
        const violations = [
            ...validateLimitPatch(patch.limits ?? {}, this.env),
            ...validateBackupPatch(patch.backup ?? {}),
        ];
        if (patch.storage_quota_bytes !== undefined) {
            const range = storageQuotaRange(this.env, DEFAULT_R2_QUOTA_BYTES);
            const value = patch.storage_quota_bytes;
            if (!Number.isInteger(value) || value < range.min || value > range.max) {
                violations.push({ key: 'storage_quota_bytes', min: range.min, max: range.max });
            }
        }
        if (violations.length > 0) {
            throw new AppError(400, 'invalid_request', 'A limit is outside its allowed range', { violations });
        }
        // 预警线不能高于上限，否则预警永远不会出现
        const merged = { ...resolveLimits(instance.settings, this.env), ...(patch.limits ?? {}) };
        if (merged.db_warn_bytes > merged.db_max_bytes) {
            throw new AppError(
                400,
                'invalid_request',
                'The database warning threshold cannot exceed the database limit',
            );
        }

        await this.instances.updateSettings(
            mergeBackupPatch(mergeLimitPatch(instance.settings, patch.limits ?? {}), patch.backup ?? {}),
            patch.storage_quota_bytes,
        );
        this.runtime.invalidateInstance();
        return this.viewOf(await this.requireInstance());
    }

    /**
     * 修改规范源。之后所有 Passkey 都会失效（它们绑定在旧域名上），界面上要先警告。
     * 只能从旧的规范源发起，因为别的入口的请求在到达这里之前就被拒绝了。
     */
    async updateCanonicalOrigin(origin: string): Promise<string> {
        await this.requireInstance();
        let parsed: URL;
        try {
            parsed = new URL(origin);
        } catch {
            throw new AppError(400, 'invalid_request', 'The canonical origin is not a valid URL');
        }
        const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
        if (parsed.protocol !== 'https:' && !isLocal) {
            throw new AppError(400, 'invalid_request', 'The canonical origin must use https');
        }
        if (parsed.origin !== origin) {
            throw new AppError(
                400,
                'invalid_request',
                'The canonical origin may contain only the scheme and host, without a path',
            );
        }
        await this.instances.updateCanonicalOrigin(parsed.origin);
        this.runtime.invalidateInstance();
        return parsed.origin;
    }

    // ---------------------------------------------------------------- 偏好

    /** 使用偏好：默认笔记类型、外部媒体的加载策略。所有设备共用。 */
    async getPreferences(): Promise<Preferences> {
        return resolvePreferences((await this.requireInstance()).settings);
    }

    /** 启用（给出配置）或关闭（null）人机验证。调用方已经核对过这套密钥能用 */
    async setTurnstile(config: TurnstileConfig | null): Promise<void> {
        const instance = await this.requireInstance();
        await this.instances.updateSettings(mergeTurnstile(instance.settings, config));
        this.runtime.invalidateInstance();
    }

    async updatePreferences(patch: Partial<Preferences>): Promise<Preferences> {
        const instance = await this.requireInstance();
        const settings = mergePreferencePatch(instance.settings, patch);
        if (settings !== instance.settings) {
            await this.instances.updateSettings(settings);
            this.runtime.invalidateInstance();
        }
        return resolvePreferences(settings);
    }

    // ---------------------------------------------------------------- 用量

    async getUsage() {
        const instance = await this.requireInstance();
        const status = await this.budgetStatus();
        const history = await this.usage.listRecent(30);
        const now = this.clock.now();
        return {
            day: utcDay(now),
            state: status.state,
            resets_at: status.resetsAt,
            today: status.usage,
            budgets: {
                daily_requests: status.limits.daily_requests,
                daily_rows_written: status.limits.daily_rows_written,
                daily_rows_read: status.limits.daily_rows_read,
                daily_anon_writes: status.limits.daily_anon_writes,
                daily_share_requests: status.limits.daily_share_requests,
            },
            max_active_shares: status.limits.max_active_shares,
            cloudflare_limits: { ...CLOUDFLARE_DAILY_LIMITS },
            database: {
                bytes: this.runtime.usage.databaseBytes,
                warn_bytes: status.limits.db_warn_bytes,
                max_bytes: status.limits.db_max_bytes,
                // 取自上面那些查询的结果，不多查一次
                region: this.db.meter.databaseRegion,
            },
            storage: {
                enabled: await this.storage.enabled(),
                used_bytes: instance.r2_bytes_used,
                reserved_bytes: instance.r2_bytes_reserved,
                quota_bytes: instance.r2_quota_bytes,
            },
            history,
        };
    }

    // ---------------------------------------------------------------- 内部

    private async requireInstance(): Promise<InstanceRow> {
        const instance = await this.instances.find();
        if (!instance) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        return instance;
    }

    private viewOf(instance: InstanceRow): SettingsView {
        return {
            limits: resolveLimits(instance.settings, this.env),
            backup: resolveBackupSettings(instance.settings),
            storage_quota_bytes: instance.r2_quota_bytes,
            ranges: {
                ...limitRanges(this.env),
                backup_interval_days: BACKUP_RANGES.interval_days,
                backup_keep: BACKUP_RANGES.keep,
                storage_quota_bytes: storageQuotaRange(this.env, DEFAULT_R2_QUOTA_BYTES),
            },
        };
    }
}
