// 私密笔记本的界面文案：中文在 texts/zh-CN.ts，英文在 texts/en.ts，按界面语言挑一份（docs/14-web-client.md 第 9 节）。
import { InvalidRecoveryKeyError, UnsupportedKdfParamsError, WeakKdfParamsError } from '@securenote/crypto/lite';
import { KdfFailedError } from '../../auth/core/kdf.protocol';
import { describePasskeyError } from '../../passkeys/core/texts';
import { isApiError } from '../../shell/core/api';
import { describeCommonError, whenToRetry } from '../../shell/core/texts';
import { pickLocale } from '../../../utils/helper/locale';
import en from './texts/en';
import zh from './texts/zh-CN';

export const VAULT_TEXT = pickLocale({ 'zh-CN': zh, en });

/**
 * 用 Passkey 解锁、给 Passkey 建立密钥槽失败时给用户看的说明。用户自己在认证器那里取消的返回 null：不用提示。
 * name 是那个 Passkey 的名称，建立密钥槽时才有。
 */
export function describeVaultPasskeyError(error: unknown, name?: string): string | null {
    const text = VAULT_TEXT.passkey;
    if (error instanceof Error && error.name === 'PasskeyPrfUnavailableError') {
        return name === undefined ? text.unlockNoPrf : text.noPrf;
    }
    if (error instanceof Error && error.name === 'PasskeyMismatchError') return text.mismatch(name ?? '');
    if (error instanceof Error && error.name === 'VaultError') return describeVaultError(error);
    // 解锁时：服务端不认识这个 Passkey 的密钥槽
    if (name === undefined && isApiError(error) && error.code === 'not_found') return text.unlockUnknown;
    // 其余的是认证器和断言本身的问题，说法和登录时一样
    return describePasskeyError(error);
}

/** 解锁、创建、换密码这些操作失败时给用户看的说明。mode 是解锁用的哪种方式。 */
export function describeVaultError(error: unknown, mode: 'password' | 'recovery' = 'password'): string {
    const text = VAULT_TEXT.errors;
    if (error instanceof WeakKdfParamsError) return text.weakKdf;
    if (error instanceof UnsupportedKdfParamsError) return text.unsupportedKdf;
    if (error instanceof KdfFailedError) return text.kdfFailed;
    if (error instanceof InvalidRecoveryKeyError) {
        if (error.reason === 'character') return text.recoveryCharacter;
        if (error.reason === 'length') return text.recoveryLength;
        return text.recoveryChecksum;
    }
    if (error instanceof Error && error.name === 'VaultError') {
        const code = (error as Error & { code?: string }).code;
        if (code === 'keyslot_unreadable') return text.keyslotUnreadable;
        if (code === 'locked') return text.locked;
        if (code === 'absent') return text.absent;
        if (code === 'no_instance') return text.noInstance;
        if (code === 'no_passkey') return text.noPasskey;
        if (code === 'reset_incomplete') return text.resetIncomplete;
    }
    if (isApiError(error)) {
        if (error.code === 'invalid_credentials')
            return mode === 'password' ? text.wrongPassword : text.wrongRecoveryKey;
        if (error.code === 'locked_out') {
            const when = whenToRetry(error.details.retry_after);
            return error.details.scope === 'global' ? text.lockedOutGlobal(when) : text.lockedOut(when);
        }
        if (error.code === 'not_found') return text.absent;
        if (error.code === 'conflict') return text.changedElsewhere;
    }
    return describeCommonError(error);
}
