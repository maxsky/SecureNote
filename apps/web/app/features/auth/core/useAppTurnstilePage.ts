// App 登录用的人机验证小页面（/app/turnstile，docs/15-mobile-client.md 第 3 节）。
//
// 实例开了人机验证时，App 用一个临时的 WebView 打开实例域名下的这个页面：服务端要求令牌来自实例自己的域名，
// App 自己的页面拿不到这样的令牌。页面只放 Turnstile 的小部件，拿到令牌后经 JavaScript 通道交给 App，
// App 关掉 WebView，带着令牌登录。
//
// 页面不走登录那一套启动流程，不用界面库；站点密钥自己读 /api/v1/meta，App 只在地址里给明暗和语言：
//   /app/turnstile?theme=dark&lang=en
// 交给 App 的消息是 JSON 字符串，见 AppTurnstileMessage。
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useTurnstile } from './turnstile';

/** App 注入的 JavaScript 通道的名字（webview_flutter 的 addJavaScriptChannel） */
export const APP_TURNSTILE_CHANNEL = 'SecureNoteTurnstile';

export type AppTurnstileMessage =
    /** 通过了。令牌只能用一次，五分钟内有效 */
    | { type: 'token'; token: string }
    /** 主人已经关掉了人机验证：不带令牌直接登录 */
    | { type: 'disabled' }
    /**
     * 过不了：meta 读不到、Cloudflare 的脚本加载不了、小部件报错（code 是 Cloudflare 的错误码）。
     * 小部件报错之后会自己重试，App 可以接着等，也可以让用户重来
     */
    | { type: 'error'; reason: 'meta' | 'script' | 'widget'; code?: string };

interface AppChannel {
    postMessage(message: string): void;
}

const TEXTS = {
    zh: {
        notInApp: '这个页面是给 SecureNote App 登录时做人机验证用的，在浏览器里打开没有用处。',
        failed: '人机验证没有加载出来。请回到 App 重试。',
    },
    en: {
        notInApp:
            'This page is used by the SecureNote app for the human check when signing in. It does nothing in a browser.',
        failed: 'The human check did not load. Go back to the app and try again.',
    },
} as const;

/** 读 meta 里的站点密钥。读不到时返回 undefined（和「没开启」的 null 区分开） */
async function readSiteKey(): Promise<string | null | undefined> {
    try {
        const response = await fetch('/api/v1/meta', { headers: { accept: 'application/json' } });
        if (!response.ok) return undefined;
        const meta = (await response.json()) as { turnstile_site_key?: unknown };
        return typeof meta.turnstile_site_key === 'string' ? meta.turnstile_site_key : null;
    } catch {
        return undefined;
    }
}

export function useAppTurnstilePage() {
    const route = useRoute();
    const dark = route.query.theme === 'dark';
    const language = route.query.lang === 'en' ? 'en' : 'zh';
    const text = TEXTS[language];
    const channel = (window as unknown as Record<string, AppChannel | undefined>)[APP_TURNSTILE_CHANNEL];
    const inApp = typeof channel?.postMessage === 'function';

    const siteKey = ref<string | null>(null);
    const metaFailed = ref(false);
    const turnstile = useTurnstile('login', {
        siteKey,
        dark: () => dark,
        language: language === 'en' ? 'en' : 'zh-cn',
    });

    function post(message: AppTurnstileMessage): void {
        channel?.postMessage(JSON.stringify(message));
    }

    if (inApp) {
        void readSiteKey().then((value) => {
            if (value === undefined) {
                metaFailed.value = true;
                post({ type: 'error', reason: 'meta' });
            } else if (value === null) {
                post({ type: 'disabled' });
            } else {
                siteKey.value = value;
            }
        });
    }
    watch(turnstile.token, (token) => {
        if (token) post({ type: 'token', token });
    });
    watch(turnstile.failed, (failed) => {
        if (failed) post({ type: 'error', reason: 'script' });
    });
    watch(turnstile.errorCode, (code) => {
        if (code) post({ type: 'error', reason: 'widget', code });
    });

    return {
        dark,
        inApp,
        text,
        container: turnstile.container,
        failed: computed(() => metaFailed.value || turnstile.failed.value),
    };
}
