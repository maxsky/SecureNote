// 把 icon.svg 渲染成 icon.png（网站图标、apple-touch-icon、分享卡片上的标志）：Playwright 的 Chromium 截图，180×180，透明底。
// 用法（仓库根目录）：node packages/shared/brand/render.mjs。icon.svg 由 apps/mobile/tool/launcher_icons.py --brand 生成
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const SIZE = 180;
const dir = import.meta.dirname;
const svg = readFileSync(resolve(dir, 'icon.svg'), 'utf8').replace('<svg ', `<svg width="${SIZE}" height="${SIZE}" `);

const browser = await chromium.launch();
try {
    const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`);
    await page.screenshot({
        path: resolve(dir, 'icon.png'),
        omitBackground: true,
        clip: { x: 0, y: 0, width: SIZE, height: SIZE },
    });
} finally {
    await browser.close();
}
console.log(`[brand] wrote icon.png (${SIZE}x${SIZE})`);
