// 检查截图的图片预览（PhotoSwipe，app/lightbox/）和页脚的开源许可（scripts/lib/license-checks.mjs），
// 顺带拍几张打开时的样子，放在 .screenshots/lightbox/（不入库）。
//
// 用法和 scripts/screenshots.mjs 一样：先 `yarn build`，在另一个终端 `yarn preview`，
// 再 `yarn check:lightbox [地址]`，地址默认是 http://localhost:8790。
//
// 检查的事：
// - 截图都是 2 倍图（modules/image-size.ts）：每张缩略图的 img 和链接上的宽高是图片实际宽高的一半，链接指向的就是缩略图那张，
//   点开后预览里显示的也是它；
// - PhotoSwipe 的核心和样式点开之前没有下载，点开时才载入；
// - 手机（触摸）：点开截图区第一张，计数、说明、按钮的提示文字对；左滑切到下一张；双击放大、再双击复原；
//   双指张开放大；点关闭后焦点回到第一张缩略图；
// - 桌面：点开第一张，右方向键切到下一张，Esc 关闭后焦点回到第一张；用键盘（Enter）打开、Esc 关闭，缩略图露出焦点框；
//   首屏那张单独一组，没有计数；英文页的提示文字是英文的；原图加载失败时显示这种语言的提示；
// - 开源许可：清单打开时才下载、文件名只有 hash，中英文、手机上都能打开和关闭，列出的库和产物里打包的一致；
// - 全程控制台没有报错、没有发往站外的请求（scripts/lib/page-checks.mjs）。
// 有问题时以非零状态退出。
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import en from '../app/texts/en.ts';
import zh from '../app/texts/zh-CN.ts';
import { checkLicenses } from './lib/license-checks.mjs';
import { scrollThrough, watchPage } from './lib/page-checks.mjs';

const base = (process.argv[2] ?? 'http://localhost:8790').replace(/\/$/, '');
const outDir = resolve(import.meta.dirname, '../.screenshots/lightbox');
mkdirSync(outDir, { recursive: true });

const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const PAGES = { en: { path: '/', text: en }, zh: { path: '/zh/', text: zh } };
/** 截图区的缩略图（components/ShotImage.vue），首屏的那张另成一组 */
const THUMBNAILS = '#screenshots a[data-pswp-width]';
const HERO = '.site-hero a[data-pswp-width]';
/** 截图区里 App 的第一张（前面是 Web 版的九张） */
const FIRST_APP = 9;

/** @type {string[]} */
const problems = [];
const browser = await chromium.launch();

/**
 * @typedef {object} ViewerState
 * @property {boolean} open 预览开着
 * @property {boolean} opened 打开的动画放完了（之后才接收按键）
 * @property {boolean} ready 打开的动画放完、当前这张加载好了
 * @property {number} index 当前是第几张（从 0 数）
 * @property {string} counter 计数显示的字
 * @property {string} counterTitle 计数的悬停提示
 * @property {boolean} counterShown
 * @property {string} caption 说明
 * @property {string} closeTitle 关闭按钮的提示
 * @property {string} dialog 预览的读屏名字
 * @property {string} error 加载失败的提示
 * @property {number} zoom 当前这张的缩放
 * @property {number} fitZoom 刚打开时的缩放
 * @property {{ path: string, natural: string } | null} image 当前这张显示的图片：地址和实际的宽高
 */

/** @param {import('@playwright/test').Page} tab @returns {Promise<ViewerState>} */
function readState(tab) {
    return tab.evaluate(() => {
        const pswp = /** @type {any} */ (window).pswp;
        const root = document.querySelector('.pswp');
        const counter = /** @type {HTMLElement | null} */ (document.querySelector('.pswp__counter'));
        const slide = pswp?.currSlide;
        return {
            open: Boolean(pswp && root),
            opened: Boolean(pswp?.opener.isOpen && !pswp.opener.isOpening),
            ready: Boolean(pswp?.opener.isOpen && !pswp.opener.isOpening && slide?.content.state === 'loaded'),
            index: pswp?.currIndex ?? -1,
            counter: counter?.textContent ?? '',
            counterTitle: counter?.title ?? '',
            counterShown: counter !== null && getComputedStyle(counter).display !== 'none',
            caption: document.querySelector('.pswp__caption')?.textContent ?? '',
            closeTitle: document.querySelector('.pswp__button--close')?.getAttribute('title') ?? '',
            dialog: root?.getAttribute('aria-label') ?? '',
            error: document.querySelector('.pswp__error-msg')?.textContent ?? '',
            zoom: slide?.currZoomLevel ?? 0,
            fitZoom: slide?.zoomLevels.initial ?? 0,
            image:
                slide?.content.element instanceof HTMLImageElement && slide.content.element.src
                    ? {
                          path: new URL(slide.content.element.currentSrc || slide.content.element.src).pathname,
                          natural: `${slide.content.element.naturalWidth}x${slide.content.element.naturalHeight}`,
                      }
                    : null,
        };
    });
}

