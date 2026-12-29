// 设置 · 访问地址（规范源，docs/07-auth.md 第 11 节）。
//
// 认领时访问的地址就是规范源；从别的地址打开会被带回它。绑定了自己的域名之后在这里改过去：
// 要最近再次验证过身份，改完所有的 Passkey 都作废（它们绑定在旧的域名上），并且要在新地址重新登录。
// 新的域名必须已经绑定到这个 Worker 上，否则改完就进不来了（运维手册里有改回去的办法，docs/16-deployment.md 第 8.7 节）。
import { computed, ref } from 'vue';
import { api, unwrap } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { useInstanceStore } from '../../shell/core/instance.store';
import { describeCommonError } from '../../shell/core/texts';
import { ReauthCancelledError, useReauthGuard } from './reauth';
import { SETTINGS_TEXT } from './texts';

/** 把输入整理成源（协议加域名，可以带端口）。写法不对时返回 null */
export function toOrigin(input: string): string | null {
    const text = input.trim().replace(/\/+$/, '');
    if (text === '') return null;
    const withScheme = /^[a-z]+:\/\//i.test(text) ? text : `https://${text}`;
    try {
        const url = new URL(withScheme);
        if (url.protocol !== 'https:') return null;
        if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) return null;
        return url.origin;
    } catch {
        return null;
    }
}

export function useOriginSection() {
    const text = SETTINGS_TEXT.origin;
    const instance = useInstanceStore();
    const guard = useReauthGuard();
    const confirm = useConfirm();

    const input = ref('');
    const error = ref<string | null>(null);
    const busy = ref(false);
    const current = computed(() => instance.canonicalOrigin ?? window.location.origin);
    const target = computed(() => toOrigin(input.value));

    async function submit(): Promise<void> {
        if (busy.value) return;
        error.value = null;
        const origin = target.value;
        if (!origin) {
            error.value = text.invalid;
            return;
        }
        if (origin === current.value) {
            error.value = text.same;
            return;
        }
        const agreed = await confirm({
            title: text.confirmTitle,
            message: text.confirmMessage(origin),
            confirmText: text.confirm,
            danger: true,
        });
        if (!agreed) return;
        busy.value = true;
        try {
            await guard(() => unwrap(api.PUT('/api/v1/instance/origin', { body: { origin } })));
            // 这里的会话和 cookie 都属于旧地址：去新地址重新登录
            window.location.assign(`${origin}/login`);
        } catch (cause) {
            if (!(cause instanceof ReauthCancelledError)) error.value = describeCommonError(cause);
        } finally {
            busy.value = false;
        }
    }

    return { text, current, input, target, error, busy, submit };
}
