// `nuxt generate` 之后运行：
// 1. 网站图标：把 packages/shared/brand/icon.png（和 App 的启动图标、官网同一个笔尖）按内容的 hash 放进 _nuxt/，
//    页面里 nuxt.config.ts 写的占位 <link rel="icon" href="data:,"> 换成它，另加 apple-touch-icon；
// 2. 计算页面里内联脚本的哈希，生成 .output/public/_headers。
//
// Nuxt 的外壳页面里有两段内联脚本（导入映射、运行时配置），不放行的话页面是白屏。
// 它们的内容每次构建都会变，所以哈希不能写死，只能在构建后算（docs/14-web-client.md 第 7 节）。
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildHeadersFile, inlineScriptHashes } from './lib/headers.mjs';

const publicDir = resolve(import.meta.dirname, '../.output/public');

// 200.html 和 404.html 是 `nuxt generate` 顺带产出的，内联脚本与 index.html 相同；一并算上，不依赖这个巧合
const PAGES = ['index.html', '200.html', '404.html'];

if (!existsSync(join(publicDir, 'index.html'))) {
    console.error(`[postgenerate] ${join(publicDir, 'index.html')} not found; run nuxt generate first`);
    process.exit(1);
}

const iconContent = readFileSync(resolve(import.meta.dirname, '../../../packages/shared/brand/icon.png'));
const iconPath = `/_nuxt/${createHash('sha256').update(iconContent).digest('base64url').slice(0, 8)}.png`;
writeFileSync(join(publicDir, iconPath), iconContent);
const ICON_PLACEHOLDER = /<link rel="icon" href="data:,"[^>]*>/;
for (const page of PAGES) {
    const file = join(publicDir, page);
    if (!existsSync(file)) continue;
    const html = readFileSync(file, 'utf8');
    if (!ICON_PLACEHOLDER.test(html)) {
        console.error(`[postgenerate] ${page}: favicon placeholder not found; check app.head.link in nuxt.config.ts`);
        process.exit(1);
    }
    writeFileSync(
        file,
        html.replace(
            ICON_PLACEHOLDER,
            `<link rel="icon" type="image/png" href="${iconPath}"><link rel="apple-touch-icon" href="${iconPath}">`,
        ),
    );
}
console.log(`[postgenerate] favicon ${iconPath}`);

const hashes = new Set();
for (const page of PAGES) {
    const file = join(publicDir, page);
    if (!existsSync(file)) continue;
    for (const hash of inlineScriptHashes(readFileSync(file, 'utf8'))) hashes.add(hash);
}

if (hashes.size === 0) {
    // 没有内联脚本说明 Nuxt 的产物结构变了，需要人来看一眼，而不是悄悄生成一份可能不对的策略
    console.error('[postgenerate] no inline script found in index.html; the Nuxt output layout may have changed');
    process.exit(1);
}

writeFileSync(join(publicDir, '_headers'), buildHeadersFile(hashes));
console.log(`[postgenerate] wrote _headers with ${hashes.size} inline script hash(es) in script-src`);
