// 设置 · 安全 · 人机验证（Cloudflare Turnstile）：主人自己选择开不开（docs/07-auth.md 第 8.5 节）。
//
// 开启：填 Cloudflare 控制台里给的站点密钥和机密 → 用这个站点密钥当场渲染一个小部件 → 通过之后连同令牌一起提交，
// 服务端用这套机密核对令牌，对了才保存。这样填错的密钥、没把域名加进小部件都会在这一步发现，不会把自己挡在门外。
// 开启、换密钥、关闭都要求最近再次验证过身份。
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useTurnstile } from '../../auth/core/turnstile';
import { api, isApiError, unwrap } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { useInstanceStore } from '../../shell/core/instance.store';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { ReauthCancelledError, useReauthGuard } from './reauth';
import { SETTINGS_TEXT } from './texts';

export function useTurnstileSection() {
    const text = SETTINGS_TEXT.turnstile;
    const guard = useReauthGuard();
    const notify = useNotify();
    const confirm = useConfirm();
    const instance = useInstanceStore();

    const status = ref<{ enabled: boolean; site_key: string | null } | null>(null);
    const loadError = ref<string | null>(null);
    const form = reactive({ siteKey: '', secretKey: '' });
    /** 正在用哪个站点密钥验证。点了「验证并开启」才有，小部件随之出现 */
    const testingKey = ref<string | null>(null);
    const widget = useTurnstile('settings', { siteKey: testingKey });
    const busy = ref(false);
    const error = ref<string | null>(null);
    /** 已经开启时，点了「换一套密钥」才显示表单 */
    const editing = ref(false);

    async function load(): Promise<void> {
        loadError.value = null;
        try {
            status.value = await unwrap(api.GET('/api/v1/instance/turnstile'));
        } catch (cause) {
            loadError.value = describeCommonError(cause);
        }
    }
    onMounted(() => void load());

    function describe(cause: unknown): string {
        if (isApiError(cause)) {
            if (cause.code === 'invalid_request') return text.badKeys;
            if (cause.code === 'turnstile_failed') {
                if (cause.details.reason === 'mismatch') {
                    return text.wrongHost(window.location.hostname);
                }
                return text.rejected;
            }
            if (cause.code === 'turnstile_unavailable') return text.unavailable;
        }
        return describeCommonError(cause);
    }

    function startTest(): void {
        error.value = null;
        const siteKey = form.siteKey.trim();
        if (siteKey === '' || form.secretKey.trim() === '') {
            error.value = text.keysRequired;
            return;
        }
        testingKey.value = siteKey;
    }

    function cancelTest(): void {
        testingKey.value = null;
        error.value = null;
        editing.value = false;
    }

    // 小部件给出令牌（验证通过了）：连同密钥一起提交，服务端核对过才保存
    watch(widget.token, async (token) => {
        if (!token || busy.value || testingKey.value === null) return;
        busy.value = true;
        error.value = null;
        try {
            const body = { site_key: testingKey.value, secret_key: form.secretKey.trim(), turnstile_token: token };
            status.value = await guard(() => unwrap(api.PUT('/api/v1/instance/turnstile', { body })));
            notify.success(text.enabled);
            Object.assign(form, { siteKey: '', secretKey: '' });
            testingKey.value = null;
            editing.value = false;
            // 登录页要用新的站点密钥
            await instance.load().catch(() => undefined);
        } catch (cause) {
            // 失败了就收起小部件，等主人再点一次「验证并开启」。
            // 不能只是重置它：托管模式的小部件会自己再通过一次、给出新令牌，又自动提交，于是一直重复同一个错误
            testingKey.value = null;
            if (!(cause instanceof ReauthCancelledError)) error.value = describe(cause);
        } finally {
            busy.value = false;
        }
    });

    async function disable(): Promise<void> {
        const agreed = await confirm({
            title: text.disableTitle,
            message: text.disableMessage,
            confirmText: text.disable,
            danger: true,
        });
        if (!agreed) return;
        try {
            await guard(() => unwrap(api.DELETE('/api/v1/instance/turnstile')));
            notify.success(text.disabled);
            await load();
            await instance.load().catch(() => undefined);
        } catch (cause) {
            if (!(cause instanceof ReauthCancelledError)) notify.error(describeCommonError(cause));
        }
    }

    return {
        text,
        status,
        loadError,
        reload: load,
        form,
        testing: computed(() => testingKey.value !== null),
        widgetBox: widget.container,
        widgetFailed: widget.failed,
        busy,
        error,
        editing,
        startEditing: () => (editing.value = true),
        startTest,
        cancelTest,
        disable,
        hostname: window.location.hostname,
    };
}
