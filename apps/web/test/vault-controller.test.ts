// 私密笔记本的门：创建、解锁、上锁的状态机，以及自动上锁的规则。
// 加密包是真的；口令派生换成一个很快的替身（真的 Argon2id 由加密包自己的测试覆盖）；服务端是内存里的假实现。
import * as vaultCrypto from '@securenote/crypto';
import {
    DEFAULT_KDF_PARAMS,
    InvalidRecoveryKeyError,
    type KdfParams,
    toBase64Url,
    WeakKdfParamsError,
} from '@securenote/crypto/lite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withReauth } from '../app/features/settings/core/reauth';
import { ApiError } from '../app/features/shell/core/api';
import { type ApiGuardContext, createApiGuard } from '../app/features/shell/core/api-guard';
import { onVaultLockedByServer, signalVaultLocked } from '../app/features/shell/core/vault-signal';
import { AutoLock, isLockBroadcast, VAULT_HIDDEN_MS, VAULT_IDLE_MS } from '../app/features/vault/core/auto-lock';
import { describeVaultError } from '../app/features/vault/core/texts';
import {
    type LockReason,
    VaultController,
    VaultError,
    type VaultState,
} from '../app/features/vault/core/vault-controller';
import type { VaultKeys } from '../app/features/vault/core/vault-library';
import type { DeriveVaultKeys } from '../app/features/vault/core/vault-setup';
import { FakeVaultGate } from './support/fake-vault';

const INSTANCE_ID = '0192f3a4-0000-7000-8000-000000000001';
const PASSWORD = '二级密码-correct horse';

const byPassword = (text: string) => ({ method: 'password' as const, text });

/** 口令派生的替身：同样的输入给出同样的两把密钥，不同的口令或盐给出不同的。 */
const fakeDerive: DeriveVaultKeys = async (password, salt, kdf) => {
    const digest = async (label: string) =>
        new Uint8Array(
            await crypto.subtle.digest(
                'SHA-256',
                new TextEncoder().encode(`${label}|${password}|${salt}|${kdf.memory_kib}|${kdf.iterations}`),
            ),
        );
    return { kek: await digest('kek'), auth: toBase64Url(await digest('auth')) };
};

function setup(options: { instanceId?: string | null; shared?: FakeVaultGate['shared'] } = {}) {
    const gate = new FakeVaultGate(options.shared);
    /** 按顺序记下发生过的事，用来检查上锁的顺序 */
    const events: string[] = [];
    const states: VaultState[] = [];
    let opened: VaultKeys | null = null;
    let openError: Error | null = null;
    const derive = vi.fn(fakeDerive);
    const originalLock = gate.lock.bind(gate);
    gate.lock = async () => {
        events.push('api.lock');
        await originalLock();
    };
    const controller = new VaultController({
        api: gate,
        loadCrypto: async () => vaultCrypto,
        deriveVaultKeys: derive,
        instanceId: () => (options.instanceId === undefined ? INSTANCE_ID : options.instanceId),
        host: {
            async open(keys) {
                events.push('open');
                if (openError) throw openError;
                opened = keys;
            },
            async settle(save) {
                events.push(`settle(${save})`);
            },
            close() {
                events.push('close');
            },
        },
        announceLock: () => events.push('announce'),
        onState: (state) => states.push(state),
    });
    return {
        gate,
        controller,
        events,
        states,
        derive,
        opened: () => opened,
        failOpen: (error: Error | null) => {
            openError = error;
        },
    };
}

/** 创建一个私密笔记本，返回显示给主人的恢复密钥。 */
async function createVault(t: ReturnType<typeof setup>, password = PASSWORD): Promise<string> {
    const prepared = await t.controller.prepareCreation(password);
    await t.controller.commitCreation(prepared);
    return prepared.recoveryKey;
}

const codeOf = (error: unknown): string | null => (error instanceof ApiError ? error.code : null);

describe('状态', () => {
    it('没有创建：absent；创建之后刷新页面（没有 Vault Key）：locked，不管服务端是否还在解锁态', async () => {
        const t = setup();
        expect(t.controller.current.phase).toBe('unknown');
        expect((await t.controller.refresh()).phase).toBe('absent');

        await createVault(t);
        expect(t.gate.unlocked).toBe(true);
        // 刷新页面：一个新的状态机，手里没有钥匙
        const reloaded = setupSharing(t.gate);
        reloaded.gate.unlocked = true;
        const state = await reloaded.controller.refresh();
        expect(state.phase).toBe('locked');
        expect(state.params).toMatchObject({ vk_id: t.gate.vault!.vk_id, kdf: DEFAULT_KDF_PARAMS });
        expect(reloaded.controller.unlocked).toBe(false);
    });
});

