// 目录在真实浏览器里：跳到标题停在哪里、平滑还是直接跳、「正在看哪一节」跟着滚动变、
// 跳转不动光标不抢焦点不算改动；长文档里跳得准、滚动和输入不卡（docs/13-editor-spec.md 第 6 节的「目录」）。
// 什么时候报目录、目录里有哪些标题在单元测试里（test/outline*.test.ts）。
import type { Page } from '@playwright/test';

import { generateMarkdown } from '../test/fixtures/generate-markdown';
import {
    KEYS,
    d,
    expect,
    expectClean,
    openDemo,
    previewReady,
    records,
    setMarkdown,
    setRich,
    setSetting,
    setViewerDoc,
    test,
} from './support';

/** 跳到标题后，标题的上沿离可见区域顶部多少像素（规范：约 16） */
const MARGIN = 16;

const heading = (level: number, value: string) => ({ type: 'heading', attrs: { level }, content: [d.text(value)] });
const filler = (index: number) =>
    d.p(d.text(`第 ${index} 段正文。这一段用来把文档撑长，让每一节都有一屏左右的高度，滚动和跳转才有意义。`));

/** 开头几段正文（第一个标题在「正在看」那条线以下），然后 count 节，每节一个标题和几段正文 */
function longDoc(count: number, paragraphs = 4) {
    const content: unknown[] = Array.from({ length: 8 }, (_, i) => filler(i));
    for (let i = 0; i < count; i += 1) {
        content.push(heading((i % 4) + 1, `第 ${i} 节`));
        for (let j = 0; j < paragraphs; j += 1) content.push(filler(j));
    }
    return d.doc(...content);
}

function longMarkdown(count: number, paragraphs = 4) {
    const line = (i: number) => `第 ${i} 段正文。这一段用来把文档撑长，让每一节都有一屏左右的高度。`;
    const parts = Array.from({ length: 8 }, (_, i) => line(i));
    for (let i = 0; i < count; i += 1) {
        parts.push(`${'#'.repeat((i % 4) + 1)} 第 ${i} 节`);
        for (let j = 0; j < paragraphs; j += 1) parts.push(line(j));
    }
    return parts.join('\n\n');
}

/** 标题的上沿离滚动区域可见部分的顶部多少像素。scroller 是 null 时是整页 */
const offsetOf = (page: Page, scroller: string | null, headings: string, index: number) =>
    page.evaluate(
        ([scrollerSelector, headingSelector, at]) => {
            const target = document.querySelectorAll(headingSelector)[at];
            if (!target) return null;
            const box = scrollerSelector ? document.querySelector(scrollerSelector)! : null;
            const top = box ? box.getBoundingClientRect().top + box.clientTop : 0;
            return Math.round(target.getBoundingClientRect().top - top);
        },
        [scroller, headings, index] as const,
    );

/** 等滚动停下来，标题停在顶部往下约 16 像素 */
async function expectAtTop(page: Page, scroller: string | null, headings: string, index: number) {
    await expect
        .poll(() => offsetOf(page, scroller, headings, index), { timeout: 10_000 })
        .toBeGreaterThanOrEqual(MARGIN - 2);
    await expect
        .poll(() => offsetOf(page, scroller, headings, index), { timeout: 10_000 })
        .toBeLessThanOrEqual(MARGIN + 2);
}

const scrollTopOf = (page: Page, scroller: string) =>
    page.evaluate((selector) => document.querySelector(selector)!.scrollTop, scroller);

/**
 * 调 scrollToHeading，同时返回调用之后同一时刻的滚动位置（直接跳则已经到了；平滑滚动这时还没到：
 * 超过一屏远时先直接跳到离目标一屏的地方，最后一屏平滑滚过去）
 */
const jump = (page: Page, id: string, scroller: string) =>
    page.evaluate(
        ([target, selector]) => {
            (window.__sn.editor.scrollToHeading as (id: string) => void)(target);
            return document.querySelector(selector)!.scrollTop;
        },
        [id, scroller] as const,
    );

