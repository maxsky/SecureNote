// 私密笔记本的门：状态、创建、解锁、上锁、换二级密码、换恢复密钥（docs/07-auth.md 第 7 节）。
//
// 进入私密笔记本要过两道门：服务端的解锁态（没有它读不到任何私密数据，包括密文和密钥槽），
// 和客户端手里的 Vault Key（没有它拿到密文也解不开）。这里管的是第二道，以及两道门之间的配合：
//
//   unknown ──读状态──▶ absent ──创建──▶ unlocked
//                  └──▶ locked ──解锁──▶ unlocked ──上锁──▶ locked
//
// Vault Key 只在这个对象里（内存），不写 localStorage、sessionStorage、IndexedDB；刷新页面就是上锁。
// 上锁时先把打开的私密笔记尽量存上，再把 Vault Key 清零、丢掉全部已解密的内容，然后通知服务端和别的标签页。
//
// 这个文件不依赖 Vue：接口、加密包、口令派生、数据源都由调用方传入，状态机本身可以单独测试。
import {
    assertKdfParams,
    DEFAULT_KDF_PARAMS,
    DecryptError,
    type KdfParams,
    parseRecoveryKey,
} from '@securenote/crypto/lite';
import type { VaultCrypto } from './crypto';
import type { VaultKeys } from './vault-library';
import { createPasskeySlot, type PasskeyTarget, unlockGrantWithPasskey, type VaultPasskeyHost } from './vault-passkey';
import {
    type DeriveVaultKeys,
    preparePasswordChange,
    type PreparedRecovery,
    type PreparedVault,
    prepareRecovery,
    prepareVault,
    type VaultSetupDeps,
} from './vault-setup';
import type { VaultApi, VaultParams, VaultStatus, VaultUnlock } from './vault.api';

/** unknown：还没读过状态。absent：还没有创建。locked：创建了，这个标签页没有 Vault Key。unlocked：有。 */
export type VaultPhase = 'unknown' | 'absent' | 'locked' | 'unlocked';

/**
 * 为什么上锁。manual：用户按了上锁。idle：闲置太久。hidden：标签页在后台太久。
 * broadcast：另一个标签页上锁了。server：服务端的解锁态没有了。session：会话结束了（登出或失效）。
 */
export type LockReason = 'manual' | 'idle' | 'hidden' | 'broadcast' | 'server' | 'session';

/** 解锁进行到哪一步，界面据此显示进度。 */
export type UnlockStage = 'deriving' | 'verifying' | 'decrypting';

/** 换二级密码时凭什么：当前的二级密码，或者忘了它时的恢复密钥（主人输入的原文） */
export interface CurrentSecret {
    method: 'password' | 'recovery';
    text: string;
}

export interface VaultState {
    phase: VaultPhase;
    /** 盐、KDF 参数、Vault Key 的 id。没有创建时为 null */
    params: VaultParams | null;
    /** 最近一次上锁的原因。解锁之后清掉 */
    lockReason: LockReason | null;
    /** 有没有可以用来解锁的 Passkey（至少一个建立了密钥槽） */
    passkeyUnlock: boolean;
}

/** 这些情况不是接口返回的错误，而是本机发现的。 */
export type VaultErrorCode =
    /** 还不知道实例的 id（实例信息没读到） */
    | 'no_instance'
    /** 私密笔记本还没有创建 */
    | 'absent'
    /** 这个操作要求解锁态，而现在没有 Vault Key */
    | 'locked'
    /** 这里没有接上 Passkey（实例或浏览器不支持） */
    | 'no_passkey'
    /** 服务端通过了验证，但给的密钥槽用这把密钥解不开 */
    | 'keyslot_unreadable'
    /** 重建请求了很多次还没清完（不应当发生） */
    | 'reset_incomplete';

export class VaultError extends Error {
    constructor(readonly code: VaultErrorCode) {
        super(`vault: ${code}`);
        this.name = 'VaultError';
    }
}

/** 解锁之后的那一套东西（内存里的数据源、同步、状态）由谁来搭、由谁来拆。 */
export interface VaultSessionHost {
    /** 拿到 Vault Key 之后：建立内存里的数据源，拉取并解密全部元数据。做不成时抛出错误 */
    open(keys: VaultKeys, crypto: VaultCrypto): Promise<void>;
    /**
     * 上锁之前、钥匙还在的时候：让打开着的私密笔记停下来。
     * save 为真时先尽量保存到服务端；为假时（服务端已经上锁，存不上了）只把没保存的改动写进草稿
     */
    settle(save: boolean): Promise<void>;
    /** 丢掉数据源和全部已解密的内容 */
    close(): void;
}

