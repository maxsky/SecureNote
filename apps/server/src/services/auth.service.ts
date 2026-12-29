// 认领、主密码登录、会话。流程见 docs/07-auth.md 第 2、3、4、6、8 节。
import { DEFAULT_R2_QUOTA_BYTES, SESSION, THROTTLE } from '../config';
import type { Env } from '../env';
import { AppError } from '../errors';
import { type Clock, secondsUntilNextUtcDay, utcDay } from '../infra/clock';
import { fromBase64Url, hmacSha256, randomBytes, sha256, timingSafeEqual, toBase64Url, utf8 } from '../infra/crypto';
import { type Database, isCasFailure } from '../infra/database';
import { ipSegment } from '../infra/http';
import {
    INSTANCE_SECRET_MIN_LENGTH,
    isUsableSecret,
    RESET_TOKEN_MIN_LENGTH,
    ServerKeys,
    SETUP_TOKEN_MIN_LENGTH,
} from '../infra/secrets';
import type { DeviceRepository } from '../repositories/device.repository';
import type { InstanceAuthRow, InstanceRepository } from '../repositories/instance.repository';
import type { SessionKind, SessionRepository, SessionRow } from '../repositories/session.repository';
import type { ThrottleRepository, ThrottleRow } from '../repositories/throttle.repository';
import type { UsageRepository, UsageRow } from '../repositories/usage.repository';
import type { Runtime } from '../runtime';
import {
    AUTO_LOCK_MS,
    type Preferences,
    resolveLimits,
    resolvePreferences,
    storageQuotaRange,
    WEB_SESSION_IDLE_MS,
} from '../settings';
import { assertKdfAcceptable, assertSalt, authValueBytes, type KdfParams } from './kdf';
import { afterFailure, assertNotLocked } from './lockout';
import type { NotifyService } from './notify.service';

export type { KdfParams } from './kdf';

export interface SetupInput {
    setupToken: string;
    salt: string;
    kdf: KdfParams;
    loginAuth: string;
    deviceName: string;
    client: SessionKind;
    /** 认领时选的界面语言，存进偏好 */
    language?: Preferences['language'];
}

/** 设置或更换主密码时提交的内容。 */
export interface PasswordInput {
    salt: string;
    kdf: KdfParams;
    loginAuth: string;
}

export interface LoginInput {
    loginAuth: string;
    deviceName: string;
    client: SessionKind;
    /** 设备 cookie 里的设备令牌。没有时是 undefined */
    deviceToken?: string;
}

/** 登录或认领成功后发给客户端的东西。令牌只在这一刻出现，服务端只留它的哈希。 */
export interface SessionGrant {
    token: string;
    session: SessionRow;
    /** 设备令牌，种进设备 cookie。认得的设备还是原来那个，新设备是新发的 */
    deviceToken: string;
    /** 这台设备之前没有登录过 */
    newDevice: boolean;
}

/** 这台设备的令牌和它在数据库里的 id（令牌的 SHA-256） */
interface Device {
    token: string;
    id: string;
}

const TOKEN_BYTES = 32;

