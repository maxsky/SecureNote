// 创建私密笔记本、换二级密码、换恢复密钥时在本机准备的东西（docs/06-crypto-spec.md 第 2、4、6、7 节）。
//
// 服务端收到的只有认证值和已经加密好的密钥槽。Vault Key、二级密码、恢复密钥都不离开这台设备。
// 这里的函数不发请求，也不依赖 Vue：口令派生和加密包由调用方传入，可以单独测试。
import {
    DEFAULT_KDF_PARAMS,
    formatRecoveryKey,
    generateRecoveryKey,
    generateSalt,
    generateVaultKey,
    type KdfParams,
} from '@securenote/crypto/lite';
import type { VaultPasswordKeys } from '../../auth/core/kdf.protocol';
import { uuidv7 } from '../../../utils/helper/id';
import { estimatePasswordStrength, type PasswordStrength } from '../../../utils/helper/password-strength';
import type { VaultCrypto } from './crypto';
import { VAULT_TEXT } from './texts';
import type { VaultCreateRequest, VaultPasswordRequest, VaultRecoveryRequest } from './vault.api';

/** 二级密码最短的长度，按 Unicode 字符计。只在客户端检查，服务端拿不到二级密码 */
export const VAULT_PASSWORD_MIN_CHARS = 8;

/** 由二级密码派生密码 KEK 和认证值。正式实现在 Web Worker 里算（auth/core/kdf.client.ts）。 */
export type DeriveVaultKeys = (password: string, salt: string, kdf: KdfParams) => Promise<VaultPasswordKeys>;

// ---------------------------------------------------------------- 表单校验

export interface VaultPasswordForm {
    password: string;
    passwordConfirm: string;
}

export type VaultPasswordErrors = Partial<Record<keyof VaultPasswordForm, string>>;

/** 检查新的二级密码。口令原样使用，不裁剪空白，所以这里也不裁剪。 */
export function validateVaultPassword(form: VaultPasswordForm): VaultPasswordErrors {
    const text = VAULT_TEXT.password;
    const errors: VaultPasswordErrors = {};
    if (form.password === '') errors.password = text.required;
    else if ([...form.password].length < VAULT_PASSWORD_MIN_CHARS) errors.password = text.tooShort;
    if (!errors.password && form.passwordConfirm !== form.password) errors.passwordConfirm = text.mismatch;
    return errors;
}

/** 二级密码的强度、给用户看的那句说明，以及强度条的色调（偏弱红色、一般黄色、强绿色）。 */
export function describeVaultPasswordStrength(
    password: string,
): PasswordStrength & { label: string; tone: 'error' | 'warning' | 'success' } {
    const strength = estimatePasswordStrength(password);
    const tone = strength.level === 'weak' ? 'error' : strength.level === 'fair' ? 'warning' : 'success';
    return { ...strength, label: VAULT_TEXT.password.strength[strength.level], tone };
}

// ---------------------------------------------------------------- 准备

export interface VaultSetupDeps {
    crypto: Pick<VaultCrypto, 'wrapVaultKey' | 'deriveRecoveryKeys' | 'envelopeToText'>;
    deriveVaultKeys: DeriveVaultKeys;
    /** 实例的 id：密钥槽的附加认证数据的一部分 */
    instanceId: string;
}

/** 一个新的密钥槽：id 由客户端生成，它是密文的附加认证数据的一部分。 */
async function newKeyslot(
    deps: VaultSetupDeps,
    kek: Uint8Array,
    vaultKey: Uint8Array,
    vkId: string,
): Promise<{ id: string; wrapped_vk: string }> {
    const id = uuidv7();
    const envelope = await deps.crypto.wrapVaultKey(kek, vaultKey, { instanceId: deps.instanceId, vkId, slotId: id });
    return { id, wrapped_vk: deps.crypto.envelopeToText(envelope) };
}

