// 官网用到的地址和版本号。
//
// 版本号和源代码的地址都取自仓库根目录的 package.json，构建时注入（nuxt.config.ts 的 vite.define），
// 和 Web 的设置 · 关于是同一个来源，发新版本时不用改这里。
import type { Locale } from './locale';
import { prereleaseOf } from './version';

declare const __APP_VERSION__: string;
declare const __SOURCE_URL__: string;

/** Web 版当前的版本号，例如 1.1.0-beta.1 */
export const APP_VERSION = __APP_VERSION__;

/** 带后缀的是预发布版本（发布候选、测试版），正式版是 null */
export const APP_PRERELEASE = prereleaseOf(APP_VERSION);

/** 仓库的地址 */
export const SOURCE_URL = __SOURCE_URL__;

/** 仓库在 GitHub 接口里的地址；仓库不在 GitHub 上时是 null */
const REPO_API = (() => {
    const url = new URL(SOURCE_URL);
    return url.hostname === 'github.com' ? `https://api.github.com/repos${url.pathname.replace(/\/$/, '')}` : null;
})();

/**
 * 仓库的星标数，页头的 Star 按钮旁边显示。这是官网唯一的站外请求（内容安全策略的 connect-src 只多放行这一个地址，
 * docs/19-decisions.md 的 D36）：不带 Cookie，整站的 Referrer-Policy 是 no-referrer。
 * 取不到（接口限流、断网）时是 null，只显示按钮、不显示数字。
 */
export async function fetchStars(): Promise<number | null> {
    if (!REPO_API) return null;
    try {
        const response = await fetch(REPO_API, {
            headers: { Accept: 'application/vnd.github+json' },
            credentials: 'omit',
            signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) return null;
        const count = ((await response.json()) as { stargazers_count?: unknown }).stargazers_count;
        return typeof count === 'number' && Number.isInteger(count) && count >= 0 ? count : null;
    } catch {
        return null;
    }
}

/** 仓库里的文件。HEAD 指向仓库的默认分支 */
const blob = (path: string) => `${SOURCE_URL}/blob/HEAD/${path}`;

export const LINKS = {
    /** 给仓库加星标的人 */
    stargazers: `${SOURCE_URL}/stargazers`,
    /** README 里的部署一节，按语言选英文或中文的 README（仓库首页显示的是中文的） */
    deploy: {
        en: `${blob('README.en.md')}#deploying`,
        'zh-CN': `${SOURCE_URL}#部署`,
    } satisfies Record<Locale, string>,
    changelog: blob('CHANGELOG.md'),
    roadmap: blob('docs/18-roadmap.md'),
    license: blob('LICENSE'),
};