/** 把第 index 个标题滚到离顶部 offset 像素的地方（模拟用户自己滚） */
const placeHeading = (page: Page, scroller: string, headings: string, index: number, offset: number) =>
    page.evaluate(
        ([scrollerSelector, headingSelector, at, gap]) => {
            const box = document.querySelector<HTMLElement>(scrollerSelector)!;
            const target = document.querySelectorAll(headingSelector)[at]!;
            const top = box.getBoundingClientRect().top + box.clientTop;
            box.scrollTop += target.getBoundingClientRect().top - top - gap;
        },
        [scroller, headings, index, offset] as const,
    );

const active = async (page: Page) => (await records(page)).active;

/** 照规则在页面上直接量出来的「正在看」：顶部往下四分之一那条线以上的最后一个标题 */
const expectedActive = (page: Page, scroller: string, headings: string) =>
    page.evaluate(
        ([scrollerSelector, headingSelector]) => {
            const box = document.querySelector(scrollerSelector)!;
            const rect = box.getBoundingClientRect();
            const top = Math.max(0, rect.top + box.clientTop);
            const bottom = Math.min(document.documentElement.clientHeight, rect.top + box.clientTop + box.clientHeight);
            const line = top + (bottom - top) / 4;
            const all = document.querySelectorAll(headingSelector);
            // 滚到底（还差不到 2 像素）时算最后一个标题
            const max = box.scrollHeight - box.clientHeight;
            if (all.length > 0 && max > 0 && max - box.scrollTop <= 2) return `h${all.length - 1}`;
            let found = -1;
            all.forEach((el, index) => {
                if (el.getBoundingClientRect().top <= line) found = index;
            });
            return found < 0 ? null : `h${found}`;
        },
        [scroller, headings] as const,
    );

const RICH_HEADINGS = '.ProseMirror > :is(h1, h2, h3, h4)';
const STAGE = '.demo-stage';

