// 人机验证（Cloudflare Turnstile）的小部件：主密码登录和重置主密码的表单里，设置里开启它的时候（docs/07-auth.md 第 8.5 节），
// 以及给 App 登录用的小页面（/app/turnstile，docs/15-mobile-client.md 第 3 节）。
//
// 登录和重置：主人在设置里开启了（实例信息里有站点密钥）才出现。
// 设置里：用主人刚填的站点密钥当场渲染一个，证明这套密钥能用。
// 脚本在用到时才从 Cloudflare 加载（内容安全策略里放开了它，见 scripts/lib/headers.mjs）。
// 令牌只能用一次：每次提交之后（不管成没成功）都要重置小部件，拿一个新的。
import { computed, onBeforeUnmount, onMounted, ref, type Ref, watch } from 'vue';
import { useAppColorMode } from '../../shell/core/color-mode';
import { useInstanceStore } from '../../shell/core/instance.store';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi {
    render(
        container: HTMLElement,
        options: {
            sitekey: string;
            action: string;
            theme: 'light' | 'dark' | 'auto';
            language: string;
            callback: (token: string) => void;
            'expired-callback': () => void;
            'error-callback': (code: string) => void;
        },
    ): string;
    reset(widgetId: string): void;
    remove(widgetId: string): void;
}

let loading: Promise<TurnstileApi> | null = null;

/** 加载 Cloudflare 的脚本。只加载一次 */
function loadTurnstile(): Promise<TurnstileApi> {
    loading ??= new Promise<TurnstileApi>((resolve, reject) => {
        const existing = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
        if (existing) return resolve(existing);
        const script = document.createElement('script');
        script.src = SCRIPT_URL;
        script.async = true;
        script.onload = () => {
            const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
            if (api) resolve(api);
            else reject(new Error('The Turnstile script did not expose its API'));
        };
        script.onerror = () => {
            loading = null;
            reject(new Error('The Turnstile script failed to load'));
        };
        document.head.append(script);
    });
    return loading;
}

export interface TurnstileField {
    /** 实例启用了人机验证 */
    required: Ref<boolean>;
    /** 通过之后拿到的令牌；还没通过、过期了、用过了时是 null */
    token: Ref<string | null>;
    /** 小部件放在这里（模板里的一个元素） */
    container: Ref<HTMLElement | null>;
    /** 脚本加载失败 */
    failed: Ref<boolean>;
    /** 小部件最近一次报的错误码（Cloudflare 给的，比如 300030）；拿到令牌后清掉 */
    errorCode: Ref<string | null>;
    /** 提交之后调用：令牌只能用一次 */
    reset(): void;
}

export interface TurnstileOptions {
    /** 用哪个站点密钥。不给时用实例信息里的（主人开启了才有） */
    siteKey?: Ref<string | null>;
    /** 深色还是浅色。不给时跟应用的明暗模式 */
    dark?: () => boolean;
    /** 小部件的语言。默认中文 */
    language?: string;
}

export function useTurnstile(action: 'login' | 'recover' | 'settings', options: TurnstileOptions = {}): TurnstileField {
    const key = options.siteKey ?? useSiteKeyOfInstance();
    const dark = options.dark ?? useDarkOfApp();
    const required = ref(false);
    const token = ref<string | null>(null);
    const container = ref<HTMLElement | null>(null);
    const failed = ref(false);
    const errorCode = ref<string | null>(null);
    let api: TurnstileApi | null = null;
    let widgetId: string | null = null;

    function unmount(): void {
        if (api && widgetId !== null) api.remove(widgetId);
        widgetId = null;
        token.value = null;
    }

    async function mount(value: string): Promise<void> {
        failed.value = false;
        try {
            api = await loadTurnstile();
        } catch {
            failed.value = true;
            return;
        }
        // 等加载的时候站点密钥又变了：以最新的为准
        if (!container.value || key.value !== value) return;
        unmount();
        widgetId = api.render(container.value, {
            sitekey: value,
            action,
            theme: dark() ? 'dark' : 'light',
            language: options.language ?? 'zh-cn',
            callback: (value) => {
                errorCode.value = null;
                token.value = value;
            },
            'expired-callback': () => {
                token.value = null;
            },
            'error-callback': (code) => {
                errorCode.value = String(code);
                token.value = null;
            },
        });
    }

    onMounted(() => {
        watch(
            key,
            (value) => {
                required.value = value !== null;
                if (value) void mount(value);
                else unmount();
            },
            { immediate: true },
        );
    });
    onBeforeUnmount(unmount);

    return {
        required,
        token,
        container,
        failed,
        errorCode,
        reset: () => {
            token.value = null;
            if (api && widgetId !== null) api.reset(widgetId);
        },
    };
}

function useSiteKeyOfInstance(): Ref<string | null> {
    const instance = useInstanceStore();
    return computed(() => instance.meta?.turnstile_site_key ?? null);
}

function useDarkOfApp(): () => boolean {
    const { isDark } = useAppColorMode();
    return () => isDark.value;
}
