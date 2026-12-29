// 认领、登录、重置主密码的业务流程（docs/07-auth.md 第 2、4、9 节）。
//
// 这里不依赖 Vue，也不直接发请求或启动 Worker：接口和口令派生都由调用方传入，
// 所以流程本身可以单独测试。
import type {
    AuthParams,
    LoginRequest,
    RecoverRequest,
    Session,
    SessionGrant,
    SetupRequest,
} from '@securenote/api-contract';
import { assertKdfParams, DEFAULT_KDF_PARAMS, generateSalt, type KdfParams } from '@securenote/crypto/lite';
import type { Locale } from '../../../utils/helper/locale';

/** 认证相关的接口。 */
export interface AuthGateway {
    setup(body: SetupRequest): Promise<SessionGrant>;
    getParams(): Promise<AuthParams>;
    login(body: LoginRequest): Promise<SessionGrant>;
    getSession(): Promise<Session>;
    /** 用主密码的认证值再次验证这个会话（锁着时同时解开） */
    reauth(loginAuth: string): Promise<void>;
    logout(): Promise<void>;
    recover(body: RecoverRequest): Promise<void>;
}

/** 由主密码派生登录认证值。耗时几百毫秒到一两秒，实际的实现跑在 Web Worker 里。 */
export type DeriveLoginAuth = (password: string, salt: string, kdf: KdfParams) => Promise<string>;

export interface AuthDeps {
    gateway: AuthGateway;
    deriveLoginAuth: DeriveLoginAuth;
    /** 主密码通过了服务端的验证之后调用（master-password-check.ts） */
    onVerified?: (loginAuth: string, salt: string, kdf: KdfParams) => Promise<void>;
    /** 流程进入下一个阶段时调用，界面据此显示进度 */
    onStage?: (stage: AuthStage) => void;
}

/** deriving：正在本地派生密钥；requesting：正在等服务器。 */
export type AuthStage = 'deriving' | 'requesting';

export interface ClaimInput {
    setupToken: string;
    password: string;
    deviceName: string;
    /** 认领时选的界面语言，存进服务器上的偏好 */
    language: Locale;
}

export interface LoginInput {
    password: string;
    deviceName: string;
    /** 人机验证的令牌。实例没启用人机验证时不给 */
    turnstileToken?: string | null;
}

export interface ResetInput {
    resetToken: string;
    password: string;
    turnstileToken?: string | null;
}

/**
 * 认领实例：本地生成盐，用默认参数派生认证值，连同认领密钥一起提交。
 * 成功后服务端已经建立会话（cookie），返回这个会话。
 */
export async function claimInstance(deps: AuthDeps, input: ClaimInput): Promise<Session> {
    const salt = generateSalt();
    const kdf: KdfParams = { ...DEFAULT_KDF_PARAMS };
    deps.onStage?.('deriving');
    const loginAuth = await deps.deriveLoginAuth(input.password, salt, kdf);
    deps.onStage?.('requesting');
    const grant = await deps.gateway.setup({
        setup_token: input.setupToken,
        salt,
        kdf,
        login_auth: loginAuth,
        device_name: input.deviceName,
        client: 'web',
        language: input.language,
    });
    await deps.onVerified?.(loginAuth, salt, kdf);
    return grant.session;
}

/**
 * 主密码登录：向服务端要盐和参数，检查参数不低于内置的下限，派生认证值后提交。
 * 参数过弱时抛出 WeakKdfParamsError，不做派生，也不把任何东西发给服务端。
 */
export async function loginWithPassword(deps: AuthDeps, input: LoginInput): Promise<Session> {
    deps.onStage?.('requesting');
    const params = await deps.gateway.getParams();
    assertKdfParams(params.kdf);
    deps.onStage?.('deriving');
    const loginAuth = await deps.deriveLoginAuth(input.password, params.salt, params.kdf);
    deps.onStage?.('requesting');
    const grant = await deps.gateway.login({
        login_auth: loginAuth,
        device_name: input.deviceName,
        client: 'web',
        ...(input.turnstileToken ? { turnstile_token: input.turnstileToken } : {}),
    });
    await deps.onVerified?.(loginAuth, params.salt, params.kdf);
    return grant.session;
}

/**
 * 忘记主密码时，用部署机密 RESET_TOKEN 重置：本地生成新的盐，派生新的认证值后提交。
 * 成功后服务端吊销了全部会话，需要用新密码重新登录。
 */
export async function resetMasterPassword(deps: AuthDeps, input: ResetInput): Promise<void> {
    const salt = generateSalt();
    const kdf: KdfParams = { ...DEFAULT_KDF_PARAMS };
    deps.onStage?.('deriving');
    const loginAuth = await deps.deriveLoginAuth(input.password, salt, kdf);
    deps.onStage?.('requesting');
    await deps.gateway.recover({
        reset_token: input.resetToken,
        salt,
        kdf,
        login_auth: loginAuth,
        ...(input.turnstileToken ? { turnstile_token: input.turnstileToken } : {}),
    });
}
