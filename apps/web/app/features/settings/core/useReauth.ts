// 再次验证身份（docs/07-auth.md 第 6 节）：对话框的状态，和带着它的 guard。默认用主密码，也可以改用 Passkey。
//
// 设置页的各个分区共用一份；设置页之外也有要求再次验证的操作（创建私密笔记本），它们各自创建一份。
// 对话框的界面在 ui-desktop/ReauthDialog.vue。
import { reauthWithPassword } from '../../auth/core/current-auth';
import { describeAuthError } from '../../auth/core/texts';
import { passkeysGateway } from '../../passkeys/core/passkeys.gateway';
import { reauthWithPasskey } from '../../passkeys/core/passkeys.service';
import { describePasskeyError, PASSKEY_TEXT } from '../../passkeys/core/texts';
import { createCredential, getCredential, isWebAuthnAvailable } from '../../passkeys/core/webauthn';
import { useInstanceStore } from '../../shell/core/instance.store';
import { createReauth } from './reauth';

/** 用 Passkey 再次验证没有成功。message 已经是给用户看的说明 */
class PasskeyReauthError extends Error {}

export function useMasterPasswordReauth() {
    const reauth = createReauth({
        // 和锁屏解锁同一个接口、同一份错误说明（参数过弱、派生失败、密码不对、试错太多都有具体的说法）
        verify: reauthWithPassword,
        describeError: (error) =>
            error instanceof PasskeyReauthError ? error.message : describeAuthError(error, 'login'),
    });

    // 实例和浏览器都支持 Passkey 时，对话框里多一个入口。用户在认证器那里取消时留在对话框里，不算失败
    if (useInstanceStore().hasCapability('passkey') && isWebAuthnAvailable()) {
        reauth.dialog.alternative = {
            label: PASSKEY_TEXT.reauth,
            run: () =>
                void reauth.submitWith(async () => {
                    try {
                        await reauthWithPasskey({
                            gateway: passkeysGateway,
                            authenticator: { create: createCredential, get: getCredential },
                        });
                        return true;
                    } catch (error) {
                        const message = describePasskeyError(error);
                        if (message === null) return false;
                        throw new PasskeyReauthError(message);
                    }
                }),
        };
    }
    return reauth;
}