test.describe('富文本编辑器', () => {
    test.beforeEach(async ({ page, traffic }) => {
        void traffic;
        await openDemo(page, 'rich');
    });

    test('跳到标题：平滑滚动，停在顶部往下 16 像素；不动光标、不抢焦点、不改地址、不算改动', async ({
        page,
        traffic,
    }) => {
        await setRich(page, longDoc(30));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);
        // 光标放在开头的正文里，再把焦点挪到工具栏的按钮上：跳转之后两样都不能变
        await page.locator('.ProseMirror p').first().click();
        const caret = await page.evaluate(() => window.getSelection()!.anchorOffset);
        await page.locator('.demo-bar button').first().focus();
        const before = await records(page);

        // 平滑滚动：调用之后的那一刻还没到
        await jump(page, 'h20', STAGE);
        expect(Math.abs((await offsetOf(page, STAGE, RICH_HEADINGS, 20))! - MARGIN)).toBeGreaterThan(100);
        await expectAtTop(page, STAGE, RICH_HEADINGS, 20);
        await expect.poll(() => active(page)).toBe('h20');

        const after = await records(page);
        expect(after.dirty).toBe(before.dirty);
        expect(after.outlineCalls).toBe(before.outlineCalls);
        expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('粗体');
        expect(await page.evaluate(() => window.getSelection()!.anchorOffset)).toBe(caret);
        expect(new URL(page.url()).hash).toBe('');

        // 往回跳；不在目录里的 id 什么都不做
        await jump(page, 'h3', STAGE);
        await expectAtTop(page, STAGE, RICH_HEADINGS, 3);
        const settled = await scrollTopOf(page, STAGE);
        await jump(page, 'h99', STAGE);
        await jump(page, 'x', STAGE);
        await page.waitForTimeout(300);
        expect(await scrollTopOf(page, STAGE)).toBe(settled);
        await expectClean(page, traffic);
    });

    test('「减少动态效果」时直接跳到位', async ({ page, traffic }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await setRich(page, longDoc(30));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);
        expect(await jump(page, 'h25', STAGE)).toBeGreaterThan(0);
        expect(Math.abs((await offsetOf(page, STAGE, RICH_HEADINGS, 25))! - MARGIN)).toBeLessThanOrEqual(1);
        await expectClean(page, traffic);
    });

    test('正在看哪一节：顶部往下四分之一那条线以上的最后一个标题；还没到第一个时是 null；值变了才报', async ({
        page,
        traffic,
    }) => {
        await setRich(page, longDoc(30));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);
        // 开头是八段正文，第一个标题在那条线以下
        await expect.poll(() => active(page)).toBe(null);
        const quarter = await page.evaluate((selector) => document.querySelector(selector)!.clientHeight / 4, STAGE);

        await placeHeading(page, STAGE, RICH_HEADINGS, 10, quarter - 20);
        await expect.poll(() => active(page)).toBe('h10');
        await placeHeading(page, STAGE, RICH_HEADINGS, 10, quarter + 20);
        await expect.poll(() => active(page)).toBe('h9');
        await page.locator(STAGE).evaluate((el) => (el.scrollTop = 0));
        await expect.poll(() => active(page)).toBe(null);
        // 一点点地滚：同一节里滚动不重复报
        const history = (await records(page)).activeHistory.length;
        for (let step = 0; step < 5; step += 1) {
            await page.locator(STAGE).evaluate((el) => (el.scrollTop += 3));
            await page.waitForTimeout(30);
        }
        expect((await records(page)).activeHistory.length).toBe(history);
        await expectClean(page, traffic);
    });

    test('滚到底：文末几个标题后面的内容不到四分之三屏，也算读到了最后一个；往回滚一点又照那条线算', async ({
        page,
        traffic,
    }) => {
        await setRich(page, longDoc(30, 1));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);
        await page.locator(STAGE).evaluate((el) => (el.scrollTop = el.scrollHeight));
        await expect.poll(() => active(page)).toBe('h29');
        await page.locator(STAGE).evaluate((el) => (el.scrollTop -= 200));
        await expect.poll(() => active(page)).not.toBe('h29');
        expect(await active(page)).not.toBe(null);
        await expectClean(page, traffic);
    });

    test('正文变窄（旁边展开了目录栏）：不滚动也重算正在看哪一节', async ({ page, traffic }) => {
        await setRich(page, longDoc(30));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);
        // 关掉浏览器的滚动锚定：网页里展开目录栏时滚动位置不变，也没有滚动事件
        await page.locator(STAGE).evaluate((el) => (el.style.overflowAnchor = 'none'));
        const quarter = await page.evaluate((selector) => document.querySelector(selector)!.clientHeight / 4, STAGE);
        await placeHeading(page, STAGE, RICH_HEADINGS, 10, quarter - 20);
        await expect.poll(() => active(page)).toBe('h10');

        await page.locator(STAGE).evaluate((el) => (el.style.width = '320px'));
        await expect.poll(() => expectedActive(page, STAGE, RICH_HEADINGS)).not.toBe('h10');
        await expect.poll(async () => active(page)).toBe(await expectedActive(page, STAGE, RICH_HEADINGS));
        await expectClean(page, traffic);
    });

    test('改标题：停止输入后目录更新；在标题前面加内容，正在看的那一节跟着重算', async ({ page, traffic }) => {
        await setRich(page, longDoc(10));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(10);
        const calls = (await records(page)).outlineCalls;
        await page.locator(RICH_HEADINGS).nth(0).click();
        await page.keyboard.press(KEYS.lineEnd);
        await page.keyboard.type('改');
        await expect.poll(async () => (await records(page)).outline?.[0]?.text).toBe('第 0 节改');
        expect((await records(page)).outlineCalls).toBe(calls + 1);

        // 在开头加一个标题（先在最前面空出一段）：所有编号后移一位
        await page.keyboard.press(KEYS.docStart);
        await page.keyboard.press('Enter');
        await page.keyboard.press('ArrowUp');
        await page.keyboard.type('# 新的开头');
        await expect.poll(async () => (await records(page)).outline?.length).toBe(11);
        await expect.poll(() => active(page)).toBe('h0');
        await expectClean(page, traffic);
    });
});

const SOURCE = '.cm-scroller';
const PREVIEW = '.sn-md-preview';
const PREVIEW_HEADINGS = '.sn-md-preview > .sn-block > :is(h1, h2, h3, h4)';

/** 源码栏里某一行（按行的文字找；CodeMirror 只画看得见的行，所以只在滚过去以后找） */
const sourceLineOffset = (page: Page, textOfLine: string) =>
    page.evaluate(
        ([scrollerSelector, wanted]) => {
            const box = document.querySelector(scrollerSelector)!;
            const line = [...document.querySelectorAll('.cm-line')].find((el) => el.textContent === wanted);
            if (!line) return null;
            return Math.round(line.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientTop);
        },
        [SOURCE, textOfLine] as const,
    );

