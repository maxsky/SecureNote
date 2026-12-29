// 给搜索引擎和分享卡片看的静态内容：入口 HTML 的 <head>（标题、描述、规范地址、hreflang、分享卡片、站点图标），
// 以及 robots.txt 和 sitemap.xml。只有纯函数，读写文件在 scripts/postgenerate.mjs 里。
//
// 官网是单页应用，正文由前端渲染；这些写成静态的，不执行脚本的抓取器（分享卡片、搜索引擎）也拿得到。
// 文案取 app/texts 里的那一份：Node 直接运行 .ts（默认去掉类型），那几个文件只用到能直接去掉的类型写法。
import en from '../../app/texts/en.ts';
import zh from '../../app/texts/zh-CN.ts';
import { HELP_SLUGS, helpPath } from '../../app/utils/help.ts';
import { HOME_PATH, OG_LOCALE, otherLocale } from '../../app/utils/locale.ts';

/** 官网的地址（wrangler.jsonc 里的自定义域名）。规范地址、hreflang、sitemap 和分享卡片的图片都要写完整的地址 */
export const SITE_ORIGIN = 'https://securenote.maxsky.cc';

const TEXTS = { en, 'zh-CN': zh };

/** @typedef {Record<import('../../app/utils/locale.ts').Locale, string>} LocalePaths 一个页面在各种语言里的路径 */

/**
 * 帮助的一页，不给 slug 是帮助首页
 * @param {string} [slug]
 * @returns {LocalePaths}
 */
const helpPaths = (slug) => ({ en: helpPath('en', slug), 'zh-CN': helpPath('zh-CN', slug) });

/**
 * 语言版本的互链：两种语言互相指向，x-default 是英文版。入口页的 <head> 和 sitemap.xml 用同一份
 * @param {LocalePaths} paths
 */
const alternates = (paths) => [
    { hreflang: 'en', href: `${SITE_ORIGIN}${paths.en}` },
    { hreflang: 'zh-CN', href: `${SITE_ORIGIN}${paths['zh-CN']}` },
    { hreflang: 'x-default', href: `${SITE_ORIGIN}${paths.en}` },
];

/** @param {LocalePaths} paths */
const alternateTags = (paths) =>
    alternates(paths).map(({ hreflang, href }) => `<link rel="alternate" hreflang="${hreflang}" href="${href}">`);

/** @param {string} value */
const escape = (value) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** @param {'name' | 'property'} attribute @param {string} key @param {string} content */
const meta = (attribute, key, content) => `<meta ${attribute}="${key}" content="${escape(content)}">`;

/** @param {string} icon 站内的地址 */
const iconLinks = (icon) => [
    `<link rel="icon" type="image/png" href="${icon}">`,
    `<link rel="apple-touch-icon" href="${icon}">`,
];

/**
 * 首页的 <head> 标签。
 *
 * @param {import('../../app/utils/locale.ts').Locale} locale
 * @param {{ ogImage: string; icon: string }} assets 站内的地址（/_nuxt/…）。分享卡片的图片是这种语言的那张
 * @returns {string}
 */
export function landingHead(locale, assets) {
    const t = TEXTS[locale].meta;
    const url = `${SITE_ORIGIN}${HOME_PATH[locale]}`;
    return [
        `<title>${escape(t.title)}</title>`,
        meta('name', 'description', t.description),
        `<link rel="canonical" href="${url}">`,
        ...alternateTags(HOME_PATH),
        ...iconLinks(assets.icon),
        meta('property', 'og:type', 'website'),
        meta('property', 'og:site_name', 'SecureNote'),
        meta('property', 'og:url', url),
        meta('property', 'og:title', t.title),
        meta('property', 'og:description', t.description),
        meta('property', 'og:image', `${SITE_ORIGIN}${assets.ogImage}`),
        meta('property', 'og:image:width', '1200'),
        meta('property', 'og:image:height', '630'),
        meta('property', 'og:image:alt', t.imageAlt),
        meta('property', 'og:locale', OG_LOCALE[locale]),
        meta('property', 'og:locale:alternate', OG_LOCALE[otherLocale(locale)]),
        meta('name', 'twitter:card', 'summary_large_image'),
    ].join('');
}

/**
 * 帮助页面的 <head> 标签。
 *
 * @param {import('../../app/utils/locale.ts').Locale} locale
 * @param {{ icon: string }} assets
 * @param {{ slug: string; title: string; description: string }} [page] 不给是帮助首页
 * @returns {string}
 */
export function helpHead(locale, assets, page) {
    const t = TEXTS[locale].help;
    return [
        `<title>${escape(page ? t.pageTitle(page.title) : t.metaTitle)}</title>`,
        meta('name', 'description', page?.description ?? t.description),
        `<link rel="canonical" href="${SITE_ORIGIN}${helpPath(locale, page?.slug)}">`,
        ...alternateTags(helpPaths(page?.slug)),
        ...iconLinks(assets.icon),
    ].join('');
}

/**
 * 404 页面的 <head> 标签。中英文共用一份 404.html，前端按地址换成对应语言的标题。
 *
 * @param {{ icon: string }} assets
 * @returns {string}
 */
export function notFoundHead(assets) {
    return [
        `<title>${escape(en.notFound.metaTitle)}</title>`,
        meta('name', 'robots', 'noindex'),
        ...iconLinks(assets.icon),
    ].join('');
}

/**
 * robots.txt：允许抓取全部页面，最后一行指向 sitemap.xml。
 *
 * @returns {string}
 */
export function robotsTxt() {
    return `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
}

/**
 * sitemap.xml：首页和帮助的全部页面，两种语言，每一条都用 xhtml:link 标出全部语言版本（和入口页 <head> 里的 hreflang 一致）。
 *
 * @returns {string}
 */
export function sitemapXml() {
    const urls = [HOME_PATH, helpPaths(), ...HELP_SLUGS.map((slug) => helpPaths(slug))]
        .flatMap((paths) => {
            const links = alternates(paths)
                .map(({ hreflang, href }) => `    <xhtml:link rel="alternate" hreflang="${hreflang}" href="${href}"/>`)
                .join('\n');
            return Object.values(paths).map(
                (path) => `  <url>\n    <loc>${SITE_ORIGIN}${path}</loc>\n${links}\n  </url>`,
            );
        })
        .join('\n');
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
        urls,
        '</urlset>',
        '',
    ].join('\n');
}

/**
 * 把标签放进单页应用外壳的 <head> 末尾，并设好 <html lang>。
 *
 * @param {string} shell Nuxt 生成的 index.html
 * @param {string} lang
 * @param {string} tags
 * @returns {string}
 */
export function withHead(shell, lang, tags) {
    if (!/<html[^>]*>/.test(shell) || !shell.includes('</head>')) {
        throw new Error('the SPA shell has no <html> or </head>; the Nuxt output layout may have changed');
    }
    return shell.replace(/<html[^>]*>/, `<html lang="${lang}">`).replace('</head>', `${tags}</head>`);
}
