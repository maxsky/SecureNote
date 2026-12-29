// 目录、专注编辑、全屏阅读（D49）的端到端测试。放在 library 链的最前面：自己建笔记，跑完彻底删掉、目录栏收起，
// 后面的用例看不到这里留下的任何东西。
//
// 两个视口跑同一份：桌面是工具栏右端的三个按钮、右侧的目录栏、专注编辑；手机是工具栏右端的两个按钮、
// 从底部弹出的目录、占满整页的阅读层（手机上没有专注编辑，返回先关掉目录、阅读层）。截图放在 e2e/.results/outline/。
import { basename, dirname, join } from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import type { LibraryContext } from './library.steps';
import { apiHeaders, resultPath } from './support';

/** 一篇有好几级标题、足够长（要滚动）的笔记。富文本里用 Markdown 的快捷输入打出来 */
const SECTIONS: readonly { heading: string; level: 1 | 2 | 3; paragraphs: number }[] = [
    { heading: '项目概览', level: 1, paragraphs: 2 },
    { heading: '目标', level: 2, paragraphs: 3 },
    { heading: '范围', level: 2, paragraphs: 3 },
    { heading: '不做的事', level: 3, paragraphs: 2 },
    { heading: '时间安排', level: 2, paragraphs: 3 },
    { heading: '风险', level: 2, paragraphs: 3 },
];
const PARAGRAPH =
    '这一段是正文，用来把页面撑长，好让目录跳转、正在看的那一节高亮有东西可看。' +
    '全屏阅读里正文限宽居中，一行不会拉得太长。';