/** 新的恢复密钥：显示给主人看的写法，以及要交给服务端的认证值和密钥槽。恢复密钥本身用完就清零。 */
async function newRecovery(
    deps: VaultSetupDeps,
    vaultKey: Uint8Array,
    vkId: string,
): Promise<{ recoveryKey: string; auth: string; slot: { id: string; wrapped_vk: string } }> {
    const secret = generateRecoveryKey();
    try {
        const keys = await deps.crypto.deriveRecoveryKeys(secret);
        try {
            return {
                recoveryKey: await formatRecoveryKey(secret),
                auth: keys.auth,
                slot: await newKeyslot(deps, keys.kek, vaultKey, vkId),
            };
        } finally {
            keys.kek.fill(0);
        }
    } finally {
        secret.fill(0);
    }
}

export interface PreparedVault {
    /** 要提交给 POST /vault 的内容。里面没有二级密码、恢复密钥和 Vault Key */
    request: VaultCreateRequest;
    /** 新生成的 Vault Key。提交成功后交给数据源，放弃时清零 */
    vaultKey: Uint8Array;
    /** 显示给主人看的恢复密钥。只此一次 */
    recoveryKey: string;
}

/**
 * 准备创建私密笔记本：生成 Vault Key、它的 id、盐和恢复密钥，
 * 派生两个认证值，并把 Vault Key 分别用密码 KEK 和恢复 KEK 加密成两个密钥槽。
 */
export async function prepareVault(
    deps: VaultSetupDeps,
    password: string,
    kdf: KdfParams = DEFAULT_KDF_PARAMS,
): Promise<PreparedVault> {
    const vaultKey = generateVaultKey();
    const vkId = uuidv7();
    const salt = generateSalt();
    try {
        const passwordKeys = await deps.deriveVaultKeys(password, salt, kdf);
        try {
            const recovery = await newRecovery(deps, vaultKey, vkId);
            return {
                request: {
                    vk_id: vkId,
                    kdf_salt: salt,
                    kdf: { ...kdf },
                    password_auth: passwordKeys.auth,
                    recovery_auth: recovery.auth,
                    password_slot: await newKeyslot(deps, passwordKeys.kek, vaultKey, vkId),
                    recovery_slot: recovery.slot,
                },
                vaultKey,
                recoveryKey: recovery.recoveryKey,
            };
        } finally {
            passwordKeys.kek.fill(0);
        }
    } catch (error) {
        vaultKey.fill(0);
        throw error;
    }
}

/**
 * 准备换二级密码：新的盐、新的认证值、用新密码 KEK 重新加密的密钥槽。Vault Key 不变。
 * @param current 当前的二级密码或恢复密钥派生的认证值，服务端要再核对一次
 */
export async function preparePasswordChange(
    deps: VaultSetupDeps,
    vault: { vaultKey: Uint8Array; vkId: string },
    current: { method: 'password' | 'recovery'; auth: string },
    newPassword: string,
    kdf: KdfParams = DEFAULT_KDF_PARAMS,
): Promise<VaultPasswordRequest> {
    const salt = generateSalt();
    const keys = await deps.deriveVaultKeys(newPassword, salt, kdf);
    try {
        return {
            current_method: current.method,
            current_auth: current.auth,
            kdf_salt: salt,
            kdf: { ...kdf },
            password_auth: keys.auth,
            password_slot: await newKeyslot(deps, keys.kek, vault.vaultKey, vault.vkId),
        };
    } finally {
        keys.kek.fill(0);
    }
}

export interface PreparedRecovery {
    /** 显示给主人看的新恢复密钥。只此一次 */
    recoveryKey: string;
    request: Pick<VaultRecoveryRequest, 'recovery_auth' | 'recovery_slot'>;
}

/** 准备换恢复密钥：新的恢复密钥、它的认证值和密钥槽。Vault Key 不变。 */
export async function prepareRecovery(
    deps: VaultSetupDeps,
    vault: { vaultKey: Uint8Array; vkId: string },
): Promise<PreparedRecovery> {
    const recovery = await newRecovery(deps, vault.vaultKey, vault.vkId);
    return {
        recoveryKey: recovery.recoveryKey,
        request: { recovery_auth: recovery.auth, recovery_slot: recovery.slot },
    };
}
