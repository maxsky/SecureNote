// 认领、登录、重置主密码的界面文案：中文在 texts/zh-CN.ts，英文在 texts/en.ts，按界面语言挑一份（docs/14-web-client.md 第 9 节）。
import { UnsupportedKdfParamsError, WeakKdfParamsError } from '@securenote/crypto/lite';
import { pickLocale } from '../../../utils/helper/locale';
import { isApiError } from '../../shell/core/api';
import { describeCommonError } from '../../shell/core/texts';
import { KdfFailedError } from './kdf.protocol';
import en from './texts/en';
import zh from './texts/zh-CN';

/** 主密码的最短长度。服务端看不到主密码，只能由客户端把关。 */
export const MIN_PASSWORD_LENGTH = 8;

export const AUTH_TEXT = pickLocale({ 'zh-CN': zh, en });

export type AuthFlow = 'setup' | 'login' | 'recover';

/** 把认领、登录、重置过程中的错误变成给用户看的说明。按错误码分支，不显示服务端的调试信息。 */
export function describeAuthError(error: unknown, flow: AuthFlow): string {
    const text = AUTH_TEXT.errors;
    if (error instanceof WeakKdfParamsError) return text.weakKdf;
    if (error instanceof UnsupportedKdfParamsError) return text.unsupportedKdf;
    if (error instanceof KdfFailedError) return text.kdfFailed;
    if (isApiError(error)) {
        switch (error.code) {
            case 'invalid_credentials':
                if (flow === 'setup') return text.wrongSetupToken;
                return flow === 'recover' ? text.wrongResetToken : text.wrongPassword;
            case 'conflict':
                // 同一个 RESET_TOKEN 只能用一次
                if (flow === 'recover') return text.resetTokenUsed;
                break;
            case 'not_configured':
                if (flow === 'recover') return text.resetTokenMissing;
                if (flow === 'setup') return text.setupNotConfigured;
                break;
            case 'already_claimed':
                return AUTH_TEXT.setup.alreadyClaimed;
            case 'turnstile_failed':
                return text.turnstileFailed;
            case 'turnstile_unavailable':
                return text.turnstileUnavailable;
            case 'not_found':
                // 登录和重置时的 404 表示实例还没有认领
                if (flow !== 'setup') return AUTH_TEXT.login.notClaimed;
                break;
        }
    }
    return describeCommonError(error);
}