describe('创建', () => {
    it('提交的是两个认证值和两个密钥槽；二级密码、恢复密钥、Vault Key 都不在请求里', async () => {
        const t = setup();
        const prepared = await t.controller.prepareCreation(PASSWORD);
        // 第一步什么都不提交
        expect(t.gate.requests).toEqual([]);
        expect(prepared.recoveryKey).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){10}[0-9A-HJKMNP-TV-Z]{5}$/);

        await t.controller.commitCreation(prepared);
        expect(t.controller.current).toMatchObject({ phase: 'unlocked', lockReason: null });
        expect(t.events).toEqual(['open']);

        const request = t.gate.vault!;
        expect(Object.keys(request).sort()).toEqual(
            [
                'created_at',
                'kdf',
                'kdf_salt',
                'password_auth',
                'password_changed_at',
                'password_slot',
                'recovery_auth',
                'recovery_slot',
                'vk_id',
            ].sort(),
        );
        expect(request.kdf).toEqual(DEFAULT_KDF_PARAMS);
        expect(request.password_slot.id).not.toBe(request.recovery_slot.id);
        expect(request.password_auth).not.toBe(request.recovery_auth);
        for (const secret of [
            PASSWORD,
            prepared.recoveryKey,
            prepared.recoveryKey.replaceAll('-', ''),
            toBase64Url(prepared.vaultKey),
        ]) {
            expect(t.gate.wire).not.toContain(secret);
        }

        // 两个密钥槽里是同一把 Vault Key，各自用自己的 KEK 才解得开
        const passwordKeys = await fakeDerive(PASSWORD, request.kdf_salt, request.kdf);
        const fromPassword = await vaultCrypto.unwrapVaultKey(
            passwordKeys.kek,
            vaultCrypto.envelopeFromText(request.password_slot.wrapped_vk),
            { instanceId: INSTANCE_ID, vkId: request.vk_id, slotId: request.password_slot.id },
        );
        const recoveryKeys = await vaultCrypto.deriveRecoveryKeys(
            await vaultCrypto.parseRecoveryKey(prepared.recoveryKey),
        );
        const fromRecovery = await vaultCrypto.unwrapVaultKey(
            recoveryKeys.kek,
            vaultCrypto.envelopeFromText(request.recovery_slot.wrapped_vk),
            { instanceId: INSTANCE_ID, vkId: request.vk_id, slotId: request.recovery_slot.id },
        );
        expect(fromPassword).toEqual(prepared.vaultKey);
        expect(fromRecovery).toEqual(prepared.vaultKey);
        expect(recoveryKeys.auth).toBe(request.recovery_auth);
        expect(passwordKeys.auth).toBe(request.password_auth);
        // 交给数据源的钥匙就是这一把
        expect(t.opened()!.vaultKey).toEqual(prepared.vaultKey);
        expect(t.opened()).toMatchObject({ vkId: request.vk_id, instanceId: INSTANCE_ID });
    });

    it('服务端要求再次验证时由 guard 处理，验证之后重做', async () => {
        const t = setup();
        t.gate.reauthed = false;
        const prepared = await t.controller.prepareCreation(PASSWORD);
        const prompt = vi.fn(async () => {
            t.gate.reauthed = true;
        });
        await t.controller.commitCreation(prepared, (action) => withReauth(action, prompt));
        expect(prompt).toHaveBeenCalledOnce();
        expect(t.gate.count('create')).toBe(2);
        expect(t.controller.unlocked).toBe(true);
    });

    it('已经在别处创建过了：conflict，不进入解锁态', async () => {
        const t = setup();
        const prepared = await t.controller.prepareCreation(PASSWORD);
        await createVault(setupSharing(t.gate));
        await expect(t.controller.commitCreation(prepared).catch(codeOf)).resolves.toBe('conflict');
        expect(t.controller.unlocked).toBe(false);
        expect(t.events).toEqual([]);
    });

    it('还不知道实例的 id 时不能创建', async () => {
        const t = setup({ instanceId: null });
        await expect(t.controller.prepareCreation(PASSWORD)).rejects.toMatchObject({ code: 'no_instance' });
        expect(t.derive).not.toHaveBeenCalled();
    });
});