export interface VaultControllerDeps {
    api: VaultApi;
    loadCrypto(): Promise<VaultCrypto>;
    deriveVaultKeys: DeriveVaultKeys;
    /** 实例的 id，来自 /api/v1/meta。还不知道时为 null */
    instanceId(): string | null;
    host: VaultSessionHost;
    /** Passkey 这一侧（vault-passkey.ts）。不给时不能用 Passkey 解锁 */
    passkeys?: VaultPasskeyHost;
    /** 新的密钥槽 id。不给时不能给 Passkey 建立密钥槽 */
    newId?(): string;
    /** 告诉别的标签页：这里上锁了 */
    announceLock(): void;
    onState(state: VaultState): void;
}

/** 可能需要再次验证身份的操作由它包一层（settings/core/reauth.ts）。不给时直接执行。 */
export type ActionGuard = <T>(action: () => Promise<T>) => Promise<T>;

const direct: ActionGuard = (action) => action();

/** 重建时最多请求多少次。服务端一次清几千条，这个上限足够几十万条，只为防止意外的死循环 */
const MAX_RESET_ROUNDS = 500;

export class VaultController {
    private state: VaultState = { phase: 'unknown', params: null, lockReason: null, passkeyUnlock: false };
    private keys: VaultKeys | null = null;
    private locking: Promise<void> | null = null;

    constructor(private readonly deps: VaultControllerDeps) {}

    get current(): VaultState {
        return this.state;
    }

    get unlocked(): boolean {
        return this.state.phase === 'unlocked';
    }

    // ---------------------------------------------------------------- 状态

    /** 向服务端读一次状态：是否已经创建、盐和 KDF 参数。 */
    async refresh(): Promise<VaultState> {
        this.applyStatus(await this.deps.api.status());
        return this.state;
    }

    private applyStatus(status: VaultStatus): void {
        if (!status.exists || !status.params) {
            // 手里有钥匙而服务端说不存在：不应当发生，按上锁处理，不留着一把对不上的钥匙
            if (this.keys) this.discard();
            this.setState({ phase: 'absent', params: null, lockReason: null, passkeyUnlock: false });
            return;
        }
        // 服务端是否处于解锁态不决定这里的状态：手里没有 Vault Key 就是上锁（刷新页面之后就是这样）
        this.setState({
            phase: this.keys ? 'unlocked' : 'locked',
            params: status.params,
            passkeyUnlock: status.passkey_unlock,
        });
    }

    private setState(patch: Partial<VaultState>): void {
        this.state = { ...this.state, ...patch };
        this.deps.onState(this.state);
    }

    private requireInstanceId(): string {
        const id = this.deps.instanceId();
        if (!id) throw new VaultError('no_instance');
        return id;
    }

    private async setupDeps(): Promise<VaultSetupDeps & { crypto: VaultCrypto }> {
        return {
            crypto: await this.deps.loadCrypto(),
            deriveVaultKeys: this.deps.deriveVaultKeys,
            instanceId: this.requireInstanceId(),
        };
    }

    // ---------------------------------------------------------------- 创建

    /**
     * 创建的第一步：在本机生成 Vault Key 和恢复密钥，派生认证值，加密两个密钥槽。什么都不提交。
     * 返回值里的恢复密钥要显示给主人、由主人保存并确认之后，才调用 commitCreation。
     */
    async prepareCreation(password: string, kdf: KdfParams = DEFAULT_KDF_PARAMS): Promise<PreparedVault> {
        return prepareVault(await this.setupDeps(), password, kdf);
    }

    /** 创建的第二步：提交。服务端要求最近再次验证过身份，所以由 guard 包一层。成功后直接是解锁态。 */
    async commitCreation(prepared: PreparedVault, guard: ActionGuard = direct): Promise<void> {
        const crypto = await this.deps.loadCrypto();
        const status = await guard(() => this.deps.api.create(prepared.request));
        this.setState({ params: status.params ?? null });
        // 交给数据源的是一份副本：调用方手里的那份由它自己清零
        await this.enter(new Uint8Array(prepared.vaultKey), prepared.request.vk_id, crypto);
    }