async function expectLineAtTop(page: Page, textOfLine: string) {
    await expect.poll(() => sourceLineOffset(page, textOfLine), { timeout: 10_000 }).toBeGreaterThanOrEqual(MARGIN - 2);
    await expect.poll(() => sourceLineOffset(page, textOfLine), { timeout: 10_000 }).toBeLessThanOrEqual(MARGIN + 2);
}

test.describe('Markdown 编辑器', () => {
    test.beforeEach(async ({ page, traffic }) => {
        void traffic;
        await openDemo(page, 'markdown');
    });

    test('源码视图：跳转把那一行放到顶上；正在看哪一节按源码栏算', async ({ page, traffic }) => {
        await setSetting(page, 'view', 'source');
        await setMarkdown(page, longMarkdown(30));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);
        await page.locator('.cm-content').click();
        await page.keyboard.press(KEYS.docStart);
        const before = await records(page);

        await jump(page, 'h17', SOURCE);
        await expectLineAtTop(page, '## 第 17 节');
        await expect.poll(() => active(page)).toBe('h17');
        const after = await records(page);
        expect(after.dirty).toBe(before.dirty);
        expect(await page.evaluate(() => document.activeElement?.classList.contains('cm-content'))).toBe(true);
        // 光标还在开头：接着打的字出现在源码最前面
        await page.keyboard.type('甲');
        await expect
            .poll(async () =>
                (
                    await page.evaluate(() => (window.__sn.editor.getDocument as () => Promise<{ markdown: string }>)())
                ).markdown.startsWith('甲第 0 段'),
            )
            .toBe(true);

        await expect.poll(() => active(page)).toBe(null);
        await jump(page, 'h4', SOURCE);
        await expectLineAtTop(page, '# 第 4 节');
        await expect.poll(() => active(page)).toBe('h4');
        await expectClean(page, traffic);
    });

    test('滚到底：源码栏里文末的标题也算读到了', async ({ page, traffic }) => {
        await setSetting(page, 'view', 'source');
        await setMarkdown(page, longMarkdown(30, 1));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);
        await page.locator('.cm-scroller').evaluate((el) => (el.scrollTop = el.scrollHeight));
        await expect.poll(() => active(page)).toBe('h29');
        await page.locator('.cm-scroller').evaluate((el) => (el.scrollTop -= 200));
        await expect.poll(() => active(page)).not.toBe('h29');
        await expectClean(page, traffic);
    });

    test('分栏：滚预览栏，源码栏由滚动同步跟上；正在看哪一节按预览栏算', async ({ page, traffic }) => {
        await setSetting(page, 'view', 'split');
        await setMarkdown(page, longMarkdown(30));
        await previewReady(page);
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);

        await jump(page, 'h22', PREVIEW);
        await expectAtTop(page, PREVIEW, PREVIEW_HEADINGS, 22);
        await expect.poll(() => active(page)).toBe('h22');
        // 源码栏跟着滚到了那一节附近：标题那一行在源码栏的上半截
        await expect
            .poll(async () => {
                const offset = await sourceLineOffset(page, '### 第 22 节');
                return offset !== null && offset > -40 && offset < 300;
            })
            .toBe(true);

        // 用户滚预览栏：正在看的那一节按预览栏算
        const quarter = await page.evaluate((selector) => document.querySelector(selector)!.clientHeight / 4, PREVIEW);
        await placeHeading(page, PREVIEW, PREVIEW_HEADINGS, 5, quarter - 30);
        await expect.poll(() => active(page)).toBe('h5');
        // 用户滚源码栏：预览栏由滚动同步跟着滚到开头，还没到第一个标题。
        // 先等一会儿：刚滚过预览栏，滚动同步在一小段时间里不理源码栏的滚动（避免两边来回触发）
        await page.waitForTimeout(400);
        await page.locator(SOURCE).evaluate((el) => (el.scrollTop = 0));
        await expect.poll(() => scrollTopOf(page, PREVIEW)).toBe(0);
        await expect.poll(() => active(page)).toBe(null);
        await expectClean(page, traffic);
    });

    test('预览视图：滚预览栏；切回源码视图后按源码栏算', async ({ page, traffic }) => {
        await setSetting(page, 'view', 'preview');
        await setMarkdown(page, longMarkdown(30));
        await previewReady(page);
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);
        await jump(page, 'h25', PREVIEW);
        await expectAtTop(page, PREVIEW, PREVIEW_HEADINGS, 25);
        await expect.poll(() => active(page)).toBe('h25');

        // 源码栏还在开头：切过去以后「正在看」换成源码栏的
        await setSetting(page, 'view', 'source');
        await expect.poll(() => active(page)).toBe(null);
        await expectClean(page, traffic);
    });
    test('刚从源码视图切到预览就跳：等预览画好再滚', async ({ page, traffic }) => {
        await setSetting(page, 'view', 'source');
        await setMarkdown(page, longMarkdown(30));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(30);
        await page.evaluate(() => {
            (window.__sn.editor.setView as (mode: string) => void)('preview');
            (window.__sn.editor.scrollToHeading as (id: string) => void)('h21');
        });
        await expectAtTop(page, PREVIEW, PREVIEW_HEADINGS, 21);
        await expect.poll(() => active(page)).toBe('h21');
        await expectClean(page, traffic);
    });
});

