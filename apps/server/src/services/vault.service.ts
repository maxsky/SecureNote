// 私密笔记本的门：创建、解锁、上锁、换二级密码、重新生成恢复密钥（docs/07-auth.md 第 7、8.2、10 节）。
//
// 服务端在这里只做一件事：判断「来的人知不知道二级密码（或恢复密钥）」，知道才把密钥槽的密文和私密数据交出去。
// 它存的是认证值的 HMAC，推不出加密用的密钥；它不解密任何东西。
// 偷到会话令牌的人拿不到密钥槽，只能在线猜二级密码，猜错几次就被锁住。
import { THROTTLE, VAULT } from '../config';
import type { Env } from '../env';
import { AppError } from '../errors';
import type { Clock } from '../infra/clock';
import { hmacSha256, timingSafeEqual, toBase64Url, fromBase64Url } from '../infra/crypto';
import { type Database, isCasFailure } from '../infra/database';
import { INSTANCE_SECRET_MIN_LENGTH, isUsableSecret, ServerKeys } from '../infra/secrets';
import type { SessionRepository, SessionRow } from '../repositories/session.repository';
import type { ThrottleRepository, ThrottleRow } from '../repositories/throttle.repository';
import type { KeyslotRow, NewKeyslot, VaultRepository, VaultRow } from '../repositories/vault.repository';
import { assertKdfAcceptable, assertSalt, authValueBytes, type KdfParams } from './kdf';
import { afterFailure, assertNotLocked, type LockoutRule } from './lockout';

export interface VaultStatus {
    exists: boolean;
    unlocked: boolean;
    unlockedUntil: number | null;
    /** 解锁之前客户端就需要的东西：盐、参数、Vault Key 的 id。没有创建时为 null */
    params: {
        vkId: string;
        kdfSalt: string;
        kdf: KdfParams;
        createdAt: number;
        passwordChangedAt: number;
    } | null;
    /** 有没有可以用来解锁的 Passkey */
    passkeyUnlock: boolean;
    /** 这个会话（App）登记过设备解锁凭据没有，就是开着指纹解锁 */
    deviceUnlock: boolean;
}

export interface VaultCreateInput {
    vkId: string;
    kdfSalt: string;
    kdf: KdfParams;
    passwordAuth: string;
    recoveryAuth: string;
    passwordSlot: NewKeyslot;
    recoverySlot: NewKeyslot;
}

export interface VaultPasswordInput {
    /** 凭什么换：当前的二级密码，或者忘了它时的恢复密钥 */
    currentMethod: UnlockMethod;
    /** 上面那一样派生的认证值：换密码之前再证明一次 */
    currentAuth: string;
    kdfSalt: string;
    kdf: KdfParams;
    passwordAuth: string;
    passwordSlot: NewKeyslot;
}

export interface VaultRecoveryInput {
    currentAuth: string;
    recoveryAuth: string;
    recoverySlot: NewKeyslot;
}

export type UnlockMethod = 'password' | 'recovery';

export interface UnlockGrant {
    unlockedUntil: number;
    vkId: string;
    keyslot: KeyslotRow;
}

const GLOBAL_BUCKET = 'unlock:global';
const GLOBAL_RULE: LockoutRule = {
    threshold: VAULT.globalThreshold,
    baseLockMs: VAULT.globalBaseLockMs,
    maxLockMs: VAULT.globalMaxLockMs,
};

const sessionBucket = (session: SessionRow): string => `unlock:${session.id}`;

export class VaultService {
    constructor(
        private readonly env: Env,
        private readonly clock: Clock,
        private readonly db: Database,
        private readonly vaults: VaultRepository,
        private readonly sessions: SessionRepository,
        private readonly throttle: ThrottleRepository,
    ) {}

    // ---------------------------------------------------------------- 状态