/**
 * 等到预览的状态满足条件，最多 5 秒；等不到记一个问题
 * @param {import('@playwright/test').Page} tab
 * @param {string} label
 * @param {string} description 等的是什么（写进问题里）
 * @param {(state: ViewerState) => boolean} predicate
 */
async function waitFor(tab, label, description, predicate) {
    const deadline = Date.now() + 5000;
    let state = await readState(tab);
    while (!predicate(state)) {
        if (Date.now() > deadline) {
            problems.push(`${label}: ${description}; state: ${JSON.stringify(state)}`);
            return state;
        }
        await tab.waitForTimeout(100);
        state = await readState(tab);
    }
    return state;
}

/** @param {string} label @param {boolean} ok @param {string} message */
function expect(label, ok, message) {
    if (!ok) problems.push(`${label}: ${message}`);
}

/**
 * 页面上的缩略图：说明（就是 alt）、链接上的宽高、img 上写的宽高、缩略图实际的宽高、预览用的图（链接指向的）和缩略图的地址
 * @param {import('@playwright/test').Page} tab
 * @param {string} selector
 */
function thumbnails(tab, selector) {
    return tab.evaluate(async (query) => {
        const links = /** @type {HTMLAnchorElement[]} */ ([...document.querySelectorAll(query)]);
        const result = [];
        for (const link of links) {
            const img = link.querySelector('img');
            if (!img) throw new Error(`no <img> in ${link.href}`);
            img.loading = 'eager';
            await img.decode();
            result.push({
                caption: img.alt,
                declared: { width: Number(link.dataset.pswpWidth), height: Number(link.dataset.pswpHeight) },
                shown: { width: Number(img.getAttribute('width')), height: Number(img.getAttribute('height')) },
                natural: { width: img.naturalWidth, height: img.naturalHeight },
                large: new URL(link.href).pathname,
                thumb: new URL(img.currentSrc || img.src).pathname,
            });
        }
        return result;
    }, selector);
}

/** @param {{ width: number, height: number }} size */
const sizeText = (size) => `${size.width}x${size.height}`;

/**
 * 页面上有没有 PhotoSwipe 的样式：点开之前不该有，点开之后有
 * @param {import('@playwright/test').Page} tab
 */
function hasViewerStyles(tab) {
    return tab.evaluate(() =>
        [...document.styleSheets].some((sheet) => {
            try {
                return [...sheet.cssRules].some(
                    (rule) => rule instanceof CSSStyleRule && rule.selectorText === '.pswp',
                );
            } catch {
                return false; // 跨域的样式表读不了规则，官网没有
            }
        }),
    );
}

/**
 * 焦点在不在 selector 的第 index 个元素上，露没露出焦点框
 * @param {import('@playwright/test').Page} tab
 * @param {string} selector
 * @param {number} [index]
 */
function focusOn(tab, selector, index = 0) {
    return tab.evaluate(([query, at]) => {
        const element = document.querySelectorAll(query)[at];
        return {
            focused: element !== undefined && document.activeElement === element,
            visible: element?.matches(':focus-visible') ?? false,
        };
    }, /** @type {[string, number]} */ ([selector, index]));
}

/**
 * 用 CDP 发触摸事件：一根手指从 from 滑到 to
 * @param {import('@playwright/test').CDPSession} cdp
 * @param {{ x: number, y: number }} from
 * @param {{ x: number, y: number }} to
 */
async function swipe(cdp, from, to) {
    const steps = 6;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...from, id: 0 }] });
    for (let i = 1; i <= steps; i++) {
        const point = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 0 };
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/**
 * 两根手指以 center 为中心横着张开，间距从 fromGap 到 toGap
 * @param {import('@playwright/test').CDPSession} cdp
 * @param {{ x: number, y: number }} center
 * @param {number} fromGap
 * @param {number} toGap
 */