/** 另一个标签页：自己的状态机，和 gate 是同一个服务端上的同一个私密笔记本。 */
function setupSharing(gate: FakeVaultGate): ReturnType<typeof setup> {
    return setup({ shared: gate.shared });
}

describe('解锁', () => {
    async function locked() {
        const t = setup();
        const recoveryKey = await createVault(t);
        const vaultKey = new Uint8Array(t.opened()!.vaultKey);
        await t.controller.lock('manual');
        t.events.length = 0;
        t.gate.requests.length = 0;
        return { ...t, recoveryKey, vaultKey };
    }

    it('二级密码：派生 → 提交认证值 → 用 KEK 解出 Vault Key → 拉取元数据，然后才算解锁', async () => {
        const t = await locked();
        const stages: string[] = [];
        await t.controller.unlockWithPassword(PASSWORD, (stage) => stages.push(stage));
        expect(stages).toEqual(['deriving', 'verifying', 'decrypting']);
        expect(t.controller.current).toMatchObject({ phase: 'unlocked', lockReason: null });
        expect(t.events).toEqual(['open']);
        expect(t.opened()!.vaultKey).toEqual(t.vaultKey);
        // 发出去的是认证值，不是密码
        expect(t.gate.requests.map((request) => request.op)).toEqual(['status', 'unlock']);
        expect(t.gate.requests[1]!.body).toMatchObject({ method: 'password' });
        expect(t.gate.wire).not.toContain(PASSWORD);
    });

    it('密码不对：401，仍然上着锁，没有拿到任何钥匙', async () => {
        const t = await locked();
        const error = await t.controller.unlockWithPassword(`${PASSWORD}x`).catch((reason: unknown) => reason);
        expect(error).toMatchObject({ code: 'invalid_credentials', status: 401 });
        expect(describeVaultError(error)).toBe('二级密码不正确。');
        expect(t.controller.current.phase).toBe('locked');
        expect(t.events).toEqual([]);
        expect(t.gate.unlocked).toBe(false);
    });

    it('恢复密钥：容忍空格、短横线和小写；解出来的是同一把 Vault Key', async () => {
        const t = await locked();
        const messy = `  ${t.recoveryKey.toLowerCase().replaceAll('-', ' ')}\n`;
        await t.controller.unlockWithRecoveryKey(messy);
        expect(t.controller.unlocked).toBe(true);
        expect(t.opened()!.vaultKey).toEqual(t.vaultKey);
        expect(t.gate.requests.at(-1)!.body).toMatchObject({ method: 'recovery' });
        // 恢复密钥不需要 Argon2id
        expect(t.derive).toHaveBeenCalledTimes(1); // 只有创建时那一次
        expect(t.gate.wire).not.toContain(t.recoveryKey);
        expect(t.gate.wire.toLowerCase()).not.toContain(t.recoveryKey.replaceAll('-', '').toLowerCase());
    });

    it('恢复密钥抄错了：本地就能发现（校验和），不发请求', async () => {
        const t = await locked();
        const last = t.recoveryKey.at(-7)!;
        const typo = `${t.recoveryKey.slice(0, -7)}${last === '2' ? '3' : '2'}${t.recoveryKey.slice(-6)}`;
        const error = await t.controller.unlockWithRecoveryKey(typo).catch((reason: unknown) => reason);
        expect(error).toBeInstanceOf(InvalidRecoveryKeyError);
        expect(describeVaultError(error, 'recovery')).toContain('没有通过校验');
        expect(t.gate.requests).toEqual([]);
        await expect(t.controller.unlockWithRecoveryKey('太短了')).rejects.toBeInstanceOf(InvalidRecoveryKeyError);
        expect(t.gate.requests).toEqual([]);
    });

    it('别人的恢复密钥（格式对，但不是这一个）：401', async () => {
        const t = await locked();
        const other = await vaultCrypto.formatRecoveryKey(vaultCrypto.generateRecoveryKey());
        const error = await t.controller.unlockWithRecoveryKey(other).catch((reason: unknown) => reason);
        expect(codeOf(error)).toBe('invalid_credentials');
        expect(describeVaultError(error, 'recovery')).toBe('恢复密钥不正确。');
        expect(t.controller.unlocked).toBe(false);
    });

    it('被锁定：423 locked_out，提示还要等多久；全局锁定时说明是全部设备', async () => {
        const t = await locked();
        t.gate.unlockError = new ApiError('locked_out', 423, 'locked', { retry_after: 65 });
        const mine = await t.controller.unlockWithPassword(PASSWORD).catch((reason: unknown) => reason);
        expect(describeVaultError(mine)).toBe('失败次数过多，这台设备的解锁已暂时锁定。请1 分 5 秒后再试。');
        t.gate.unlockError = new ApiError('locked_out', 423, 'locked', { retry_after: 900, scope: 'global' });
        const global = await t.controller.unlockWithPassword(PASSWORD).catch((reason: unknown) => reason);
        expect(describeVaultError(global)).toContain('所有设备合计失败次数过多');
        expect(describeVaultError(global)).toContain('15 分钟');
        expect(t.controller.unlocked).toBe(false);
    });

    it('服务端给的 KDF 参数低于下限：拒绝，不做派生，也不发认证值', async () => {
        const t = await locked();
        const weak: KdfParams = { alg: 'argon2id', memory_kib: 8 * 1024, iterations: 1, parallelism: 1 };
        t.gate.vault = { ...t.gate.vault!, kdf: weak };
        t.derive.mockClear();
        const error = await t.controller.unlockWithPassword(PASSWORD).catch((reason: unknown) => reason);
        expect(error).toBeInstanceOf(WeakKdfParamsError);
        expect(describeVaultError(error)).toContain('低于安全下限');
        expect(t.derive).not.toHaveBeenCalled();
        expect(t.gate.count('unlock')).toBe(0);
    });

    it('服务端认了认证值，给的密钥槽却解不开：不算解锁，并把服务端的解锁态清掉', async () => {
        const t = await locked();
        // 密码槽被换成了恢复密钥槽的密文
        t.gate.vault = { ...t.gate.vault!, password_slot: t.gate.vault!.recovery_slot };
        const error = await t.controller.unlockWithPassword(PASSWORD).catch((reason: unknown) => reason);
        expect(error).toBeInstanceOf(VaultError);
        expect(error).toMatchObject({ code: 'keyslot_unreadable' });
        expect(describeVaultError(error)).toContain('密钥槽无法解开');
        expect(t.controller.unlocked).toBe(false);
        expect(t.events).toEqual(['api.lock']);
        expect(t.gate.unlocked).toBe(false);
    });

    it('元数据拉不下来：不算解锁，钥匙丢掉，服务端也上锁', async () => {
        const t = await locked();
        t.failOpen(new ApiError('network_error', 0, '无法连接服务器'));
        await expect(t.controller.unlockWithPassword(PASSWORD).catch(codeOf)).resolves.toBe('network_error');
        expect(t.controller.current.phase).toBe('locked');
        expect(t.events).toEqual(['open', 'close', 'api.lock']);
        // 网络恢复后再试一次
        t.failOpen(null);
        await t.controller.unlockWithPassword(PASSWORD);
        expect(t.controller.unlocked).toBe(true);
    });

    it('没有创建时解锁：说明还没有创建', async () => {
        const t = setup();
        const error = await t.controller.unlockWithPassword(PASSWORD).catch((reason: unknown) => reason);
        expect(error).toMatchObject({ code: 'absent' });
        expect(t.controller.current.phase).toBe('absent');
    });
});