    // ---------------------------------------------------------------- 解锁

    /** 用二级密码解锁。密码不对时接口返回 401，被锁定时返回 423 locked_out，都原样抛出。 */
    async unlockWithPassword(password: string, onStage?: (stage: UnlockStage) => void): Promise<void> {
        const params = await this.currentParams();
        // 参数来自服务端。低于下限时拒绝：恶意的服务端可以用弱参数换取容易离线破解的认证值
        assertKdfParams(params.kdf);
        onStage?.('deriving');
        const keys = await this.deps.deriveVaultKeys(password, params.kdf_salt, params.kdf);
        try {
            onStage?.('verifying');
            const grant = await this.deps.api.unlock({ method: 'password', auth: keys.auth });
            onStage?.('decrypting');
            await this.openWith(keys.kek, grant);
        } finally {
            keys.kek.fill(0);
        }
    }

    /**
     * 用恢复密钥解锁。输入可以带空格、短横线和小写字母；
     * 写错了（字符不认识、长度不对、校验和不对）时抛出 InvalidRecoveryKeyError，不发请求。
     */
    async unlockWithRecoveryKey(text: string, onStage?: (stage: UnlockStage) => void): Promise<void> {
        const secret = await parseRecoveryKey(text);
        try {
            await this.currentParams();
            const crypto = await this.deps.loadCrypto();
            const keys = await crypto.deriveRecoveryKeys(secret);
            try {
                onStage?.('verifying');
                const grant = await this.deps.api.unlock({ method: 'recovery', auth: keys.auth });
                onStage?.('decrypting');
                await this.openWith(keys.kek, grant);
            } finally {
                keys.kek.fill(0);
            }
        } finally {
            secret.fill(0);
        }
    }

    /**
     * 用 Passkey 解锁：带 PRF 的断言发给服务端换密钥槽，PRF 的输出留在本机派生 KEK。
     * 不经过二级密码，也不受它的失败锁定影响。用户在认证器那里取消时抛出 PasskeyCancelledError。
     */
    async unlockWithPasskey(onStage?: (stage: UnlockStage) => void): Promise<void> {
        const host = this.deps.passkeys;
        if (!host) throw new VaultError('no_passkey');
        await this.currentParams();
        const crypto = await this.deps.loadCrypto();
        const { kek, grant } = await unlockGrantWithPasskey({ api: this.deps.api, crypto, host }, () =>
            onStage?.('verifying'),
        );
        try {
            onStage?.('decrypting');
            await this.openWith(kek, grant);
        } finally {
            kek.fill(0);
        }
    }

    /**
     * 让一个 Passkey 也能解锁：用它的 PRF 输出派生的密钥把 Vault Key 包起来，存成一个密钥槽。要求已经解锁。
     * 认证器给不出 PRF 输出时抛出 PasskeyPrfUnavailableError，并把这个 Passkey 标成「仅可登录」。
     */
    async addPasskeySlot(passkey: PasskeyTarget): Promise<void> {
        const host = this.deps.passkeys;
        const newId = this.deps.newId;
        if (!host || !newId) throw new VaultError('no_passkey');
        const borrowed = this.borrowVaultKey();
        try {
            const crypto = await this.deps.loadCrypto();
            await createPasskeySlot(
                {
                    api: this.deps.api,
                    crypto,
                    host,
                    newId,
                    randomSalt: () => globalThis.crypto.getRandomValues(new Uint8Array(32)),
                    // 等认证器的这段时间里上锁了：不提交
                    stillUnlocked: () => this.keys === borrowed.keys,
                    lockedError: () => new VaultError('locked'),
                },
                { vaultKey: borrowed.vaultKey, vkId: borrowed.vkId, instanceId: borrowed.keys.instanceId },
                passkey,
            );
        } finally {
            borrowed.vaultKey.fill(0);
        }
        // 现在有可以用来解锁的 Passkey 了
        await this.refresh().catch(() => undefined);
    }

    /** 读一次最新的状态（二级密码可能刚在别处改过，盐就换了），确认已经创建。 */
    private async currentParams(): Promise<VaultParams> {
        const { params } = await this.refresh();
        if (!params) throw new VaultError('absent');
        return params;
    }