export class AuthService {
    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly db: Database,
        private readonly instances: InstanceRepository,
        private readonly sessions: SessionRepository,
        private readonly throttle: ThrottleRepository,
        private readonly usage: UsageRepository,
        private readonly runtime: Runtime,
        private readonly notify: NotifyService,
        private readonly devices: DeviceRepository,
    ) {}

    // ---------------------------------------------------------------- 认领

    /**
     * 认领实例：校验 SETUP_TOKEN，写入主密码的校验值，把当前访问地址记为规范源，并创建第一个会话。
     * 并发认领时只有一个成功。
     */
    async setup(input: SetupInput, origin: string): Promise<SessionGrant> {
        // 机密缺失、过短或仍是占位值时一律拒绝，不存在「没配置就放行」
        if (!isUsableSecret(this.env.SETUP_TOKEN, SETUP_TOKEN_MIN_LENGTH)) {
            throw new AppError(
                503,
                'not_configured',
                'SETUP_TOKEN is missing or invalid, so the instance cannot be claimed',
            );
        }
        const keys = this.requireServerKeys();

        if (!(await timingSafeEqual(utf8(input.setupToken), utf8(this.env.SETUP_TOKEN)))) {
            throw new AppError(401, 'invalid_credentials', 'Incorrect setup token');
        }

        assertSalt(input.salt);
        assertKdfAcceptable(input.kdf);

        const verifier = await this.computeVerifier(keys, input.loginAuth);
        const now = this.clock.now();
        const instanceId = crypto.randomUUID();
        // 认领用的这台设备记为认得的，之后从它登录不算新设备
        const device = await newDevice();
        const { token, statement, row } = await this.prepareSession(
            input.client,
            input.deviceName,
            now,
            device.id,
            instanceId,
        );

        const results = await this.db.batch([
            ...this.instances.claimStatements({
                instanceId,
                canonicalOrigin: origin,
                claimedAt: now,
                loginSalt: input.salt,
                loginKdf: JSON.stringify(input.kdf),
                loginVerifier: verifier,
                // 默认 5 GB；部署配置里设了更低的封顶时以封顶为准
                r2QuotaBytes: storageQuotaRange(this.env, DEFAULT_R2_QUOTA_BYTES).default,
                settings: JSON.stringify(input.language ? { preferences: { language: input.language } } : {}),
            }),
            statement,
            this.devices.rememberStatement(device.id, now, instanceId),
        ]);

        // 第一条是「冲突则不写」的插入：没有写入任何行，说明实例已经被认领了
        if ((results[0]?.meta.changes ?? 0) !== 1) {
            throw new AppError(409, 'already_claimed', 'The instance is already claimed');
        }
        // 让这个 Worker 实例里的下一个请求立刻看到「已认领」
        this.runtime.invalidateInstance();
        return { token, session: row, deviceToken: device.token, newDevice: false };
    }

    // ---------------------------------------------------------------- 修改与重置主密码

    /**
     * 修改主密码。每次都要核对当前的主密码，只有登录态不够：
     * 离开时没锁屏的电脑、被偷走的会话 cookie，都不能拿来把主人锁在门外。
     * 改完之后吊销除当前会话外的所有会话：别的设备要用新密码重新登录。
     */
    async changePassword(session: SessionRow, currentLoginAuth: string, input: PasswordInput): Promise<void> {
        await this.verifyCurrentPassword(session, currentLoginAuth);
        const keys = this.requireServerKeys();
        const login = await this.prepareLogin(keys, input);
        await this.db.batch([
            this.instances.updateLoginStatement({ ...login, now: this.clock.now() }),
            this.sessions.deleteAllStatement(session.id),
        ]);
        this.notify.queue({ kind: 'password_changed', device: session.device_name });
    }

    /**
     * 忘记主密码时，用部署机密 RESET_TOKEN 重置（docs/07-auth.md 第 9 节）。
     * 主人拥有 Cloudflare 账号，能设置这个机密本身就证明了身份。
     * 重置后所有会话作废。同一个 RESET_TOKEN 只能用一次。私密笔记本不受影响。
     */
    async recover(resetToken: string, input: PasswordInput, ip: string): Promise<void> {
        if (!isUsableSecret(this.env.RESET_TOKEN, RESET_TOKEN_MIN_LENGTH)) {
            throw new AppError(
                503,
                'not_configured',
                'RESET_TOKEN is missing or invalid, so the password cannot be reset',
            );
        }
        const keys = this.requireServerKeys();
        if (!(await timingSafeEqual(utf8(resetToken), utf8(this.env.RESET_TOKEN)))) {
            throw new AppError(401, 'invalid_credentials', 'Incorrect reset token');
        }
        const login = await this.prepareLogin(keys, input);
        const tokenHash = toBase64Url(await sha256(utf8(this.env.RESET_TOKEN)));

        try {
            // 第一条是断言：实例已认领，而且这个令牌之前没用过。不成立时整批回滚，一行也不改。
            // 换密码、清空会话、删除全部 Passkey、解除登录锁定，要么都发生，要么都不发生。
            // Passkey 也删：丢了主密码往往意味着设备也可能丢了，留着它们等于留着另一把门钥匙（docs/07-auth.md 第 9 节）。
            await this.db.batch([
                this.instances.assertResetTokenUnusedStatement(tokenHash),
                this.instances.resetLoginStatement({ ...login, now: this.clock.now(), tokenHash }),
                this.sessions.deleteAllStatement(),
                ...this.instances.deletePasskeysStatements(),
                this.throttle.clearLoginStatement(),
                // 认得的设备也全部忘掉：之后每台设备再登录都会发「新设备登录」
                this.devices.forgetAllStatement(),
            ]);
        } catch (err) {
            if (!isCasFailure(err)) throw err;
            const claimed = await this.instances.findAuth();
            if (!claimed) throw new AppError(404, 'not_found', 'The instance has not been claimed');
            throw new AppError(
                409,
                'conflict',
                'This RESET_TOKEN has already been used. Set a new value in the dashboard',
            );
        }
        this.notify.queue({ kind: 'password_reset', ipSegment: ipSegment(ip) });
    }

    private async prepareLogin(keys: ServerKeys, input: PasswordInput) {
        assertSalt(input.salt);
        assertKdfAcceptable(input.kdf);
        return {
            salt: input.salt,
            kdf: JSON.stringify(input.kdf),
            verifier: await this.computeVerifier(keys, input.loginAuth),
        };
    }

    // ---------------------------------------------------------------- 登录

    /** 主密码的盐和 KDF 参数。客户端据此在本地派生认证值。 */
    async getParams(): Promise<{ salt: string; kdf: KdfParams }> {
        const auth = await this.instances.findAuth();
        if (!auth) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        return { salt: auth.login_salt, kdf: JSON.parse(auth.login_kdf) as KdfParams };
    }

    async login(input: LoginInput, ip: string): Promise<SessionGrant> {
        const keys = this.requireServerKeys();
        const now = this.clock.now();
        const day = utcDay(now);
        const bucket = `login:${ipSegment(ip)}`;

        // 一次读出需要的东西：校验值、这个网段的失败计数、今天的匿名写入量，以及带来的设备认不认得
        const presented = await presentedDevice(input.deviceToken);
        const [authResult, throttleResult, usageResult, deviceResult] = await this.db.batch([
            this.instances.selectAuthStatement(),
            this.throttle.selectStatement(bucket),
            this.usage.selectStatement(day),
            ...(presented ? [this.devices.selectStatement(presented.id)] : []),
        ]);
        const auth = (authResult?.results[0] ?? null) as InstanceAuthRow | null;
        const attempts = (throttleResult?.results[0] ?? null) as ThrottleRow | null;
        const usage = (usageResult?.results[0] ?? null) as UsageRow | null;
        const known = presented !== null && (deviceResult?.results.length ?? 0) > 0;

        if (!auth) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        assertNotLocked(attempts, now);

        // 匿名请求触发的写入有日预算。用完后当天关闭密码登录，已有会话不受影响。
        // 预算设为 0 是另一种意思：登录失败完全不记数，匿名请求一行也不写，只靠限流挡量
        const anonBudget = resolveLimits(auth.settings, this.env).daily_anon_writes;
        if (anonBudget > 0 && (usage?.anon_writes ?? 0) >= anonBudget) {
            throw new AppError(
                503,
                'login_disabled',
                'Password login is paused for today; use a device that is already signed in',
                {
                    retry_after: secondsUntilNextUtcDay(now),
                },
            );
        }

        if (!(await this.matches(keys, input.loginAuth, auth.login_verifier))) {
            if (anonBudget > 0) {
                await this.recordFailure(bucket, attempts, now, { countAsAnonymous: true });
            }
            throw new AppError(401, 'invalid_credentials', 'Incorrect password');
        }

        const device = known && presented ? presented : await newDevice();
        const { token, statement, row } = await this.prepareSession(input.client, input.deviceName, now, device.id);
        await this.db.batch([
            statement,
            this.devices.rememberStatement(device.id, now),
            ...(attempts ? [this.throttle.clearStatement(bucket)] : []),
        ]);
        if (!known) {
            this.notify.queue({
                kind: 'new_device',
                device: input.deviceName,
                method: 'password',
                ipSegment: ipSegment(ip),
            });
        }
        return { token, session: row, deviceToken: device.token, newDevice: !known };
    }

    // ---------------------------------------------------------------- 会话

    /**
     * 根据令牌找到会话。令牌无效或会话已过期时返回 null。
     * 会话是滑动过期的：按最后一次请求加上闲置时长算。网页的闲置时长在偏好里（web_session_idle），
     * 改短了对已经登录的会话立即生效。最多每小时顺延一次，避免每个请求都写库。
     * 锁屏期间的请求不顺延（docs/07-auth.md 第 3.3 节）：锁着放着，到点就要重新登录。
     * 开着自动锁屏时，网页会话距最后一次操作太久就在这里锁上（docs/07-auth.md 第 6.1 节，D39）：
     * 页面关着、或者有人拿着复制的 cookie 发请求，谁发的都只能拿到 423
     */
    async authenticate(token: string): Promise<SessionRow | null> {
        const session = await this.sessions.findByTokenHash(await hashToken(token));
        if (!session) return null;
        const now = this.clock.now();
        const preferences = session.kind === 'web' ? await this.instancePreferences(now) : null;
        const idle = sessionLifetime(session.kind, preferences);
        if (Math.min(session.expires_at, session.last_seen_at + idle) <= now) {
            await this.sessions.delete(session.id);
            return null;
        }
        if (session.locked_at === null && preferences && idleTooLong(session, preferences, now)) {
            await this.sessions.lock(session.id, now);
            return {
                ...session,
                locked_at: now,
                reauth_at: null,
                vault_unlocked_until: null,
                vault_unlock_started: null,
                otp_unlocked_until: null,
                otp_unlock_started: null,
            };
        }
        if (session.locked_at === null && now - session.last_seen_at >= touchInterval(idle)) {
            const expiresAt = now + idle;
            await this.sessions.touch(session.id, now, expiresAt);
            return { ...session, last_seen_at: now, expires_at: expiresAt };
        }
        return session;
    }

    /**
     * 网页会话的闲置时长改了之后调用：已经登录的网页会话按新时长重算到期时间，改长、改短都立即生效，
     * 定时清理也按新的到期时间删（它只看会话行里的 expires_at）
     */
    async applyWebSessionIdle(): Promise<void> {
        const now = this.clock.now();
        await this.sessions.retime('web', sessionLifetime('web', await this.instancePreferences(now)));
    }

    /**
     * 自动锁屏的设置改了之后调用：没锁着的网页会话都从现在起算闲置。关着自动锁屏时网页不报操作，
     * 不重算的话，刚打开的这一刻就按很久以前的操作时间算，正在用的页面会被立刻锁上
     */
    async applyAutoLock(): Promise<void> {
        await this.sessions.resetActive('web', this.clock.now());
    }

    /** 网页报来一次真有的操作（键盘、鼠标、触摸），最多每 2 分钟一次。闲置太久的会话在认证时已经锁上，到不了这里 */
    async recordActivity(session: SessionRow): Promise<void> {
        await this.sessions.markActive(session.id, this.clock.now());
    }

    /** 实例的偏好。实例信息有短时缓存，不用每次读库 */
    private async instancePreferences(now: number): Promise<Preferences> {
        const instance = await this.runtime.getInstance(() => this.instances.find(), now);
        return resolvePreferences(instance?.settings);
    }

    async logout(sessionId: string): Promise<void> {
        await this.sessions.delete(sessionId);
    }

    listSessions(): Promise<SessionRow[]> {
        return this.sessions.list();
    }

    /**
     * 在「登录的设备」里移除一个会话。这个会话是从哪台设备登录的，那台设备也一并忘掉：
     * 它再登录时会发「新设备登录」，被移除的可疑设备不会悄悄回来。自己登出不忘。
     */
    async revokeSession(id: string): Promise<void> {
        const removed = await this.sessions.delete(id, [this.devices.forgetBySessionStatement(id)]);
        if (!removed) throw new AppError(404, 'not_found', 'Session not found');
    }

    /**
     * 再次验证：敏感操作之前要求重新输入主密码。
     * 失败按会话计数，规则与登录相同。这里的写入是已登录请求触发的，不占匿名预算。
     */
    async reauthenticate(session: SessionRow, loginAuth: string): Promise<number> {
        const now = await this.verifyCurrentPassword(session, loginAuth);
        await this.sessions.markReauthenticated(session.id, now);
        return now;
    }

    /**
     * 核对一个已登录的会话给出的主密码认证值。失败计入这个会话的再次验证失败次数（和再次验证共用），
     * 次数过多时锁定一段时间。成功返回此刻的时间。
     */
    private async verifyCurrentPassword(session: SessionRow, loginAuth: string): Promise<number> {
        const keys = this.requireServerKeys();
        const now = this.clock.now();
        const bucket = `reauth:${session.id}`;
        const [authResult, throttleResult] = await this.db.batch([
            this.instances.selectAuthStatement(),
            this.throttle.selectStatement(bucket),
        ]);
        const auth = (authResult?.results[0] ?? null) as InstanceAuthRow | null;
        const attempts = (throttleResult?.results[0] ?? null) as ThrottleRow | null;
        if (!auth) throw new AppError(404, 'not_found', 'The instance has not been claimed');
        assertNotLocked(attempts, now);

        if (!(await this.matches(keys, loginAuth, auth.login_verifier))) {
            await this.recordFailure(bucket, attempts, now, { countAsAnonymous: false });
            throw new AppError(401, 'invalid_credentials', 'Incorrect password');
        }
        if (attempts) await this.db.batch([this.throttle.clearStatement(bucket)]);
        return now;
    }

    /**
     * 创建一个会话。验证由调用方完成（Passkey 的断言）；extra 是要和它一起生效的语句。
     * 主密码登录不走这里，它有自己的失败计数和预算。
     * deviceToken 是设备 cookie 里的设备令牌；不认得时发一个新的，结果里的 newDevice 为真。
     */
    async createSession(
        kind: SessionKind,
        deviceName: string,
        extra: D1PreparedStatement[] = [],
        deviceToken?: string,
    ): Promise<SessionGrant> {
        const now = this.clock.now();
        const presented = await presentedDevice(deviceToken);
        const known = presented !== null && (await this.devices.exists(presented.id));
        const device = known && presented ? presented : await newDevice();
        const { token, statement, row } = await this.prepareSession(kind, deviceName, now, device.id);
        await this.db.batch([statement, this.devices.rememberStatement(device.id, now), ...extra]);
        return { token, session: row, deviceToken: device.token, newDevice: !known };
    }

    /** 记下「刚刚再次验证过」。验证由调用方完成。 */
    async markReauthenticated(session: SessionRow, extra: D1PreparedStatement[] = []): Promise<number> {
        const now = this.clock.now();
        if (extra.length > 0) await this.db.batch(extra);
        await this.sessions.markReauthenticated(session.id, now);
        return now;
    }

    /** 锁屏（docs/07-auth.md 第 6.1 节）。解锁走再次验证。 */
    async lockSession(session: SessionRow): Promise<void> {
        await this.sessions.lock(session.id, this.clock.now());
    }

    /** 这个会话最近是否再次验证过。 */
    isRecentlyReauthenticated(session: SessionRow): boolean {
        return session.reauth_at !== null && this.clock.now() - session.reauth_at <= SESSION.reauthWindowMs;
    }

    // ---------------------------------------------------------------- 内部

    private requireServerKeys(): ServerKeys {
        if (!isUsableSecret(this.env.INSTANCE_SECRET, INSTANCE_SECRET_MIN_LENGTH)) {
            throw new AppError(503, 'not_configured', 'INSTANCE_SECRET is missing or invalid');
        }
        return new ServerKeys(this.env.INSTANCE_SECRET);
    }

    /** 服务端存的是 HMAC(pepper-login, 认证值)，不是认证值本身。 */
    private async computeVerifier(keys: ServerKeys, loginAuth: string): Promise<string> {
        const value = authValueBytes(loginAuth);
        if (!value) throw new AppError(400, 'invalid_request', 'The auth value must be 32 bytes');
        return toBase64Url(await hmacSha256(await keys.pepperLogin(), value));
    }

    private async matches(keys: ServerKeys, loginAuth: string, storedVerifier: string): Promise<boolean> {
        const value = authValueBytes(loginAuth);
        if (!value) return false;
        const computed = await hmacSha256(await keys.pepperLogin(), value);
        const stored = fromBase64Url(storedVerifier);
        return stored !== null && (await timingSafeEqual(computed, stored));
    }

    /**
     * 记一次失败。连续失败达到阈值后开始锁定，之后每次失败锁定时间翻倍，直到上限。
     * 锁定不发邮件通知：锁定本身已经挡住了猜密码，外人想触发就能触发（docs/16-deployment.md 第 5.3 节）。
     */
    private async recordFailure(
        bucket: string,
        attempts: ThrottleRow | null,
        now: number,
        options: { countAsAnonymous: boolean },
    ): Promise<void> {
        const { failCount, lockedUntil } = afterFailure(attempts, THROTTLE, now);
        const statements = [this.throttle.recordFailureStatement(bucket, failCount, lockedUntil, now)];
        // 这次写入是匿名请求触发的，记进当天的匿名写入量（失败计数 1 行 + 用量 1 行）
        if (options.countAsAnonymous) statements.push(this.usage.addStatement(utcDay(now), { anonWrites: 2 }));
        await this.db.batch(statements);
    }

    private async prepareSession(
        kind: SessionKind,
        deviceName: string,
        now: number,
        deviceId: string,
        onlyIfInstanceId?: string,
    ) {
        const token = toBase64Url(randomBytes(TOKEN_BYTES));
        const row: SessionRow = {
            id: crypto.randomUUID(),
            kind,
            device_name: deviceName,
            created_at: now,
            last_seen_at: now,
            expires_at: now + sessionLifetime(kind, kind === 'web' ? await this.instancePreferences(now) : null),
            reauth_at: now,
            vault_unlocked_until: null,
            vault_unlock_started: null,
            locked_at: null,
            active_at: now,
            device_unlock_verifier: null,
            otp_unlocked_until: null,
            otp_unlock_started: null,
        };
        const statement = this.sessions.insertStatement(
            {
                id: row.id,
                tokenHash: await hashToken(token),
                kind,
                deviceName,
                now,
                expiresAt: row.expires_at,
                reauthAt: now,
                deviceId,
            },
            onlyIfInstanceId,
        );
        return { token, statement, row };
    }
}