describe('上锁', () => {
    async function unlocked() {
        const t = setup();
        await createVault(t);
        t.events.length = 0;
        return t;
    }

    it.each(['manual', 'idle', 'hidden'] as const)(
        '%s：先把打开的笔记存上，再丢掉钥匙，然后通知别的标签页和服务端',
        async (reason) => {
            const t = await unlocked();
            const keys = t.opened()!;
            await t.controller.lock(reason);
            expect(t.events).toEqual(['settle(true)', 'close', 'announce', 'api.lock']);
            expect(t.controller.current).toMatchObject({ phase: 'locked', lockReason: reason });
            expect(t.gate.unlocked).toBe(false);
            // Vault Key 已经清零
            expect([...keys.vaultKey].every((byte) => byte === 0)).toBe(true);
        },
    );

    it('另一个标签页上锁了（广播）：只在本机上锁，不再广播回去，也不用再通知服务端', async () => {
        const t = await unlocked();
        await t.controller.lock('broadcast');
        // 服务端那边已经锁了，存不上：只把没保存的改动留进草稿
        expect(t.events).toEqual(['settle(false)', 'close']);
        expect(t.controller.current).toMatchObject({ phase: 'locked', lockReason: 'broadcast' });
    });

    it('服务端的解锁态没有了（423 vault_locked）：本机回到上锁状态，并告诉别的标签页', async () => {
        const t = await unlocked();
        await t.controller.lock('server');
        expect(t.events).toEqual(['settle(false)', 'close', 'announce']);
        expect(t.controller.current).toMatchObject({ phase: 'locked', lockReason: 'server' });
    });

    it('会话结束（登出）：上锁，不再发请求', async () => {
        const t = await unlocked();
        await t.controller.lock('session');
        expect(t.events).toEqual(['settle(false)', 'close', 'announce']);
        expect(t.controller.unlocked).toBe(false);
    });

    it('本来就上着锁：什么都不做；同时来的几次上锁只做一次', async () => {
        const t = await unlocked();
        await Promise.all([t.controller.lock('manual'), t.controller.lock('idle'), t.controller.lock('broadcast')]);
        expect(t.events).toEqual(['settle(true)', 'close', 'announce', 'api.lock']);
        expect(t.controller.current.lockReason).toBe('manual');
        t.events.length = 0;
        await t.controller.lock('manual');
        expect(t.events).toEqual([]);
    });

    it('保存的时候出了错、通知服务端失败：照样上锁', async () => {
        const gate = new FakeVaultGate();
        const events: string[] = [];
        const controller = new VaultController({
            api: Object.assign(gate, {
                lock: async () => {
                    throw new ApiError('network_error', 0, '无法连接服务器');
                },
            }),
            loadCrypto: async () => vaultCrypto,
            deriveVaultKeys: fakeDerive,
            instanceId: () => INSTANCE_ID,
            host: {
                open: async () => undefined,
                settle: async () => {
                    throw new Error('存不上');
                },
                close: () => events.push('close'),
            },
            announceLock: () => events.push('announce'),
            onState: () => undefined,
        });
        await controller.commitCreation(await controller.prepareCreation(PASSWORD));
        await controller.lock('manual');
        expect(events).toEqual(['close', 'announce']);
        expect(controller.unlocked).toBe(false);
    });

    it('上锁之后重新解锁，上一次的原因不再显示', async () => {
        const t = await unlocked();
        await t.controller.lock('idle');
        expect(t.controller.current.lockReason).toBe('idle');
        await t.controller.unlockWithPassword(PASSWORD);
        expect(t.controller.current).toMatchObject({ phase: 'unlocked', lockReason: null });
    });
});

