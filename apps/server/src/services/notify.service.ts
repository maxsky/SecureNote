// 邮件通知（docs/16-deployment.md 第 5.3 节，D23）。
//
// 部署里配好了发信绑定 MAILER、发件地址 NOTIFY_FROM 和收件地址 NOTIFY_TO 才发；少一样就什么都不做，
// 同样的信息只在设置页里看得到。
//
// 发多少封（2026-11-29 定的，按事件的性质分两种）：
// - 一次性的事（新设备登录、改主密码、重置、熔断触发、备份出错）：每发生一次发一封；
// - 状态（写保护、请求预算用完、数据库和附件存储到预警线、备份因空间不足被跳过）：进入时发一封，
//   回到正常、再进入才再发。定时任务每 10 分钟检查一次，不这样一天能发上百封。
// 所有邮件合计每天最多 20 封（可调）。到上限的那一封里写明之后的不再发。
// 连续输错被锁定不发：锁定本身已经挡住了猜密码，而外人想触发就能触发，发邮件只会太频繁。
//
// 发信不阻塞请求：业务代码调用 queue() 把它排进来，请求结束时由 app.ts 交给 waitUntil，定时任务直接等它。
// 发信失败不重试，记下最近一次失败的时间和原因，在设置页显示。
import type { Env } from '../env';
import { AppError } from '../errors';
import { type Clock, utcDay } from '../infra/clock';
import { renderEmail } from '../infra/email-template';
import type { InstanceRepository } from '../repositories/instance.repository';
import type { EmailCounters, NotifyRepository } from '../repositories/notify.repository';
import type { CachedInstance, Runtime } from '../runtime';
import {
    mergeNotificationPatch,
    NOTIFY_RANGES,
    type NotificationPatch,
    type NotificationSettings,
    type NotifyCategory,
    resolveNotifications,
    resolvePreferences,
    validateNotificationPatch,
} from '../settings';
import type { InstanceService } from './instance.service';
import { type CapNote, composeEmail, type NotifyEvent, type NotifyKind } from './notify.texts';
import type { StorageService } from './storage.service';

export type { NotifyEvent } from './notify.texts';

/** 每个事件属于哪一类。设置里按类开关；测试邮件不受开关影响 */
const CATEGORY: Record<Exclude<NotifyKind, 'test'>, NotifyCategory> = {
    write_protected: 'budget',
    requests_exhausted: 'budget',
    db_warn: 'storage',
    storage_warn: 'storage',
    backup_failing: 'backup',
    backup_abandoned: 'backup',
    backup_skipped: 'backup',
    breaker_tripped: 'share_breaker',
    new_device: 'new_device',
    password_changed: 'security',
    password_reset: 'security',
};

/** 状态类的事件。定时任务检查前四个；备份被跳过由备份自己报告进入和离开 */
type StateKind = 'write_protected' | 'requests_exhausted' | 'db_warn' | 'storage_warn' | 'backup_skipped';
const CHECKED_STATES: StateKind[] = ['write_protected', 'requests_exhausted', 'db_warn', 'storage_warn'];
const stateKey = (kind: StateKind): string => `state:${kind}`;

/** 附件存储用到总容量的这个比例时预警。和设置页的警示色一致 */
const STORAGE_WARN_RATIO = 0.8;
/** 同一份备份出错到第几次时发一封。偶尔一次（存储桶暂时不可用）下一次触发时就接着做完了，不值得打扰 */
export const BACKUP_FAILURES_BEFORE_NOTICE = 3;

const BACKUP_FAILURE_KEY = 'backup_failures';
const SEND_FAILURE_KEY = 'send_failure';

/** 发件和收件地址的写法。只挡明显填错的；真正能不能发由 Cloudflare 判断 */
const ADDRESS_PATTERN = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;

export interface MailConfig {
    mailer: SendEmail;
    from: string;
    to: string;
}

/** 部署里的发信配置。三样都在、地址的写法对才算配好了；meta 的 email 能力也看它 */
export function mailConfig(env: Env): MailConfig | null {
    const from = env.NOTIFY_FROM?.trim();
    const to = env.NOTIFY_TO?.trim();
    if (!env.MAILER || !from || !to || !ADDRESS_PATTERN.test(from) || !ADDRESS_PATTERN.test(to)) return null;
    return { mailer: env.MAILER, from, to };
}

