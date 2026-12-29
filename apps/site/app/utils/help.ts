// 帮助中心的目录：有哪些分组、每组有哪些文章、按什么顺序。文章在 content/help/<语言>/<slug>.md，每种语言都要有
//（scripts/lib/help-content.mjs 构建时检查）。分组的名字在 texts/ 里，文章的标题在文章自己里面。
// 构建后的脚本也用 Node 直接运行这个文件，只能用 import type。
import type { Locale } from './locale';

export const HELP_GROUPS = [
    { id: 'start', pages: ['intro', 'deploy', 'install-app'] },
    { id: 'notes', pages: ['editor', 'media', 'organize', 'share'] },
    { id: 'vault', pages: ['vault', 'vault-recovery'] },
    { id: 'otp', pages: ['authenticator', 'authenticator-accounts', 'authenticator-transfer'] },
    { id: 'app', pages: ['app-sync', 'app-lock', 'app-update'] },
    { id: 'security', pages: ['sign-in', 'human-check', 'access-setup', 'access'] },
    {
        id: 'maintain',
        pages: [
            'attachments',
            'custom-domain',
            'limits',
            'notifications',
            'upgrade',
            'backup',
            'forgot-password',
            'delete',
        ],
    },
] as const;

export type HelpGroupId = (typeof HELP_GROUPS)[number]['id'];

/** 全部文章，按目录的顺序 */
export const HELP_SLUGS: readonly string[] = HELP_GROUPS.flatMap((group) => group.pages);

/** 每种语言帮助首页的路径。文章的地址是它后面接 slug；App 和桌面版链到 access，那个 slug 不能改 */
export const HELP_HOME: Record<Locale, string> = { en: '/help/', 'zh-CN': '/zh/help/' };

/** 文章的路径，不给 slug 是帮助首页 */
export function helpPath(locale: Locale, slug?: string): string {
    return slug === undefined ? HELP_HOME[locale] : `${HELP_HOME[locale]}${slug}/`;
}

/** 是帮助的页面时，换成另一种语言的同一页；不是时返回 null */
export function helpPathInLocale(path: string, locale: Locale): string | null {
    const [, slug] = /^(?:\/zh)?\/help(?:\/([\w-]+))?\/?$/.exec(path) ?? [null];
    if (slug === null) return null;
    if (slug === undefined) return helpPath(locale);
    return HELP_SLUGS.includes(slug) ? helpPath(locale, slug) : null;
}
