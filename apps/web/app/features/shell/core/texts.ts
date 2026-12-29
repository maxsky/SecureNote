// 应用外壳的界面文案：中文在 texts/zh-CN.ts，英文在 texts/en.ts，页面载入时按界面语言挑一份（docs/14-web-client.md 第 9 节）。
import { formatWaitDuration } from '../../../utils/helper/duration';
import { pickLocale } from '../../../utils/helper/locale';
import { CLIENT_ERROR, isApiError } from './api';
import en from './texts/en';
import zh from './texts/zh-CN';

export const SHELL_TEXT = pickLocale({ 'zh-CN': zh, en });

/** 「什么时候再试」：服务端给了恢复时间就是「3 小时后」，没给就是「稍后」 */
export function whenToRetry(retryAfterSeconds: unknown): string {
    return typeof retryAfterSeconds === 'number'
        ? SHELL_TEXT.when.after(formatWaitDuration(retryAfterSeconds))
        : SHELL_TEXT.when.later;
}

/** 与具体页面无关的错误提示。页面有更贴切的说法时自己先处理，剩下的交给这里。 */
export function describeCommonError(error: unknown): string {
    const text = SHELL_TEXT.errors;
    if (!isApiError(error)) return text.unexpected;
    const when = whenToRetry(error.details.retry_after);
    switch (error.code) {
        case CLIENT_ERROR.network:
            return text.network;
        case CLIENT_ERROR.unexpected:
            return text.unexpectedResponse;
        case 'rate_limited':
            return text.rateLimited;
        case 'locked_out':
            return text.lockedOut(when);
        case 'login_disabled':
            return text.loginDisabled(when);
        case 'not_configured':
            return text.notConfigured;
        case 'wrong_origin':
            return text.wrongOrigin;
        case CLIENT_ERROR.accessRequired:
            return text.accessRequired;
        case 'write_protected':
            return text.writeProtected(when);
        case 'database_full':
            return text.databaseFull;
        case 'quota_exhausted':
            return text.quotaExhausted(when);
        case 'budget_exhausted':
            return text.budgetExhausted(when);
        case 'unauthenticated':
            return text.unauthenticated;
        case 'vault_locked':
            return text.vaultLocked;
        case CLIENT_ERROR.undecryptable:
            return text.undecryptable;
        case 'too_large':
            return text.tooLarge;
        case 'invalid_request':
            return text.invalidRequest;
        case 'internal_error':
            return text.internal;
        default:
            return text.unknown(error.code);
    }
}
