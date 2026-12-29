import type { Services } from './container';
import type { SessionRow } from './repositories/session.repository';

/**
 * Worker 的绑定与机密。带问号的都是可选的：
 * 默认部署只有 DB，附件、邮件通知、分享熔断等要主人另行启用。
 */
export interface Env {
    DB: D1Database;

    /** R2 存储桶。有它才有附件和定期备份（docs/11-attachments.md 第 0 节） */
    FILES?: R2Bucket;
    /** 邮件通知的发信绑定（docs/16-deployment.md 第 5.3 节） */
    MAILER?: SendEmail;

    RL_AUTH?: RateLimit;
    RL_SHARE?: RateLimit;

    /** 必填。派生各种服务端密钥 */
    INSTANCE_SECRET?: string;
    /** 认领实例用，认领后应删除 */
    SETUP_TOKEN?: string;
    /** 仅在忘记主密码时临时设置 */
    RESET_TOKEN?: string;
    /** 分享熔断用的 API 令牌 */
    CF_API_TOKEN?: string;
    CF_ZONE_ID?: string;
    /** 邮件通知的发件地址，域名要能发信（docs/16-deployment.md 第 5.3 节） */
    NOTIFY_FROM?: string;
    /** 收件地址，和 MAILER 绑定里的 destination_address 相同。发信接口要求写明收件人，而 Worker 读不到绑定的配置 */
    NOTIFY_TO?: string;

    /** 检查更新的上游，只给测试用。没有时是 https://github.com */
    APP_UPDATE_UPSTREAM?: string;
    /** 代取外部图片时改向本机的这个源要，只给测试用，不是本机的不认 */
    EXTERNAL_IMAGE_STUB?: string;

    LIMIT_MAX_STORAGE_BYTES?: string;
    LIMIT_MAX_DAILY_REQUESTS?: string;
    LIMIT_MAX_DAILY_ROWS_WRITTEN?: string;
}

/** Hono 的类型参数：绑定，以及每个请求上挂的变量。 */
export interface AppEnv {
    Bindings: Env;
    Variables: {
        services: Services;
        /** 当前请求的会话。匿名请求没有 */
        session?: SessionRow;
        /** 会话令牌是从 cookie 还是从 Authorization 请求头来的 */
        sessionSource?: 'cookie' | 'bearer';
        /** 请求带着的会话锁着屏，而这个接口不在锁屏时放行的名单里：当作没有会话，需要登录的接口返回 423 */
        lockedSession?: SessionRow;
        /** 带着会话 cookie，却没带网页自己的请求头（地址栏直接打开接口）：cookie 不算数，需要登录的接口返回 403 */
        cookieWithoutPageHeader?: boolean;
    };
}
