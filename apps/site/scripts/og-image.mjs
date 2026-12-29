// 分享卡片（Open Graph 的图片，1200×630），中英文各一张：app/assets/og-en.png、app/assets/og-zh.png。
// 左边是图标、名字、标题和一句话，右边是这种语言的桌面截图（app/assets/screenshots/<en|zh>/diagrams.webp）。
// 文字取 app/texts 里的那一份：标题是 meta.title 去掉前面的「SecureNote：」（首字母大写），那一句是 hero.subtitle 的第一句。
// postgenerate.mjs 按内容 hash 命名放进产物，每种语言的入口页面用自己的那张。
//
// 用法：`yarn og-image`（截图换了、标题改了之后重新生成）。用 Playwright 的 Chromium 渲染，字体是系统自带的，和官网一样。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import en from '../app/texts/en.ts';
import zh from '../app/texts/zh-CN.ts';

const siteDir = resolve(import.meta.dirname, '..');
const BRAND = '#2F6FED';
const FONT =
    "'Helvetica Neue', Helvetica, Arial, system-ui, -apple-system, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif";

/** @param {string} file 相对于 apps/site @param {string} mime */
const dataUrl = (file, mime) => `data:${mime};base64,${readFileSync(resolve(siteDir, file)).toString('base64')}`;
/** @param {string} value */
const escape = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CARDS = [
    { texts: en, lang: 'en', dir: 'en', target: 'app/assets/og-en.png' },
    { texts: zh, lang: 'zh-CN', dir: 'zh', target: 'app/assets/og-zh.png' },
];

/** @param {(typeof CARDS)[number]} card */
function html(card) {
    // 英文的标题在冒号后面是小写开头，单独放的时候改成大写
    const rest = card.texts.meta.title.replace(/^SecureNote[:：]\s*/, '');
    const title = rest.charAt(0).toUpperCase() + rest.slice(1);
    const tagline = /^.+?[.。]/.exec(card.texts.hero.subtitle)?.[0] ?? '';
    return `<!doctype html>
<html lang="${card.lang}">
<head>
<meta charset="utf-8">
<style>
    * { box-sizing: border-box; margin: 0; }
    body { width: 1200px; height: 630px; overflow: hidden; background: #fff; color: #1f2329; font-family: ${FONT}; }
    .rule { position: absolute; left: 72px; right: 0; top: 72px; border-top: 1px solid #e5e7eb; }
    .text { position: absolute; left: 72px; top: 104px; width: 500px; height: 454px; display: flex; flex-direction: column; }
    .brand { display: flex; align-items: center; gap: 14px; font-size: 30px; font-weight: 700; letter-spacing: -0.01em; }
    .brand img { width: 40px; height: 40px; }
    h1 { margin-top: 56px; font-size: ${card.lang === 'en' ? 54 : 52}px; line-height: 1.16; font-weight: 700; letter-spacing: -0.02em; }
    p { margin-top: 28px; font-size: 26px; line-height: 1.4; color: #5c6370; }
    .bar { margin-top: auto; width: 72px; height: 6px; background: ${BRAND}; }
    .shot { position: absolute; left: 640px; top: 104px; width: 764px; height: 478px; border: 1px solid #d9dce1; border-radius: 6px; overflow: hidden; }
    .shot img { width: 764px; height: 478px; display: block; }
</style>
</head>
<body>
    <div class="rule"></div>
    <div class="text">
        <div class="brand"><img src="${dataUrl('../../packages/shared/brand/icon.png', 'image/png')}" alt="">SecureNote</div>
        <h1>${escape(title)}</h1>
        <p>${escape(tagline)}</p>
        <div class="bar"></div>
    </div>
    <div class="shot"><img src="${dataUrl(`app/assets/screenshots/${card.dir}/diagrams.webp`, 'image/webp')}" alt=""></div>
</body>
</html>`;
}

const browser = await chromium.launch();
try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    for (const card of CARDS) {
        await page.setContent(html(card), { waitUntil: 'load' });
        const target = resolve(siteDir, card.target);
        await page.screenshot({ path: target });
        console.log(`[og-image] ${target}`);
    }
} finally {
    await browser.close();
}
