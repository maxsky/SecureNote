// Passkey 的界面文案：中文和英文各一份，按界面语言挑（docs/14-web-client.md 第 9 节）。
import { pickLocale, type Translation } from '../../../utils/helper/locale';
import { isApiError } from '../../shell/core/api';
import { describeCommonError } from '../../shell/core/texts';
import { NoPasskeyError } from './passkeys.service';
import { PasskeyAlreadyRegisteredError, PasskeyCancelledError, PasskeyUnsupportedError } from './webauthn';

export const PASSKEY_NAME_MAX = 100;

const zh = {
    intro: 'Passkey 用指纹、面容或安全密钥代替主密码登录。它绑定在这个实例的域名上，换域名后要重新登记。',
    unsupported: '这个浏览器不支持 Passkey，或页面不是通过 HTTPS 打开的。',
    empty: '还没有登记 Passkey',
    add: '添加 Passkey',
    addTitle: '添加 Passkey',
    addMessage: '起个名字，方便认出是哪台设备。接下来浏览器会让你用指纹、面容或安全密钥确认。',
    namePlaceholder: '例如：办公室的电脑',
    nameRequired: '请输入名称',
    confirmAdd: '继续',
    cancel: '取消',
    added: 'Passkey 已添加',
    // 浏览器把「用户取消」和「认证器不支持要求的算法」报成同一个错误，分不出来，所以添加没有完成时都提一句。
    // 这里只接受 ES384 和 ES256（docs/19-decisions.md D30）：纯软件实现的 Windows Hello 只能生成 RS256，会在这里失败
    addNotFinished:
        'Passkey 没有添加。如果你没取消，可能是设备不支持所需的签名算法（ES384 或 ES256），例如没启用 TPM 的 Windows Hello。可改用手机或安全密钥。',
    rename: '改名',
    renameTitle: '修改名称',
    save: '保存',
    renamed: '名称已修改',
    remove: '删除',
    removeTitle: '删除 Passkey',
    removeMessage: (name: string) => `「${name}」将不能再用来登录或解锁私密笔记本。`,
    removed: 'Passkey 已删除',
    loginOnly: '仅可登录',
    canUnlock: '可登录、可解锁私密笔记本',
    unlockReady: '已用于解锁私密笔记本',
    created: (time: string) => `添加于 ${time}`,
    lastUsed: (time: string) => `最近使用 ${time}`,
    neverUsed: '还没用过',
    login: '用 Passkey 登录',
    reauth: '用 Passkey 验证',
    errors: {
        alreadyRegistered: '这个 Passkey 已经登记过了。',
        noPasskey: '这个实例还没有登记 Passkey，请用主密码登录。',
        failed: 'Passkey 验证没有通过，它可能已被删除。请改用主密码。',
        timedOut: '验证已超时，请再试一次。',
        tooMany: (max: number) => `最多只能登记 ${max} 个 Passkey。`,
    },
};

const en: Translation<typeof zh> = {
    intro: "A passkey signs you in with a fingerprint, face or security key instead of the master password. It's tied to this instance's domain; register it again after changing domains.",
    unsupported: "This browser doesn't support passkeys, or the page wasn't opened over HTTPS.",
    empty: 'No passkeys registered',
    add: 'Add passkey',
    addTitle: 'Add passkey',
    addMessage:
        'Give it a name so you can tell which device it is. Your browser will then ask you to confirm with a fingerprint, face or security key.',
    namePlaceholder: 'e.g. Office computer',
    nameRequired: 'Enter a name',
    confirmAdd: 'Continue',
    cancel: 'Cancel',
    added: 'Passkey added',
    addNotFinished:
        "The passkey wasn't added. If you didn't cancel, this device may not support the required signature algorithms (ES384 or ES256), as with Windows Hello without a TPM. Try a phone or a security key instead.",
    rename: 'Rename',
    renameTitle: 'Rename',
    save: 'Save',
    renamed: 'Name updated',
    remove: 'Delete',
    removeTitle: 'Delete passkey',
    removeMessage: (name) => `"${name}" will no longer sign you in or unlock the vault.`,
    removed: 'Passkey deleted',
    loginOnly: 'Sign-in only',
    canUnlock: 'Sign-in and vault unlock',
    unlockReady: 'Set up to unlock the vault',
    created: (time) => `Added ${time}`,
    lastUsed: (time) => `Last used ${time}`,
    neverUsed: 'Never used',
    login: 'Sign in with a passkey',
    reauth: 'Verify with a passkey',
    errors: {
        alreadyRegistered: 'This passkey is already registered.',
        noPasskey: 'No passkeys are registered on this instance. Sign in with your master password.',
        failed: 'Passkey verification failed; it may have been deleted. Use your master password instead.',
        timedOut: 'The verification timed out. Try again.',
        tooMany: (max) => `You can register up to ${max} passkeys.`,
    },
};

export const PASSKEY_TEXT = pickLocale({ 'zh-CN': zh, en });

/** 把 Passkey 流程里的错误变成给用户看的说明。用户自己取消的返回 null：不用提示。 */
export function describePasskeyError(error: unknown): string | null {
    const text = PASSKEY_TEXT.errors;
    if (error instanceof PasskeyCancelledError) return null;
    if (error instanceof PasskeyUnsupportedError) return PASSKEY_TEXT.unsupported;
    if (error instanceof PasskeyAlreadyRegisteredError) return text.alreadyRegistered;
    if (error instanceof NoPasskeyError) return text.noPasskey;
    if (isApiError(error)) {
        switch (error.code) {
            case 'invalid_credentials':
                return text.failed;
            case 'invalid_request':
                return text.timedOut;
            case 'conflict':
                return typeof error.details.max === 'number' ? text.tooMany(error.details.max) : text.alreadyRegistered;
        }
    }
    return describeCommonError(error);
}
