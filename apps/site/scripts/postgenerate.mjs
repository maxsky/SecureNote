// `nuxt generate` 之后运行，把 .output/public 整理成能直接上线的样子：
//
// 1. 分享卡片的图片（每种语言一张，scripts/og-image.mjs 生成）和站点图标放进 _nuxt/，文件名是内容的 hash
//    （前端不引用它们，不经过 Vite）。
// 2. 从 Nuxt 生成的单页应用外壳（200.html）做出各个入口页面，各自带上 <html lang> 和 <head>（scripts/lib/head.mjs）：
//    index.html（英文）、zh/index.html（中文）、两种语言的帮助（help/、zh/help/ 下面）、404.html（找不到的地址，wrangler.jsonc 的 not_found_handling）。
//    200.html 用完删掉。再写出 robots.txt 和 sitemap.xml。
// 3. Android App 的 APK：按 app/data/android.json 放进 _nuxt/，在 Workers Builds 里从 GitHub 的发布页取（scripts/lib/apk.mjs）。
// 4. 检查产物的文件名只有 hash 和后缀（D32）。名字是约定好的几个文件除外：入口页面、_headers、robots.txt、sitemap.xml。
// 5. 算出入口页面里内联脚本的哈希，生成 _headers（内容安全策略等，scripts/lib/headers.mjs；APK 下载时的文件名）。
//
// scripts/lib/head.mjs 直接导入 app/texts 下的 .ts 文件，靠 Node 自己去掉类型注解。
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { helpPath } from '../app/utils/help.ts';
import { inlineScriptHashes } from '../../web/scripts/lib/headers.mjs';
import { placeApks } from './lib/apk.mjs';
import { helpHead, landingHead, notFoundHead, robotsTxt, sitemapXml, withHead } from './lib/head.mjs';
import { buildHeadersFile } from './lib/headers.mjs';
import { readHelp } from './lib/help-content.mjs';

/** @typedef {import('../app/utils/locale.ts').Locale} Locale */
/** @typedef {import('./lib/help-content.mjs').HelpPage} HelpPage */

const siteDir = resolve(import.meta.dirname, '..');
const publicDir = join(siteDir, '.output/public');

/** 构建出来的资源：_nuxt/ 下面，文件名只有 hash 和后缀 */
const HASHED_ASSET = /^_nuxt\/[\w-]+\.[a-z0-9]+$/;

/** @param {string} message @returns {never} */
function fail(message) {
    console.error(`[postgenerate] ${message}`);
    process.exit(1);
}

/** @param {string} source 相对于 apps/site 的路径 @returns {string} 站内的地址 */
function emitHashed(source) {
    const content = readFileSync(join(siteDir, source));
    const name = `_nuxt/${createHash('sha256').update(content).digest('base64url').slice(0, 8)}${extname(source)}`;
    writeFileSync(join(publicDir, name), content);
    return `/${name}`;
}

// 外壳取 200.html：index.html 会被 / 和 /index.html 两个路由同时写，两份长度不同时文件末尾会多出半截内容
const shellFile = join(publicDir, '200.html');
if (!existsSync(shellFile)) fail(`${shellFile} not found; run nuxt generate first`);
const shell = readFileSync(shellFile, 'utf8');
if (!shell.trimEnd().endsWith('</html>')) fail(`${shellFile} does not end with </html>`);

// 1. 图片
// 网站图标：和 App 的启动图标同一个笔尖（packages/shared/brand）
const icon = emitHashed('../../packages/shared/brand/icon.png');
const ogImage = { en: emitHashed('app/assets/og-en.png'), 'zh-CN': emitHashed('app/assets/og-zh.png') };

// 2. 入口页面
/** @type {Record<string, [string, string]>} 页面 → [语言, <head> 里加的标签] */
const PAGES = {
    'index.html': ['en', landingHead('en', { ogImage: ogImage.en, icon })],
    'zh/index.html': ['zh-CN', landingHead('zh-CN', { ogImage: ogImage['zh-CN'], icon })],
    '404.html': ['en', notFoundHead({ icon })],
};
for (const [locale, pages] of /** @type {[Locale, Record<string, HelpPage>][]} */ (Object.entries(readHelp()))) {
    const file = (/** @type {string} */ path) => `${path.slice(1)}index.html`;
    PAGES[file(helpPath(locale))] = [locale, helpHead(locale, { icon })];
    for (const [slug, { title, description }] of Object.entries(pages)) {
        PAGES[file(helpPath(locale, slug))] = [locale, helpHead(locale, { icon }, { slug, title, description })];
    }
}
for (const [page, [lang, tags]] of Object.entries(PAGES)) {
    mkdirSync(dirname(join(publicDir, page)), { recursive: true });
    writeFileSync(join(publicDir, page), withHead(shell, lang, tags));
}
rmSync(join(publicDir, '200.html'), { force: true });
writeFileSync(join(publicDir, 'robots.txt'), robotsTxt());
writeFileSync(join(publicDir, 'sitemap.xml'), sitemapXml());

// 3. APK
const apks = await placeApks(publicDir, fail);

// 4. 文件名
/** 名字由托管方或惯例规定、不带 hash 的文件 */
const FIXED_NAMES = new Set([...Object.keys(PAGES), '_headers', 'robots.txt', 'sitemap.xml']);
const files = readdirSync(publicDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(publicDir, join(entry.parentPath, entry.name)).split('\\').join('/'));
const unexpected = files.filter((file) => !FIXED_NAMES.has(file) && !HASHED_ASSET.test(file));
if (unexpected.length > 0) {
    fail(`only hash + extension is allowed for built files, found:\n  ${unexpected.join('\n  ')}`);
}

// 5. _headers
const hashes = new Set();
for (const page of Object.keys(PAGES)) {
    for (const hash of inlineScriptHashes(readFileSync(join(publicDir, page), 'utf8'))) hashes.add(hash);
}
if (hashes.size === 0) fail('no inline script found in index.html; the Nuxt output layout may have changed');
// 给 Cloudflare 插入的「JavaScript 检测」脚本用的 nonce，每次构建随机生成（scripts/lib/headers.mjs）
writeFileSync(join(publicDir, '_headers'), buildHeadersFile(hashes, randomBytes(18).toString('base64'), apks));

console.log(
    `[postgenerate] wrote ${Object.keys(PAGES).join(', ')}, robots.txt, sitemap.xml, the share images and icon`,
);
console.log(`[postgenerate] wrote _headers with ${hashes.size} inline script hash(es) in script-src`);