export function registerOutlineTests(ctx: LibraryContext): void {
    const page = () => ctx.page();
    const richBody = (target: Page = page()): Locator => target.locator('[data-testid="rich-editor"] .ProseMirror');
    const titleInput = (): Locator => page().locator('[data-testid="note-title"] input');
    const saveState = (): Locator => page().getByTestId('save-state');
    const readingLayer = (): Locator => page().getByTestId('reading-layer');
    const currentNoteId = (): string => new URL(page().url()).pathname.split('/').pop()!;
    /** 截图放在 e2e/.results/outline/，文件名照旧带视口（和别的截图一样由 resultPath 定） */
    const shot = (name: string, target: Page = page()) => {
        const path = resultPath(`${name}.png`);
        return target.screenshot({ path: join(dirname(path), 'outline', basename(path)), animations: 'disabled' });
    };
    /** 历史记录上「盖着一层」的标记（shell/core/useCloseOnBack.ts）。没有是 null */
    const layerMark = () => page().evaluate(() => (history.state as { snLayer?: unknown } | null)?.snLayer ?? null);
    /** 改服务端的偏好（所有设备共用），刷新以后才用上 */
    const setPreferences = async (data: Record<string, unknown>) => {
        const res = await page().request.patch('/api/v1/preferences', {
            data,
            headers: { origin: ctx.origin(), ...apiHeaders },
        });
        expect(res.status(), await res.text()).toBe(200);
    };

    /** 这里建的笔记，最后彻底删掉 */
    const created: string[] = [];

    async function createLongNote(title: string): Promise<string> {
        const before = page().url();
        await ctx.ui().createNote('rich');
        // 此刻地址可能还是上一篇的，等它换成新建的这一篇、编辑器空着
        await expect.poll(() => page().url()).not.toBe(before);
        await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
        await expect(titleInput()).toHaveValue('');
        await expect(richBody()).toBeVisible();
        const id = currentNoteId();
        created.push(id);
        await titleInput().fill(title);
        await richBody().click();
        for (const section of SECTIONS) {
            await page().keyboard.type(`${'#'.repeat(section.level)} ${section.heading}`);
            await page().keyboard.press('Enter');
            for (let i = 0; i < section.paragraphs; i++) {
                await page().keyboard.insertText(`${section.heading}：${PARAGRAPH}`);
                await page().keyboard.press('Enter');
            }
        }
        await expect(richBody().locator('h1, h2, h3')).toHaveCount(SECTIONS.length);
        await expect(saveState()).toHaveAttribute('data-state', 'clean', { timeout: 15_000 });
        return id;
    }

    /** 标题的上沿离它所在的滚动区域顶上多远（像素）。整页滚动时按可见区域的顶上算 */
    const offsetInScroller = (heading: Locator): Promise<number> =>
        heading.evaluate((element) => {
            let scroller = element.parentElement;
            while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
                scroller = scroller.parentElement;
            }
            const top = scroller ? scroller.getBoundingClientRect().top : 0;
            return Math.round(element.getBoundingClientRect().top - top);
        });
    /** 等这个标题停在滚动区域顶上往下一点（编辑器包定的约 16 像素）：跳转是平滑滚动，中途会经过别的位置 */
    const expectNearTop = (heading: Locator) =>
        expect
            .poll(async () => {
                const offset = await offsetInScroller(heading);
                return offset >= 0 && offset < 40;
            })
            .toBe(true);
    /** 把这个元素所在的滚动区域滚到 top */
    const scrollTo = (inside: Locator, top: number): Promise<void> =>
        inside.evaluate((element, value) => {
            let scroller = element.parentElement;
            while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
                scroller = scroller.parentElement;
            }
            scroller?.scrollTo({ top: value, behavior: 'instant' });
        }, top);
    /** 等弹层的进入动画放完（截图之前）：Vant 的弹层是从底部滑上来的，放的时候带着 -enter-active */
    const settled = (popup: Locator) =>
        expect.poll(() => popup.evaluate((element) => /-enter-/.test(element.className))).toBe(false);
    /** 目录里正在看的那一项 */
    const activeItem = (container: Locator): Locator =>
        container.locator('[data-testid="outline-item"][data-active="true"]');

    test('目录：列出各级标题，点一项跳过去，正在看的那一节高亮；桌面的目录栏展开与否记在这台设备上', async () => {
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible();
        await createLongNote('项目计划');
        const headings = SECTIONS.map((section) => section.heading);

        if (ctx.isMobile()) {
            // 手机：工具栏右端是目录和全屏阅读，没有专注编辑
            const toolbar = page().getByTestId('editor-toolbar');
            await expect(toolbar.getByTestId('toggle-outline')).toBeVisible();
            await expect(toolbar.getByTestId('open-reading')).toBeVisible();
            await expect(page().getByTestId('toggle-focus')).toHaveCount(0);
            // 目录从底部弹出；点一项跳过去并收起，编辑器没有改动
            await toolbar.getByTestId('toggle-outline').click();
            const sheet = page().getByTestId('outline-sheet');
            await expect(sheet).toBeVisible();
            await expect(sheet.getByTestId('outline-item')).toHaveText(headings);
            await sheet.getByTestId('outline-item').filter({ hasText: '目标' }).click();
            await expect(sheet).toBeHidden();
            await expectNearTop(richBody().locator('h2', { hasText: '目标' }));
            await expect(saveState()).toHaveAttribute('data-state', 'clean');
            // 再打开：正在看的那一节高亮
            await toolbar.getByTestId('toggle-outline').click();
            await expect(activeItem(sheet)).toHaveText('目标');
            await expect(activeItem(sheet)).toHaveAttribute('aria-current', 'location');
            await settled(sheet);
            await shot('01-outline-sheet');
            await sheet.getByTestId('outline-close').click();
            await expect(sheet).toBeHidden();
            return;
        }

        const actions = page().getByTestId('view-actions');
        await expect(actions.getByTestId('toggle-outline')).toBeVisible();
        await expect(actions.getByTestId('toggle-focus')).toBeVisible();
        await expect(actions.getByTestId('open-reading')).toBeVisible();
        // 悬浮提示
        await actions.getByTestId('toggle-outline').hover();
        await expect(page().locator('.n-tooltip').filter({ hasText: '显示目录' })).toBeVisible();

        // 目录栏：右侧一栏，标题「目录」，各级标题按级别缩进（从最高的一级算起）
        await actions.getByTestId('toggle-outline').click();
        const panel = page().getByTestId('outline-panel');
        await expect(panel).toBeVisible();
        await expect(panel).toContainText('目录');
        await expect(actions.getByTestId('toggle-outline')).toHaveAttribute('aria-pressed', 'true');
        const items = panel.getByTestId('outline-item');
        await expect(items).toHaveText(headings);
        const indents = await items.evaluateAll((buttons) =>
            buttons.map((button) => getComputedStyle(button).paddingLeft),
        );
        expect(indents).toEqual(['8px', '20px', '20px', '32px', '20px', '20px']);
        // 点一项：编辑器滚到那个标题（停在顶上往下一点），高亮跟着换；不算改动，焦点还在目录上
        await items.filter({ hasText: '目标' }).click();
        const goal = richBody().locator('h2', { hasText: '目标' });
        await expectNearTop(goal);
        await expect(activeItem(panel)).toHaveText('目标');
        await expect(activeItem(panel)).toHaveAttribute('aria-current', 'location');
        await expect(items.filter({ hasText: '目标' })).toBeFocused();
        await expect(saveState()).toHaveAttribute('data-state', 'clean');
        // 自己滚：滚回顶上，高亮回到第一节
        await scrollTo(richBody(), 0);
        await expect(activeItem(panel)).toHaveText('项目概览');
        await items.filter({ hasText: '时间安排' }).click();
        await expect(activeItem(panel)).toHaveText('时间安排');
        await shot('01-outline-panel');

        // 改了标题：目录跟着变（停手一会儿之后）
        await richBody().locator('h2', { hasText: '风险' }).click();
        await page().keyboard.press('End');
        await page().keyboard.insertText('与对策');
        await expect(items.last()).toHaveText('风险与对策');
        await expect(saveState()).toHaveAttribute('data-state', 'clean', { timeout: 15_000 });

        // 记在这台设备上：刷新后还开着
        await page().reload();
        await expect(page().getByTestId('outline-panel')).toBeVisible();
        await expect(page().getByTestId('outline-item')).toHaveCount(SECTIONS.length);
        expect(await page().evaluate(() => localStorage.getItem('securenote-outline-open'))).toBe('true');
        await page().getByTestId('toggle-outline').click();
        await expect(page().getByTestId('outline-panel')).toHaveCount(0);
    });

    test('目录：Markdown 笔记以预览会显示的标题为准，分栏时跳转滚的是预览', async () => {
        test.skip(ctx.isMobile(), '手机上的 Markdown 只看源码和预览的切换，目录的规则和桌面一样，由编辑器包的测试覆盖');
        const before = page().url();
        await ctx.ui().createNote('markdown');
        await expect.poll(() => page().url()).not.toBe(before);
        created.push(currentNoteId());
        await titleInput().fill('Markdown 的目录');
        await page().getByTestId('view-source').click();
        await page().locator('[data-testid="markdown-editor"] .cm-content').click();
        const filler = Array.from({ length: 8 }, () => PARAGRAPH).join('\n\n');
        await page().keyboard.insertText(
            [
                '# 第一章',
                filler,
                '```',
                '# 代码块里的不是标题',
                '```',
                '- # 列表里的也不是',
                '',
                '## 第一节',
                filler,
                '第二节\n---',
                filler,
                '## 结尾',
                filler,
            ].join('\n\n'),
        );
        await page().getByTestId('toggle-outline').click();
        const panel = page().getByTestId('outline-panel');
        // Setext 写法（下一行是 ---）也算标题
        await expect(panel.getByTestId('outline-item')).toHaveText(['第一章', '第一节', '第二节', '结尾']);
        await page().getByTestId('view-split').click();
        await expect(panel.getByTestId('outline-item')).toHaveText(['第一章', '第一节', '第二节', '结尾']);
        const preview = page().locator('[data-testid="markdown-editor"] .sn-md-preview');
        await panel.getByTestId('outline-item').filter({ hasText: '第二节' }).click();
        await expectNearTop(preview.locator('h2', { hasText: '第二节' }));
        await expect(activeItem(panel)).toHaveText('第二节');
        await shot('01b-outline-markdown');
        await expect(saveState()).toHaveAttribute('data-state', 'clean', { timeout: 15_000 });
        await page().getByTestId('toggle-outline').click();
        // 回到前面那篇富文本，后面的用例接着用
        await page().goBack();
        await expect(richBody().locator('h1')).toHaveText('项目概览');
    });

    test('专注编辑：藏起顶栏、文件夹栏和笔记列表，照常编辑；Esc 退出，对话框开着时 Esc 只关对话框', async () => {
        test.skip(ctx.isMobile(), '手机上没有专注编辑：编辑页本来就占满整屏');
        const header = page().locator('.n-layout-header').first();
        const folders = page().getByTestId('pane-folders');
        const list = page().getByTestId('pane-notes');
        await expect(folders).toBeVisible();

        // 不在专注编辑时没有正文宽度的切换，正文不限宽
        const widthToggle = page().getByTestId('toggle-focus-width');
        const editorHost = page().getByTestId('rich-editor');
        await expect(widthToggle).toHaveCount(0);
        expect(await editorHost.evaluate((element) => getComputedStyle(element).maxWidth)).toBe('none');

        await page().getByTestId('toggle-focus').click();
        await expect(folders).toBeHidden();
        await expect(page().getByTestId('note-list-heading')).toBeHidden();
        await expect(header).toBeHidden();
        await expect(page().getByTestId('toggle-focus')).toHaveAttribute('aria-pressed', 'true');
        // 编辑区占满窗口的宽度
        const width = page().viewportSize()!.width;
        const pane = await page().getByTestId('pane-editor').boundingBox();
        expect(Math.round(pane!.x)).toBe(0);
        expect(Math.round(pane!.width)).toBe(width);
        // 正文默认限宽居中（和全屏阅读一样宽），工具栏照旧横跨
        await expect(widthToggle).toHaveAttribute('aria-pressed', 'false');
        const centered = (await editorHost.boundingBox())!;
        expect(Math.round(centered.width)).toBe(760);
        expect(Math.abs(centered.x + centered.width / 2 - width / 2)).toBeLessThan(2);
        const actions = (await page().getByTestId('view-actions').boundingBox())!;
        expect(actions.x + actions.width).toBeGreaterThan(width - 24);
        // 标题和正文的字左边对齐（正文在栏里往里 16 像素），标题框不超出那一栏；保存状态、更多照旧在最右边
        const titleBox = () => page().locator('[data-testid="note-title"] input').boundingBox();
        const bodyTextLeft = async () => (await editorHost.boundingBox())!.x + 16;
        await expect.poll(async () => Math.abs((await titleBox())!.x - (await bodyTextLeft()))).toBeLessThan(1);
        expect((await titleBox())!.width).toBeLessThanOrEqual(728);
        const more = (await page().getByTestId('note-more').boundingBox())!;
        expect(more.x + more.width).toBeGreaterThan(width - 24);
        // 开着目录栏时正文在剩下的地方居中，标题跟着
        await page().getByTestId('toggle-outline').click();
        await expect(page().getByTestId('outline-panel')).toBeVisible();
        await expect.poll(async () => Math.abs((await titleBox())!.x - (await bodyTextLeft()))).toBeLessThan(1);
        expect((await editorHost.boundingBox())!.x).toBeLessThan(centered.x - 100);
        await page().getByTestId('toggle-outline').click();
        await expect(page().getByTestId('outline-panel')).toHaveCount(0);
        // 照常编辑、保存
        await richBody().locator('p').last().click();
        await page().keyboard.press('End');
        await page().keyboard.insertText('（专注编辑时加的一句）');
        await expect(saveState()).toHaveAttribute('data-state', 'clean', { timeout: 15_000 });
        await shot('02-focus-mode');

        // 切到铺满：正文和编辑区一样宽；悬浮提示写点了会怎样；记在这台设备上
        await widthToggle.hover();
        await expect(page().locator('.n-tooltip').filter({ hasText: '正文铺满窗口' })).toBeVisible();
        await widthToggle.click();
        await expect(widthToggle).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => Math.round((await editorHost.boundingBox())!.width)).toBeGreaterThan(1300);
        expect(await page().evaluate(() => localStorage.getItem('securenote-focus-width'))).toBe('full');
        // 铺满时标题和平时一样从左边线开始
        await expect.poll(async () => Math.round((await titleBox())!.x)).toBe(16);
        await widthToggle.hover();
        await expect(page().locator('.n-tooltip').filter({ hasText: '正文限宽居中' })).toBeVisible();
        await page().mouse.move(width / 2, 400);
        await expect(page().locator('.n-tooltip')).toHaveCount(0);
        await shot('02b-focus-mode-full');

        // 「更多」菜单开着时按 Esc：只关菜单，还在专注编辑
        await page().getByTestId('note-more').click();
        await expect(page().locator('.n-dropdown-menu')).toBeVisible();
        await page().keyboard.press('Escape');
        await expect(page().locator('.n-dropdown-menu')).toBeHidden();
        await expect(folders).toBeHidden();
        // 对话框开着时按 Esc：只关对话框
        await page().getByTestId('note-more').click();
        await page().locator('.n-dropdown-option').filter({ hasText: '转换为' }).click();
        await expect(page().getByTestId('convert-dialog')).toBeVisible();
        await page().keyboard.press('Escape');
        await expect(page().getByTestId('convert-dialog')).toBeHidden();
        await expect(folders).toBeHidden();

        // 再按一次 Esc：退出
        await richBody().click();
        await page().keyboard.press('Escape');
        await expect(folders).toBeVisible();
        await expect(header).toBeVisible();
        await expect(list).toBeVisible();

        // 再点按钮进出；刷新后是普通布局（专注编辑不记住），正文的宽度记住了
        await page().getByTestId('toggle-focus').click();
        await expect(folders).toBeHidden();
        await page().reload();
        await expect(folders).toBeVisible();
        await expect(page().getByTestId('toggle-focus')).toHaveAttribute('aria-pressed', 'false');
        await page().getByTestId('toggle-focus').click();
        await expect(widthToggle).toHaveAttribute('aria-pressed', 'true');
        // 改回限宽居中再退出
        await widthToggle.click();
        await expect(widthToggle).toHaveAttribute('aria-pressed', 'false');
        await expect.poll(async () => Math.round((await editorHost.boundingBox())!.width)).toBe(760);
        await page().getByTestId('toggle-focus').click();
        await expect(folders).toBeVisible();
    });

    test('全屏阅读：盖住整个界面，显示编辑器里此刻的内容（含没保存的）；铺满屏幕后 Esc 回到窗口内，再 Esc 关掉', async () => {
        // 改一句、不等保存就打开：阅读层里是编辑器里此刻的内容
        await richBody().locator('p').first().click();
        await page().keyboard.press('End');
        await page().keyboard.insertText('（刚写的，还没保存）');
        await page().getByTestId('open-reading').click();
        const layer = readingLayer();
        await expect(layer).toBeVisible();
        await expect(layer).toHaveAttribute('data-phase', 'ready');
        await expect(layer.getByTestId('reading-title')).toHaveText('项目计划');
        await expect(layer.getByTestId('reading-content')).toContainText('（刚写的，还没保存）');
        await expect(layer.getByTestId('reading-content').locator('h1')).toHaveText('项目概览');
        // 只读：正文里没有可编辑的地方
        await expect(layer.locator('[contenteditable="true"]')).toHaveCount(0);
        // 盖住整个界面：背后的应用不可操作
        await expect(page().locator('#__nuxt')).toHaveAttribute('inert', '');
        if (!ctx.isMobile()) {
            // 正文限宽居中
            const article = await layer.locator('article').boundingBox();
            const width = page().viewportSize()!.width;
            expect(article!.width).toBeLessThanOrEqual(760);
            expect(Math.abs(article!.x + article!.width / 2 - width / 2)).toBeLessThan(140);
        }
        await shot('03-reading-window');

        // 阅读层里的目录：只读渲染器给的，点一项滚的是阅读层自己的正文
        const content = layer.getByTestId('reading-content');
        await layer.getByTestId('reading-toggle-outline').click();
        const outline = ctx.isMobile() ? layer.getByTestId('outline-sheet') : layer.getByTestId('outline-panel');
        await expect(outline).toBeVisible();
        await expect(outline.getByTestId('outline-item')).toHaveCount(SECTIONS.length);
        await expect(activeItem(outline)).toHaveText('项目概览');
        // 跳到靠前的一节：后面的内容够一屏，才停得到顶上（太靠后的滚到底就停了）
        await outline.getByTestId('outline-item').filter({ hasText: '范围' }).click();
        await expectNearTop(content.locator('h2', { hasText: '范围' }));
        if (ctx.isMobile()) {
            // 点了就收起；再打开看高亮
            await expect(outline).toBeHidden();
            await layer.getByTestId('reading-toggle-outline').click();
        }
        await expect(activeItem(outline)).toHaveText('范围');
        await settled(outline);
        await shot('03b-reading-outline');
        if (ctx.isMobile()) {
            await outline.getByTestId('outline-close').click();
            await expect(outline).toBeHidden();
        } else {
            // 目录栏和编辑页的是同一项：收起，免得后面的截图里开着
            await layer.getByTestId('reading-toggle-outline').click();
            await expect(outline).toHaveCount(0);
        }

        // 铺满屏幕（浏览器的全屏）：再按 Esc 回到窗口内，阅读层还在
        const fill = layer.getByTestId('reading-fill-screen');
        if ((await fill.count()) > 0) {
            await fill.click();
            await expect(layer).toHaveAttribute('data-fill-screen', 'true');
            expect(await page().evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
            await page().keyboard.press('Escape');
            await expect(layer).toHaveAttribute('data-fill-screen', 'false');
            expect(await page().evaluate(() => document.fullscreenElement)).toBeNull();
            await expect(layer).toBeVisible();
            // WebKit 是浏览器自己先退出全屏，之后半秒内的 Esc 不关阅读层（reading-layer.ts 的 FULLSCREEN_ESC_GRACE_MS）
            if (process.env.E2E_WEBKIT) await page().waitForTimeout(600);
        }

        // 窗口内按 Esc（手机上点「退出」）：关掉，回到编辑页，焦点回到打开它的按钮
        if (ctx.isMobile()) await layer.getByTestId('reading-close').click();
        else await page().keyboard.press('Escape');
        await expect(layer).toHaveCount(0);
        await expect(page().locator('#__nuxt')).not.toHaveAttribute('inert', '');
        if (!ctx.isMobile()) await expect(page().getByTestId('open-reading')).toBeFocused();
        await expect(saveState()).toHaveAttribute('data-state', 'clean', { timeout: 15_000 });
    });

    test('全屏阅读：底部照编辑区的设置留白，跳到文末的标题也能停到顶上；关掉留白时和原来一样', async () => {
        const layer = readingLayer();
        const openReading = async () => {
            await page().getByTestId('open-reading').click();
            await expect(layer).toHaveAttribute('data-phase', 'ready');
        };
        const closeReading = async () => {
            await layer.getByTestId('reading-close').click();
            await expect(layer).toHaveCount(0);
        };
        /** 阅读层底部的留白和可见高度。留白在哪个元素上：桌面是滚动的那一层（容器是它外面那层），手机是滚动区域里面那一层 */
        const endSpace = () =>
            layer.getByTestId('reading-scroll').evaluate((root) => {
                const padded = root.querySelector('.n-layout-scroll-container') ?? root.firstElementChild!;
                return { padding: getComputedStyle(padded).paddingBottom, height: root.clientHeight };
            });
        /** 留白占可见高度的百分之几 */
        const endRatio = async () => {
            const { padding, height } = await endSpace();
            return Math.round((parseFloat(padding) / height) * 100);
        };
        const endPadding = async () => (await endSpace()).padding;

        // 默认：开着，留阅读层可见高度的一半
        await openReading();
        expect(await endRatio()).toBe(50);
        await closeReading();

        // 调成 90%：最后一个标题后面只有三段，也能停到顶上
        await setPreferences({ editor_end_space: 90 });
        try {
            await page().reload();
            await expect(richBody()).toBeVisible();
            await openReading();
            await expect.poll(endRatio).toBe(90);
            await layer.getByTestId('reading-toggle-outline').click();
            const outline = ctx.isMobile() ? layer.getByTestId('outline-sheet') : layer.getByTestId('outline-panel');
            await outline.getByTestId('outline-item').filter({ hasText: '风险' }).click();
            await expectNearTop(layer.getByTestId('reading-content').locator('h2', { hasText: '风险' }));
            if (ctx.isMobile()) await expect(outline).toBeHidden();
            await expect(activeItem(outline)).toContainText('风险');
            await shot('03d-reading-end-space');
            if (!ctx.isMobile()) {
                await layer.getByTestId('reading-toggle-outline').click();
                await expect(outline).toHaveCount(0);
            }
            await closeReading();

            // 关掉：和原来一样，桌面留 96 像素，手机 32 像素（加上安全区）
            await setPreferences({ editor_end_space_enabled: false, editor_end_space: 50 });
            await page().reload();
            await expect(richBody()).toBeVisible();
            await openReading();
            await expect.poll(endPadding).toBe(ctx.isMobile() ? '32px' : '96px');
            await closeReading();
        } finally {
            await setPreferences({ editor_end_space_enabled: true, editor_end_space: 50 });
        }
        await page().reload();
        await expect(richBody()).toBeVisible();
    });

    test('手机：返回先关掉目录弹层、全屏阅读，再返回才离开笔记；用按钮关掉、刷新之后不留多余的后退步', async () => {
        test.skip(!ctx.isMobile(), '桌面的阅读层照旧用 Esc 和按钮关，返回就是后退');
        const noteUrl = page().url();
        const toolbar = page().getByTestId('editor-toolbar');
        const layer = readingLayer();

        // 编辑页的目录弹层：返回收起它，还在这一篇
        await toolbar.getByTestId('toggle-outline').click();
        const sheet = page().getByTestId('outline-sheet');
        await expect(sheet).toBeVisible();
        await expect.poll(layerMark).not.toBeNull();
        await page().goBack();
        await expect(sheet).toBeHidden();
        expect(page().url()).toBe(noteUrl);
        expect(await layerMark()).toBeNull();
        await expect(richBody()).toBeVisible();

        // 全屏阅读里再开目录：返回一次收起目录，再返回关掉阅读层，还在这一篇。
        // 每开一层等它的记录压上（打开之后几毫秒）再返回
        await toolbar.getByTestId('open-reading').click();
        await expect(layer).toHaveAttribute('data-phase', 'ready');
        await expect.poll(layerMark).not.toBeNull();
        const readingMark = await layerMark();
        await layer.getByTestId('reading-toggle-outline').click();
        const inner = layer.getByTestId('outline-sheet');
        await expect(inner).toBeVisible();
        await expect.poll(layerMark).not.toEqual(readingMark);
        await page().goBack();
        await expect(inner).toBeHidden();
        await expect(layer).toBeVisible();
        expect(await layerMark()).toEqual(readingMark);
        await page().goBack();
        await expect(layer).toHaveCount(0);
        await expect(page().locator('#__nuxt')).not.toHaveAttribute('inert', '');
        expect(page().url()).toBe(noteUrl);
        expect(await layerMark()).toBeNull();

        // 点了目录里的一项（弹层收起）、点「退出」：压的记录退掉，再返回就离开这一篇
        await toolbar.getByTestId('toggle-outline').click();
        await sheet.getByTestId('outline-item').filter({ hasText: '范围' }).click();
        await expect(sheet).toBeHidden();
        await expect.poll(layerMark).toBeNull();
        await toolbar.getByTestId('open-reading').click();
        await expect(layer).toHaveAttribute('data-phase', 'ready');
        await expect.poll(layerMark).not.toBeNull();
        await layer.getByTestId('reading-close').click();
        await expect(layer).toHaveCount(0);
        await expect.poll(layerMark).toBeNull();
        expect(page().url()).toBe(noteUrl);

        // 开着阅读层时刷新：刷新后阅读层不在，留下的那条记录自动退掉
        await toolbar.getByTestId('open-reading').click();
        await expect(layer).toHaveAttribute('data-phase', 'ready');
        await expect.poll(layerMark).not.toBeNull();
        await page().reload();
        await expect(richBody()).toBeVisible();
        await expect(layer).toHaveCount(0);
        await expect.poll(layerMark).toBeNull();
        expect(page().url()).toBe(noteUrl);

        // 再返回：离开这一篇，回到列表
        await page().goBack();
        await expect(page()).not.toHaveURL(noteUrl);
        await expect(page().getByTestId('tabbar')).toBeVisible();
        // 回到这一篇，后面的用例接着用
        await page().goForward();
        await expect(page()).toHaveURL(noteUrl);
        await expect(richBody()).toBeVisible();
    });

    test('全屏阅读：锁屏、换一篇笔记时关掉，铺满屏幕的先退出', async () => {
        if (!ctx.isMobile()) {
            // 铺满屏幕时锁屏（快捷键）：先退出全屏，阅读层关掉，锁屏照常盖住
            await page().getByTestId('open-reading').click();
            await expect(readingLayer()).toHaveAttribute('data-phase', 'ready');
            await readingLayer().getByTestId('reading-fill-screen').click();
            await expect(readingLayer()).toHaveAttribute('data-fill-screen', 'true');
            await page().keyboard.press('ControlOrMeta+Shift+KeyL');
            await expect(page().getByTestId('lock-screen')).toBeVisible();
            await expect(readingLayer()).toHaveCount(0);
            await expect.poll(() => page().evaluate(() => document.fullscreenElement)).toBeNull();
            await page().locator('[data-testid="lock-password"] input').fill(ctx.password());
            await page().getByTestId('lock-unlock').click();
            await expect(page().getByTestId('lock-screen')).toHaveCount(0, { timeout: 60_000 });
            await expect(richBody()).toBeVisible();
        }

        // 换一篇笔记（浏览器的后退）：阅读层关掉。手机上返回先关阅读层，再返回才离开这一篇
        const second = await createLongNote('第二篇');
        await page().getByTestId('open-reading').click();
        await expect(readingLayer()).toHaveAttribute('data-phase', 'ready');
        // 手机上等阅读层的记录压上（打开之后几毫秒）再返回
        if (ctx.isMobile()) await expect.poll(layerMark).not.toBeNull();
        await page().goBack();
        if (ctx.isMobile()) {
            await expect(readingLayer()).toHaveCount(0);
            expect(currentNoteId()).toBe(second);
            await page().goBack();
        }
        await expect.poll(() => currentNoteId()).not.toBe(second);
        await expect(readingLayer()).toHaveCount(0);
        await expect(page().locator('#__nuxt')).not.toHaveAttribute('inert', '');
    });

    test('全屏阅读：本篇有点击后加载的外部媒体时，正文上面一行「全部加载」；点了才加载，编辑页上点过的直接加载（在单独的上下文里，请求被拦在本机）', async ({
        browser,
    }) => {
        const before = page().url();
        await ctx.ui().createNote('markdown');
        await expect.poll(() => page().url()).not.toBe(before);
        await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
        const id = currentNoteId();
        created.push(id);
        await titleInput().fill('海边的照片');
        await page().getByTestId('view-source').click();
        await page().locator('[data-testid="markdown-editor"] .cm-content').click();
        await page().keyboard.insertText(
            ['# 海边', '![海边的照片](https://img.example.com/reading.png)', PARAGRAPH, '## 回程', PARAGRAPH].join(
                '\n\n',
            ),
        );
        // 等正文存到服务端（下面另一个上下文从服务端读）。只看「已保存」不够：标题那次保存也是它
        await expect
            .poll(
                async () => {
                    const res = await page().request.get(`/api/v1/notes/${id}`, { headers: apiHeaders });
                    return ((await res.json()) as { markdown?: string }).markdown ?? '';
                },
                { timeout: 15_000 },
            )
            .toContain('img.example.com/reading.png');

        // 主页面上只看提示，不点「全部加载」：这条链的结尾核对全程没有发往第三方的请求
        const layer = readingLayer();
        await page().getByTestId('open-reading').click();
        await expect(layer).toHaveAttribute('data-phase', 'ready');
        await expect(layer.getByTestId('external-media-notice')).toContainText('本篇有 1 个外部媒体未加载');
        await expect(layer.getByTestId('external-media-load')).toBeVisible();
        await expect(layer.locator('.sn-media-placeholder')).toContainText('img.example.com');
        // 阅读层是淡入的：放完再截图（WebKit 上截图不会替它放完）
        await settled(layer);
        await shot('03c-reading-external-media');
        await layer.getByTestId('reading-close').click();
        await expect(layer).toHaveCount(0);

        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        try {
            const external: string[] = [];
            /** 1×1 的 PNG：图片能显示出来，不变成「加载失败」 */
            const pixel = Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
                'base64',
            );
            await context.route(
                (url) => url.origin !== ctx.origin(),
                (route) => {
                    external.push(route.request().url());
                    return route.fulfill({ status: 200, contentType: 'image/png', body: pixel });
                },
            );
            const other = await context.newPage();
            await other.goto(`/notes/${id}`);
            await other.getByTestId('open-reading').click();
            const otherLayer = other.getByTestId('reading-layer');
            await expect(otherLayer).toHaveAttribute('data-phase', 'ready');
            await expect(otherLayer.locator('.sn-media-placeholder')).toBeVisible();
            expect(external, '点击之前没有任何外部请求').toEqual([]);
            await otherLayer.getByTestId('external-media-load').click();
            // WebKit 可能把同一张请求两次，只看地址
            await expect.poll(() => [...new Set(external)]).toEqual(['https://img.example.com/reading.png']);
            await expect(otherLayer.getByTestId('external-media-notice')).toHaveCount(0);
            const loadedImage = otherLayer.locator('img[src="https://img.example.com/reading.png"]');
            await expect(loadedImage).toHaveCount(1);
            await otherLayer.getByTestId('reading-close').click();
            await expect(otherLayer).toHaveCount(0);

            // 阅读层里点的只管这一次：再打开还是占位和那一行
            await other.getByTestId('open-reading').click();
            await expect(otherLayer).toHaveAttribute('data-phase', 'ready');
            await expect(otherLayer.getByTestId('external-media-notice')).toBeVisible();
            await otherLayer.getByTestId('reading-close').click();
            await expect(otherLayer).toHaveCount(0);

            // 在编辑页上点过「全部加载」（预览里才有外部媒体）：全屏阅读里直接加载，没有那一行
            await other.getByTestId('view-preview').click();
            await expect(other.getByTestId('external-media-notice')).toContainText('本篇有 1 个外部媒体未加载');
            await other.getByTestId('external-media-load').click();
            await expect(other.getByTestId('external-media-notice')).toHaveCount(0);
            await other.getByTestId('open-reading').click();
            await expect(otherLayer).toHaveAttribute('data-phase', 'ready');
            await expect(loadedImage).toHaveCount(1);
            await expect(otherLayer.locator('.sn-media-load')).toHaveCount(0);
            await expect(otherLayer.getByTestId('external-media-notice')).toHaveCount(0);
            await otherLayer.getByTestId('reading-close').click();
            await expect(otherLayer).toHaveCount(0);

            // 刷新以后：只记在内存里（这次打开期间），又是占位和那一行
            await other.reload();
            await other.getByTestId('open-reading').click();
            await expect(otherLayer).toHaveAttribute('data-phase', 'ready');
            await expect(otherLayer.getByTestId('external-media-notice')).toBeVisible();
        } finally {
            await context.close();
        }
    });

    test('目录、全屏阅读的收尾：删掉这里建的笔记，目录栏收起', async () => {
        for (const id of created) {
            for (const request of [`/api/v1/notes/${id}`, `/api/v1/trash/note/${id}`]) {
                const res = await page().request.delete(request, { headers: { origin: ctx.origin(), ...apiHeaders } });
                expect(res.status(), await res.text()).toBe(200);
            }
        }
        await page().evaluate(() => localStorage.removeItem('securenote-outline-open'));
        await page().goto('/');
        await expect(page().getByTestId('home-page')).toBeVisible();
        await expect(page().getByTestId('note-item')).toHaveCount(0);
    });
}
