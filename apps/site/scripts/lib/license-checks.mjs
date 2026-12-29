// 页脚「开源许可」的检查（scripts/lightbox.mjs 调用），顺带拍几张打开时的样子：
// - 清单的代码块打开时才下载，文件名只有 hash；
// - 中英文的标题和说明对；手机上弹窗不超出屏幕；打开后焦点在弹窗上；Esc、关闭按钮都能关，关闭后焦点回到页脚的按钮；
// - 列出的库和产物里打包的一致：官网的运行时依赖都在、版本和 package.json 里钉的一样（Vue 的代码在 @vue/* 里，
//   vue 这个包只是转出 @vue/runtime-dom，不单独列），开发依赖一个都不在，每个库的这个版本在 node_modules 里确实有；
// - 点开 PhotoSwipe 一行，看到它的许可全文。
import { globSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import en from '../../app/texts/en.ts';
import zh from '../../app/texts/zh-CN.ts';
import { watchPage } from './page-checks.mjs';

const siteDir = resolve(import.meta.dirname, '../..');
const repoRoot = resolve(siteDir, '../..');
const manifest = /** @type {{ dependencies: Record<string, string>; devDependencies: Record<string, string> }} */ (
    JSON.parse(readFileSync(join(siteDir, 'package.json'), 'utf8'))
);

/** 运行时依赖在清单里叫什么：vue 的代码在 @vue/runtime-core 等里面；@vueuse/nuxt 是 Nuxt 的模块，只在构建时用 */
const LISTED_AS = { vue: '@vue/runtime-core', '@vueuse/nuxt': null };
/** 页脚的按钮、弹窗、一行（components/SiteFooter.vue、LicensesDialog.vue） */
const OPEN = '[data-testid="licenses-open"]';
const DIALOG = '[data-testid="licenses"]';
const ROW = '[data-testid="license-row"]';
/** 只有 hash 和后缀的脚本 */
const HASHED_SCRIPT = /^\/_nuxt\/[\w-]{8}\.js$/;

/**
 * @typedef {object} LicenseCheckOptions
 * @property {import('@playwright/test').Browser} browser
 * @property {string} base 站点的地址
 * @property {string} outDir 截图放在这里
 * @property {string[]} problems 发现的问题追加到这里
 */

/**
 * 这个版本的包在 node_modules 里有没有（顶层的，或者装在别的包下面的）
 * @param {string} name
 * @param {string} version
 */
function installed(name, version) {
    const patterns = [`node_modules/${name}/package.json`, `node_modules/**/node_modules/${name}/package.json`];
    return [repoRoot, siteDir].some((cwd) =>
        globSync(patterns, { cwd }).some(
            (file) => JSON.parse(readFileSync(join(cwd, file), 'utf8')).version === version,
        ),
    );
}

/**
 * 弹窗里的标题、说明、每一行的名字和「版本 · 许可证」
 * @param {import('@playwright/test').Page} tab
 */
function readDialog(tab) {
    return tab.evaluate(([dialogQuery, rowQuery]) => {
        const dialog = document.querySelector(dialogQuery);
        const box = dialog?.getBoundingClientRect();
        return {
            title: dialog?.querySelector('.n-card-header__main')?.textContent?.trim() ?? '',
            intro: dialog?.querySelector('.n-card-content .n-text')?.textContent?.trim() ?? '',
            inViewport: box !== undefined && box.top >= 0 && box.bottom <= window.innerHeight,
            focusOnDialog: document.activeElement === dialog,
            closeLabel: dialog?.querySelector('.n-card-header__extra button')?.getAttribute('aria-label') ?? '',
            rows: [...document.querySelectorAll(rowQuery)].map((row) => ({
                name: row.querySelector('.n-collapse-item__header-main')?.textContent?.trim() ?? '',
                extra: row.querySelector('.n-collapse-item__header-extra')?.textContent?.trim() ?? '',
            })),
        };
    }, /** @type {[string, string]} */ ([DIALOG, ROW]));
}

/**
 * 打开清单：点页脚的按钮，等列表出来。核对清单的代码块（里面有许可全文的那个脚本）点之前没下载过、文件名只有 hash
 * @param {import('@playwright/test').Page} tab
 * @param {string} label
 * @param {string[]} problems
 * @param {ReadonlySet<string>} before 点之前下载过的地址
 * @param {boolean} keyboard 用键盘打开（焦点放到按钮上按 Enter）
 */
async function openList(tab, label, problems, before, keyboard) {
    const chunk = tab.waitForResponse(
        async (response) =>
            new URL(response.url()).pathname.endsWith('.js') &&
            (await response.text().catch(() => '')).includes('Permission is hereby granted'),
        { timeout: 10_000 },
    );
    const button = tab.locator(OPEN);
    await button.scrollIntoViewIfNeeded();
    if (keyboard) {
        await button.focus();
        await tab.keyboard.press('Enter');
    } else {
        await button.click();
    }
    await tab.locator(ROW).first().waitFor({ timeout: 10_000 });
    await tab.waitForTimeout(400); // 弹窗的进场动画
    const path = new URL((await chunk).url()).pathname;
    if (!HASHED_SCRIPT.test(path)) problems.push(`${label}: the license list is in ${path}, not a hash-only file`);
    if (before.has(path)) problems.push(`${label}: the license list ${path} was downloaded before opening`);
}

/**
 * 核对列出的库
 * @param {string} label
 * @param {{ name: string; extra: string }[]} rows
 * @param {string[]} problems
 */
function checkRows(label, rows, problems) {
    const listed = new Map(rows.map((row) => [row.name, row.extra]));
    if (listed.size !== rows.length) problems.push(`${label}: a library is listed twice`);
    for (const required of ['@vue/runtime-core', 'naive-ui', 'photoswipe']) {
        if (!listed.has(required)) problems.push(`${label}: ${required} is not listed`);
    }
    for (const [dependency, version] of Object.entries(manifest.dependencies)) {
        const name =
            dependency in LISTED_AS ? LISTED_AS[/** @type {keyof typeof LISTED_AS} */ (dependency)] : dependency;
        if (name === null) continue;
        const extra = listed.get(name);
        if (!extra?.startsWith(`${version} · `)) {
            problems.push(
                `${label}: ${name} should be listed with ${version} (dependency ${dependency}), got "${extra}"`,
            );
        }
    }
    for (const dependency of Object.keys(manifest.devDependencies)) {
        if (listed.has(dependency)) problems.push(`${label}: dev dependency ${dependency} is listed`);
    }
    for (const { name, extra } of rows) {
        const versions = /^(.+) · .+$/.exec(extra)?.[1];
        if (versions === undefined) {
            problems.push(`${label}: ${name} shows "${extra}", expected "version · license"`);
            continue;
        }
        for (const version of versions.split(', ')) {
            if (!installed(name, version)) problems.push(`${label}: ${name}@${version} is not in node_modules`);
        }
    }
}

/**
 * 点开一行，等全文出来
 * @param {import('@playwright/test').Page} tab
 * @param {string} name
 */
async function expandRow(tab, name) {
    const row = tab.locator(ROW).filter({ has: tab.getByText(name, { exact: true }) });
    await row.locator('.n-collapse-item__header').click();
    await row.locator('.n-code').first().waitFor();
    await tab.waitForTimeout(400); // 展开的动画
    await row.scrollIntoViewIfNeeded();
    return (await row.locator('.n-code').allTextContents()).join('\n');
}

/** 这几项检查用到的文案（中英文的结构一样） */
/** @typedef {{ licenses: { title: string; intro: string; close: string } }} LicenseText */

/**
 * @param {LicenseCheckOptions} options
 * @param {{ label: string; path: string; text: LicenseText; context: import('@playwright/test').BrowserContextOptions; keyboard?: boolean }} page
 * @param {(tab: import('@playwright/test').Page, label: string) => Promise<void>} more 打开后再做的
 */
async function check({ browser, base, outDir, problems }, page, more) {
    const { label, text } = page;
    const context = await browser.newContext(page.context);
    const tab = await context.newPage();
    watchPage(tab, label, base, problems);
    /** @type {Set<string>} */
    const seen = new Set();
    tab.on('response', (response) => void seen.add(new URL(response.url()).pathname));
    await tab.goto(`${base}${page.path}`, { waitUntil: 'networkidle' });
    await openList(tab, label, problems, new Set(seen), page.keyboard ?? false);
    const state = await readDialog(tab);
    if (state.title !== text.licenses.title) problems.push(`${label}: dialog title "${state.title}"`);
    if (state.intro !== text.licenses.intro) problems.push(`${label}: dialog intro "${state.intro}"`);
    if (state.closeLabel !== text.licenses.close) problems.push(`${label}: close button label "${state.closeLabel}"`);
    if (!state.inViewport) problems.push(`${label}: the dialog is taller than the viewport`);
    if (!state.focusOnDialog) problems.push(`${label}: focus is not on the dialog`);
    checkRows(label, state.rows, problems);
    await tab.screenshot({ path: `${outDir}/licenses-${label}.png` });
    await more(tab, label);
    await context.close();
    return state.rows.length;
}

/**
 * 关掉之后焦点回到页脚的按钮
 * @param {import('@playwright/test').Page} tab
 * @param {string} label
 * @param {string[]} problems
 */
async function expectClosed(tab, label, problems) {
    await tab
        .locator(DIALOG)
        .waitFor({ state: 'detached', timeout: 5000 })
        .catch(() => {});
    if (await tab.locator(DIALOG).isVisible()) problems.push(`${label}: the dialog did not close`);
    const focused = await tab.evaluate((query) => document.activeElement === document.querySelector(query), OPEN);
    if (!focused) problems.push(`${label}: after closing, focus is not back on the footer button`);
}

/**
 * 中文桌面（浅色）、英文桌面（深色，用键盘）、中文手机（浅色）各打开一次
 * @param {LicenseCheckOptions} options
 * @returns {Promise<number>} 列出了几个库
 */
export async function checkLicenses(options) {
    const { problems } = options;
    const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
    const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

    const count = await check(
        options,
        { label: 'zh-desktop-light', path: '/zh/', text: zh, context: { ...desktop, colorScheme: 'light' } },
        async (tab, label) => {
            const photoswipe = await expandRow(tab, 'photoswipe');
            if (!photoswipe.includes('Dmitry Semenov') || !photoswipe.includes('Permission is hereby granted')) {
                problems.push(`${label}: the PhotoSwipe row does not show its MIT license`);
            }
            await tab.screenshot({ path: `${options.outDir}/licenses-${label}-photoswipe.png` });
            await tab.keyboard.press('Escape');
            await expectClosed(tab, label, problems);
        },
    );
    await check(
        options,
        { label: 'en-desktop-dark', path: '/', text: en, context: { ...desktop, colorScheme: 'dark' }, keyboard: true },
        async (tab, label) => {
            // 键盘：Tab 从弹窗进到关闭按钮
            await tab.keyboard.press('Tab');
            const onClose = await tab.evaluate(
                (query) => document.activeElement === document.querySelector(query),
                `${DIALOG} .n-card-header__extra button`,
            );
            if (!onClose) problems.push(`${label}: Tab does not move to the close button`);
            await tab.keyboard.press('Escape');
            await expectClosed(tab, label, problems);
        },
    );
    await check(
        options,
        { label: 'zh-phone-light', path: '/zh/', text: zh, context: { ...phone, colorScheme: 'light' } },
        async (tab, label) => {
            await expandRow(tab, 'naive-ui');
            await tab.screenshot({ path: `${options.outDir}/licenses-${label}-naive-ui.png` });
            await tab.locator(`${DIALOG} .n-card-header__extra button`).tap();
            await expectClosed(tab, label, problems);
        },
    );
    return count;
}