async function pinch(cdp, center, fromGap, toGap) {
    const steps = 10;
    /** @param {number} gap */
    const fingers = (gap) => [
        { x: center.x - gap / 2, y: center.y, id: 0 },
        { x: center.x + gap / 2, y: center.y, id: 1 },
    ];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(fromGap) });
    for (let i = 1; i <= steps; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: fingers(fromGap + ((toGap - fromGap) * i) / steps),
        });
        await new Promise((done) => setTimeout(done, 16));
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** @param {import('@playwright/test').Page} tab @param {number} x @param {number} y */
async function doubleTap(tab, x, y) {
    await tab.touchscreen.tap(x, y);
    await tab.waitForTimeout(80);
    await tab.touchscreen.tap(x, y);
}

/**
 * 打开页面、滚一遍让缩略图都加载，核对：截图是 2 倍图，链接和 img 上的宽高是图片实际宽高的一半，链接指向的就是缩略图那张。
 * 返回截图区缩略图的说明，和每张图的地址 → 链接上的宽高
 * @param {import('@playwright/test').Page} tab
 * @param {string} label
 * @param {string} path
 */
async function openPage(tab, label, path) {
    await tab.goto(`${base}${path}`, { waitUntil: 'networkidle' });
    await scrollThrough(tab);
    const shots = await thumbnails(tab, THUMBNAILS);
    expect(label, shots.length > 1, `expected several screenshots, found ${shots.length}`);
    /** @type {Map<string, string>} */
    const declared = new Map();
    for (const shot of [...shots, ...(await thumbnails(tab, HERO))]) {
        const size = sizeText(shot.declared);
        declared.set(shot.thumb, size);
        expect(
            label,
            shot.large === shot.thumb,
            `"${shot.caption}": the link points to ${shot.large}, not ${shot.thumb}`,
        );
        expect(
            label,
            sizeText(shot.shown) === size,
            `"${shot.caption}": the link declares ${size}, the img ${sizeText(shot.shown)}`,
        );
        const double = sizeText({ width: shot.declared.width * 2, height: shot.declared.height * 2 });
        expect(
            label,
            sizeText(shot.natural) === double,
            `"${shot.caption}" declares ${size}, is ${sizeText(shot.natural)} (not 2x)`,
        );
    }
    return { captions: shots.map((shot) => shot.caption), declared };
}

/**
 * 预览里显示的是页面上那张 2 倍图，实际的宽高是链接上写的两倍
 * @param {string} label
 * @param {ViewerState} state
 * @param {Map<string, string>} declared
 */
function expectPreview(label, state, declared) {
    const size = state.image ? declared.get(state.image.path) : undefined;
    expect(label, size !== undefined, `the viewer shows ${state.image?.path}, not a screenshot on the page`);
    const [width, height] = (size ?? '0x0').split('x').map(Number);
    expect(
        label,
        state.image?.natural === `${(width ?? 0) * 2}x${(height ?? 0) * 2}`,
        `the viewer shows ${state.image?.path} at ${state.image?.natural}, declared ${size} (not 2x)`,
    );
}

/**
 * 刚打开时的计数、说明、提示文字
 * @param {string} label
 * @param {ViewerState} state
 * @param {typeof zh.lightbox} text
 * @param {number} index
 * @param {string[]} captions
 */
function expectSlide(label, state, text, index, captions) {
    const total = captions.length;
    expect(label, state.counter === `${index + 1} / ${total}`, `counter "${state.counter}"`);
    expect(label, state.counterTitle === text.counter(index + 1, total), `counter title "${state.counterTitle}"`);
    expect(label, state.caption === captions[index], `caption "${state.caption}", expected "${captions[index]}"`);
    expect(label, state.closeTitle === text.close, `close button title "${state.closeTitle}"`);
    expect(label, state.dialog === text.dialog, `dialog label "${state.dialog}"`);
}

/**
 * 原图加载失败时显示这种语言的提示：把第一张的原图地址换成一个被拦下的地址再点开
 * @param {import('@playwright/test').Page} tab
 * @param {string} label
 * @param {typeof zh.lightbox} text
 */