describe('修改二级密码、重新生成恢复密钥', () => {
    const NEW_PASSWORD = '新的二级密码-battery staple';

    it('换密码之后：旧密码不能解锁，新密码可以；恢复密钥不受影响；Vault Key 不变', async () => {
        const t = setup();
        const recoveryKey = await createVault(t);
        const vaultKey = new Uint8Array(t.opened()!.vaultKey);
        const oldSalt = t.gate.vault!.kdf_salt;

        await t.controller.changePassword(byPassword(PASSWORD), NEW_PASSWORD);
        expect(t.gate.vault!.kdf_salt).not.toBe(oldSalt);
        expect(t.controller.current.params!.kdf_salt).toBe(t.gate.vault!.kdf_salt);
        expect(t.gate.wire).not.toContain(NEW_PASSWORD);
        expect(t.gate.wire).not.toContain(PASSWORD);

        await t.controller.lock('manual');
        await expect(t.controller.unlockWithPassword(PASSWORD).catch(codeOf)).resolves.toBe('invalid_credentials');
        await t.controller.unlockWithPassword(NEW_PASSWORD);
        expect(t.opened()!.vaultKey).toEqual(vaultKey);
        await t.controller.lock('manual');
        await t.controller.unlockWithRecoveryKey(recoveryKey);
        expect(t.opened()!.vaultKey).toEqual(vaultKey);
    });

    it('当前的二级密码不对：401，什么都不改', async () => {
        const t = setup();
        await createVault(t);
        const before = t.gate.vault;
        await expect(
            t.controller.changePassword(byPassword('不是当前的密码'), NEW_PASSWORD).catch(codeOf),
        ).resolves.toBe('invalid_credentials');
        expect(t.gate.vault).toBe(before);
    });

    it('忘了二级密码：凭恢复密钥设新的，恢复密钥仍然有效；发出去的没有恢复密钥原文', async () => {
        const t = setup();
        const recoveryKey = await createVault(t);
        const vaultKey = new Uint8Array(t.opened()!.vaultKey);
        // 小写、用空格分组也认
        const text = recoveryKey.toLowerCase().replaceAll('-', ' ');
        await t.controller.changePassword({ method: 'recovery', text }, NEW_PASSWORD);
        expect(t.gate.wire).not.toContain(recoveryKey);

        await t.controller.lock('manual');
        await expect(t.controller.unlockWithPassword(PASSWORD).catch(codeOf)).resolves.toBe('invalid_credentials');
        await t.controller.unlockWithPassword(NEW_PASSWORD);
        expect(t.opened()!.vaultKey).toEqual(vaultKey);
        await t.controller.lock('manual');
        await t.controller.unlockWithRecoveryKey(recoveryKey);
        expect(t.opened()!.vaultKey).toEqual(vaultKey);
    });

    it('恢复密钥抄错了：不发请求', async () => {
        const t = setup();
        await createVault(t);
        await expect(
            t.controller.changePassword({ method: 'recovery', text: 'ABCDE' }, NEW_PASSWORD),
        ).rejects.toBeInstanceOf(InvalidRecoveryKeyError);
        expect(t.gate.count('password')).toBe(0);
    });

    it('上着锁时不能换密码，也不能换恢复密钥', async () => {
        const t = setup();
        await createVault(t);
        await t.controller.lock('manual');
        await expect(t.controller.changePassword(byPassword(PASSWORD), NEW_PASSWORD)).rejects.toMatchObject({
            code: 'locked',
        });
        await expect(t.controller.prepareRecovery()).rejects.toMatchObject({ code: 'locked' });
        await expect(t.controller.verifyPassword(PASSWORD)).rejects.toMatchObject({ code: 'locked' });
        expect(t.gate.count('password')).toBe(0);
    });

    it('派生新密钥的那几秒里上锁了：不提交', async () => {
        const t = setup();
        await createVault(t);
        let calls = 0;
        t.derive.mockImplementation(async (password, salt, kdf) => {
            // 第二次派生（新密码）期间上锁
            if (++calls === 2) await t.controller.lock('idle');
            return fakeDerive(password, salt, kdf);
        });
        await expect(t.controller.changePassword(byPassword(PASSWORD), NEW_PASSWORD)).rejects.toMatchObject({
            code: 'locked',
        });
        expect(t.gate.count('password')).toBe(0);
    });

    it('重新生成恢复密钥：先核对当前的二级密码，确认之后才提交；旧的作废，新的能用', async () => {
        const t = setup();
        const oldRecoveryKey = await createVault(t);
        const vaultKey = new Uint8Array(t.opened()!.vaultKey);

        await expect(t.controller.verifyPassword('不对').catch(codeOf)).resolves.toBe('invalid_credentials');
        const currentAuth = await t.controller.verifyPassword(PASSWORD);
        const prepared = await t.controller.prepareRecovery();
        expect(prepared.recoveryKey).not.toBe(oldRecoveryKey);
        // 还没有提交：旧的仍然有效
        expect(t.gate.count('recovery')).toBe(0);

        await t.controller.commitRecovery(currentAuth, prepared);
        expect(t.gate.wire).not.toContain(prepared.recoveryKey);
        await t.controller.lock('manual');
        await expect(t.controller.unlockWithRecoveryKey(oldRecoveryKey).catch(codeOf)).resolves.toBe(
            'invalid_credentials',
        );
        await t.controller.unlockWithRecoveryKey(prepared.recoveryKey);
        expect(t.opened()!.vaultKey).toEqual(vaultKey);
        // 二级密码不受影响
        await t.controller.lock('manual');
        await t.controller.unlockWithPassword(PASSWORD);
        expect(t.controller.unlocked).toBe(true);
    });
});

