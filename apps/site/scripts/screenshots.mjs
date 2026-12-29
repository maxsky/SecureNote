// 给官网拍截图，看排版：英文和中文，桌面（1440）和手机（390），浅色和深色，首页、帮助首页和一篇文章，另加两个 404 页面。
// 截图放在 .screenshots/（不入库）。
//
// 用法：先 `yarn build`，在另一个终端 `yarn preview`（wrangler dev，和线上一样带上 _headers 和 404 的处理），
// 再 `yarn screenshots [地址]`，地址默认是 http://localhost:8790。
//
// 同时检查（scripts/lib/page-checks.mjs）：浏览器控制台没有报错（被内容安全策略拦下的资源会在这里报出来）、
// 除了 GitHub 的接口（页头的星标数）和 Cloudflare Web Analytics（线上才有，Cloudflare 插入的）没有发往站外的请求，
// 以及找不到的地址返回 404。有问题时以非零状态退出。截图的图片预览另有 scripts/lightbox.mjs 检查。
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { scrollThrough, watchPage } from './lib/page-checks.mjs';

const base = (process.argv[2] ?? 'http://localhost:8790').replace(/\/$/, '');
const outDir = resolve(import.meta.dirname, '../.screenshots');
mkdirSync(outDir, { recursive: true });

const PAGES = [
    { name: 'en', path: '/', status: 200 },
    { name: 'zh', path: '/zh/', status: 200 },
    { name: 'en-help', path: '/help/', status: 200 },
    { name: 'zh-help', path: '/zh/help/', status: 200 },
    { name: 'en-help-access', path: '/help/access/', status: 200 },
    { name: 'zh-help-access', path: '/zh/help/access/', status: 200 },
];
const NOT_FOUND = [
    { name: 'en-404', path: '/no-such-page', status: 404 },
    { name: 'zh-404', path: '/zh/no-such-page', status: 404 },
];
const VIEWPORTS = {
    desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const THEMES = /** @type {const} */ (['light', 'dark']);

/** @type {string[]} */
const problems = [];
const browser = await chromium.launch();

/**
 * @param {{ name: string; path: string; status: number }} page
 * @param {keyof typeof VIEWPORTS} device
 * @param {'light' | 'dark'} theme
 */
async function shoot(page, device, theme) {
    const context = await browser.newContext({ ...VIEWPORTS[device], colorScheme: theme });
    const tab = await context.newPage();
    const label = `${page.name}-${device}-${theme}`;
    watchPage(tab, label, base, problems);
    const response = await tab.goto(`${base}${page.path}`, { waitUntil: 'networkidle' });
    if (response?.status() !== page.status) {
        problems.push(`${label}: expected status ${page.status}, got ${response?.status()}`);
    }
    await scrollThrough(tab);
    const file = `${outDir}/${label}.png`;
    await tab.screenshot({ path: file, fullPage: true });
    console.log(file);
    await context.close();
}

for (const page of PAGES) {
    for (const device of /** @type {const} */ (['desktop', 'phone'])) {
        for (const theme of THEMES) await shoot(page, device, theme);
    }
}
for (const page of NOT_FOUND) await shoot(page, 'desktop', 'light');

await browser.close();

if (problems.length > 0) {
    console.error(`\n${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
    process.exit(1);
}
console.log('\nno console errors, no requests to other origins, status codes as expected');
