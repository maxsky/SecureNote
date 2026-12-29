// 帮助中心的文章：读 content/help/<语言>/<slug>.md，转成网页用的 HTML。构建时用（modules/help-content.ts、
// scripts/postgenerate.mjs），浏览器里不解析 Markdown。
//
// 文章的写法：开头是只有 description 一项的 front matter，然后一个一级标题（文章的标题），再是正文。
// 文章之间用相对的 .md 链接互相引用，在 GitHub 上也点得开；这里改成官网的地址。
// 截图用相对路径引用 app/assets/screenshots/ 里的，HTML 里先放占位符，由 modules/help-content.ts 换成构建后的地址。
// 写错的（少一种语言、不在目录里、链接指到不存在的文章或小节）直接报错，构建停下来。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Marked } from 'marked';
import { highlightCode } from './help-highlight.mjs';
import { HELP_SLUGS, helpPath } from '../../app/utils/help.ts';

/** @typedef {import('../../app/utils/locale.ts').Locale} Locale */
/** @typedef {{ title: string; description: string; sections: { anchor: string; title: string }[]; html: string; images: string[] }} HelpPage */

export const HELP_DIR = resolve(import.meta.dirname, '../../content/help');

const SCREENSHOTS = resolve(import.meta.dirname, '../../app/assets/screenshots') + '/';

/** 第几张截图的占位符，换成 src 和宽高 @param {number} index */
export const imagePlaceholder = (index) => `data-help-image="${index}"`;

/** @type {readonly Locale[]} */
const LOCALES = ['en', 'zh-CN'];

/**
 * 小节标题的锚点，和 GitHub 的规则一致：小写、去掉标点、空格换成短横线。
 * @param {string} text
 */
const anchorOf = (text) =>
    text
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .replace(/\s/g, '-');

/**
 * 链接、加粗、行内代码和紧挨着的文字之间补一个空格。挨着标点、已经有空格的不补。
 * @param {string} html
 */
export const spaceInline = (html) =>
    html
        .replace(/(?<=[\p{L}\p{N}])(?=<(?:a |strong>|code>))/gu, ' ')
        .replace(/(?<=<\/(?:a|strong|code)>)(?=[\p{L}\p{N}])/gu, ' ');

/** @param {string} text */
const escapeAttribute = (text) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * @param {string} source 文章的 Markdown
 * @param {Locale} locale
 * @param {string} slug
 * @returns {HelpPage & { anchors: Set<string>; links: { slug: string; anchor: string }[] }}
 */
export function parseHelpPage(source, locale, slug) {
    const name = `content/help/${locale}/${slug}.md`;
    const match = /^---\ndescription: (.+)\n---\n+# (.+)\n([\s\S]*)$/.exec(source);
    if (!match) throw new Error(`${name}: expected front matter with a description, then a level-1 heading`);
    const [, description = '', title = '', body = ''] = match;

    /** @type {Set<string>} */
    const anchors = new Set();
    /** @type {{ slug: string; anchor: string }[]} */
    const links = [];
    /** @type {HelpPage['sections']} */
    const sections = [];
    /** @type {string[]} */
    const images = [];
    const marked = new Marked({
        gfm: true,
        async: false,
        renderer: {
            heading({ tokens, depth, text }) {
                const anchor = anchorOf(text);
                if (anchors.has(anchor)) throw new Error(`${name}: duplicate heading "${text}"`);
                anchors.add(anchor);
                if (depth === 2) sections.push({ anchor, title: text });
                return `<h${depth} id="${escapeAttribute(anchor)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
            },
            code({ text, lang }) {
                return `<pre><code>${highlightCode(text, lang)}\n</code></pre>\n`;
            },
            image({ href, text }) {
                const file = resolve(HELP_DIR, locale, href);
                if (!file.startsWith(SCREENSHOTS) || !file.endsWith('.webp') || !existsSync(file) || !text) {
                    throw new Error(`${name}: ${href} must be an existing screenshot with alt text`);
                }
                images.push(file);
                return `<img ${imagePlaceholder(images.length - 1)} alt="${escapeAttribute(text)}" loading="lazy">`;
            },
            link({ href, tokens }) {
                const label = this.parser.parseInline(tokens);
                const internal = /^(?:([\w-]+)\.md)?(?:#(.+))?$/.exec(href);
                if (internal) {
                    const target = internal[1] ?? slug;
                    const anchor = internal[2] === undefined ? '' : decodeURIComponent(internal[2]);
                    links.push({ slug: target, anchor });
                    const path = internal[1] === undefined ? '' : helpPath(locale, target);
                    return `<a href="${escapeAttribute(path + (anchor && `#${anchor}`))}">${label}</a>`;
                }
                if (!href.startsWith('https://')) throw new Error(`${name}: unsupported link ${href}`);
                return `<a href="${escapeAttribute(href)}">${label}</a>`;
            },
        },
        hooks: {
            // 宽表格在自己的框里横向滚动，不撑宽页面
            postprocess: (html) =>
                spaceInline(html)
                    .replaceAll('<table>', '<div class="help-table"><table>')
                    .replaceAll('</table>', '</table></div>'),
        },
    });
    const html = /** @type {string} */ (marked.parse(body));
    return { title, description, sections, html, images, anchors, links };
}

/**
 * 读全部文章并检查。
 * @returns {Record<Locale, Record<string, HelpPage>>}
 */
export function readHelp() {
    /** @type {Record<Locale, Record<string, HelpPage>>} */
    const result = { en: {}, 'zh-CN': {} };
    for (const locale of LOCALES) {
        const dir = join(HELP_DIR, locale);
        const files = readdirSync(dir)
            .filter((file) => file.endsWith('.md'))
            .map((file) => file.slice(0, -3));
        const missing = HELP_SLUGS.filter((slug) => !files.includes(slug));
        const unlisted = files.filter((slug) => !HELP_SLUGS.includes(slug));
        if (missing.length > 0) throw new Error(`content/help/${locale}: missing ${missing.join(', ')}`);
        if (unlisted.length > 0) {
            throw new Error(`content/help/${locale}: not listed in app/utils/help.ts: ${unlisted.join(', ')}`);
        }
        const pages = Object.fromEntries(
            HELP_SLUGS.map((slug) => [
                slug,
                parseHelpPage(readFileSync(join(dir, `${slug}.md`), 'utf8'), locale, slug),
            ]),
        );
        for (const [slug, page] of Object.entries(pages)) {
            for (const link of page.links) {
                const target = pages[link.slug];
                if (!target || (link.anchor && !target.anchors.has(link.anchor))) {
                    throw new Error(`content/help/${locale}/${slug}.md: broken link to ${link.slug}.md#${link.anchor}`);
                }
            }
            result[locale][slug] = {
                title: page.title,
                description: page.description,
                sections: page.sections,
                html: page.html,
                images: page.images,
            };
        }
    }
    return result;
}
