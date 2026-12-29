// 官网的语言：英文（默认，在 /）和简体中文（在 /zh/），和仓库的 README 一样英文是默认的。
// 语言由地址决定，不看浏览器的语言、不跳转：每种语言是一组独立的页面，搜索引擎各收各的。

export type Locale = 'en' | 'zh-CN';

/** 每种语言首页的路径 */
export const HOME_PATH: Record<Locale, string> = { en: '/', 'zh-CN': '/zh/' };

/** Open Graph 的语言写法（下划线） */
export const OG_LOCALE: Record<Locale, string> = { en: 'en_US', 'zh-CN': 'zh_CN' };

/** /zh 和 /zh/ 下面的页面是中文，其余是英文。找不到的地址（404 页面）也按这个规则 */
export function localeOfPath(path: string): Locale {
    return path === '/zh' || path.startsWith('/zh/') ? 'zh-CN' : 'en';
}

/** 另一种语言（语言切换按钮用） */
export function otherLocale(locale: Locale): Locale {
    return locale === 'en' ? 'zh-CN' : 'en';
}

/**
 * 英文版文案的类型：和中文版的结构一模一样，只是把字面量放宽成 string。
 * 中文版多一条、少一条、函数的参数不一样，英文版都编译不过。和 apps/web/app/utils/helper/locale.ts 的同名类型一样
 */
export type Translation<T> = T extends string
    ? string
    : T extends (...args: infer A) => infer R
      ? (...args: A) => Translation<R>
      : T extends object
        ? { readonly [K in keyof T]: Translation<T[K]> }
        : T;
