// 统一的错误格式：{ error: { code, message, details } }。错误码见 docs/10-api.md 第 1.2 节。
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** 稳定的、机器可读的错误码。客户端按它分支，所以只能增加，不能改名。 */
export const ERROR_CODES = [
    'invalid_request',
    'unauthenticated',
    'invalid_credentials',
    'reauth_required',
    'vault_locked',
    'attachment_type_disabled',
    'not_found',
    'attachments_disabled',
    'conflict',
    'already_claimed',
    'gone',
    'cursor_expired',
    'share_expired',
    'too_large',
    'wrong_origin',
    'locked_out',
    'rate_limited',
    'share_limit_reached',
    'internal_error',
    'quota_exhausted',
    'budget_exhausted',
    'write_protected',
    'login_disabled',
    'not_configured',
    'storage_full',
    'database_full',
    'shares_disabled',
    'too_many_shares',
    'edge_api_failed',
    'session_locked',
    'turnstile_failed',
    'turnstile_unavailable',
    'storage_check_failed',
    'storage_unreachable',
    'email_failed',
    'email_limit_reached',
    'unknown_endpoint',
    // 验证码器（M13，docs/10-api.md 第 2.9 节）
    'otp_locked',
    'app_only',
    'invalid_challenge',
    'invalid_signature',
    'otp_exists',
    'too_many_items',
    'icon_pack_unavailable',
    'transfer_own_session',
    // App 检查更新（docs/10-api.md 第 2.10 节）
    'app_update_unavailable',
    // 代取外部图片（docs/10-api.md 第 2.11 节）
    'external_image_unavailable',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ErrorBody {
    error: {
        code: ErrorCode;
        message: string;
        details?: Record<string, unknown>;
    };
}

/** 业务代码抛出的错误。由 app.onError 统一转成响应。 */
export class AppError extends Error {
    constructor(
        readonly status: ContentfulStatusCode,
        readonly code: ErrorCode,
        message: string,
        readonly details?: Record<string, unknown>,
    ) {
        super(message);
        this.name = 'AppError';
    }

    toBody(): ErrorBody {
        return {
            error: { code: this.code, message: this.message, ...(this.details ? { details: this.details } : {}) },
        };
    }
}

export const errorBody = (code: ErrorCode, message: string, details?: Record<string, unknown>): ErrorBody => ({
    error: { code, message, ...(details ? { details } : {}) },
});