describe('删除与重建', () => {
    it('删除空的：丢掉手里的钥匙（不保存），回到 absent，通知别的标签页；之后可以重新创建', async () => {
        const t = setup();
        await createVault(t);
        t.events.length = 0;
        await t.controller.remove();
        expect(t.gate.vault).toBeNull();
        expect(t.controller.current).toMatchObject({ phase: 'absent', params: null, passkeyUnlock: false });
        expect(t.controller.unlocked).toBe(false);
        expect(t.events).toEqual(['settle(false)', 'close', 'announce']);
        await createVault(t, '新的二级密码-battery staple');
        expect(t.controller.current.phase).toBe('unlocked');
    });

    it('里面还有内容时服务端拒绝：原样抛出，状态和钥匙都不动', async () => {
        const t = setup();
        await createVault(t);
        t.gate.content = { notes: 3, folders: 1 };
        const error = await t.controller.remove().catch((e: unknown) => e);
        expect(codeOf(error)).toBe('conflict');
        expect((error as ApiError).details).toMatchObject({ reason: 'vault_not_empty', notes: 3, folders: 1 });
        expect(t.controller.current.phase).toBe('unlocked');
        expect(t.gate.vault).not.toBeNull();
    });

    it('需要再次验证时经 guard 重做一次；上着锁也能删除', async () => {
        const t = setup();
        await createVault(t);
        await t.controller.lock('manual');
        t.gate.reauthed = false;
        const prompt = vi.fn(async () => {
            t.gate.reauthed = true;
        });
        await t.controller.remove((action) => withReauth(action, prompt));
        expect(prompt).toHaveBeenCalledOnce();
        expect(t.gate.count('remove')).toBe(2);
        expect(t.controller.current.phase).toBe('absent');
    });

    it('重建：内容多时分几次清，每一段之后报告还剩多少；上着锁也能做', async () => {
        const t = setup();
        await createVault(t);
        await t.controller.lock('manual');
        t.gate.content = { notes: 5, folders: 2 };
        t.gate.resetBatch = 3;
        const left: { notes: number; folders: number }[] = [];
        await t.controller.reset(undefined, (item) => left.push(item));
        expect(left).toEqual([
            { notes: 2, folders: 2 },
            { notes: 0, folders: 1 },
        ]);
        expect(t.gate.count('reset')).toBe(3);
        expect(t.gate.vault).toBeNull();
        expect(t.controller.current.phase).toBe('absent');
    });

    it('重建的说明文字：清不完时提示再试一次', () => {
        expect(describeVaultError(new VaultError('reset_incomplete'))).toContain('再试一次');
    });
});