/** 错误信息里可能带着邮箱地址：记日志和存起来之前换掉 */
const redact = (message: string): string =>
    message.replace(/[^\s<>()"',;:]+@[^\s<>()"',;:]+/g, '<address>').slice(0, 200);

export interface SendFailure {
    at: number;
    kind: string;
    error: string;
}

export interface NotificationStatus {
    /** 部署里配好了发信 */
    configured: boolean;
    from: string | null;
    to: string | null;
    settings: NotificationSettings;
    ranges: typeof NOTIFY_RANGES;
    today: EmailCounters;
    /** 最近一次发信失败。之后成功发出过就清掉 */
    lastFailure: SendFailure | null;
}

type Outcome = 'sent' | 'off' | 'capped' | 'failed';

export class NotifyService {
    private readonly mail: MailConfig | null;
    private readonly pending: Promise<void>[] = [];

    constructor(
        env: Env,
        private readonly clock: Clock,
        private readonly runtime: Runtime,
        private readonly instances: InstanceRepository,
        private readonly instance: InstanceService,
        private readonly storage: StorageService,
        private readonly repo: NotifyRepository,
    ) {
        this.mail = mailConfig(env);
    }

    // ---------------------------------------------------------------- 业务代码调用的

    /**
     * 发一封，不等它：排进当前请求，请求结束时交给 waitUntil。没配好发信时什么都不做。
     * 在请求之外（定时任务、已经交给 waitUntil 的后台操作）里用 send()，那时这个队列可能已经交出去了。
     */
    queue(event: NotifyEvent): void {
        if (this.mail) this.pending.push(this.safely(() => this.deliver(event)));
    }

    /** 发一封，等它发完。不会失败 */
    send(event: NotifyEvent): Promise<void> {
        return this.mail ? this.safely(() => this.deliver(event)) : Promise.resolve();
    }

    /** 进入了一个状态：之前不在这个状态里才发。不会失败 */
    enter(event: Extract<NotifyEvent, { kind: StateKind }>): Promise<void> {
        return this.mail ? this.safely(() => this.enterState(event)) : Promise.resolve();
    }

    /** 离开了一个状态：下次进入时再发。只有备份被跳过用它，其余的由定时任务判断 */
    leave(kind: 'backup_skipped'): Promise<void> {
        return this.mail ? this.safely(() => this.repo.remove([stateKey(kind)])) : Promise.resolve();
    }

    /** 一份备份的某一段没做成。同一份备份出错到第三次时发一封，之后不再为它发。不会失败 */
    backupFailed(backupId: string, startedAt: number): Promise<void> {
        if (!this.mail) return Promise.resolve();
        return this.safely(async () => {
            const failures = await this.repo.bump(BACKUP_FAILURE_KEY, backupId, this.clock.now());
            if (failures === BACKUP_FAILURES_BEFORE_NOTICE) {
                await this.deliver({ kind: 'backup_failing', startedAt, failures });
            }
        });
    }

    /** 当前请求排进来的发信。请求结束时交给 waitUntil，定时任务直接等它。不会失败 */
    drain(): Promise<void> {
        const all = this.pending.splice(0);
        return Promise.all(all).then(() => undefined);
    }

    /**
     * 定时任务每次触发时调用：看写保护、请求预算、数据库和附件存储的预警线，
     * 进入的发一封，回到正常的清掉标记，下次进入时再发。
     * @param databaseBytes 数据库大小，取自最近一次查询结果里附带的数值。不知道时为 null
     */
    async checkStates(databaseBytes: number | null): Promise<void> {
        if (!this.mail) return;
        const instance = await this.instance.getCached();
        if (!instance) return;
        const budget = await this.instance.budgetStatus();
        const row = await this.instances.find();
        const marks = new Set((await this.repo.marks()).map((mark) => mark.key));

        const active = new Map<StateKind, Extract<NotifyEvent, { kind: StateKind }>>();
        if (budget.state === 'write_protected') {
            active.set('write_protected', {
                kind: 'write_protected',
                used: budget.usage.rows_written,
                budget: budget.limits.daily_rows_written,
                resetsAt: budget.resetsAt,
            });
        }
        if (budget.requestsExhausted) {
            active.set('requests_exhausted', {
                kind: 'requests_exhausted',
                used: budget.usage.requests,
                budget: budget.limits.daily_requests,
                resetsAt: budget.resetsAt,
            });
        }
        const bytes = databaseBytes;
        if (bytes !== null && bytes >= budget.limits.db_warn_bytes) {
            active.set('db_warn', {
                kind: 'db_warn',
                bytes,
                warnBytes: budget.limits.db_warn_bytes,
                maxBytes: budget.limits.db_max_bytes,
            });
        }
        if (row && row.r2_bytes_used >= row.r2_quota_bytes * STORAGE_WARN_RATIO && (await this.storage.enabled())) {
            active.set('storage_warn', {
                kind: 'storage_warn',
                usedBytes: row.r2_bytes_used,
                quotaBytes: row.r2_quota_bytes,
            });
        }

        const left = CHECKED_STATES.filter((kind) => !active.has(kind) && marks.has(stateKey(kind)));
        await this.repo.remove(left.map(stateKey));
        for (const [kind, event] of active) {
            if (!marks.has(stateKey(kind))) await this.enterState(event, instance);
        }
    }

    // ---------------------------------------------------------------- 设置页

    async status(): Promise<NotificationStatus> {
        const instance = await this.requireInstance();
        const failure = await this.repo.find(SEND_FAILURE_KEY);
        return {
            configured: this.mail !== null,
            from: this.mail?.from ?? null,
            to: this.mail?.to ?? null,
            settings: resolveNotifications(instance.settings),
            ranges: NOTIFY_RANGES,
            today: await this.repo.counters(utcDay(this.clock.now())),
            lastFailure: failure ? parseFailure(failure.value) : null,
        };
    }

    async update(patch: NotificationPatch): Promise<NotificationStatus> {
        const instance = await this.requireInstance();
        const violations = validateNotificationPatch(patch);
        if (violations.length > 0) {
            throw new AppError(400, 'invalid_request', 'A notification setting is outside its allowed range', {
                violations,
            });
        }
        await this.instances.updateSettings(mergeNotificationPatch(instance.settings, patch));
        this.runtime.invalidateInstance();
        return this.status();
    }

    /** 发一封测试邮件。计入每日上限；发不出去时报错，原因写在错误信息里 */
    async sendTest(): Promise<void> {
        if (!this.mail) {
            throw new AppError(
                503,
                'not_configured',
                'Email is not configured: MAILER, NOTIFY_FROM and NOTIFY_TO are all required',
            );
        }
        const outcome = await this.deliver({ kind: 'test' });
        if (outcome.result === 'capped') {
            throw new AppError(429, 'email_limit_reached', "Today's email limit is reached");
        }
        if (outcome.result === 'failed') {
            throw new AppError(502, 'email_failed', outcome.error ?? 'Sending failed');
        }
    }

    // ---------------------------------------------------------------- 内部

    /** 通知出了什么错都不影响调用它的业务：只记一条日志，只记错误本身（docs/16-deployment.md 第 10 节） */
    private safely(task: () => Promise<unknown>): Promise<void> {
        return task().then(
            () => undefined,
            (err: unknown) => {
                console.error('notify failed', redact(err instanceof Error ? err.message : 'unknown error'));
            },
        );
    }

    private async enterState(event: Extract<NotifyEvent, { kind: StateKind }>, cached?: CachedInstance): Promise<void> {
        const instance = cached ?? (await this.instance.getCached());
        if (!instance) return;
        // 这一类关着：不记标记，打开之后如果还在这个状态里，下一次检查就会发
        if (!resolveNotifications(instance.settings).events[CATEGORY[event.kind]]) return;
        if (await this.repo.enter(stateKey(event.kind), this.clock.now())) await this.deliver(event, instance);
    }

    /** 发一封：看开关、占名额、拼内容、发出去。 */
    private async deliver(event: NotifyEvent, cached?: CachedInstance): Promise<{ result: Outcome; error?: string }> {
        const mail = this.mail;
        const instance = cached ?? (await this.instance.getCached());
        if (!mail || !instance) return { result: 'off' };
        const settings = resolveNotifications(instance.settings);
        if (event.kind !== 'test' && !settings.events[CATEGORY[event.kind]]) return { result: 'off' };

        const now = this.clock.now();
        const day = utcDay(now);
        const sent = await this.repo.claim(day, settings.daily_max);
        if (sent === null) {
            await this.repo.skip(day);
            return { result: 'capped' };
        }
        const cap: CapNote = sent >= settings.daily_max ? { max: settings.daily_max } : null;

        const content = composeEmail(
            event,
            { language: resolvePreferences(instance.settings).language, origin: instance.canonical_origin, cap },
            now,
        );
        const email = renderEmail(content);
        try {
            await mail.mailer.send({ from: mail.from, to: mail.to, ...email });
        } catch (err) {
            const error = redact(err instanceof Error ? err.message : String(err));
            console.error('notify send failed', event.kind, error);
            const failure: SendFailure = { at: now, kind: event.kind, error };
            await this.repo.set(SEND_FAILURE_KEY, JSON.stringify(failure), now);
            return { result: 'failed', error };
        }
        await this.repo.remove([SEND_FAILURE_KEY]);
        return { result: 'sent' };
    }

    private async requireInstance(): Promise<CachedInstance> {
        const instance = await this.instances.find();
        if (!instance) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        return instance;
    }
}

function parseFailure(value: string): SendFailure | null {
    try {
        const parsed = JSON.parse(value) as Partial<SendFailure>;
        if (typeof parsed.at === 'number' && typeof parsed.kind === 'string' && typeof parsed.error === 'string') {
            return { at: parsed.at, kind: parsed.kind, error: parsed.error };
        }
    } catch {
        // 落到下面
    }
    return null;
}
