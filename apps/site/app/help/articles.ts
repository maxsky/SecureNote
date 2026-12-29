// 帮助文章的正文：每篇一个代码块，打开那一篇时才下载
import type { Locale } from '~/utils/locale';

const loaders = import.meta.glob<string>('../../content/help/*/*.md', { import: 'default' });

/** 文章的 HTML。内容来自仓库里的 Markdown，构建时转好（scripts/lib/help-content.mjs），可以直接放进页面 */
export function loadArticle(locale: Locale, slug: string): Promise<string> {
    const load = loaders[`../../content/help/${locale}/${slug}.md`];
    return load ? load() : Promise.reject(new Error(`no help article: ${locale}/${slug}`));
}
