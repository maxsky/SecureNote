// 认领、登录、重置主密码的中文文案。英文版在 en.ts，结构必须一样
import type { AuthStage } from '../auth.service';

/** 主密码的最短长度。服务端看不到主密码，只能由客户端把关。和 texts.ts 里的 MIN_PASSWORD_LENGTH 是同一个数 */
const MIN = 8;

export default {
    setup: {
        title: '认领实例',
        intro: '输入部署时设置的认领密钥，并设置主密码。',
        language: '语言',
        languageHint: '之后可在设置里更改。',
        setupToken: '认领密钥',
        setupTokenPlaceholder: '部署时设置的 SETUP_TOKEN',
        password: '主密码',
        passwordPlaceholder: `至少 ${MIN} 个字符`,
        passwordConfirm: '确认主密码',
        passwordConfirmPlaceholder: '再输入一遍',
        passwordHint: '主密码不会发给服务器，也无法找回，请务必记牢。',
        submit: '认领并进入',
        alreadyClaimed: '这个实例已被认领，请直接登录。',
    },
    regions: {
        database: '数据库区域',
        attachments: '附件区域',
        disabled: '未启用',
        unknown: '未知',
        hint: '认领后再换区域，需要搬数据。',
        help: '怎么换区域',
        /** 帮助「部署和认领」里「已经在用了，想换区域」一节 */
        helpAnchor: '已经在用了想换区域',
        names: {
            WEUR: '西欧',
            EEUR: '东欧',
            APAC: '亚太',
            OC: '大洋洲',
            WNAM: '北美西部',
            ENAM: '北美东部',
        },
    },
    login: {
        title: '登录',
        intro: '输入主密码以继续。',
        origin: '访问地址',
        password: '主密码',
        passwordPlaceholder: '输入主密码',
        submit: '登录',
        notClaimed: '这个实例还没有被认领。',
        forgot: '忘记主密码？',
    },
    turnstile: {
        required: '请先完成人机验证。',
        loadFailed: '人机验证没有加载出来，请检查网络后刷新页面。',
    },
    recover: {
        title: '重置主密码',
        intro: '先在 Cloudflare 控制台给 Worker 添加机密 RESET_TOKEN（至少 24 位随机字符），再输入它和新主密码。',
        resetToken: '重置密钥',
        resetTokenPlaceholder: '控制台里设置的 RESET_TOKEN',
        password: '新主密码',
        passwordPlaceholder: `至少 ${MIN} 个字符`,
        passwordConfirm: '确认新主密码',
        passwordConfirmPlaceholder: '再输入一遍',
        hint: '重置后所有设备都要重新登录。私密笔记本不受影响，仍需二级密码或恢复密钥。',
        submit: '重置主密码',
        backToLogin: '返回登录',
        done: '主密码已重置。记得到 Cloudflare 控制台删除 RESET_TOKEN。',
    },
    validation: {
        setupTokenRequired: '请输入认领密钥',
        resetTokenRequired: '请输入重置密钥',
        passwordRequired: '请输入主密码',
        passwordTooShort: `主密码至少 ${MIN} 个字符`,
        passwordConfirmRequired: '请再输入一遍主密码',
        passwordMismatch: '两次输入的主密码不一致',
    },
    stage: {
        deriving: '正在派生密钥…',
        requesting: '正在连接服务器…',
    } satisfies Record<AuthStage, string>,
    errors: {
        weakKdf: '服务器下发的密钥派生参数低于安全下限，已停止。请确认访问的是自己的实例。',
        unsupportedKdf: '服务器下发的密钥派生参数在这个浏览器里无法使用。',
        kdfFailed: '密钥派生失败，可能是内存不足。请关闭其它标签页后重试。',
        wrongSetupToken: '认领密钥不正确。',
        setupNotConfigured:
            'INSTANCE_SECRET 或 SETUP_TOKEN 没有设置、太短，或者还是示例里的占位文字。请在 Cloudflare 控制台里这个 Worker 的「设置 → 运行时变量和密钥」中修改，改完刷新本页。',
        wrongResetToken: '重置密钥不正确。',
        wrongPassword: '主密码不正确。',
        resetTokenUsed: 'RESET_TOKEN 已用过，请在 Cloudflare 控制台换个新值后重试。',
        resetTokenMissing: 'RESET_TOKEN 未配置或不足 24 个字符，请在 Cloudflare 控制台设置后重试。',
        turnstileFailed: '人机验证没有通过，请重新验证。',
        turnstileUnavailable: '暂时无法完成人机验证，请稍后再试。',
    },
};