async function brokenImage(tab, label, text) {
    await tab.route('**/missing.webp', (route) => route.abort());
    const first = tab.locator(THUMBNAILS).first();
    await first.evaluate((link) => link.setAttribute('data-pswp-src', '/missing.webp'));
    await first.scrollIntoViewIfNeeded();
    await first.click();
    await waitFor(tab, label, 'a broken image shows the error message', (s) => s.opened && s.error === text.error);
    await tab.keyboard.press('Escape');
    await waitFor(tab, label, 'Esc closes', (s) => !s.open);
    await first.evaluate((link) => link.removeAttribute('data-pswp-src'));
}

/** 手机：触摸打开、左滑、双击、双指，点关闭 */
async function phone() {
    const label = 'zh-phone-light';
    const context = await browser.newContext({ ...PHONE, colorScheme: 'light' });
    const tab = await context.newPage();
    watchPage(tab, label, base, problems);
    const { captions, declared } = await openPage(tab, label, PAGES.zh.path);
    const text = PAGES.zh.text.lightbox;

    expect(label, !(await hasViewerStyles(tab)), 'PhotoSwipe styles loaded before opening');
    const first = tab.locator(THUMBNAILS).first();
    await first.scrollIntoViewIfNeeded();
    await first.tap();
    let state = await waitFor(tab, label, 'tap opens the first screenshot', (s) => s.open && s.ready && s.index === 0);
    expectSlide(label, state, text, 0, captions);
    expectPreview(label, state, declared);
    expect(label, await hasViewerStyles(tab), 'PhotoSwipe styles not loaded after opening');
    await tab.screenshot({ path: `${outDir}/phone-zh-light.png` });

    const cdp = await context.newCDPSession(tab);
    await swipe(cdp, { x: 330, y: 420 }, { x: 70, y: 420 });
    state = await waitFor(tab, label, 'swiping left goes to the next one', (s) => s.index === 1 && s.ready);
    expectSlide(label, state, text, 1, captions);

    const center = { x: 195, y: 420 };
    await doubleTap(tab, center.x, center.y);
    await waitFor(tab, label, 'double tap zooms in', (s) => s.zoom > s.fitZoom * 1.5);
    await tab.waitForTimeout(500);
    await doubleTap(tab, center.x, center.y);
    await waitFor(tab, label, 'second double tap zooms out', (s) => Math.abs(s.zoom - s.fitZoom) < 0.001);
    await tab.waitForTimeout(500);
    await pinch(cdp, center, 60, 240);
    await waitFor(tab, label, 'pinch zooms in', (s) => s.zoom > s.fitZoom * 1.5);
    await tab.waitForTimeout(500);

    // App 的截图是竖的，拍一张看手机上的样子：预览里是页面上那张 2 倍图
    await tab.evaluate((index) => /** @type {any} */ (window).pswp.goTo(index), FIRST_APP);
    state = await waitFor(tab, label, 'goes to the first App screenshot', (s) => s.index === FIRST_APP && s.ready);
    expectPreview(label, state, declared);
    await tab.waitForTimeout(400);
    await tab.screenshot({ path: `${outDir}/phone-zh-light-app.png` });

    await tab.locator('.pswp__button--close').tap();
    await waitFor(tab, label, 'close button closes', (s) => !s.open);
    expect(label, (await focusOn(tab, THUMBNAILS)).focused, 'focus is not back on the first screenshot');
    await context.close();
}