    /** 用 KEK 解开服务端给的密钥槽，得到 Vault Key，然后进入解锁态。 */
    private async openWith(kek: Uint8Array, grant: VaultUnlock): Promise<void> {
        const instanceId = this.requireInstanceId();
        const crypto = await this.deps.loadCrypto();
        let vaultKey: Uint8Array;
        try {
            vaultKey = await crypto.unwrapVaultKey(kek, crypto.envelopeFromText(grant.keyslot.wrapped_vk), {
                instanceId,
                vkId: grant.vk_id,
                slotId: grant.keyslot.id,
            });
        } catch (error) {
            if (!(error instanceof DecryptError)) throw error;
            // 服务端认了这个认证值，给的密钥槽却解不开：密钥槽坏了，或者被换过。服务端那边的解锁态不留着
            await this.deps.api.lock().catch(() => undefined);
            throw new VaultError('keyslot_unreadable');
        }
        await this.enter(vaultKey, grant.vk_id, crypto);
    }

    /** 手里有了 Vault Key：搭起内存里的数据源，拉取并解密全部元数据，然后才算解锁。 */
    private async enter(vaultKey: Uint8Array, vkId: string, crypto: VaultCrypto): Promise<void> {
        const keys: VaultKeys = { vaultKey, vkId, instanceId: this.requireInstanceId() };
        // 解锁的这一会儿又解锁了一次（连点两下）：前一次的作废
        if (this.keys) this.discard();
        this.keys = keys;
        try {
            await this.deps.host.open(keys, crypto);
        } catch (error) {
            if (this.keys === keys) {
                this.discard();
                await this.deps.api.lock().catch(() => undefined);
            }
            throw error;
        }
        // 拉取期间被上锁了（例如另一个标签页上了锁）：钥匙已经丢掉，不算解锁
        if (this.keys !== keys) throw new VaultError('locked');
        this.setState({ phase: 'unlocked', lockReason: null });
    }

    // ---------------------------------------------------------------- 上锁

    /**
     * 上锁。没有解锁时什么都不做；正在上锁时等它结束。
     * 顺序是固定的：先让打开的笔记停下来（钥匙还在，能保存、能写加密的草稿），
     * 再丢掉钥匙和全部已解密的内容，最后通知别的标签页和服务端。
     */
    lock(reason: LockReason): Promise<void> {
        if (this.locking) return this.locking;
        if (!this.keys) return Promise.resolve();
        // 服务端已经上锁、或者会话已经结束时存不上了，只把没保存的改动留进草稿
        const canSave = reason === 'manual' || reason === 'idle' || reason === 'hidden';
        const run = (async () => {
            await this.deps.host.settle(canSave).catch(() => undefined);
            this.discard();
            this.setState({ phase: this.state.params ? 'locked' : 'absent', lockReason: reason });
            // 别的标签页告诉我们的，不用再告诉回去
            if (reason !== 'broadcast') this.deps.announceLock();
            // 服务端的解锁态是整个会话共用的：主动上锁时把它也清掉
            if (canSave) await this.deps.api.lock().catch(() => undefined);
        })().finally(() => {
            this.locking = null;
        });
        this.locking = run;
        return run;
    }

    private discard(): void {
        const keys = this.keys;
        this.keys = null;
        this.deps.host.close();
        keys?.vaultKey.fill(0);
    }

    // ---------------------------------------------------------------- 删除、重建

    /**
     * 删除私密笔记本。只能删除空的：里面还有内容时服务端返回 409，原样抛出。
     * 服务端要求最近再次验证过身份，所以由 guard 包一层。不要求解锁态。
     */
    async remove(guard: ActionGuard = direct): Promise<void> {
        await guard(() => this.deps.api.remove());
        await this.gone();
    }

    /**
     * 重建：清空里面的全部内容，再删掉私密笔记本本身（给「二级密码和恢复密钥都丢了」用）。
     * 内容多时服务端一次清不完，接着请求，每一段之后报告还剩多少。不要求解锁态。
     */
    async reset(guard: ActionGuard = direct, onProgress?: (left: { notes: number; folders: number }) => void) {
        for (let round = 0; round < MAX_RESET_ROUNDS; round++) {
            const progress = await guard(() => this.deps.api.reset());
            if (progress.done) {
                await this.gone();
                return;
            }
            onProgress?.({ notes: progress.notes, folders: progress.folders });
        }
        throw new VaultError('reset_incomplete');
    }