/** 数据库里只存令牌的 SHA-256。数据库泄露不会泄露可用的令牌。 */
async function hashToken(token: string): Promise<string> {
    return toBase64Url(await sha256(utf8(token)));
}

/** 设备令牌和会话令牌一样是 32 字节随机数的 Base64URL */
const DEVICE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** 设备 cookie 里带来的设备令牌。没有、或者写法不对时返回 null，当作新设备 */
async function presentedDevice(token: string | undefined): Promise<Device | null> {
    if (!token || !DEVICE_TOKEN_PATTERN.test(token)) return null;
    return { token, id: await hashToken(token) };
}

async function newDevice(): Promise<Device> {
    const token = toBase64Url(randomBytes(TOKEN_BYTES));
    return { token, id: await hashToken(token) };
}

/** 最多多久顺延一次会话：一般每小时；闲置时长很短（1 小时）时按它的四分之一，免得还在用就过期了 */
const touchInterval = (idle: number): number => Math.min(SESSION.touchIntervalMs, Math.floor(idle / 4));

/**
 * 会话闲置多久过期。App 固定 90 天（靠应用锁）；网页按偏好里的 web_session_idle，最长 7 天。
 * preferences 是实例的偏好，App 的会话不用传
 */
function sessionLifetime(kind: SessionKind, preferences: Preferences | null): number {
    if (kind === 'app' || !preferences) return SESSION.appIdleMs;
    return Math.min(WEB_SESSION_IDLE_MS[preferences.web_session_idle], SESSION.webIdleMs);
}

/**
 * 开着自动锁屏的网页会话，距最后一次操作是否超过了锁屏时长加宽限（docs/07-auth.md 第 6.1 节，D39）。
 * 没有操作记录的（这一列加上之前登录的）按最后一次请求算
 */
function idleTooLong(session: SessionRow, preferences: Preferences, now: number): boolean {
    const limit = AUTO_LOCK_MS[preferences.auto_lock];
    if (limit <= 0) return false;
    return now - (session.active_at ?? session.last_seen_at) > limit + SESSION.activityGraceMs;
}
