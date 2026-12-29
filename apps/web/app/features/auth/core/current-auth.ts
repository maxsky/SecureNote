// 用当前的主密码派生登录认证值，以及用它再次验证同一个会话（docs/07-auth.md 第 6 节）。
//
// 锁屏解锁、设置页的再次验证对话框、修改主密码时核对当前密码共用这一份。登录不用它：登录是匿名入口、新建会话，
// 流程里还要报告进度（auth.service.ts 的 loginWithPassword）。和登录一样，主密码只在本机派生，发出去的只有认证值。
import { assertKdfParams } from '@securenote/crypto/lite';
import { authGateway } from './auth.gateway';
import { deriveLoginAuthInWorker } from './kdf.client';
import { rememberMasterPassword } from './master-password-check';

/** 向服务端要盐和参数，检查参数不低于内置的下限，在 Worker 里派生认证值。参数过弱时抛出 WeakKdfParamsError，不做派生 */
export async function deriveCurrentLoginAuth(password: string): Promise<string> {
    const params = await authGateway.getParams();
    assertKdfParams(params.kdf);
    return deriveLoginAuthInWorker(password, params.salt, params.kdf);
}

/**
 * 用主密码再次验证这个会话：服务端记下验证的时间，锁着的话同时解开（锁屏解锁走的也是它）。
 * 密码不对时 401 invalid_credentials，试错太多时 423 locked_out，都原样抛出。失败次数按会话计，锁屏和对话框共用一个
 */
export async function reauthWithPassword(password: string): Promise<void> {
    const params = await authGateway.getParams();
    assertKdfParams(params.kdf);
    const loginAuth = await deriveLoginAuthInWorker(password, params.salt, params.kdf);
    await authGateway.reauth(loginAuth);
    await rememberMasterPassword(loginAuth, params.salt, params.kdf);
}