    async status(session: SessionRow): Promise<VaultStatus> {
        const row = await this.vaults.find();
        const deviceUnlock = session.device_unlock_verifier !== null;
        if (!row)
            return {
                exists: false,
                unlocked: false,
                unlockedUntil: null,
                params: null,
                passkeyUnlock: false,
                deviceUnlock,
            };
        const unlocked = this.isUnlocked(session);
        return {
            exists: true,
            unlocked,
            unlockedUntil: unlocked ? session.vault_unlocked_until : null,
            params: {
                vkId: row.vk_id,
                kdfSalt: row.kdf_salt,
                kdf: JSON.parse(row.kdf_params) as KdfParams,
                createdAt: row.created_at,
                passwordChangedAt: row.password_changed_at,
            },
            passkeyUnlock: (await this.vaults.listPasskeySlots()).length > 0,
            deviceUnlock,
        };
    }

    /**
     * 这个会话此刻是否处于解锁态。
     * 两个条件：单次时长没过期；自解锁起没有超过绝对上限。
     */
    isUnlocked(session: SessionRow): boolean {
        const now = this.clock.now();
        return (
            session.vault_unlocked_until !== null &&
            session.vault_unlocked_until > now &&
            session.vault_unlock_started !== null &&
            session.vault_unlock_started + VAULT.unlockMaxMs > now
        );
    }

    /**
     * 要求解锁态。私密笔记本的读和写都要过这一关：没有解锁态的会话连密文都拿不到。
     * 剩余时间不多时顺延，但不超过自解锁起的绝对上限。只在需要顺延时才写库。
     */
    async requireUnlocked(session: SessionRow): Promise<void> {
        if (!this.isUnlocked(session) || !(await this.extend(session))) {
            throw new AppError(423, 'vault_locked', 'The vault is locked');
        }
    }

    /** 已经解锁的话顺延一下，没解锁就什么都不做。返回是否处于解锁态。 */
    async touch(session: SessionRow): Promise<boolean> {
        return this.isUnlocked(session) && (await this.extend(session));
    }

    /**
     * 剩余时间不多时顺延。写入是有条件的（sessions.vaultExtendStatement）：请求开始之后别处上了锁、锁了屏的，
     * 不会被这次顺延重新解开，返回 false。不需要顺延时不写库，返回 true。
     */
    private async extend(session: SessionRow): Promise<boolean> {
        const now = this.clock.now();
        const until = session.vault_unlocked_until!;
        const started = session.vault_unlock_started!;
        if (until - now >= VAULT.extendBelowMs) return true;
        const next = Math.min(now + VAULT.unlockTtlMs, started + VAULT.unlockMaxMs);
        if (next <= until) return true;
        const [result] = await this.db.batch([this.sessions.vaultExtendStatement(session.id, next, started)]);
        if ((result?.meta.changes ?? 0) === 0) {
            session.vault_unlocked_until = null;
            session.vault_unlock_started = null;
            return false;
        }
        session.vault_unlocked_until = next;
        return true;
    }

    // ---------------------------------------------------------------- 创建

    /**
     * 创建私密笔记本。Vault Key 由客户端生成，服务端收到的只有两个认证值和两个已经加密好的密钥槽。
     * 创建它的这个会话直接进入解锁态。两个请求同时创建时只有一个成功。
     */
    async create(session: SessionRow, input: VaultCreateInput): Promise<number> {
        const keys = this.requireServerKeys();
        assertSalt(input.kdfSalt);
        assertKdfAcceptable(input.kdf);
        if (input.passwordSlot.id === input.recoverySlot.id) {
            throw new AppError(400, 'invalid_request', 'The two key slots cannot share an id');
        }
        const now = this.clock.now();
        const row: VaultRow = {
            vk_id: input.vkId,
            kdf_salt: input.kdfSalt,
            kdf_params: JSON.stringify(input.kdf),
            password_verifier: await this.computeVerifier(keys, input.passwordAuth),
            recovery_verifier: await this.computeVerifier(keys, input.recoveryAuth),
            created_at: now,
            password_changed_at: now,
        };
        const until = now + VAULT.unlockTtlMs;
        try {
            await this.db.batch([
                ...this.vaults.createStatements(row, input.passwordSlot, input.recoverySlot, now),
                this.sessions.vaultUnlockStatement(session.id, until, now),
            ]);
        } catch (err) {
            if (isCasFailure(err)) throw new AppError(409, 'conflict', 'The vault already exists');
            throw err;
        }
        session.vault_unlocked_until = until;
        session.vault_unlock_started = now;
        return until;
    }

