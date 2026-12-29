// Passkey 的几个流程：登记、登录、再次验证（docs/07-auth.md 第 5 节）。
//
// 这里不依赖 Vue，也不直接调用浏览器的接口：接口和认证器都由调用方传入，流程本身可以单独测试。
// 用 Passkey 解锁私密笔记本的流程在 vault 功能域里，它要用到 PRF 的输出。
import type { Passkey, Session } from '@securenote/api-contract';
import type { PasskeysGateway } from './passkeys.gateway';
import type { AssertionResult, CeremonyOptions, RegistrationResult } from './webauthn';

/** 认证器。正式的实现是 webauthn.ts 里的两个函数。 */
export interface Authenticator {
    create(options: CeremonyOptions): Promise<RegistrationResult>;
    get(options: CeremonyOptions): Promise<AssertionResult>;
}

export interface PasskeyDeps {
    gateway: PasskeysGateway;
    authenticator: Authenticator;
}

/** 这个实例还没有登记任何 Passkey。 */
export class NoPasskeyError extends Error {
    constructor() {
        super('No passkeys are registered on this instance');
        this.name = 'NoPasskeyError';
    }
}

/**
 * 登记一个新的 Passkey。认证器在登记时声明了支持 PRF 的，顺手标上「可以用来解锁私密笔记本」；
 * 没声明的先当作只能登录，以后给它建密钥槽时再实际试一次。
 */
export async function registerPasskey(deps: PasskeyDeps, name: string): Promise<Passkey> {
    const { options } = await deps.gateway.registrationOptions();
    const created = await deps.authenticator.create(options);
    const passkey = await deps.gateway.register(created.response, name);
    if (!created.prfEnabled) return passkey;
    try {
        return await deps.gateway.update(passkey.id, { prf_capable: true });
    } catch {
        // 标记没成不影响登记本身，下次建密钥槽时还会再标
        return passkey;
    }
}

/** 用 Passkey 登录。成功后服务端已经建立会话（cookie），返回这个会话。 */
export async function loginWithPasskey(deps: PasskeyDeps, deviceName: string): Promise<Session> {
    const { options } = await deps.gateway.loginOptions();
    // 没有登记过任何 Passkey：不必把系统的提示框弹出来再让用户扑个空
    if (Array.isArray(options.allowCredentials) && options.allowCredentials.length === 0) throw new NoPasskeyError();
    const assertion = await deps.authenticator.get(options);
    return deps.gateway.login(assertion.response, deviceName);
}

/** 用 Passkey 再次验证身份（敏感操作之前）。 */
export async function reauthWithPasskey(deps: PasskeyDeps): Promise<void> {
    const { options } = await deps.gateway.loginOptions();
    if (Array.isArray(options.allowCredentials) && options.allowCredentials.length === 0) throw new NoPasskeyError();
    const assertion = await deps.authenticator.get(options);
    await deps.gateway.reauth(assertion.response);
}