/** 桌面：点开、方向键、Esc；键盘打开；首屏那张 */
async function desktop() {
    const label = 'zh-desktop-light';
    const context = await browser.newContext({ ...DESKTOP, colorScheme: 'light' });
    const tab = await context.newPage();
    watchPage(tab, label, base, problems);
    const { captions, declared } = await openPage(tab, label, PAGES.zh.path);
    const text = PAGES.zh.text.lightbox;

    const first = tab.locator(THUMBNAILS).first();
    await first.scrollIntoViewIfNeeded();
    await first.click();
    let state = await waitFor(
        tab,
        label,
        'click opens the first screenshot',
        (s) => s.open && s.ready && s.index === 0,
    );
    expectSlide(label, state, text, 0, captions);
    expectPreview(label, state, declared);
    await tab.mouse.move(1400, 880);
    await tab.waitForTimeout(400);
    await tab.screenshot({ path: `${outDir}/desktop-zh-light.png` });

    await tab.keyboard.press('ArrowRight');
    state = await waitFor(tab, label, 'right arrow goes to the next one', (s) => s.index === 1 && s.ready);
    expectSlide(label, state, text, 1, captions);
    await tab.keyboard.press('Escape');
    await waitFor(tab, label, 'Esc closes', (s) => !s.open);
    expect(label, (await focusOn(tab, THUMBNAILS)).focused, 'after Esc, focus is not back on the first screenshot');

    // 键盘：焦点在缩略图上按 Enter 打开，Esc 关闭，焦点框露出来
    await tab.keyboard.press('Shift+Tab');
    await tab.keyboard.press('Tab');
    await tab.keyboard.press('Enter');
    await waitFor(tab, label, 'Enter opens the focused screenshot', (s) => s.open && s.ready && s.index === 0);
    await tab.keyboard.press('ArrowLeft');
    await waitFor(tab, label, 'left arrow wraps to the last one', (s) => s.index === captions.length - 1 && s.ready);
    await tab.keyboard.press('Escape');
    await waitFor(tab, label, 'Esc closes', (s) => !s.open);
    const focus = await focusOn(tab, THUMBNAILS);
    expect(label, focus.focused && focus.visible, `after keyboard use, focus ${JSON.stringify(focus)}`);

    // 首屏的那张自成一组：没有计数和箭头
    const heroCaption = PAGES.zh.text.hero.caption;
    await tab.evaluate(() => window.scrollTo(0, 0));
    await tab.locator(HERO).click();
    state = await waitFor(tab, label, 'click opens the hero screenshot', (s) => s.open && s.ready);
    expect(label, !state.counterShown, 'the hero screenshot shows a counter');
    expect(label, state.caption === heroCaption, `hero caption "${state.caption}"`);
    await tab.keyboard.press('Escape');
    await waitFor(tab, label, 'Esc closes the hero screenshot', (s) => !s.open);
    expect(label, (await focusOn(tab, HERO)).focused, 'focus is not back on the hero screenshot');

    await brokenImage(tab, label, text);
    await context.close();
}

/** 深色：打开一张 App 的截图拍下来 */
async function dark() {
    const label = 'zh-desktop-dark';
    const context = await browser.newContext({ ...DESKTOP, colorScheme: 'dark' });
    const tab = await context.newPage();
    watchPage(tab, label, base, problems);
    const { captions, declared } = await openPage(tab, label, PAGES.zh.path);
    const appIndex = FIRST_APP + 1; // App 的第二张：阅读视图，深色
    const shot = tab.locator(THUMBNAILS).nth(appIndex);
    await shot.scrollIntoViewIfNeeded();
    await shot.click();
    const state = await waitFor(tab, label, 'click opens an App screenshot', (s) => s.open && s.ready);
    expectSlide(label, state, PAGES.zh.text.lightbox, appIndex, captions);
    expectPreview(label, state, declared);
    await tab.mouse.move(1400, 880);
    await tab.waitForTimeout(400);
    await tab.screenshot({ path: `${outDir}/desktop-zh-dark.png` });
    await tab.keyboard.press('Escape');
    await waitFor(tab, label, 'Esc closes', (s) => !s.open);
    await context.close();
}

/** 英文页：提示文字和说明是英文的 */
async function english() {
    const label = 'en-desktop-light';
    const context = await browser.newContext({ ...DESKTOP, colorScheme: 'light' });
    const tab = await context.newPage();
    watchPage(tab, label, base, problems);
    const { captions } = await openPage(tab, label, PAGES.en.path);
    const first = tab.locator(THUMBNAILS).first();
    await first.scrollIntoViewIfNeeded();
    await first.click();
    const state = await waitFor(tab, label, 'click opens the first screenshot', (s) => s.open && s.ready);
    expectSlide(label, state, PAGES.en.text.lightbox, 0, captions);
    await tab.keyboard.press('Escape');
    await waitFor(tab, label, 'Esc closes', (s) => !s.open);
    await brokenImage(tab, label, PAGES.en.text.lightbox);
    await context.close();
}

await phone();
await desktop();
await dark();
await english();
const libraries = await checkLicenses({ browser, base, outDir, problems });
await browser.close();

console.log(`screenshots in ${outDir}`);
if (problems.length > 0) {
    console.error(`\n${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
    process.exit(1);
}
console.log(
    'lightbox works on touch and keyboard; screenshots are 2x images shown at half size, the viewer shows the same file',
);
console.log(`the license list opens in both languages and lists the ${libraries} bundled libraries`);
console.log('no console errors, no requests to other origins');