    // ---------------------------------------------------------------- 解锁与上锁

    /**
     * 用二级密码或恢复密钥解锁。通过之后才把对应的密钥槽交给客户端，并让这个会话进入解锁态。
     *
     * 失败计数有两个桶：这个会话自己的，和所有会话合计的。前者挡住一个偷到会话的人慢慢猜，
     * 后者挡住他换着会话猜（他能再登录的话）。全局锁定只影响密码解锁，Passkey 不受影响。
     */
    async unlock(session: SessionRow, method: UnlockMethod, auth: string): Promise<UnlockGrant> {
        const { vault, now } = await this.verify(session, method, auth);
        const slot = await this.vaults.findSlot(method);
        // 不变量：两种必备的密钥槽永远存在。真的没有只能是数据被改坏了
        if (!slot) throw new AppError(500, 'internal_error', 'Key slot not found');
        return this.grant(session, vault.vk_id, slot, now);
    }

    /** 让这个会话进入解锁态，交出密钥槽。验证由调用方完成（密码、恢复密钥，或者 Passkey 的断言）。 */
    async grant(session: SessionRow, vkId: string, keyslot: KeyslotRow, now = this.clock.now()): Promise<UnlockGrant> {
        const until = now + VAULT.unlockTtlMs;
        await this.db.batch([this.sessions.vaultUnlockStatement(session.id, until, now)]);
        session.vault_unlocked_until = until;
        session.vault_unlock_started = now;
        return { unlockedUntil: until, vkId, keyslot };
    }

    // ---------------------------------------------------------------- App 的指纹解锁

    /**
     * 登记这台设备的解锁凭据（docs/06-crypto-spec.md 第 4.3 节）。调用前路由已经要求解锁态。
     * 凭据是 App 生成的 32 字节随机数，和 Vault Key 一起被要求指纹的 Keystore 密钥加密，存在手机上；
     * 服务端在会话行上只存它的 HMAC，会话被吊销时随之没有。已有的被换掉。
     * 只有 App 的会话能登记：网页没有指纹解锁，没有理由让一个网页会话攒下一把不用密码的钥匙。
     */
    async registerDevice(session: SessionRow, credential: string): Promise<void> {
        if (session.kind !== 'app') {
            throw new AppError(400, 'invalid_request', 'Only app sessions can register a device credential');
        }
        const verifier = await this.computeVerifier(this.requireServerKeys(), credential);
        await this.db.batch([this.sessions.deviceUnlockStatement(session.id, verifier)]);
        session.device_unlock_verifier = verifier;
    }

    /** 关掉指纹解锁：清掉这个会话的凭据。本来就没有时什么都不做。不要求解锁态。 */
    async forgetDevice(session: SessionRow): Promise<void> {
        if (session.device_unlock_verifier === null) return;
        await this.db.batch([this.sessions.deviceUnlockStatement(session.id, null)]);
        session.device_unlock_verifier = null;
    }