const VIEWER_HEADINGS = '.sn-content > :is(h1, h2, h3, h4)';

test.describe('只读渲染器', () => {
    test.beforeEach(async ({ page, traffic }) => {
        void traffic;
        await openDemo(page, 'viewer');
    });

    test('在宿主的滚动区域里：跳转和正在看哪一节', async ({ page, traffic }) => {
        await setViewerDoc(page, longDoc(20));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(20);
        await jump(page, 'h12', STAGE);
        await expectAtTop(page, STAGE, VIEWER_HEADINGS, 12);
        await expect.poll(() => active(page)).toBe('h12');
        await expectClean(page, traffic);
    });

    test('整页滚（分享页）：跳转和正在看哪一节；页面顶上有固定的栏时按 scroll-padding-top 让开', async ({
        page,
        traffic,
    }) => {
        // 去掉演示页的滚动区域，让整页滚；顶上的工具栏固定住，宿主用 scroll-padding-top 声明它占的高度
        await page.addStyleTag({
            content: [
                'html, body, #app, .demo { height: auto !important; }',
                '.demo-stage { overflow: visible !important; }',
                '.demo-bar { position: fixed; top: 0; left: 0; right: 0; height: 40px; z-index: 5; background: #fff; }',
                'html { scroll-padding-top: 40px; }',
                '.demo { padding-top: 40px; }',
            ].join('\n'),
        });
        await setViewerDoc(page, longDoc(20));
        await expect.poll(async () => (await records(page)).outline?.length).toBe(20);
        await page.evaluate(() => (window.__sn.editor.scrollToHeading as (id: string) => void)('h15'));
        // 停在固定栏下面 16 像素
        await expect
            .poll(() => offsetOf(page, null, VIEWER_HEADINGS, 15), { timeout: 10_000 })
            .toBeGreaterThanOrEqual(40 + MARGIN - 2);
        await expect.poll(() => offsetOf(page, null, VIEWER_HEADINGS, 15)).toBeLessThanOrEqual(40 + MARGIN + 2);
        await expect.poll(() => active(page)).toBe('h15');
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect.poll(() => active(page)).toBe(null);
        await expectClean(page, traffic);
    });
});

/** 记下这段时间里的长任务（超过 50 毫秒的主线程任务） */
async function watchLongTasks(page: Page) {
    await page.evaluate(() => {
        const tasks: number[] = [];
        new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) tasks.push(entry.duration);
        }).observe({ entryTypes: ['longtask'] });
        (window as unknown as { __longTasks: number[] }).__longTasks = tasks;
    });
    return () =>
        page.evaluate(() => {
            const taken = (window as unknown as { __longTasks: number[] }).__longTasks.splice(0);
            return { count: taken.length, longest: Math.round(Math.max(0, ...taken)) };
        });
}

/** 一步步滚到底，每步等一帧（让「正在看」算一次），返回滚动期间每帧的最长间隔 */
const scrollThrough = (page: Page, scroller: string, steps: number) =>
    page.evaluate(
        async ([selector, count]) => {
            const box = document.querySelector(selector)!;
            const stride = (box.scrollHeight - box.clientHeight) / count;
            let longest = 0;
            for (let i = 1; i <= count; i += 1) {
                const started = performance.now();
                box.scrollTop = stride * i;
                await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                longest = Math.max(longest, performance.now() - started);
            }
            return Math.round(longest);
        },
        [scroller, steps] as const,
    );