describe('自动上锁', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    function autoLock(unlocked = true) {
        const state = { unlocked };
        const lock = vi.fn<(reason: LockReason) => void>(() => {
            state.unlocked = false;
        });
        const auto = new AutoLock({
            hiddenMs: VAULT_HIDDEN_MS,
            now: () => Date.now(),
            setTimer: (callback, ms) => setTimeout(callback, ms),
            clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
            isUnlocked: () => state.unlocked,
            lock,
        });
        return { auto, lock, state };
    }

    it('时限都是 5 分钟', () => {
        expect(VAULT_IDLE_MS).toBe(5 * 60_000);
        expect(VAULT_HIDDEN_MS).toBe(5 * 60_000);
    });

    it('闲置：上锁；又有操作时什么都不做；上着锁时闲置不用管', () => {
        const { auto, lock } = autoLock();
        auto.idleChanged(false);
        expect(lock).not.toHaveBeenCalled();
        auto.idleChanged(true);
        expect(lock).toHaveBeenCalledExactlyOnceWith('idle');

        const lockedAlready = autoLock(false);
        lockedAlready.auto.idleChanged(true);
        expect(lockedAlready.lock).not.toHaveBeenCalled();
    });

    it('标签页在后台满 5 分钟：上锁', () => {
        const { auto, lock } = autoLock();
        auto.visibilityChanged('hidden');
        vi.advanceTimersByTime(VAULT_HIDDEN_MS - 1);
        expect(lock).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(lock).toHaveBeenCalledExactlyOnceWith('hidden');
    });

    it('不到 5 分钟就回来了：不上锁，下次到后台重新计时', () => {
        const { auto, lock } = autoLock();
        auto.visibilityChanged('hidden');
        vi.advanceTimersByTime(VAULT_HIDDEN_MS - 1000);
        auto.visibilityChanged('visible');
        vi.advanceTimersByTime(VAULT_HIDDEN_MS);
        expect(lock).not.toHaveBeenCalled();
        auto.visibilityChanged('hidden');
        vi.advanceTimersByTime(VAULT_HIDDEN_MS - 1000);
        expect(lock).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1000);
        expect(lock).toHaveBeenCalledOnce();
    });

    it('后台的计时器被浏览器冻住了：回到前台时按实际过去的时间判断', () => {
        const { auto, lock } = autoLock();
        auto.visibilityChanged('hidden');
        // 时间过去了，但计时器没有触发
        vi.setSystemTime(Date.now() + VAULT_HIDDEN_MS + 1000);
        expect(lock).not.toHaveBeenCalled();
        auto.visibilityChanged('visible');
        expect(lock).toHaveBeenCalledExactlyOnceWith('hidden');
        // 计时器不会再触发第二次
        vi.advanceTimersByTime(VAULT_HIDDEN_MS * 2);
        expect(lock).toHaveBeenCalledOnce();
    });

    it('在后台期间已经上了锁：到点不重复上锁', () => {
        const { auto, lock, state } = autoLock();
        auto.visibilityChanged('hidden');
        state.unlocked = false;
        vi.advanceTimersByTime(VAULT_HIDDEN_MS);
        expect(lock).not.toHaveBeenCalled();
    });
});