    /**
     * 用设备解锁凭据进入解锁态。Vault Key 在手机上由指纹解开，这里不交密钥槽，只给出 vk_id：
     * App 拿它和本地数据块里的比，对不上说明私密笔记本在别处重建过。
     * 凭据是 32 字节随机数，猜不中，所以不计入二级密码的失败计数，也不受它的锁定影响（和 Passkey 一样，07 第 8.2 节）。
     */
    async unlockWithDevice(session: SessionRow, credential: string): Promise<{ unlockedUntil: number; vkId: string }> {
        const keys = this.requireServerKeys();
        const vault = await this.vaults.find();
        if (!vault) throw new AppError(404, 'not_found', 'The vault has not been created');
        const stored = session.device_unlock_verifier;
        if (stored === null || !(await this.matches(keys, credential, stored))) {
            throw new AppError(401, 'invalid_credentials', 'This device credential is not registered for the session');
        }
        const now = this.clock.now();
        const until = now + VAULT.unlockTtlMs;
        await this.db.batch([this.sessions.vaultUnlockStatement(session.id, until, now)]);
        session.vault_unlocked_until = until;
        session.vault_unlock_started = now;
        return { unlockedUntil: until, vkId: vault.vk_id };
    }

    /** 上锁：立即生效。本来就没解锁时什么都不做。 */
    async lock(session: SessionRow): Promise<void> {
        if (session.vault_unlocked_until === null) return;
        await this.db.batch([this.sessions.vaultUnlockStatement(session.id, null, null)]);
        session.vault_unlocked_until = null;
        session.vault_unlock_started = null;
    }

    /**
     * 加密导出要带走的东西：盐、参数、Vault Key 的 id，和两个必备的密钥槽。
     * 有了它们，导出的文件凭二级密码或恢复密钥就能在别处解开。调用前路由已经要求解锁态和再次验证：
     * 密钥槽平时只在解锁的那一刻交出对应的一个，这里是唯一一次两个都给。Passkey 的密钥槽不导出，它们离开这个域名没有用。
     */
    async exportKeys(): Promise<{ vault: VaultRow; keyslots: KeyslotRow[] }> {
        const [vault, keyslots] = await Promise.all([this.vaults.find(), this.vaults.listRequiredSlots()]);
        if (!vault) throw new AppError(404, 'not_found', 'The vault has not been created');
        return { vault, keyslots };
    }

    /**
     * 删除私密笔记本。只能删除空的：里面还有文件夹或笔记（回收站里的也算）时拒绝，
     * 主人要先自己把内容彻底删除。这样一次误点不会带走任何内容。
     * 调用前路由已经要求最近再次验证过。不要求解锁态：里面是空的，没有什么需要解锁才能看的。
     */
    async remove(session: SessionRow): Promise<void> {
        if (!(await this.vaults.find())) throw new AppError(404, 'not_found', 'The vault has not been created');
        try {
            await this.db.batch(this.vaults.deleteStatements());
        } catch (err) {
            if (!isCasFailure(err)) throw err;
            throw new AppError(409, 'conflict', 'The vault still has content and cannot be deleted', {
                reason: 'vault_not_empty',
                ...(await this.vaults.contentCounts()),
            });
        }
        session.vault_unlocked_until = null;
        session.vault_unlock_started = null;
        session.device_unlock_verifier = null;
    }

    // ---------------------------------------------------------------- 换密码

    /**
     * 换二级密码。调用前路由已经要求解锁态；这里再验证一次当前的二级密码，忘了的验证恢复密钥。
     * 只是用新密码重新加密 Vault Key，Vault Key 本身和所有数据都不变。
     */
    async changePassword(session: SessionRow, input: VaultPasswordInput): Promise<void> {
        const keys = this.requireServerKeys();
        assertSalt(input.kdfSalt);
        assertKdfAcceptable(input.kdf);
        const verifier = await this.computeVerifier(keys, input.passwordAuth);
        const { vault, now } = await this.verify(session, input.currentMethod, input.currentAuth);
        await this.replace(() =>
            this.vaults.changePasswordStatements(
                vault.password_verifier,
                { salt: input.kdfSalt, kdf: JSON.stringify(input.kdf), verifier },
                input.passwordSlot,
                now,
            ),
        );
    }