    /** 私密笔记本在服务端已经不存在了：丢掉手里的钥匙，告诉别的标签页。没保存的改动已经没有地方可存 */
    private async gone(): Promise<void> {
        if (this.keys) {
            await this.deps.host.settle(false).catch(() => undefined);
            this.discard();
        }
        this.setState({ phase: 'absent', params: null, lockReason: null, passkeyUnlock: false });
        this.deps.announceLock();
    }

    // ---------------------------------------------------------------- 换二级密码、换恢复密钥

    /** 手里的 Vault Key 的一份副本。接下来的口令派生要算好几秒，其间上锁的话原件会被清零 */
    private borrowVaultKey(): { vaultKey: Uint8Array; vkId: string; keys: VaultKeys } {
        if (!this.keys) throw new VaultError('locked');
        return { vaultKey: new Uint8Array(this.keys.vaultKey), vkId: this.keys.vkId, keys: this.keys };
    }

    /**
     * 核对当前的二级密码，返回它派生的认证值。
     * 用的是解锁接口：服务端没有单独的「核对」接口，而解锁正好做这件事（也同样计入失败锁定）。
     */
    async verifyPassword(password: string): Promise<string> {
        if (!this.keys) throw new VaultError('locked');
        const params = await this.currentParams();
        assertKdfParams(params.kdf);
        const keys = await this.deps.deriveVaultKeys(password, params.kdf_salt, params.kdf);
        keys.kek.fill(0);
        await this.deps.api.unlock({ method: 'password', auth: keys.auth });
        return keys.auth;
    }

    /**
     * 换二级密码：重新输入当前的二级密码（忘了的输恢复密钥），用新密码重新加密 Vault Key。
     * Vault Key、恢复密钥和数据都不变。不对时接口返回 401（同样计入解锁的失败锁定）；
     * 恢复密钥写错了时抛出 InvalidRecoveryKeyError，不发请求。
     */
    async changePassword(
        current: CurrentSecret,
        newPassword: string,
        kdf: KdfParams = DEFAULT_KDF_PARAMS,
    ): Promise<void> {
        const borrowed = this.borrowVaultKey();
        try {
            const currentAuth = await this.currentAuth(current);
            const request = await preparePasswordChange(
                await this.setupDeps(),
                borrowed,
                { method: current.method, auth: currentAuth },
                newPassword,
                kdf,
            );
            // 算的这几秒里上锁了：不提交
            if (this.keys !== borrowed.keys) throw new VaultError('locked');
            await this.deps.api.changePassword(request);
        } finally {
            borrowed.vaultKey.fill(0);
        }
        // 盐换了，下次解锁要用新的
        await this.refresh().catch(() => undefined);
    }

    /** 当前的二级密码或恢复密钥派生的认证值。 */
    private async currentAuth(current: CurrentSecret): Promise<string> {
        if (current.method === 'recovery') {
            const secret = await parseRecoveryKey(current.text);
            try {
                const keys = await (await this.deps.loadCrypto()).deriveRecoveryKeys(secret);
                keys.kek.fill(0);
                return keys.auth;
            } finally {
                secret.fill(0);
            }
        }
        const params = await this.currentParams();
        assertKdfParams(params.kdf);
        const keys = await this.deps.deriveVaultKeys(current.text, params.kdf_salt, params.kdf);
        keys.kek.fill(0);
        return keys.auth;
    }

    /** 换恢复密钥的第一步：在本机生成新的恢复密钥和它的密钥槽。什么都不提交。 */
    async prepareRecovery(): Promise<PreparedRecovery> {
        const borrowed = this.borrowVaultKey();
        try {
            return await prepareRecovery(await this.setupDeps(), borrowed);
        } finally {
            borrowed.vaultKey.fill(0);
        }
    }

    /**
     * 换恢复密钥的第二步：提交。旧的恢复密钥从此作废。
     * @param currentAuth verifyPassword 返回的、当前的二级密码派生的认证值
     */
    async commitRecovery(currentAuth: string, prepared: PreparedRecovery): Promise<void> {
        if (!this.keys) throw new VaultError('locked');
        await this.deps.api.regenerateRecovery({ current_auth: currentAuth, ...prepared.request });
    }
}