test.describe('长文档', () => {
    test('富文本：两千个标题，滚动时算当前节、输入后重取目录都不卡', async ({ page, traffic }) => {
        test.setTimeout(120_000);
        await openDemo(page, 'rich');
        await setRich(page, longDoc(2000, 1));
        await expect.poll(async () => (await records(page)).outline?.length, { timeout: 30_000 }).toBe(2000);
        const longTasks = await watchLongTasks(page);

        const frame = await scrollThrough(page, STAGE, 60);
        await expect.poll(() => active(page)).toMatch(/^h19\d\d$/);
        expect(await active(page)).toBe(await expectedActive(page, STAGE, RICH_HEADINGS));
        const scrolling = await longTasks();

        await jump(page, 'h1000', STAGE);
        await expectAtTop(page, STAGE, RICH_HEADINGS, 1000);
        await page.locator(RICH_HEADINGS).nth(1000).click();
        await page.keyboard.press(KEYS.lineEnd);
        await page.keyboard.type('abcdefghij', { delay: 40 });
        await expect.poll(async () => (await records(page)).outline?.[1000]?.text).toBe('第 1000 节abcdefghij');
        const typing = await longTasks();
        console.log(
            `[outline] 富文本 2000 个标题：滚动每帧最长 ${frame} ms，滚动 ${JSON.stringify(scrolling)}，输入 ${JSON.stringify(typing)}`,
        );
        // 只设很宽的上限：记录数字，不做性能回归的门槛
        expect(frame).toBeLessThan(500);
        expect(typing.longest).toBeLessThan(500);
        await expectClean(page, traffic);
    });

    test('Markdown：1 MiB 的源码，目录在 Worker 里取；跳到远处的标题停得准；滚动、输入不卡', async ({
        page,
        traffic,
    }) => {
        test.setTimeout(180_000);
        await openDemo(page, 'markdown');
        const markdown = generateMarkdown(1024 * 1024);
        const headings = markdown.split('\n').filter((line) => /^#{1,4} /.test(line));
        // 跳到靠后的一个「第 N 节」：文字不重复，后面还有不止一屏，能停到顶上
        let far = Math.floor(headings.length * 0.9);
        while (!/^## 第 \d+ 节/.test(headings[far]!)) far += 1;
        await setSetting(page, 'view', 'source');
        const longTasks = await watchLongTasks(page);
        await setMarkdown(page, markdown);
        await expect.poll(async () => (await records(page)).outline?.length, { timeout: 60_000 }).toBe(headings.length);
        const loading = await longTasks();

        // 源码视图：远处估算的行高，滚到以后量出真实的再修正
        await jump(page, `h${far}`, SOURCE);
        await expectLineAtTop(page, headings[far]!);
        await expect.poll(() => active(page)).toBe(`h${far}`);
        const sourceFrame = await scrollThrough(page, SOURCE, 40);

        // 输入时目录只重新解析改过的块，主线程不卡
        await longTasks();
        await page.locator('.cm-content').click();
        await page.keyboard.press(KEYS.docStart);
        await page.keyboard.type('# 新标题\n\n', { delay: 40 });
        await expect.poll(async () => (await records(page)).outline?.[0]?.text, { timeout: 20_000 }).toBe('新标题');
        const typing = await longTasks();

        // 预览视图：远处的块高度是估算的（content-visibility），到了以后再修正。前面多了一个标题，编号后移一位
        await setSetting(page, 'view', 'preview');
        await previewReady(page);
        await jump(page, `h${far + 1}`, PREVIEW);
        await expectAtTop(page, PREVIEW, PREVIEW_HEADINGS, far + 1);
        await expect.poll(() => active(page)).toBe(`h${far + 1}`);
        const previewFrame = await scrollThrough(page, PREVIEW, 40);
        console.log(
            `[outline] Markdown 1 MiB、${headings.length} 个标题：载入 ${JSON.stringify(loading)}，` +
                `源码滚动每帧最长 ${sourceFrame} ms，输入 ${JSON.stringify(typing)}，预览滚动每帧最长 ${previewFrame} ms`,
        );
        expect(typing.longest).toBeLessThan(500);
        await expectClean(page, traffic);
    });
});