    /** 重新生成恢复密钥。旧的恢复密钥从此不能用。 */
    async regenerateRecovery(session: SessionRow, input: VaultRecoveryInput): Promise<void> {
        const keys = this.requireServerKeys();
        const verifier = await this.computeVerifier(keys, input.recoveryAuth);
        const { vault, now } = await this.verify(session, 'password', input.currentAuth);
        await this.replace(() =>
            this.vaults.changeRecoveryStatements(vault.password_verifier, verifier, input.recoverySlot, now),
        );
    }

    private async replace(statements: () => D1PreparedStatement[]): Promise<void> {
        try {
            await this.db.batch(statements());
        } catch (err) {
            if (isCasFailure(err))
                throw new AppError(409, 'conflict', 'The vault password was just changed elsewhere; try again');
            // 密钥槽的 id 撞上了已有的
            if (err instanceof Error && /UNIQUE|PRIMARY KEY/i.test(err.message)) {
                throw new AppError(409, 'conflict', 'The key slot id is already in use');
            }
            throw err;
        }
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 验证一个认证值。失败时记进两个桶并抛出 401；被锁着时抛出 423。成功时把两个桶清零。
     */
    private async verify(
        session: SessionRow,
        method: UnlockMethod,
        auth: string,
    ): Promise<{ vault: VaultRow; now: number }> {
        const keys = this.requireServerKeys();
        const now = this.clock.now();
        const bucket = sessionBucket(session);
        const [vaultResult, mineResult, globalResult] = await this.db.batch([
            this.vaults.selectStatement(),
            this.throttle.selectStatement(bucket),
            this.throttle.selectStatement(GLOBAL_BUCKET),
        ]);
        const vault = (vaultResult?.results[0] ?? null) as VaultRow | null;
        const mine = (mineResult?.results[0] ?? null) as ThrottleRow | null;
        const global = (globalResult?.results[0] ?? null) as ThrottleRow | null;
        if (!vault) throw new AppError(404, 'not_found', 'The vault has not been created');
        assertNotLocked(mine, now);
        assertNotLocked(global, now, { scope: 'global' });

        const stored = method === 'password' ? vault.password_verifier : vault.recovery_verifier;
        if (!(await this.matches(keys, auth, stored))) {
            const own = afterFailure(mine, THROTTLE, now);
            const all = afterFailure(global, GLOBAL_RULE, now);
            await this.db.batch([
                this.throttle.recordFailureStatement(bucket, own.failCount, own.lockedUntil, now),
                this.throttle.recordFailureStatement(GLOBAL_BUCKET, all.failCount, all.lockedUntil, now),
            ]);
            throw new AppError(
                401,
                'invalid_credentials',
                method === 'password' ? 'Incorrect vault password' : 'Incorrect recovery key',
            );
        }
        const clear = [
            ...(mine ? [this.throttle.clearStatement(bucket)] : []),
            ...(global ? [this.throttle.clearStatement(GLOBAL_BUCKET)] : []),
        ];
        if (clear.length > 0) await this.db.batch(clear);
        return { vault, now };
    }

    private requireServerKeys(): ServerKeys {
        if (!isUsableSecret(this.env.INSTANCE_SECRET, INSTANCE_SECRET_MIN_LENGTH)) {
            throw new AppError(503, 'not_configured', 'INSTANCE_SECRET is missing or invalid');
        }
        return new ServerKeys(this.env.INSTANCE_SECRET);
    }

    /** 服务端存的是 HMAC(pepper-vault, 认证值)，不是认证值本身。 */
    private async computeVerifier(keys: ServerKeys, auth: string): Promise<string> {
        const value = authValueBytes(auth);
        if (!value) throw new AppError(400, 'invalid_request', 'The auth value must be 32 bytes');
        return toBase64Url(await hmacSha256(await keys.pepperVault(), value));
    }

    private async matches(keys: ServerKeys, auth: string, storedVerifier: string): Promise<boolean> {
        const value = authValueBytes(auth);
        if (!value) return false;
        const computed = await hmacSha256(await keys.pepperVault(), value);
        const stored = fromBase64Url(storedVerifier);
        return stored !== null && (await timingSafeEqual(computed, stored));
    }
}