describe('多标签页联动与服务端的 423', () => {
    it('只认「上锁」这一种广播', () => {
        expect(isLockBroadcast({ type: 'lock', at: 1 })).toBe(true);
        expect(isLockBroadcast({ type: 'unlock', at: 1 })).toBe(false);
        expect(isLockBroadcast(null)).toBe(false);
        expect(isLockBroadcast('lock')).toBe(false);
    });

    it('一个标签页上锁，收到广播的标签页同时上锁；解锁不联动', async () => {
        // 两个标签页共用一个服务端会话，各有各的状态机；广播用一个最简单的转发代替
        const a = setup();
        const recoveryKey = await createVault(a);
        const b = setupSharing(a.gate);
        await b.controller.unlockWithRecoveryKey(recoveryKey);
        expect([a.controller.unlocked, b.controller.unlocked]).toEqual([true, true]);
        a.events.length = 0;
        b.events.length = 0;

        // a 上锁并广播，b 收到
        await a.controller.lock('manual');
        expect(a.events).toContain('announce');
        await b.controller.lock('broadcast');
        expect([a.controller.unlocked, b.controller.unlocked]).toEqual([false, false]);
        // b 不再广播回去
        expect(b.events).toEqual(['settle(false)', 'close']);

        // a 重新解锁：b 仍然上着锁
        await a.controller.unlockWithPassword(PASSWORD);
        expect([a.controller.unlocked, b.controller.unlocked]).toEqual([true, false]);
    });

    it('任何一个接口返回 423 vault_locked：统一处理把它转给私密笔记本，后者回到上锁状态', async () => {
        const t = setup();
        await createVault(t);
        const stop = onVaultLockedByServer(() => void t.controller.lock('server'));
        try {
            const context: ApiGuardContext = {
                isAuthenticated: () => true,
                clearSession: vi.fn(),
                currentRoute: () => ({ fullPath: '/vault', isPublic: false }),
                redirect: vi.fn(),
                markWriteProtected: vi.fn(),
                markQuotaExhausted: vi.fn(),
                vaultLocked: signalVaultLocked,
            };
            const guard = createApiGuard(context);
            // 失败锁定是另一个错误码，不触发上锁
            guard(new ApiError('locked_out', 423, '', { retry_after: 60 }));
            expect(t.controller.unlocked).toBe(true);
            guard(new ApiError('vault_locked', 423, '私密笔记本未解锁'));
            await vi.waitFor(() => expect(t.controller.unlocked).toBe(false));
            expect(t.controller.current.lockReason).toBe('server');
            // 会话没有被清掉，也没有跳转
            expect(context.clearSession).not.toHaveBeenCalled();
            expect(context.redirect).not.toHaveBeenCalled();
        } finally {
            stop();
        }
    });
});
