// 界面语言：只有中文（zh-CN）和英文（en）。
//
// 语言在页面载入时定下来，之后不变：切换语言就是记下新的语言、重新载入页面（docs/14-web-client.md 第 10 节）。
// 所以各功能的文案可以在载入时直接挑一份，不需要做成响应式。
//
// 定语言的顺序：本机记下的（登录后以服务器上的偏好为准，记到本机）→ 浏览器的语言 → 英文。

export type Locale = 'zh-CN' | 'en';

export const LOCALES: readonly Locale[] = ['zh-CN', 'en'];

/** 每种语言用它自己的文字写的名字，给语言的选择框用 */
export const LOCALE_NAMES: Record<Locale, string> = { 'zh-CN': '简体中文', en: 'English' };

const STORAGE_KEY = 'securenote-locale';

export const isLocale = (value: unknown): value is Locale => value === 'zh-CN' || value === 'en';

/** 浏览器的语言偏好里第一个能对上的：中文的任何一种都算中文，英文的任何一种都算英文；都对不上用英文 */
export function localeFromBrowser(languages: readonly string[]): Locale {
    for (const tag of languages) {
        const lower = tag.toLowerCase();
        if (lower === 'zh' || lower.startsWith('zh-')) return 'zh-CN';
        if (lower === 'en' || lower.startsWith('en-')) return 'en';
    }
    return 'en';
}

/** 在 vitest 里跑：它设置了环境变量 VITEST。浏览器里没有 process，取不到就不是 */
function runningUnitTests(): boolean {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    return env?.VITEST !== undefined;
}

function detect(): Locale {
    // 单元测试（vitest）一律中文，和测试里断言的文案一致；英文的文案由测试直接导入英文版来测。
    // Node 自带 navigator，语言是系统的（常常是英文），不能拿它来判断
    if (runningUnitTests()) return 'zh-CN';
    try {
        const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
        if (isLocale(saved)) return saved;
    } catch {
        // 存储被禁用（隐私模式之类）
    }
    if (typeof navigator === 'undefined') return 'zh-CN';
    return localeFromBrowser(navigator.languages?.length ? navigator.languages : [navigator.language]);
}

/** 这次页面载入用的语言 */
export const currentLocale: Locale = detect();

/** 按这次的语言挑一份（文案、界面库的语言包、日期格式……） */
export function pickLocale<T>(table: Record<Locale, T>): T {
    return table[currentLocale];
}

/** 记到本机：登录之前的页面、下次打开时用它 */
export function rememberLocale(locale: Locale): void {
    try {
        globalThis.localStorage?.setItem(STORAGE_KEY, locale);
    } catch {
        // 记不住就算了，下次按浏览器的语言
    }
}

/** 换一种语言：记下来，重新载入页面 */
export function switchLocale(locale: Locale): void {
    rememberLocale(locale);
    if (locale !== currentLocale) window.location.reload();
}

/**
 * 英文版文案的类型：和中文版的结构一模一样，只是把字面量放宽成 string。
 * 中文版多一条、少一条、函数的参数不一样，英文版都编译不过。
 */
export type Translation<T> = T extends string
    ? string
    : T extends (...args: infer A) => infer R
      ? (...args: A) => Translation<R>
      : // 对象、数组、元组都走这里：映射类型作用在元组上仍然是同样长度的元组
        T extends object
        ? { readonly [K in keyof T]: Translation<T[K]> }
        : T;
