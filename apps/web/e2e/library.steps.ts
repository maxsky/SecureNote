import { randomUUID } from 'node:crypto';
// 文件夹、笔记、编辑器的端到端测试。接在外壳的流程里（登录之后、全程检查之前），
// 所以编辑器也在线上的内容安全策略下运行，它的请求同样接受「没有第三方请求」的检查。
//
// 两个视口跑同一份步骤：两套界面上做法不同的地方（菜单、进入文件夹、新建、移动到……）交给 ctx.ui()（e2e/support.ts）。
// 设置页的移动版还没有做（路线图 6.9 的阶段 4），那几条在移动视口下跳过。
import {
    type Browser,
    type BrowserContext,
    expect,
    type Locator,
    type Page,
    type Request,
    test,
} from '@playwright/test';
import {
    apiHeaders,
    defaultColorScheme,
    downloadVia,
    EXTERNAL_IMAGES_PATH,
    fetchedByInstance,
    resultPath,
    rewriteJson,
    submitLogin,
    type ViewportActions,
} from './support';

export interface LibraryContext {
    page(): Page;
    context(): BrowserContext;
    origin(): string;
    isMobile(): boolean;
    /** 按视口区分的操作（e2e/support.ts）。target 不给时是主页面 */
    ui(target?: Page): ViewportActions;
    /** 认领时设的主密码。需要真的再次验证的用例用它 */
    password(): string;
    screenshot(name: string): Promise<unknown>;
}

interface NoteDetail {
    note: { id: string; title: string; format: string; content_version: number; folder_id: string | null };
    doc: string | null;
    markdown: string;
}

const MARKDOWN_SOURCE = [
    '#  会议记录  ',
    '',
    '*  星号列表，两个空格',
    '-   减号列表',
    '',
    '行内公式 $E = mc^2$，以及花了 $5 和 $6。',
    '',
    '```mermaid',
    'flowchart LR',
    '  A[开始] --> B[结束]',
    '```',
    '',
    '<img src="https://tracker.example.com/pixel.png" onerror="window.__e2eXss = 1">',
    '<script>window.__e2eXss = 1</script>',
    '',
    '![外部图片](https://img.example.com/photo.png)',
    '',
].join('\n');

export function registerLibraryTests(ctx: LibraryContext): void {
    const page = () => ctx.page();
    const noteItems = (): Locator => page().getByTestId('note-item');
    const saveState = (target: Page = page()): Locator => target.getByTestId('save-state');
    const richBody = (target: Page = page()): Locator => target.locator('[data-testid="rich-editor"] .ProseMirror');
    const sourceBody = (target: Page = page()): Locator =>
        target.locator('[data-testid="markdown-editor"] .cm-content');
    const preview = (target: Page = page()): Locator =>
        target.locator('[data-testid="markdown-editor"] .sn-md-preview');
    const titleInput = (target: Page = page()): Locator => target.locator('[data-testid="note-title"] input');
    const currentNoteId = (target: Page = page()): string => new URL(target.url()).pathname.split('/').pop()!;
    const fetchNote = async (id: string): Promise<NoteDetail> =>
        // 只读的查询：碰上空闲连接刚被本机实例关掉（ECONNRESET）时重试
        (await (
            await page().request.get(`/api/v1/notes/${id}`, { headers: apiHeaders, maxRetries: 2 })
        ).json()) as NoteDetail;
    /** 等这篇笔记保存完成。 */
    const expectSaved = (target: Page = page()) => expect(saveState(target)).toHaveAttribute('data-state', 'clean');

    /** 两篇笔记的 id，后面的用例要用。 */
    const ids = { rich: '', markdown: '' };

    test('移动视口：打开不存在的笔记，说明找不到，可以回到列表', async () => {
        test.skip(!ctx.isMobile(), '只针对移动视口');
        await page().goto('/notes/00000000-0000-7000-8000-000000000001');
        await expect(page().getByTestId('note-missing')).toBeVisible();
        await page().getByRole('button', { name: '返回列表' }).click();
        await expect(page()).toHaveURL(`${ctx.origin()}/`);
        await expect(page().getByTestId('home-page')).toBeVisible();
    });

    test('文件夹：新建、新建子文件夹、重命名', async () => {
        await page().goto('/');
        await expect(page().getByTestId('folder-create')).toBeVisible();

        await page().getByTestId('folder-create').click();
        // 名称不能为空
        await page().getByRole('button', { name: '确定' }).click();
        await expect(page().getByText('请输入文件夹名称')).toBeVisible();
        await page().locator('[data-testid="folder-name"] input').fill('工作');
        await page().locator('[data-testid="folder-name"] input').press('Enter');
        const work = page().getByTestId('folder-node').filter({ hasText: '工作' });
        await expect(work).toBeVisible();

        // 菜单（桌面右键，移动端条目上的「更多」）：新建子文件夹
        await ctx.ui().menu(work, '新建子文件夹');
        await page().locator('[data-testid="folder-name"] input').fill('项目');
        await page().locator('[data-testid="folder-name"] input').press('Enter');
        await expect(page().getByTestId('folder-name-dialog')).toBeHidden();

        // 进入文件夹：地址和列表的标题跟着变，子文件夹在里面（桌面的树里已经展开）
        await ctx.ui().openFolder('工作');
        await expect(page()).toHaveURL(/\/folders\/[0-9a-f-]{36}$/);
        await expect(page().getByTestId('note-list-heading')).toHaveText('工作');
        await expect(page().getByTestId('folder-node').filter({ hasText: '项目' })).toBeVisible();

        // 重命名
        await ctx.ui().menu(page().getByTestId('folder-node').filter({ hasText: '项目' }), '重命名');
        await page().locator('[data-testid="folder-name"] input').fill('项目甲');
        await page().locator('[data-testid="folder-name"] input').press('Enter');
        await expect(page().getByTestId('folder-node').filter({ hasText: '项目甲' })).toBeVisible();
        await expect(page().getByTestId('folder-name-dialog')).toBeHidden();
        await expect(page().locator('.van-action-sheet:visible')).toHaveCount(0);
        await ctx.screenshot('11-folders');

        // 移动端的首页：文件夹的列表，私密笔记本的入口在导航栏左边。看完回到「工作」里，后面的用例在那里新建
        if (ctx.isMobile()) {
            await ctx.ui().back();
            await expect(page().getByTestId('home-page')).toBeVisible();
            await expect(page().getByTestId('open-vault')).toBeVisible();
            await ctx.screenshot('11a-home-folders');
            await ctx.ui().openFolder('工作');
            await expect(page().getByTestId('note-list-heading')).toHaveText('工作');
        }
    });

    // 下面共用的列表、搜索、回收站用例要用编辑页建的笔记，移动端的编辑页在路线图 6.9 的阶段 3。
    // 在那之前，移动端用接口建两篇笔记，先把这几屏走一遍；阶段 3 放开共用的用例之后删掉这一条
    test('富文本笔记：新建、输入、自动保存，刷新后内容还在', async () => {
        await page().getByTestId('note-create').click();
        await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
        ids.rich = currentNoteId();
        await expect(richBody()).toBeVisible();

        await titleInput().fill('购物清单');
        await richBody().click();
        // 「## 」是 Markdown 快捷输入，会变成二级标题
        await page().keyboard.type('## 今天要买');
        await page().keyboard.press('Enter');
        await page().keyboard.type('牛奶、鸡蛋、面包');
        await expect(saveState()).toHaveAttribute('data-state', 'dirty');
        // 停止输入几秒后自动保存
        await expectSaved();
        await expect(richBody().locator('h2')).toHaveText('今天要买');

        const stored = await fetchNote(ids.rich);
        expect(stored.note).toMatchObject({ title: '购物清单', format: 'rich', content_version: 2 });
        expect(stored.markdown).toBe('## 今天要买\n\n牛奶、鸡蛋、面包');
        expect(JSON.parse(stored.doc!).content[0]).toMatchObject({ type: 'heading', attrs: { level: 2 } });
        // 笔记建在当前选中的文件夹里
        expect(stored.note.folder_id).not.toBeNull();

        // 列表里显示标题和摘要（移动端先回到列表，再打开回来）
        await ctx.ui().showList();
        const item = noteItems().filter({ hasText: '购物清单' });
        await expect(item).toContainText('今天要买');
        if (ctx.isMobile()) await ctx.ui().openNote('购物清单');

        await page().reload();
        await expect(richBody().locator('h2')).toHaveText('今天要买');
        await expect(titleInput()).toHaveValue('购物清单');
        // 只是打开，没有改动，不应该触发保存
        await expect(saveState()).toHaveAttribute('data-state', 'clean');
        expect((await fetchNote(ids.rich)).note.content_version).toBe(2);
        await ctx.screenshot('12-rich-note');
        if (ctx.isMobile()) {
            // 深色模式下看一眼编辑页
            await page().emulateMedia({ colorScheme: 'dark' });
            await expect(page().locator('html')).toHaveAttribute('data-sn-theme', 'dark');
            await ctx.screenshot('12b-rich-note-dark');
            await page().emulateMedia({ colorScheme: defaultColorScheme() });
            await expect(page().locator('html')).toHaveAttribute('data-sn-theme', defaultColorScheme());

            // 内容很短时编辑区不能滚动：否则输入时浏览器把光标滚进视野，顶上的内容会被推出去一截
            const overflow = await page()
                .getByTestId('rich-editor')
                .evaluate((host) => host.parentElement!.scrollHeight - host.parentElement!.clientHeight);
            expect(overflow).toBe(0);

            // 可见区域变矮（相当于弹出了软键盘）：工具栏跟着上来，贴着可见区域的下边
            const full = page().viewportSize()!;
            const toolbarBottom = async () => {
                const box = await page().getByTestId('editor-toolbar').boundingBox();
                return Math.round(box!.y + box!.height);
            };
            await expect.poll(toolbarBottom).toBe(full.height);
            await page().setViewportSize({ width: full.width, height: 480 });
            try {
                await expect.poll(toolbarBottom).toBe(480);
                await expect(richBody()).toBeVisible();
            } finally {
                await page().setViewportSize(full);
            }
        }
    });

    test('Markdown 笔记：源码原样保存；预览显示公式和图表，源码里的 HTML 不被执行', async () => {
        await ctx.ui().createNote('markdown');
        // 此刻地址可能还是上一篇笔记的，等它换成新建的这一篇
        await expect.poll(() => currentNoteId()).not.toBe(ids.rich);
        await expect(page().getByTestId('markdown-editor')).toBeVisible();
        ids.markdown = currentNoteId();
        if (ctx.isMobile()) {
            // 移动端没有分栏，默认是源码
            await expect(page().getByTestId('view-split')).toHaveCount(0);
            await expect(page().locator('.van-tab--active')).toContainText('源码');
        } else {
            // 新建的 Markdown 笔记默认是分栏：左边写源码，右边看效果
            await expect(page().getByTestId('view-split')).toHaveClass(/n-radio-button--checked/);
        }

        // 新建的笔记没有内容，直接进源码视图才能输入
        await page().getByTestId('view-source').click();
        await sourceBody().click();
        await page().keyboard.insertText(MARKDOWN_SOURCE);
        await titleInput().fill('会议记录');
        await expectSaved();

        // 存进去的源码与输入逐字一致：空格、列表符号、行尾空格、没有被执行的 HTML 都原样保留
        const stored = await fetchNote(ids.markdown);
        expect(stored.markdown).toBe(MARKDOWN_SOURCE);
        expect(stored.doc).toBeNull();
        expect(stored.note).toMatchObject({ title: '会议记录', format: 'markdown' });

        await page().getByTestId('view-preview').click();
        await expect(preview().locator('h1')).toHaveText('会议记录');
        // 公式由 KaTeX 渲染；金额不是公式
        await expect(preview().locator('.katex').first()).toBeVisible();
        await expect(preview().locator('.katex')).toHaveCount(1);
        await expect(preview()).toContainText('花了 $5 和 $6');
        // 图表由 Mermaid 渲染
        await expect(preview().locator('.sn-diagram-ready svg')).toBeVisible();
        // 原始 HTML 按文字显示，没有变成元素，更没有执行
        await expect(preview()).toContainText('<script>window.__e2eXss = 1</script>');
        await expect(preview().locator('script')).toHaveCount(0);
        await expect(preview().locator('img[src*="tracker.example.com"]')).toHaveCount(0);
        expect(await page().evaluate(() => (window as unknown as { __e2eXss?: number }).__e2eXss)).toBeUndefined();
        // 外部图片默认不加载：显示占位和来源的域名，并提示有几个没加载
        await expect(preview().locator('.sn-media-placeholder')).toContainText('img.example.com');
        await expect(page().getByTestId('external-media-notice')).toContainText('1 个外部媒体');
        await ctx.screenshot('13-markdown-preview');

        if (ctx.isMobile()) {
            // 重新打开：记住了上次的视图（预览），源码仍然逐字一致
            await page().reload();
            await expect(preview().locator('.katex').first()).toBeVisible();
            await page().getByTestId('view-source').click();
            await expect(sourceBody()).toBeVisible();
        } else {
            // 分栏：源码和预览同时可见
            await page().getByTestId('view-split').click();
            await expect(sourceBody()).toBeVisible();
            await expect(preview()).toBeVisible();

            // 重新打开：记住了上次的视图，源码仍然逐字一致
            await page().reload();
            await expect(sourceBody()).toBeVisible();
            await expect(preview().locator('.katex').first()).toBeVisible();
        }
        expect((await fetchNote(ids.markdown)).markdown).toBe(MARKDOWN_SOURCE);
    });

    test('编辑区底部留白：默认留可见高度的一半；设置里可以关掉、按 10% 调，存在服务端', async () => {
        /** 底部留白占可见高度的百分之几：按最近的那个容器（富文本是外面那层滚动区域，Markdown 是两栏）的高度算 */
        const endSpace = (selector: string) =>
            page()
                .locator(selector)
                .evaluate((el) => {
                    let box = el.parentElement;
                    while (box && getComputedStyle(box).containerType !== 'size') box = box.parentElement;
                    return Math.round(
                        (parseFloat(getComputedStyle(el).paddingBottom) / (box?.clientHeight ?? 1)) * 100,
                    );
                });
        const richEnd = () => endSpace('[data-testid="rich-editor"] .ProseMirror');
        const paddingOf = (selector: string) =>
            page()
                .locator(selector)
                .evaluate((el) => getComputedStyle(el).paddingBottom);
        const openPreferences = async () => {
            await ctx.ui().showList();
            await ctx.ui().tab('settings');
            await ctx.ui().settingsSection('偏好');
        };
        /** 等这一次偏好存到服务端（数值停手 0.5 秒才存，离开设置页之前要等它） */
        const saved = () =>
            page().waitForResponse(
                (response) => response.url().endsWith('/api/v1/preferences') && response.request().method() === 'PATCH',
            );
        const serverPreferences = async () =>
            (await (await page().request.get('/api/v1/preferences', { headers: apiHeaders })).json()) as {
                editor_end_space_enabled: boolean;
                editor_end_space: number;
            };
        const toggle = async () => {
            const done = saved();
            await page().getByTestId('pref-end-space').click();
            expect((await done).status()).toBe(200);
        };
        /** 设置里的百分比改成 to（桌面在输入框里填，移动端点步进器的加减，连点只存一次） */
        const setPercent = async (from: number, to: number) => {
            const done = saved();
            const field = page().getByTestId('pref-end-space-percent');
            if (ctx.isMobile()) {
                const button = field.locator(to > from ? '.van-stepper__plus' : '.van-stepper__minus');
                for (let step = 0; step < Math.abs(to - from) / 10; step += 1) await button.click();
            } else {
                await field.locator('input').fill(String(to));
                await field.locator('input').press('Tab');
            }
            expect((await done).status()).toBe(200);
        };

        // 默认开着，留一半
        await page().goto(`/notes/${ids.markdown}`);
        await expect(sourceBody()).toBeVisible();
        expect(await endSpace('[data-testid="markdown-editor"] .cm-content')).toBe(50);
        if (!ctx.isMobile()) {
            expect(await endSpace('[data-testid="markdown-editor"] .sn-md-preview')).toBe(50);
            // 截图：可见区域矮一些，两栏都滚到底，最后一行停在中间一带
            const full = page().viewportSize()!;
            await page().setViewportSize({ width: full.width, height: 640 });
            try {
                await expect(preview().locator('.katex').first()).toBeVisible();
                for (const selector of ['.cm-scroller', '.sn-md-preview']) {
                    await page()
                        .locator(`[data-testid="markdown-editor"] ${selector}`)
                        .evaluate((el) => (el.scrollTop = el.scrollHeight));
                }
                await page().waitForTimeout(300);
                await ctx.screenshot('13c-end-space');
            } finally {
                await page().setViewportSize(full);
            }
        }
        await page().goto(`/notes/${ids.rich}`);
        await expect(richBody()).toBeVisible();
        expect(await richEnd()).toBe(50);

        // 关掉：和原来一样，只有普通的内边距，到最后一行就滚不动了
        await openPreferences();
        await toggle();
        expect(await serverPreferences()).toMatchObject({ editor_end_space_enabled: false, editor_end_space: 50 });
        await ctx.ui().leaveSettings();
        await page().goto(`/notes/${ids.rich}`);
        await expect(richBody()).toBeVisible();
        expect(await paddingOf('[data-testid="rich-editor"] .ProseMirror')).toBe('16px');

        // 打开、调成 30%：存在服务端（所有设备共用），刷新以后还是 30%
        await openPreferences();
        await toggle();
        await setPercent(50, 30);
        expect(await serverPreferences()).toMatchObject({ editor_end_space_enabled: true, editor_end_space: 30 });
        await ctx.screenshot('13d-end-space-setting');
        await ctx.ui().leaveSettings();
        await page().goto(`/notes/${ids.rich}`);
        await expect(richBody()).toBeVisible();
        await expect.poll(richEnd).toBe(30);
        await page().reload();
        await expect(richBody()).toBeVisible();
        await expect.poll(richEnd).toBe(30);

        // 改回默认，不影响后面的截图
        await openPreferences();
        await setPercent(30, 50);
        expect(await serverPreferences()).toMatchObject({ editor_end_space_enabled: true, editor_end_space: 50 });
        await ctx.ui().leaveSettings();
        await page().goto(`/notes/${ids.rich}`);
        await expect(richBody()).toBeVisible();
        await expect.poll(richEnd).toBe(50);
    });

    test('列表：置顶、移动、删除', async () => {
        await ctx.ui().recent();
        await expect(page().getByTestId('note-list-heading')).toHaveText('最新');
        await expect(noteItems()).toHaveCount(2);
        // 最近编辑的在前
        await expect(noteItems().first()).toContainText('会议记录');

        // 「最新」只看编辑时间：置顶之后有图钉，但不提到最前面
        await ctx.ui().menu(noteItems().filter({ hasText: '购物清单' }), '置顶');
        await expect(noteItems().filter({ hasText: '购物清单' }).getByTestId('note-pinned')).toBeVisible();
        await expect(noteItems().first()).toContainText('会议记录');

        // 移动到最外层
        // 紧接着上一个菜单再按右键：上一个菜单可能还在消失的动画里，新的菜单不能被它连带着关掉
        await ctx.ui().menu(noteItems().filter({ hasText: '购物清单' }), '移动到…');
        const moveDialog = page().getByTestId('note-move-dialog');
        await expect(moveDialog).toBeVisible();
        await ctx.ui().pickMoveTarget(moveDialog, null);
        await expect(page().getByText('已移动')).toBeVisible();
        expect((await fetchNote(ids.rich)).note.folder_id).toBeNull();

        // 「我的文件夹」：最外层的文件夹在前，下面是没放进文件夹的笔记，置顶的在最前面
        await ctx.ui().root();
        await expect(page()).toHaveURL(ctx.origin() + '/');
        await expect(ctx.ui().subfolders().filter({ hasText: '工作' })).toBeVisible();
        await expect(noteItems()).toHaveCount(2);
        await expect(noteItems().first()).toContainText('购物清单');
        await ctx.screenshot('11b-root');

        // 「工作」文件夹里现在没有笔记了（Markdown 那一篇是在最外层建的）。
        // 它下面还有子文件夹：列表里只列出子文件夹，排在笔记的位置之前
        const work = page().getByTestId('folder-node').filter({ hasText: '工作' });
        await work.click();
        await expect(page().getByTestId('note-list-heading')).toHaveText('工作');
        await expect(ctx.ui().subfolders().first()).toBeVisible();
        await expect(noteItems()).toHaveCount(0);
        await ctx.ui().root();
        await expect(noteItems()).toHaveCount(2);

        // 把 Markdown 那一篇移进「工作」
        await ctx.ui().menu(noteItems().filter({ hasText: '会议记录' }), '移动到…');
        await ctx.ui().pickMoveTarget(page().getByTestId('note-move-dialog'), '工作');
        await expect(page().getByTestId('note-move-dialog')).toBeHidden();
        expect((await fetchNote(ids.markdown)).note.folder_id).not.toBeNull();
        await work.click();
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText('会议记录');
        // 放进文件夹的不在最外层的列表里，「最新」里两篇都有，没有文件夹
        await ctx.ui().root();
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText('购物清单');
        await ctx.ui().recent();
        await expect(noteItems()).toHaveCount(2);
        await expect(ctx.isMobile() ? page().getByTestId('folder-node') : ctx.ui().subfolders()).toHaveCount(0);
        await ctx.screenshot('11c-recent');
        // 从「最新」点开一篇，列表还停在「最新」；直接打开它的地址，旁边是「我的文件夹」，不亮出最近写的
        await noteItems().first().click();
        await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
        await ctx.ui().showList();
        await expect(page().getByTestId('note-list-heading')).toHaveText('最新');
        if (!ctx.isMobile()) {
            await page().reload();
            await expect(page().getByTestId('note-list-heading')).toHaveText('我的文件夹');
        }
    });

    test('两处同时编辑同一篇：不覆盖，两份内容都保留', async ({ browser }) => {
        await page().goto(`/notes/${ids.rich}`);
        await expect(richBody().locator('h2')).toBeVisible();

        // 另一台设备（另一个浏览器上下文，同一个登录状态）打开同一篇，改了并保存
        const other = await openSecondDevice(browser, ctx, `/notes/${ids.rich}`);
        try {
            await richBody(other.page).locator('p').last().click();
            await other.page.keyboard.press('End');
            await other.page.keyboard.type('。另一台设备加的');
            await expectSaved(other.page);
        } finally {
            await other.close();
        }

        // 这边还不知道，接着改
        await richBody().locator('p').last().click();
        await page().keyboard.press('End');
        await page().keyboard.type('。这台设备加的');
        // 保存时发现基准版本过期，弹出选择
        await expect(page().getByTestId('conflict-dialog')).toBeVisible();
        await ctx.screenshot('14-conflict');
        await page().getByTestId('conflict-copy').click();
        await expect(page().getByTestId('conflict-dialog')).toBeHidden();
        await expect(page().getByText('你的版本已另存为副本')).toBeVisible();

        // 当前这篇换成了另一台设备的版本；自己的版本在副本里
        await expect(richBody()).toContainText('另一台设备加的');
        await expect(richBody()).not.toContainText('这台设备加的');
        await expect(saveState()).toHaveAttribute('data-state', 'clean');
        await ctx.ui().showList();
        const copy = noteItems().filter({ hasText: '冲突副本' });
        await expect(copy).toHaveCount(1);
        await expect(copy).toContainText('购物清单');
        await copy.click();
        await expect(richBody()).toContainText('这台设备加的');
        await expect(richBody()).not.toContainText('另一台设备加的');
    });

    test('断网时显示离线状态，网络恢复后自动重试并保存', async () => {
        await page().goto(`/notes/${ids.rich}`);
        await expect(richBody().locator('h2')).toBeVisible();

        // 保存请求一律连不上
        await page().route('**/api/v1/notes/*/content', (route) => route.abort('connectionrefused'));
        await richBody().locator('p').last().click();
        await page().keyboard.press('End');
        await page().keyboard.type('。断网时写的');
        await expect(saveState()).toHaveAttribute('data-state', 'offline');
        await expect(saveState()).toContainText('离线');
        expect((await fetchNote(ids.rich)).markdown).not.toContain('断网时写的');

        // 网络恢复：不需要任何操作，几秒后自动重试
        await page().unroute('**/api/v1/notes/*/content');
        await expectSaved();
        expect((await fetchNote(ids.rich)).markdown).toContain('断网时写的');
    });

    test('新建的空笔记转换类型：转换后还开着、能接着写；转换后仍空着离开的不留下', async () => {
        const convertTo = async (label: string) => {
            await page().getByTestId('note-more').click();
            await page().getByText(label).click();
            await page().getByTestId('convert-in-place').click();
        };
        const statusOf = async (id: string) =>
            (await page().request.get(`/api/v1/notes/${id}`, { headers: apiHeaders, maxRetries: 2 })).status();
        await ctx.ui().root();
        const before = await noteItems().count();

        await ctx.ui().createNote('rich');
        await expect(richBody()).toBeVisible();
        const id = currentNoteId();
        await convertTo('转换为 Markdown 笔记');
        await expect(page().getByTestId('markdown-editor')).toBeVisible();
        expect(currentNoteId()).toBe(id);
        expect((await fetchNote(id)).note.format).toBe('markdown');
        // 再转回来也一样
        await convertTo('转换为富文本笔记');
        await expect(richBody()).toBeVisible();
        expect((await fetchNote(id)).note.format).toBe('rich');

        // 一直空着：离开时和别的空笔记一样不留下
        await ctx.ui().showList();
        await ctx.ui().root();
        await expect.poll(() => statusOf(id)).toBe(404);
        await expect(noteItems()).toHaveCount(before);
    });

    test('新建：什么都不写就离开不留下；写了又删空也不留下；断网时先存在本机，连上后自动上传', async () => {
        const creates: string[] = [];
        const onRequest = (request: Request) => {
            if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/notes') {
                creates.push(request.url());
            }
        };
        const statusOf = async (id: string) =>
            (await page().request.get(`/api/v1/notes/${id}`, { headers: apiHeaders, maxRetries: 2 })).status();
        const leave = async () => {
            await ctx.ui().showList();
            await ctx.ui().root();
        };
        page().on('request', onRequest);
        try {
            await ctx.ui().root();
            const before = await noteItems().count();

            // 什么都不写就离开：没发过请求，服务端没有，列表里也没有
            await ctx.ui().createNote('rich');
            await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
            await expect(richBody()).toBeVisible();
            const untouched = currentNoteId();
            // 还没存，也不用存：不显示保存状态
            await expect(saveState()).toHaveCount(0);
            // 断一下网再连上：没写过的照样不建
            await ctx.context().setOffline(true);
            await ctx.context().setOffline(false);
            await page().waitForTimeout(300);
            await leave();
            await expect(noteItems()).toHaveCount(before);
            expect(await statusOf(untouched)).toBe(404);
            expect(creates).toEqual([]);

            // 写了标题：这时才建；又删空了再离开：彻底删掉，和没建过一样
            await ctx.ui().createNote('rich');
            await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
            await expect.poll(() => currentNoteId()).not.toBe(untouched);
            const erased = currentNoteId();
            await titleInput().fill('马上删掉');
            await expect.poll(() => statusOf(erased)).toBe(200);
            expect(creates).toHaveLength(1);
            await titleInput().fill('');
            await leave();
            await expect.poll(() => statusOf(erased)).toBe(404);
            await expect(noteItems()).toHaveCount(before);

            // 断网时新建：先存在这台设备上，列表和编辑页上都说明
            await ctx.context().setOffline(true);
            try {
                await ctx.ui().createNote('rich');
                await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
                await expect.poll(() => currentNoteId()).not.toBe(erased);
                await titleInput().fill('断网时新建');
                await richBody().click();
                await page().keyboard.type('断网时写的正文');
                await expect(page().getByTestId('unsent-notice')).toContainText('连接服务器失败');
                // 还说明网页登录大约什么时候失效，失效了也不丢
                await expect(page().getByTestId('unsent-notice')).toContainText('网页登录约');
                await expect(saveState()).toHaveAttribute('data-state', 'offline');
                if (!ctx.isMobile()) {
                    const editing = noteItems().filter({ hasText: '断网时新建' });
                    await expect(editing.getByTestId('note-unsent')).toHaveText('离线，未上传');
                    // 一边写，列表上的摘要一边跟着变（草稿写好时更新）
                    await expect(editing).toContainText('断网时写的正文');
                    await ctx.screenshot('14b-offline-new-note');
                }
                // 离开以后还在列表里，可以再打开接着写
                await leave();
                const item = noteItems().filter({ hasText: '断网时新建' });
                await expect(item).toContainText('断网时写的正文');
                await expect(item.getByTestId('note-unsent')).toHaveText('离线，未上传');
                if (ctx.isMobile()) await ctx.screenshot('14b-offline-new-note');
                await ctx.ui().openNote('断网时新建');
                await expect(richBody()).toContainText('断网时写的正文');
                await expect(titleInput()).toHaveValue('断网时新建');
                await expect(page().getByTestId('unsent-notice')).toBeVisible();
                await leave();
            } finally {
                await ctx.context().setOffline(false);
            }

            // 连上以后自动上传：标签消失，服务端有标题和正文
            const item = noteItems().filter({ hasText: '断网时新建' });
            await expect(item.getByTestId('note-unsent')).toHaveCount(0, { timeout: 15_000 });
            const uploaded = (await item.getAttribute('data-note-id'))!;
            await expect
                .poll(async () => (await fetchNote(uploaded)).markdown, { timeout: 15_000 })
                .toBe('断网时写的正文');
            expect((await fetchNote(uploaded)).note.title).toBe('断网时新建');

            // 收拾：删掉它，后面的用例按原来的篇数数
            await ctx.ui().menu(item, '删除');
            await expect(noteItems()).toHaveCount(before);
            const purged = await page().request.delete(`/api/v1/trash/note/${uploaded}`, {
                headers: { origin: ctx.origin(), ...apiHeaders },
            });
            expect(purged.ok()).toBe(true);
        } finally {
            page().off('request', onRequest);
        }
    });

    test('写保护期间改动只进本地草稿，重新打开后可以恢复', async () => {
        await page().goto(`/notes/${ids.rich}`);
        await expect(richBody().locator('h2')).toBeVisible();

        // 服务端说今日写入额度已用完（响应是伪造的）
        await page().route('**/api/v1/notes/*/content', (route) =>
            route.fulfill({
                status: 503,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: { code: 'write_protected', message: 'forged', details: { retry_after: 3600 } },
                }),
            }),
        );
        await richBody().locator('p').last().click();
        await page().keyboard.press('End');
        await page().keyboard.type('。写保护时写的');
        await expect(saveState()).toHaveAttribute('data-state', 'write_protected');
        await expect(saveState()).toContainText('改动存在本机');
        // 顶栏同时亮出写保护的提示和恢复时间
        await expect(page().getByTestId('write-protection')).toContainText('写保护中');
        await ctx.screenshot('15-write-protected');

        // 离开页面：还有没保存的改动，浏览器会先问一句。这里确认离开
        let asked = false;
        page().once('dialog', (dialog) => {
            asked = dialog.type() === 'beforeunload';
            void dialog.accept();
        });
        await page().reload();
        expect(asked, '离开前浏览器应当提醒还有没保存的改动').toBe(true);

        // 重新打开：服务端没有这句话，草稿里有
        await expect(page().getByTestId('draft-prompt')).toBeVisible();
        await expect(richBody()).not.toContainText('写保护时写的');
        expect((await fetchNote(ids.rich)).markdown).not.toContain('写保护时写的');
        await ctx.screenshot('16-draft');

        // 额度恢复之后，恢复草稿并保存
        await page().unroute('**/api/v1/notes/*/content');
        await page().getByRole('button', { name: '恢复草稿' }).click();
        await expect(richBody()).toContainText('写保护时写的');
        await expectSaved();
        expect((await fetchNote(ids.rich)).markdown).toContain('写保护时写的');

        // 草稿用掉了，再打开不会再问
        await page().reload();
        await expect(richBody()).toContainText('写保护时写的');
        await expect(page().getByTestId('draft-prompt')).toHaveCount(0);
    });

    test('Cloudflare 的 D1 额度用完：改动留在本机，提示几时恢复；到点自动保存', async () => {
        await page().goto(`/notes/${ids.rich}`);
        await expect(richBody().locator('h2')).toBeVisible();

        // 服务端说 D1 的当日额度用完了，5 秒后恢复（响应是伪造的，真的用完要等到 UTC 零点）
        await page().route('**/api/v1/notes/*/content', (route) =>
            route.fulfill({
                status: 503,
                contentType: 'application/json',
                headers: { 'Retry-After': '5' },
                body: JSON.stringify({
                    error: {
                        code: 'quota_exhausted',
                        message: 'forged',
                        details: { retry_after: 5, limit: 'rows_written' },
                    },
                }),
            }),
        );
        await richBody().locator('p').last().click();
        await page().keyboard.press('End');
        await page().keyboard.type('。额度用完时写的');
        await expect(saveState()).toHaveAttribute('data-state', 'quota_exhausted');
        await expect(saveState()).toContainText('改动存在本机');
        const notice = page().getByTestId('write-protection');
        await expect(notice).toHaveAttribute('data-reason', 'quota_exhausted');
        await expect(notice).toContainText(/今日额度已用完，.*秒.*后恢复/);
        await ctx.screenshot('15b-quota-exhausted');
        expect((await fetchNote(ids.rich)).markdown).not.toContain('额度用完时写的');

        // 额度恢复：不用任何操作，到点自动把草稿里的改动存上，提示消失
        await page().unroute('**/api/v1/notes/*/content');
        await expectSaved();
        await expect(notice).toHaveCount(0);
        expect((await fetchNote(ids.rich)).markdown).toContain('额度用完时写的');
    });

    test('登出时有存不上的改动：先问一句；确认后本机的草稿被清掉', async ({ browser }) => {
        const other = await openSecondDevice(browser, ctx, `/notes/${ids.rich}`);
        try {
            await expect(richBody(other.page).locator('h2')).toBeVisible();
            // 保存请求一律连不上，改动只能留在草稿里
            await other.page.route('**/api/v1/notes/*/content', (route) => route.abort('connectionrefused'));
            await richBody(other.page).locator('p').last().click();
            await other.page.keyboard.press('End');
            await other.page.keyboard.type('。登出前没存上的');
            await expect(saveState(other.page)).toHaveAttribute('data-state', 'offline');
            await expect.poll(() => storedCount(other.page, 'securenote-drafts', 'normal')).toBe(1);

            // 登出的响应是伪造的，免得把主流程的会话也登出了
            let logouts = 0;
            await other.page.route('**/api/v1/auth/logout', (route) => {
                logouts += 1;
                return route.fulfill({ status: 204 });
            });

            // 第一次：取消。还在原来的页面（移动端要先回到首页才有登出），草稿还在，也没有发登出请求
            await ctx.ui(other.page).logout();
            await expect(other.page.getByText('有 1 篇笔记的改动未保存')).toBeVisible();
            // 移动端动作面板的「取消」可能还在淡出，确认框是最后弹出的那个
            await other.page.getByRole('button', { name: '取消', exact: true }).last().click();
            if (!ctx.isMobile()) await expect(richBody(other.page)).toContainText('登出前没存上的');
            expect(logouts).toBe(0);
            expect(await storedCount(other.page, 'securenote-drafts', 'normal')).toBe(1);

            // 第二次：仍然登出。草稿清掉，而且离开页面时不会再写回来
            await ctx.ui(other.page).logout();
            await other.page.getByRole('button', { name: '仍然登出', exact: true }).click();
            await expect(other.page).toHaveURL(ctx.origin() + '/login');
            expect(logouts).toBe(1);
            await other.page.waitForTimeout(1500);
            expect(await storedCount(other.page, 'securenote-drafts', 'normal')).toBe(0);
        } finally {
            await other.close();
        }
        // 服务端没有这句话
        expect((await fetchNote(ids.rich)).markdown).not.toContain('登出前没存上的');
    });

    test('锁屏上点「登出」时有存不上的改动：同样先问一句', async ({ browser }) => {
        const other = await openSecondDevice(browser, ctx, `/notes/${ids.rich}`);
        try {
            await expect(richBody(other.page).locator('h2')).toBeVisible();
            await other.page.route('**/api/v1/notes/*/content', (route) => route.abort('connectionrefused'));
            await richBody(other.page).locator('p').last().click();
            await other.page.keyboard.press('End');
            await other.page.keyboard.type('。锁屏时没存上的');
            await expect(saveState(other.page)).toHaveAttribute('data-state', 'offline');
            await expect.poll(() => storedCount(other.page, 'securenote-drafts', 'normal')).toBe(1);

            // 这台「设备」和主流程是同一个会话：锁屏、登出的响应都伪造，只在这里显示锁屏，服务端的会话不受影响
            await other.page.route('**/api/v1/auth/lock', (route) => route.fulfill({ status: 204 }));
            let logouts = 0;
            await other.page.route('**/api/v1/auth/logout', (route) => {
                logouts += 1;
                return route.fulfill({ status: 204 });
            });
            await ctx.ui(other.page).lock();
            const lockScreen = other.page.getByTestId('lock-screen');
            await expect(lockScreen).toBeVisible();

            // 第一次：取消。还在锁屏上，草稿还在，也没有发登出请求
            await other.page.getByTestId('lock-logout').click();
            await expect(other.page.getByText('有 1 篇笔记的改动未保存')).toBeVisible();
            await other.page.getByRole('button', { name: '取消', exact: true }).last().click();
            await expect(lockScreen).toBeVisible();
            expect(logouts).toBe(0);
            expect(await storedCount(other.page, 'securenote-drafts', 'normal')).toBe(1);

            // 第二次：仍然登出。回到登录页，草稿清掉
            await other.page.getByTestId('lock-logout').click();
            await other.page.getByRole('button', { name: '仍然登出', exact: true }).click();
            await expect(other.page).toHaveURL(ctx.origin() + '/login');
            expect(logouts).toBe(1);
            await other.page.waitForTimeout(1500);
            expect(await storedCount(other.page, 'securenote-drafts', 'normal')).toBe(0);
        } finally {
            await other.close();
        }
        expect((await fetchNote(ids.rich)).markdown).not.toContain('锁屏时没存上的');
    });

    test('会话失效（过期或被吊销）时没存上的改动留在本机，登录页上说明，重新进来后自动存上', async ({ browser }) => {
        const other = await openSecondDevice(browser, ctx, `/notes/${ids.rich}`);
        try {
            await expect(richBody(other.page).locator('h2')).toBeVisible();
            // 先断网，让改动进草稿
            await other.page.route('**/api/v1/notes/*/content', (route) => route.abort('connectionrefused'));
            await richBody(other.page).locator('p').last().click();
            await other.page.keyboard.press('End');
            await other.page.keyboard.type('。会话过期前没存上的');
            await expect(saveState(other.page)).toHaveAttribute('data-state', 'offline');
            await expect.poll(() => storedCount(other.page, 'securenote-drafts', 'normal')).toBe(1);

            // 网络恢复了，但服务端说会话已经失效（响应是伪造的）：重试的那次保存被拒绝，回到登录页
            await other.page.unroute('**/api/v1/notes/*/content');
            await other.page.route('**/api/v1/notes/*/content', (route) =>
                route.fulfill({
                    status: 401,
                    contentType: 'application/json',
                    body: JSON.stringify({ error: { code: 'unauthenticated', message: 'forged' } }),
                }),
            );
            await expect(other.page).toHaveURL(/\/login/, { timeout: 40_000 });
            // 笔记的元数据清掉了，没存上的草稿留着（最多 7 天，2026-12-12 定的）；登录页上说明
            await expect(other.page.getByTestId('login-kept')).toContainText('有 1 篇笔记未保存');
            await expect.poll(() => cachedNoteCount(other.page)).toBe(0);
            expect(await storedCount(other.page, 'securenote-drafts', 'normal')).toBe(1);
            await other.page.screenshot({ path: resultPath('20c-login-kept.png'), animations: 'disabled' });

            // 重新进来（服务端的会话其实还在，伪造的只是那一次响应）：留着的草稿自动存上，说一声
            await other.page.unroute('**/api/v1/notes/*/content');
            await other.page.goto('/');
            await expect(other.page.getByText('上次登录失效时留在本机的改动已经存上（1 篇）')).toBeVisible();
            await expect.poll(() => storedCount(other.page, 'securenote-drafts', 'normal')).toBe(0);
        } finally {
            await other.close();
        }
        expect((await fetchNote(ids.rich)).markdown).toContain('会话过期前没存上的');
    });

    test('类型转换：富文本转成 Markdown 笔记，再转回富文本，笔记还是同一篇', async () => {
        await page().goto(`/notes/${ids.rich}`);
        await expect(richBody().locator('h2')).toBeVisible();
        await page().getByTestId('note-more').click();
        await page().getByText('转换为 Markdown 笔记').click();
        await expect(page().getByTestId('convert-dialog')).toContainText('图片宽度');
        await page().getByTestId('convert-in-place').click();
        await expect(page().getByText('已转换', { exact: true })).toBeVisible();

        // 换成了源码编辑器，地址没变
        await expect(page().getByTestId('markdown-editor')).toBeVisible();
        expect(currentNoteId()).toBe(ids.rich);
        const stored = await fetchNote(ids.rich);
        expect(stored.note.format).toBe('markdown');
        expect(stored.doc).toBeNull();
        expect(stored.markdown).toContain('## 今天要买');

        // Markdown 转回富文本：标题、段落都变回富文本的节点
        await page().getByTestId('note-more').click();
        await page().getByText('转换为富文本笔记').click();
        await expect(page().getByTestId('convert-dialog')).toContainText('编辑器不认识的语法');
        await page().getByTestId('convert-in-place').click();
        await expect(page().getByText('已转换', { exact: true }).last()).toBeVisible();
        await expect(richBody().locator('h2')).toHaveText('今天要买');
        await expect(richBody()).toContainText('牛奶、鸡蛋、面包');
        expect(currentNoteId()).toBe(ids.rich);
        const back = await fetchNote(ids.rich);
        expect(back.note.format).toBe('rich');
        expect(back.doc).toContain('"heading"');

        // 后面的用例（工具栏的差别）要用它当 Markdown 笔记：再转回去
        await page().getByTestId('note-more').click();
        await page().getByText('转换为 Markdown 笔记').click();
        await page().getByTestId('convert-in-place').click();
        await expect(page().getByTestId('markdown-editor')).toBeVisible();
        expect((await fetchNote(ids.rich)).note.format).toBe('markdown');
    });

    test('删除笔记：从列表里消失，编辑栏关闭', async () => {
        await ctx.ui().root();
        const before = await noteItems().count();
        await ctx.ui().menu(noteItems().filter({ hasText: '冲突副本' }), '删除');
        await expect(page().getByText('已移入回收站')).toBeVisible();
        await expect(noteItems()).toHaveCount(before - 1);
    });

    test('搜索：按回车搜索标题和正文，回收站里的搜不到', async () => {
        // 停在一个文件夹里搜：搜的是全部文件夹，和停在哪里无关。
        // 桌面的搜索框在列表上方，移动端点导航栏上的搜索
        await ctx.ui().root();
        await ctx.ui().openFolder('工作');
        await expect(noteItems()).toHaveCount(1);
        await ctx.ui().openSearch();
        const search = page().locator('[data-testid="note-search"] input');
        await search.fill('鸡蛋');
        await search.press('Enter');
        await expect(page()).toHaveURL(/\/search\?q=/);
        await expect(page().getByTestId('note-list-heading')).toHaveText('搜索：鸡蛋');
        // 「购物清单」的正文里有这个词；它的冲突副本也有，但已经在回收站里了
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText('购物清单');

        // 点开搜索结果里的笔记，列表还停在搜索结果上（移动端返回之后）
        await noteItems().first().click();
        await expect(page()).toHaveURL(new RegExp('/notes/' + ids.rich + '$'));
        await ctx.ui().showList();
        await expect(page().getByTestId('note-list-heading')).toHaveText('搜索：鸡蛋');
        await expect(noteItems()).toHaveCount(1);

        // 英文不区分大小写；搜不到时有提示
        await search.fill('FLOWCHART');
        await search.press('Enter');
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText('会议记录');
        // 只在标题里的词：「清单」不在「购物清单」的正文里
        await search.fill('清单');
        await search.press('Enter');
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText('购物清单');
        await search.fill('这个词哪里都没有');
        await search.press('Enter');
        await expect(page().getByTestId('note-list-empty')).toContainText('没有找到匹配的笔记');

        // 清空搜索框：桌面回到原来的列表，移动端留在搜索页
        await search.fill('');
        await search.press('Enter');
        if (ctx.isMobile()) {
            await expect(page().getByTestId('search-hint')).toBeVisible();
            await ctx.screenshot('13b-search');
        } else {
            await expect(page().getByTestId('note-list-heading')).toHaveText('工作');
            await expect(noteItems()).toHaveCount(1);
        }
    });

    test('移动端：搜索从列表右上角的图标进去，返回和「取消」回到原来那一页和滚动位置', async ({ browser }) => {
        test.skip(!ctx.isMobile(), '桌面的搜索框一直在列表上方');
        const headers = { origin: ctx.origin(), ...apiHeaders };
        const request = () => page().request;
        // 一个很长的文件夹（超过列表一次列出的 50 篇），名字也很长；用完彻底删掉
        const folderId = randomUUID();
        const folderName = '一个名字特别特别长、导航栏放不下的文件夹';
        const put = await request().put(`/api/v1/folders/${folderId}`, {
            headers,
            data: { mutation_id: randomUUID(), name: folderName, parent_id: null, sort_key: 'z' },
        });
        expect(put.status(), await put.text()).toBe(200);
        try {
            for (let i = 1; i <= 60; i++) {
                const id = randomUUID();
                const res = await request().post('/api/v1/notes', {
                    headers,
                    data: {
                        mutation_id: randomUUID(),
                        id,
                        folder_id: folderId,
                        title: `长列表第 ${i} 篇`,
                        format: 'markdown',
                        markdown: '占位',
                        excerpt: '占位',
                        schema_version: 0,
                    },
                });
                expect(res.ok(), await res.text()).toBe(true);
            }

            const other = await openSecondDevice(browser, ctx, '/');
            try {
                const target = other.page;
                const ui = ctx.ui(target);
                const search = target.locator('[data-testid="note-search"] input');
                const scrollY = () => target.evaluate(() => Math.round(window.scrollY));
                const icon = target.getByTestId('list-search');
                const inNotesTab = () => expect(target.getByTestId('tab-notes')).toHaveClass(/van-tabbar-item--active/);
                await expect(target.getByTestId('tabbar').locator('.van-tabbar-item')).toHaveText(['笔记', '设置']);

                // 首页、「最新」、文件夹里都有，是右边最左的一个；最窄的 320 宽标题也不碰两边
                const size = target.viewportSize()!;
                await target.setViewportSize({ width: 320, height: size.height });
                const expectBar = async (left: Locator) => {
                    await expect(target.locator('.van-nav-bar__right').getByRole('button')).toHaveCount(3);
                    await expect(icon).toHaveAttribute('aria-label', '搜索');
                    const title = (await target.locator('.van-nav-bar__title').boundingBox())!;
                    const leftBox = (await left.boundingBox())!;
                    const iconBox = (await icon.boundingBox())!;
                    const createBox = (await target.getByTestId('note-create').boundingBox())!;
                    expect(leftBox.x + leftBox.width, '左边的按钮压着标题').toBeLessThanOrEqual(title.x);
                    expect(title.x + title.width, '标题碰到了搜索图标').toBeLessThanOrEqual(iconBox.x);
                    expect(iconBox.x + iconBox.width).toBeLessThan(createBox.x);
                };
                await expectBar(target.getByTestId('open-vault'));
                // 默认的标题放得下，不省略
                const cut = await target
                    .locator('.van-nav-bar__title')
                    .evaluate((element) => element.scrollWidth > element.clientWidth);
                expect(cut, '首页的标题被省略了').toBe(false);
                await target.screenshot({ path: resultPath('13c-home-320.png'), animations: 'disabled' });
                await ui.recent();
                await expect(target.getByTestId('note-list-heading')).toHaveText('最新');
                await expectBar(target.locator('.van-nav-bar__left > *'));
                await ui.root();
                await ui.openFolder(folderName);
                await expect(target.getByTestId('note-list-heading')).toHaveText(folderName);
                await expectBar(target.locator('.van-nav-bar__left > *'));
                await target.screenshot({ path: resultPath('13d-folder-320.png'), animations: 'disabled' });
                await target.setViewportSize(size);

                // 滚到第 50 篇以后，点搜索：光标在搜索框里，底部亮着「笔记」
                const listed = target.getByTestId('note-item');
                await expect(listed).toHaveCount(50);
                await target.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
                await expect(listed).toHaveCount(60);
                await target.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight - 1200));
                const before = await scrollY();
                await icon.click();
                await expect(target).toHaveURL(`${ctx.origin()}/search`);
                await expect(search).toBeFocused();
                await expect(target.getByTestId('search-hint')).toBeVisible();
                await inNotesTab();

                // 搜得到别的文件夹里的；换关键词不往历史里加
                await search.fill('会议');
                await search.press('Enter');
                await expect(listed.first()).toContainText('会议记录');
                await search.fill('购物');
                await search.press('Enter');
                await expect(target.getByTestId('note-list-heading')).toHaveText('搜索：购物');
                await expect(listed.first()).toContainText('购物清单');
                // 打开一篇再返回：关键词和结果都还在，键盘不弹出来
                const results = await listed.count();
                await listed.first().click();
                await target.getByTestId('pane-editor').waitFor();
                await ui.back();
                await expect(target).toHaveURL(/\/search\?q=/);
                await expect(search).toHaveValue('购物');
                await expect(listed).toHaveCount(results);
                await expect(search).not.toBeFocused();
                // 在笔记里刷新过，返回也还是搜索结果
                await listed.first().click();
                await target.getByTestId('pane-editor').waitFor();
                await target.reload();
                await target.getByTestId('pane-editor').waitFor();
                await ui.back();
                await expect(target.getByTestId('note-list-heading')).toHaveText('搜索：购物');
                await expect(listed).toHaveCount(results);

                // 「取消」回到那个文件夹。刷新过，滚动位置没有了：再滚下去、再进一次搜索
                const folderUrl = `${ctx.origin()}/folders/${folderId}`;
                await target.getByTestId('search-cancel').click();
                await expect(target).toHaveURL(folderUrl);
                await expect(target.getByTestId('note-list-heading')).toHaveText(folderName);
                const scrollDown = async () => {
                    await target.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
                    await expect(listed).toHaveCount(60);
                    await target.evaluate((y) => window.scrollTo(0, y), before);
                    await expect.poll(scrollY).toBe(before);
                };
                await scrollDown();
                for (const leave of [() => target.getByTestId('search-cancel').click(), () => target.goBack()]) {
                    await icon.click();
                    // 上一次的关键词不留
                    await expect(search).toHaveValue('');
                    await search.fill('购物');
                    await search.press('Enter');
                    await expect(target.getByTestId('note-list-heading')).toHaveText('搜索：购物');
                    await leave();
                    await expect(target).toHaveURL(folderUrl);
                    await expect.poll(scrollY).toBe(before);
                }

                // 直接打开的链接：结果照样有，「取消」回到首页
                await target.goto('/search?q=' + encodeURIComponent('购物'));
                await expect(listed).toHaveCount(results);
                await inNotesTab();
                await target.getByTestId('search-cancel').click();
                await expect(target).toHaveURL(`${ctx.origin()}/`);
                await expect(target.getByTestId('home-page')).toBeVisible();
            } finally {
                await other.close();
            }
        } finally {
            const trash = [`/api/v1/folders/${folderId}`, `/api/v1/trash/folder/${folderId}`];
            for (const path of trash) {
                const res = await request().delete(path, { headers });
                expect(res.status(), await res.text()).toBe(200);
            }
        }
    });

    test('回收站：恢复、彻底删除', async () => {
        await page().goto('/');
        await ctx.ui().openTrash();
        await expect(page()).toHaveURL(ctx.origin() + '/trash');
        await expect(ctx.isMobile() ? page().getByText(/保留 30 天/) : page().getByTestId('trash-page')).toContainText(
            '保留 30 天',
        );
        // 前面删掉的冲突副本在这里
        const trashed = page().getByTestId('trash-note');
        await expect(trashed).toHaveCount(1);
        await expect(trashed).toContainText('冲突副本');
        await ctx.screenshot('17-trash');

        // 恢复：从回收站里消失，回到列表
        await trashed.getByTestId('trash-restore').click();
        await expect(page().getByText('已恢复', { exact: true })).toBeVisible();
        await expect(page().getByTestId('trash-empty')).toBeVisible();
        await page().getByTestId('trash-back').click();
        // 「购物清单」和恢复回来的这一篇；「会议记录」在「工作」里
        await expect(noteItems()).toHaveCount(2);

        // 再删一次，这次彻底删除。先确认，确认之后不可恢复
        await ctx.ui().menu(noteItems().filter({ hasText: '冲突副本' }), '删除');
        await expect(noteItems()).toHaveCount(1);
        // 连同一个文件夹一起删。先在它里面放一篇笔记：从回收站恢复文件夹时，笔记要跟着回来
        const folders = async () =>
            (
                (await (await page().request.get('/api/v1/folders', { headers: apiHeaders })).json()) as {
                    items: { id: string; name: string; parent_id: string | null }[];
                }
            ).items;
        const folderId = async (name: string) => (await folders()).find((folder) => folder.name === name)?.id;
        const parentOf = async (name: string) => (await folders()).find((folder) => folder.name === name)?.parent_id;
        const projectId = (await folderId('项目甲'))!;
        const workId = (await folderId('工作'))!;
        const inner = await page().request.post('/api/v1/notes', {
            headers: { origin: ctx.origin(), ...apiHeaders },
            data: {
                mutation_id: randomUUID(),
                id: randomUUID(),
                folder_id: projectId,
                title: '项目甲里的笔记',
                format: 'markdown',
                markdown: '跟着文件夹回来',
                excerpt: '跟着文件夹回来',
                schema_version: 0,
            },
        });
        expect(inner.status(), await inner.text()).toBe(200);
        const folderNode = (name: string) => page().getByTestId('folder-node').filter({ hasText: name });
        if (ctx.isMobile()) {
            // 移动端没有拖拽，用「移到…」把它挪到最外层再删；它现在所在的那一层不能选
            await ctx.ui().openFolder('工作');
            await ctx.ui().menu(page().getByTestId('folder-node').filter({ hasText: '项目甲' }), '移到…');
            const folderMove = page().getByTestId('folder-move-dialog');
            await expect(folderMove.getByTestId('move-confirm')).toBeDisabled();
            await ctx.ui().pickMoveTarget(folderMove, null);
            await expect(folderMove.getByTestId('move-confirm')).toBeHidden();
            await expect(page().getByTestId('folder-node')).toHaveCount(0);
            await ctx.ui().back();
            await expect(page()).toHaveURL(`${ctx.origin()}/`);
        } else {
            // 桌面用拖动：把「项目甲」拖进另一个文件夹，再拖回「工作」
            const archiveId = randomUUID();
            const archive = await page().request.put(`/api/v1/folders/${archiveId}`, {
                headers: { origin: ctx.origin(), ...apiHeaders },
                data: { mutation_id: randomUUID(), name: '归档', parent_id: null, sort_key: 'n' },
            });
            expect(archive.status(), await archive.text()).toBe(200);
            await page().reload();
            // 拖到目标的正中：放进它里面（上下边缘 8px 以内是放在它前后）
            const drag = async (name: string, target: string) => {
                // 上一次拖完，树还在展开、重排：这时开始拖会被打断。等两头都停稳
                for (const node of [folderNode(name), folderNode(target)]) {
                    let last = '';
                    await expect
                        .poll(
                            async () => {
                                const now = JSON.stringify(await node.boundingBox());
                                const still = now === last;
                                last = now;
                                return still;
                            },
                            { intervals: [300] },
                        )
                        .toBe(true);
                }
                await folderNode(name).dragTo(folderNode(target));
            };
            await drag('项目甲', '归档');
            await expect.poll(() => parentOf('项目甲')).toBe(archiveId);
            await expect(folderNode('项目甲')).toBeVisible();
            await drag('项目甲', '工作');
            await expect.poll(() => parentOf('项目甲')).toBe(workId);
            // 临时的文件夹用完就彻底删掉，不影响后面的用例
            for (const request of [`/api/v1/folders/${archiveId}`, `/api/v1/trash/folder/${archiveId}`]) {
                const res = await page().request.delete(request, { headers: { origin: ctx.origin(), ...apiHeaders } });
                expect(res.status(), await res.text()).toBe(200);
            }
            await page().reload();
            await expect(folderNode('归档')).toHaveCount(0);
        }
        // 上一个菜单可能还在淡出，确认框是最后弹出的那个
        await ctx.ui().menu(folderNode('项目甲'), '删除');
        await page().getByRole('button', { name: '删除', exact: true }).last().click();
        await expect(folderNode('项目甲')).toHaveCount(0);

        // 从回收站恢复文件夹：里面的笔记跟着回来
        await ctx.ui().openTrash();
        await expect(page().getByTestId('trash-folder')).toHaveCount(1);
        await expect(page().getByTestId('trash-folder')).toContainText('项目甲');
        await page().getByTestId('trash-folder').getByTestId('trash-restore').click();
        await expect(page().getByText('已恢复', { exact: true }).last()).toBeVisible();
        await expect(page().getByTestId('trash-folder')).toHaveCount(0);
        await page().getByTestId('trash-back').click();
        await ctx.ui().openFolder('项目甲');
        await expect(page().getByTestId('note-list-heading')).toHaveText('项目甲');
        await expect(noteItems()).toHaveCount(1);
        await expect(noteItems().first()).toContainText('项目甲里的笔记');
        if (ctx.isMobile()) await ctx.ui().back();

        // 再删一次，这次彻底删除：文件夹和里面的笔记一起没了
        await ctx.ui().menu(folderNode('项目甲'), '删除');
        await page().getByRole('button', { name: '删除', exact: true }).last().click();
        await expect(folderNode('项目甲')).toHaveCount(0);
        await ctx.ui().openTrash();
        await expect(page().getByTestId('trash-folder')).toContainText('项目甲');
        await page().getByTestId('trash-note').getByTestId('trash-purge').click();
        await expect(page().getByText('将被彻底删除，无法恢复')).toBeVisible();
        await page().getByRole('button', { name: '彻底删除', exact: true }).last().click();
        await expect(page().getByTestId('trash-note')).toHaveCount(0);
        await page().getByTestId('trash-folder').getByTestId('trash-purge').click();
        await page().getByRole('button', { name: '彻底删除', exact: true }).last().click();
        await expect(page().getByTestId('trash-empty')).toBeVisible();

        // 彻底删除之后数据库里真的没有了
        const trash = (await (await page().request.get('/api/v1/trash', { headers: apiHeaders })).json()) as {
            folders: unknown[];
            notes: unknown[];
        };
        expect(trash).toMatchObject({ folders: [], notes: [] });
        await page().getByTestId('trash-back').click();
        await expect(noteItems()).toHaveCount(1);
    });

    test('设置：偏好、安全 · 登录的设备、用量、限额', async () => {
        const ui = ctx.ui();
        await page().goto('/');
        await ui.tab('settings');
        await expect(page()).toHaveURL(/\/settings/);
        await ui.settingsSection('偏好');
        await expect(page().getByTestId('settings-preferences')).toBeVisible();

        // 偏好：把新建笔记的默认类型改成 Markdown
        await ui.choose('pref-note-format', 'Markdown');
        await expect(page().getByText('已保存', { exact: true }).last()).toBeVisible();
        await ctx.screenshot('18-settings');

        // 时间显示：默认本地；选 UTC 存到服务器，再改回本地
        const timeDisplay = async () =>
            (
                (await (await page().request.get('/api/v1/preferences', { headers: apiHeaders })).json()) as {
                    time_display?: string;
                }
            ).time_display;
        expect(await timeDisplay()).toBe('local');
        await ui.choose('pref-time-display', 'UTC');
        await expect.poll(timeDisplay).toBe('utc');
        await ctx.screenshot('18a-settings-time-utc');
        await ui.choose('pref-time-display', '本地时间');
        await expect.poll(timeDisplay).toBe('local');

        // 登录的设备（在「安全」下面）：至少有当前这一台
        await ui.securityPart('登录的设备');
        await expect(page()).toHaveURL(/\/settings\/security\/sessions$/);
        await expect(page().getByTestId('session-item').filter({ hasText: '当前设备' })).toHaveCount(1);
        // 回到「安全」的列表：桌面是右边上面的返回箭头，手机是导航栏的返回
        await page()
            .getByTestId(ctx.isMobile() ? 'settings-back' : 'settings-security-back')
            .click();
        await expect(page()).toHaveURL(/\/settings\/security$/);
        await expect(page().getByTestId('settings-part-sessions')).toBeVisible();
        // 在一项里换到另一项：桌面点左边的「安全」先回到列表（左栏一直选中它），手机一层层返回
        await ui.securityPart('主密码');
        await ui.securityPart('人机验证');
        await expect(page()).toHaveURL(/\/settings\/security\/turnstile$/);
        await expect(page().getByTestId('settings-turnstile')).toBeVisible();

        // 用量：状态正常，预算是默认的 80,000
        await ui.settingsSection('用量');
        await expect(page().getByTestId('usage-state')).toHaveText('正常');
        await expect(page().getByTestId('usage-requests')).toContainText('预算 80,000');
        await expect(page().getByTestId('usage-rows_written')).toContainText('Cloudflare 上限 100,000');
        await expect(page().getByTestId('usage-database')).toContainText(/KB|MB/);
        await ctx.screenshot('19-usage');

        // 限额：把回收站保留天数改成 7。刚登录不久，不需要再次验证
        await ui.settingsSection('限额');
        const retention = page().locator('[data-testid="limit-trash_retention_days"] input');
        await expect(retention).toHaveValue('30');
        await retention.fill('7');
        // 等保存的请求回来再重新载入。「已保存」的提示不可靠：前面改偏好时的那条可能还在
        const savedLimits = page().waitForResponse(
            (response) =>
                response.url().endsWith('/api/v1/instance/settings') && response.request().method() === 'PATCH',
        );
        await page().getByTestId('limits-save').click();
        expect((await savedLimits).status()).toBe(200);
        await expect(page().getByText('已保存', { exact: true }).last()).toBeVisible();
        await page().reload();
        await expect(page().locator('[data-testid="limit-trash_retention_days"] input')).toHaveValue('7');
        // 超出范围的值输不进去：输入框会收回到范围以内
        const requests = page().locator('[data-testid="limit-daily_requests"] input');
        await requests.fill('999999');
        await requests.blur();
        await expect(requests).toHaveValue('100000');
        if (ctx.isMobile()) {
            // 清空之后离开输入框：恢复成清空之前的值，而不是最小值
            await retention.fill('');
            await retention.blur();
            await expect(retention).toHaveValue('7');
            await ctx.screenshot('19b-limits');
        }

        // 回到主界面：新建笔记默认是 Markdown 了
        await ui.leaveSettings();
        await page().getByTestId('note-create').click();
        await expect(page().getByTestId('markdown-editor')).toBeVisible();
        // 什么都没写：列表里没有它，离开以后也不留下
        await ui.showList();
        await expect(noteItems().filter({ hasText: '无标题' })).toHaveCount(0);
        await expect(noteItems()).toHaveCount(1);

        // 改回富文本，免得影响后面的检查
        await ui.tab('settings');
        await ui.settingsSection('偏好');
        const savedPreferences = page().waitForResponse(
            (response) => response.url().endsWith('/api/v1/preferences') && response.request().method() === 'PATCH',
        );
        await ui.choose('pref-note-format', '富文本');
        expect((await savedPreferences).status()).toBe(200);
        await expect(page().getByText('已保存', { exact: true }).last()).toBeVisible();
        const preferences = (await (
            await page().request.get('/api/v1/preferences', { headers: apiHeaders })
        ).json()) as Record<string, string>;
        expect(preferences.default_note_format).toBe('rich');
    });

    test('登录的设备：另一个浏览器登录后出现在列表里；在这里登出它，它回到登录页', async ({ browser }) => {
        // 可能要等登录的限流过去（submitLogin）
        test.setTimeout(180_000);
        const sessions = async () =>
            (
                (await (await page().request.get('/api/v1/sessions', { headers: apiHeaders })).json()) as {
                    items: { id: string; device_name: string; current: boolean }[];
                }
            ).items;
        const before = new Set((await sessions()).map((session) => session.id));
        // 另一台设备：没有主流程的 cookie，自己用主密码登录
        const other = await browser.newContext({ baseURL: ctx.origin() });
        try {
            const otherPage = await other.newPage();
            await otherPage.goto('/login');
            await submitLogin(otherPage, ctx.password());
            const added = (await sessions()).filter((session) => !before.has(session.id));
            expect(added).toHaveLength(1);
            const otherSession = added[0]!;

            // 列表里当前设备排第一，其余按最近活动：刚登录的那台在第二行。
            // 用的是旧地址（邮件里「查看登录的设备」的链接还是它），转到「安全」下面
            await page().goto('/settings/sessions');
            await expect(page()).toHaveURL(/\/settings\/security\/sessions$/);
            const row = page().getByTestId('session-item').nth(1);
            await expect(row).toContainText(otherSession.device_name);
            await expect(row).not.toContainText('当前设备');
            await row.getByTestId('session-revoke').click();
            await page().getByRole('button', { name: '登出这台设备', exact: true }).last().click();
            // 登出别的设备要最近验证过主密码：问了就答
            const done = page().getByText('已登出那台设备');
            const reauth = page().getByTestId('reauth-dialog');
            await expect(reauth.or(done).first()).toBeVisible();
            if (await reauth.isVisible()) {
                await page()
                    .locator('[data-testid="reauth-password"] input, input[data-testid="reauth-password"]')
                    .first()
                    .fill(ctx.password());
                await page().getByRole('button', { name: '验证', exact: true }).click();
            }
            await expect(done).toBeVisible();
            expect((await sessions()).map((session) => session.id)).not.toContain(otherSession.id);
            await expect(page().getByTestId('session-item')).toHaveCount(before.size);
            await expect(page().getByTestId('session-item').filter({ hasText: '当前设备' })).toHaveCount(1);

            // 那台设备：下一个请求被告知会话失效，回到登录页
            await otherPage.reload();
            await expect(otherPage).toHaveURL(/\/login/);
            const session = await otherPage.request.get('/api/v1/auth/session', { headers: apiHeaders });
            expect(session.status()).toBe(401);
        } finally {
            await other.close();
        }
    });

    test('笔记的元数据存在本地：再次打开页面只拉取变化，不读笔记列表；登出时清掉', async ({ browser }) => {
        const other = await openSecondDevice(browser, ctx, '/recent');
        try {
            const requests: string[] = [];
            other.page.on('request', (request) => {
                const url = new URL(request.url());
                if (url.pathname.startsWith('/api/')) requests.push(request.method() + ' ' + url.pathname + url.search);
            });
            const items = other.page.getByTestId('note-item');
            // 第一次打开：本地什么都没有，从头同步
            await expect(items).toHaveCount(2);
            await expect.poll(() => cachedNoteCount(other.page)).toBeGreaterThanOrEqual(2);

            // 再次打开：列表来自本地，只向服务端要上次之后的变化
            requests.length = 0;
            await other.page.reload();
            await expect(items).toHaveCount(2);
            await expect.poll(() => requests.filter((line) => line.includes('/api/v1/sync/changes'))).toHaveLength(1);
            const cursor = Number(
                new URL(
                    'http://x' + requests.find((line) => line.includes('/sync/changes'))!.split(' ')[1],
                ).searchParams.get('cursor'),
            );
            expect(cursor).toBeGreaterThan(0);
            // 没有读过笔记列表的接口
            expect(requests.filter((line) => /^GET \/api\/v1\/notes(\?|$)/.test(line))).toEqual([]);

            // 按标题搜索在本地就有结果；服务端只被要求搜正文
            requests.length = 0;
            await ctx.ui(other.page).openSearch();
            const search = other.page.locator('[data-testid="note-search"] input');
            await search.fill('购物');
            await search.press('Enter');
            await expect(items).toHaveCount(1);
            await expect(items.first()).toContainText('购物清单');
            await expect.poll(() => requests.filter((line) => line.includes('/api/v1/search'))).toHaveLength(1);
            expect(requests.find((line) => line.includes('/api/v1/search'))).toContain('in=body');

            // 登出（服务端的响应是伪造的，免得把主流程的会话也登出了）：本地存的元数据被清掉
            await other.page.route('**/api/v1/auth/logout', (route) => route.fulfill({ status: 204 }));
            await ctx.ui(other.page).logout();
            await expect(other.page).toHaveURL(ctx.origin() + '/login');
            await expect.poll(() => cachedNoteCount(other.page)).toBe(0);
        } finally {
            await other.close();
        }
    });

    test('敏感操作需要再次验证时弹出主密码的输入框，验证后自动重做（服务端的要求是伪造的）', async ({ browser }) => {
        const other = await openSecondDevice(browser, ctx, '/settings/limits');
        try {
            // 第一次修改被告知「需要再次验证」，之后的放行
            let patches = 0;
            await other.page.route('**/api/v1/instance/settings', (route) => {
                if (route.request().method() !== 'PATCH') return route.continue();
                patches += 1;
                if (patches > 1) return route.continue();
                return route.fulfill({
                    status: 403,
                    contentType: 'application/json',
                    body: JSON.stringify({ error: { code: 'reauth_required', message: 'forged' } }),
                });
            });
            const reauthBodies: Record<string, unknown>[] = [];
            await other.page.route('**/api/v1/auth/reauth', (route) => {
                reauthBodies.push(route.request().postDataJSON() as Record<string, unknown>);
                return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
            });

            const retention = other.page.locator('[data-testid="limit-trash_retention_days"] input');
            await expect(retention).toHaveValue('7');
            await retention.fill('14');
            await other.page.getByTestId('limits-save').click();

            // 弹出再次验证
            await expect(other.page.getByTestId('reauth-dialog')).toBeVisible();
            await other.page.locator('[data-testid="reauth-password"] input').fill('随便一个主密码');
            await other.page.getByRole('button', { name: '验证', exact: true }).click();
            await expect(other.page.getByTestId('reauth-dialog')).toBeHidden();
            await expect(other.page.getByText('已保存', { exact: true }).last()).toBeVisible();

            // 发给服务端的是派生出来的认证值，不是主密码；验证通过后原来的修改被重做了一次
            expect(reauthBodies).toHaveLength(1);
            expect(reauthBodies[0]!.login_auth).toMatch(/^[A-Za-z0-9_-]{43}$/);
            expect(JSON.stringify(reauthBodies[0])).not.toContain('随便一个主密码');
            expect(patches).toBe(2);
            const settings = (await (
                await other.page.request.get('/api/v1/instance/settings', { headers: apiHeaders })
            ).json()) as {
                limits: Record<string, number>;
            };
            expect(settings.limits.trash_retention_days).toBe(14);
        } finally {
            await other.close();
        }
    });

    test('修改主密码：每次都要当前的主密码；提交的是两个派生的认证值和新的盐（接口响应是伪造的）', async ({
        browser,
    }) => {
        const other = await openSecondDevice(browser, ctx, '/settings/password');
        try {
            const bodies: Record<string, unknown>[] = [];
            let reject = true;
            await other.page.route('**/api/v1/auth/password', (route) => {
                bodies.push(route.request().postDataJSON() as Record<string, unknown>);
                // 第一次当作当前密码不对
                if (reject) {
                    reject = false;
                    return route.fulfill({
                        status: 401,
                        contentType: 'application/json',
                        body: JSON.stringify({ error: { code: 'invalid_credentials', message: '密码不正确' } }),
                    });
                }
                return route.fulfill({ status: 204 });
            });
            // 没填当前主密码时不提交
            await other.page.locator('[data-testid="new-password"] input').fill('一个新的主密码-1');
            await other.page.locator('[data-testid="new-password-confirm"] input').fill('一个新的主密码-1');
            await other.page.getByTestId('password-submit').click();
            await expect(other.page.getByText('请输入当前主密码')).toBeVisible();
            expect(bodies).toHaveLength(0);

            // 当前主密码不对：说明原因，清掉重输
            await other.page.locator('[data-testid="current-password"] input').fill('不对的密码');
            await other.page.getByTestId('password-submit').click();
            await expect(other.page.getByText('当前主密码不正确')).toBeVisible();
            expect(bodies).toHaveLength(1);
            await expect(other.page.locator('[data-testid="current-password"] input')).toHaveValue('');

            await other.page.locator('[data-testid="current-password"] input').fill(ctx.password());
            // 两次输入不一致时不提交
            await other.page.locator('[data-testid="new-password"] input').fill('一个新的主密码-1');
            await other.page.locator('[data-testid="new-password-confirm"] input').fill('一个新的主密码-2');
            await other.page.getByTestId('password-submit').click();
            await expect(other.page.getByText('两次输入的主密码不一致')).toBeVisible();
            expect(bodies).toHaveLength(1);

            await other.page.locator('[data-testid="new-password-confirm"] input').fill('一个新的主密码-1');
            await other.page.getByTestId('password-submit').click();
            await expect(other.page.getByText('主密码已修改')).toBeVisible();
            expect(bodies).toHaveLength(2);
            const body = bodies[1]!;
            expect(body.current_login_auth).toMatch(/^[A-Za-z0-9_-]{43}$/);
            expect(body.login_auth).toMatch(/^[A-Za-z0-9_-]{43}$/);
            expect(body.current_login_auth).not.toBe(body.login_auth);
            expect(body.salt).toMatch(/^[A-Za-z0-9_-]{22}$/);
            expect(body.kdf).toMatchObject({ alg: 'argon2id', memory_kib: 65536 });
            expect(JSON.stringify(body)).not.toContain('一个新的主密码');
            expect(JSON.stringify(body)).not.toContain(ctx.password());
        } finally {
            await other.close();
        }
    });

    // ---------------------------------------------------------------- 附件（实例启用了本地模拟的 R2）

    /** 一张 1×1 的 PNG */
    const PNG = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
    );

    /** 直接用接口建一篇笔记并打开它，不依赖「新建笔记的默认类型」这个偏好当前是什么。 */
    async function openNewNote(format: 'rich' | 'markdown', title: string): Promise<string> {
        const id = randomUUID();
        const res = await page().request.post('/api/v1/notes', {
            headers: { origin: ctx.origin(), ...apiHeaders },
            data: {
                mutation_id: randomUUID(),
                id,
                title,
                format,
                doc: format === 'rich' ? JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }) : null,
                markdown: '',
                excerpt: '',
                schema_version: format === 'rich' ? 1 : 0,
            },
        });
        expect(res.status()).toBe(200);
        await page().goto(`/notes/${id}`);
        return id;
    }

    /** 点工具栏的上传按钮，在系统的文件选择框里选这些文件。 */
    async function uploadViaToolbar(files: { name: string; mimeType: string; buffer: Buffer }[]): Promise<void> {
        const chooser = page().waitForEvent('filechooser');
        await page().getByTestId('tool-upload').click();
        await (await chooser).setFiles(files);
    }

    interface AttachmentList {
        items: { attachment: { id: string; name: string; size: number; kind: string }; notes: { id: string }[] }[];
    }
    const listAttachments = async (): Promise<AttachmentList> =>
        (await (
            await page().request.get('/api/v1/attachments?limit=50', { headers: apiHeaders })
        ).json()) as AttachmentList;

    test('附件：富文本笔记里上传图片，显示出来；保存后引用关系在，重新打开还能看到', async () => {
        const noteId = await openNewNote('rich', '带图片的笔记');
        await expect(richBody()).toBeVisible();
        await richBody().click();
        await uploadViaToolbar([{ name: '小图.png', mimeType: 'image/png', buffer: PNG }]);

        // 上传完成后占位换成图片，地址是本站的附件接口，而且真的加载出来了
        const image = richBody().locator('img');
        await expect(image).toHaveAttribute('src', /^\/api\/v1\/files\/[0-9a-f-]{36}$/);
        await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
        await expect(page().getByTestId('uploading')).toHaveCount(0);
        await expectSaved();

        // 保存时声明了引用：服务端知道这篇笔记在用它
        const stored = await fetchNote(noteId);
        const attachmentId = JSON.parse(stored.doc!).content.find((node: { type: string }) => node.type === 'image')
            .attrs.attachmentId as string;
        expect(stored.markdown).toContain(`![小图](sn-attachment:${attachmentId})`);
        const item = (await listAttachments()).items.find((entry) => entry.attachment.id === attachmentId);
        expect(item).toMatchObject({ attachment: { name: '小图.png', kind: 'image', size: PNG.length } });
        expect(item!.notes.map((note) => note.id)).toEqual([noteId]);

        await page().reload();
        await expect(richBody().locator('img')).toHaveAttribute('src', `/api/v1/files/${attachmentId}`);
        await expect
            .poll(() =>
                richBody()
                    .locator('img')
                    .evaluate((el: HTMLImageElement) => el.naturalWidth),
            )
            .toBe(1);
        await ctx.screenshot('20-attachment-image');
    });

    test('附件：超过 16 MiB 的文件分片上传，成为文件卡片，点击可以下载', async () => {
        test.setTimeout(120_000);
        await openNewNote('rich', '带大文件的笔记');
        await richBody().click();

        // 数一数分片请求：17 MiB 是三片（8 + 8 + 1）
        const parts: string[] = [];
        page().on('request', (request) => {
            const match = /\/api\/v1\/attachments\/[^/]+\/parts\/(\d+)$/.exec(new URL(request.url()).pathname);
            if (match && request.method() === 'PUT') parts.push(match[1]!);
        });
        const size = 17 * 1024 * 1024;
        const data = Buffer.alloc(size, 0x5a);
        await uploadViaToolbar([{ name: '资料.bin', mimeType: 'application/octet-stream', buffer: data }]);
        // 上传期间标题旁边有提示
        await expect(page().getByTestId('uploading')).toBeVisible();

        const card = richBody().locator('.sn-file');
        await expect(card).toContainText('资料.bin', { timeout: 90_000 });
        expect([...new Set(parts)].sort()).toEqual(['1', '2', '3']);
        await expectSaved();

        const file = await downloadVia(page(), () => card.click());
        if (file) {
            expect(file.suggestedFilename()).toBe('资料.bin');
            const stream = await file.createReadStream();
            let received = 0;
            for await (const chunk of stream) received += (chunk as Buffer).length;
            expect(received).toBe(size);
        }
    });

    test('附件：HTML、SVG 附件直接打开也不执行里面的脚本，只能下载（docs/05-threat-model.md 第 5 节）', async () => {
        await openNewNote('rich', '带网页附件的笔记');
        await richBody().click();
        const files = [
            { name: '网页.html', mimeType: 'text/html', body: "<!doctype html><script>alert('html')</script>" },
            {
                name: '矢量图.svg',
                mimeType: 'image/svg+xml',
                body: "<svg xmlns='http://www.w3.org/2000/svg'><script>alert('svg')</script></svg>",
            },
        ];
        await uploadViaToolbar(files.map((file) => ({ ...file, buffer: Buffer.from(file.body) })));
        await expect
            .poll(async () => (await listAttachments()).items.map((item) => item.attachment.name))
            .toEqual(expect.arrayContaining(files.map((file) => file.name)));
        await expect(page().getByTestId('uploading')).toHaveCount(0);
        await expectSaved();

        const { items } = await listAttachments();
        for (const file of files) {
            const id = items.find((item) => item.attachment.name === file.name)!.attachment.id;
            const url = `/api/v1/files/${id}`;
            // 经过真实的 Worker 和静态资源管线之后，响应头仍然是这样
            const res = await page().request.get(url, { headers: apiHeaders });
            expect(res.headers()['content-type'], file.name).toBe('application/octet-stream');
            expect(res.headers()['content-disposition']).toMatch(/^attachment; /);
            expect(res.headers()['content-security-policy']).toBe("sandbox; default-src 'none'");
            expect(res.headers()['x-content-type-options']).toBe('nosniff');

            // 在浏览器里直接打开：是一次下载，页面不会渲染它，脚本没有机会执行
            const other = await page().context().newPage();
            const dialogs: string[] = [];
            other.on('dialog', (dialog) => {
                dialogs.push(dialog.message());
                void dialog.dismiss();
            });
            try {
                // 打开的是一次下载时，Chromium 的 goto 以「下载已开始」报错，这正是要的结果
                const download = await downloadVia(other, async () => {
                    await other.goto(url).catch(() => undefined);
                });
                if (download) expect(download.suggestedFilename()).toBe(file.name);
                expect(await other.evaluate(() => document.body?.innerHTML ?? '')).not.toContain('alert');
                expect(dialogs).toEqual([]);
            } finally {
                await other.close();
            }
        }
    });

    test('附件：Markdown 笔记里从「图片」按钮上传，源码里是 sn-attachment 的写法，预览里显示出来', async () => {
        const noteId = await openNewNote('markdown', 'Markdown 里的图片');
        // 桌面用分栏，一边是源码一边是预览；移动端停在源码，后面再切到预览
        if (!ctx.isMobile()) await page().getByTestId('view-split').click();
        await sourceBody().click();
        // 「图片」的对话框里可以直接上传（回形针的上传在富文本那条用例里）
        await page().getByTestId('tool-image').click();
        const chooser = page().waitForEvent('filechooser');
        await page().getByTestId('image-upload').click();
        await (await chooser).setFiles([{ name: '示意图.png', mimeType: 'image/png', buffer: PNG }]);
        await expect(page().getByTestId('image-url')).toBeHidden();
        await expect(sourceBody()).toContainText(/!\[示意图\]\(sn-attachment:[0-9a-f-]{36}\)/);
        if (ctx.isMobile()) await page().getByTestId('view-preview').click();
        const image = preview().locator('img');
        await expect(image).toHaveAttribute('src', /^\/api\/v1\/files\//);
        await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
        await expectSaved();
        const stored = await fetchNote(noteId);
        expect(stored.markdown).toMatch(/^!\[示意图\]\(sn-attachment:[0-9a-f-]{36}\)$/);
        const used = (await listAttachments()).items.filter((entry) => entry.notes.some((note) => note.id === noteId));
        expect(used).toHaveLength(1);
    });

    test('附件：空间满了时上传被拒绝并说明原因，笔记里不留下任何东西（服务端的拒绝是伪造的）', async ({ browser }) => {
        const noteId = await openNewNote('rich', '传不上去');
        // 在另一个上下文里做：伪造的失败响应会在控制台留下一条错误，不应该算进全程的检查
        const other = await openSecondDevice(browser, ctx, `/notes/${noteId}`);
        try {
            await other.page.route('**/api/v1/attachments', (route) =>
                route.request().method() === 'POST'
                    ? route.fulfill({
                          status: 507,
                          contentType: 'application/json',
                          body: JSON.stringify({ error: { code: 'storage_full', message: 'forged' } }),
                      })
                    : route.continue(),
            );
            await richBody(other.page).click();
            const chooser = other.page.waitForEvent('filechooser');
            await other.page.getByTestId('tool-upload').click();
            await (await chooser).setFiles([{ name: '太大了.png', mimeType: 'image/png', buffer: PNG }]);
            await expect(other.page.getByText('附件总容量已达上限，「太大了.png」没有上传')).toBeVisible();
            await expect(richBody(other.page).locator('.sn-upload')).toHaveCount(0);
            await expect(richBody(other.page).locator('img')).toHaveCount(0);
        } finally {
            await other.close();
        }
    });

    test('设置 · 附件存储：显示用量和最大的附件，可以调整附件的限额', async () => {
        await page().goto('/settings/storage');
        await expect(page().getByTestId('storage-used')).toContainText('MB');
        // 默认总容量 5 GB、单个附件 2 GB，按 1024 进位正好是整数
        await expect(page().getByTestId('storage-used')).toContainText('5.00 GB');
        await expect(page().locator('[data-testid="storage-quota"] input')).toHaveValue('5120');
        await expect(page().locator('[data-testid="storage-max-size"] input')).toHaveValue('2048');
        const rows = page().getByTestId('storage-item');
        // 最大的排在最前面，带着引用它的笔记
        await expect(rows.first()).toContainText('资料.bin');
        await expect(rows.first()).toContainText('带大文件的笔记');
        // 删掉的附件多久才腾出空间：默认开着「附件随备份保留」，每 7 天一份、保留 3 份
        await expect(page().getByTestId('storage-release')).toContainText('空间约 21 天后才腾出');
        await ctx.screenshot('21-settings-storage');

        // 关掉视频上传。修改限额需要再次验证；会话刚验证过的话不会再问
        await page().getByTestId('storage-allow-video').click();
        await page().getByTestId('storage-save').click();
        const dialog = page().getByTestId('reauth-dialog');
        const saved = page().getByText('已保存', { exact: true }).last();
        await expect(dialog.or(saved).first()).toBeVisible();
        if (await dialog.isVisible()) {
            await page().locator('[data-testid="reauth-password"] input').fill(ctx.password());
            await page().getByRole('button', { name: '验证', exact: true }).click();
        }
        await expect(saved).toBeVisible();
        const settings = (await (
            await page().request.get('/api/v1/instance/settings', { headers: apiHeaders })
        ).json()) as {
            limits: { allow_video_upload: boolean };
        };
        expect(settings.limits.allow_video_upload).toBe(false);

        // 点笔记的名字回到那篇笔记
        await rows.first().getByText('带大文件的笔记').click();
        await expect(page()).toHaveURL(/\/notes\/[0-9a-f-]{36}$/);
        await expect(richBody().locator('.sn-file')).toContainText('资料.bin');
    });

    test('设置 · 附件存储：来源是部署配置里的绑定，总开关可以暂停和恢复', async () => {
        const capabilities = async (): Promise<string[]> =>
            (
                (await (await page().request.get('/api/v1/meta', { headers: apiHeaders })).json()) as {
                    capabilities: string[];
                }
            ).capabilities;
        await page().goto('/settings/storage');
        const source = page().getByTestId('storage-source');
        await expect(source).toContainText('附件已启用');
        await expect(source).toContainText('部署配置里的 R2 绑定');
        // 有绑定时不显示填密钥的表单
        await expect(page().getByTestId('storage-form')).toHaveCount(0);

        // 暂停：要确认，可能还要再次验证
        await page().getByTestId('storage-switch').click();
        await page().getByRole('button', { name: '暂停', exact: true }).last().click();
        const dialog = page().getByTestId('reauth-dialog');
        const paused = source.getByText('附件已暂停');
        await expect(dialog.or(paused).first()).toBeVisible();
        if (await dialog.isVisible()) {
            await page().locator('[data-testid="reauth-password"] input').fill(ctx.password());
            await page().getByRole('button', { name: '验证', exact: true }).click();
        }
        await expect(paused).toBeVisible();
        await expect(page().getByTestId('storage-switch')).toHaveAttribute('aria-checked', 'false');
        await expect(page().getByTestId('storage-used')).toHaveCount(0);
        expect(await capabilities()).not.toContain('attachments');
        // 等确认框和开关的动画结束再截图
        await expect(page().getByRole('dialog')).toHaveCount(0);
        await page().waitForTimeout(400);
        await ctx.screenshot('21-settings-storage-paused');

        // 恢复：不用确认
        await page().getByTestId('storage-switch').click();
        await expect(source).toContainText('附件已启用');
        await expect(page().getByTestId('storage-used')).toContainText('MB');
        expect(await capabilities()).toContain('attachments');
    });

    test('设置 · 附件存储：在这里填 R2 的访问密钥（接口响应是伪造的）', async ({ browser }) => {
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        const other = await context.newPage();
        const accountId = '0123456789abcdef0123456789abcdef';
        let state: Record<string, unknown> = {
            source: 'none',
            enabled: true,
            active: false,
            s3: null,
            s3_unreadable: false,
        };
        const submitted: Record<string, string>[] = [];
        try {
            await other.route('**/api/v1/instance/storage', (route) => route.fulfill({ json: state }));
            await other.route('**/api/v1/instance/storage/s3', async (route) => {
                const body = route.request().postDataJSON() as Record<string, string>;
                submitted.push(body);
                if (submitted.length === 1) {
                    await route.fulfill({
                        status: 400,
                        json: {
                            error: {
                                code: 'storage_check_failed',
                                message: '用这套密钥读写存储桶没有成功',
                                details: { reason: 'bucket', code: 'NoSuchBucket', status: 404 },
                            },
                        },
                    });
                    return;
                }
                state = {
                    source: 's3',
                    enabled: true,
                    active: true,
                    s3: {
                        account_id: body.account_id,
                        bucket: body.bucket,
                        access_key_id: body.access_key_id,
                        enabled_at: 1,
                    },
                    s3_unreadable: false,
                };
                await route.fulfill({ json: state });
            });

            await other.goto('/settings/storage');
            const form = other.getByTestId('storage-form');
            await expect(form).toBeVisible();
            // 账号 ID 一栏可以直接粘贴 S3 API 的地址
            await other
                .locator('[data-testid="storage-account-id"] input')
                .fill(`https://${accountId}.r2.cloudflarestorage.com`);
            await other.locator('[data-testid="storage-bucket"] input').fill('Bad_Bucket');
            await other.locator('[data-testid="storage-access-key-id"] input').fill('a'.repeat(32));
            await other.locator('[data-testid="storage-secret-access-key"] input').fill('b'.repeat(64));
            await other.getByTestId('storage-test').click();
            // 写法不对的在浏览器里就拦下，不发请求
            await expect(other.getByTestId('storage-error')).toContainText('存储桶名只能有');
            expect(submitted).toHaveLength(0);

            await other.locator('[data-testid="storage-bucket"] input').fill('wrong-bucket');
            await other.getByTestId('storage-test').click();
            await expect(other.getByTestId('storage-error')).toContainText('找不到这个存储桶');
            expect(submitted[0]).toMatchObject({ account_id: accountId, bucket: 'wrong-bucket' });
            // 截的是这个伪造了响应的页面，不是主页面
            await other.screenshot({ path: resultPath('21-settings-storage-keys.png') });

            await other.locator('[data-testid="storage-bucket"] input').fill('my-bucket');
            await other.getByTestId('storage-test').click();
            const source = other.getByTestId('storage-source');
            await expect(source).toContainText('存储桶 my-bucket');
            await expect(source).toContainText(accountId);
            await expect(other.getByTestId('storage-form')).toHaveCount(0);
            await expect(other.getByTestId('storage-change')).toBeVisible();
            await expect(other.getByTestId('storage-remove')).toBeVisible();

            // 换一套密钥：账号和存储桶先填好，密钥要重新填
            await other.getByTestId('storage-change').click();
            await expect(other.locator('[data-testid="storage-bucket"] input')).toHaveValue('my-bucket');
            await expect(other.locator('[data-testid="storage-secret-access-key"] input')).toHaveValue('');
        } finally {
            await context.close();
        }
    });

    test('设置 · 备份：立即备份，浏览备份并恢复（副本、覆盖），下载，删除', async () => {
        test.setTimeout(120_000);
        /** 读取备份、删除备份需要再次验证；会话刚验证过的话不会问。问了就答 */
        const reauthIfAsked = async (then: Locator): Promise<void> => {
            const dialog = page().getByTestId('reauth-dialog');
            await expect(dialog.or(then).first()).toBeVisible();
            if (await dialog.isVisible()) {
                await page().locator('[data-testid="reauth-password"] input').fill(ctx.password());
                await page().getByRole('button', { name: '验证', exact: true }).click();
            }
            await expect(then).toBeVisible();
        };
        const sync = async () =>
            (await (
                await page().request.get('/api/v1/sync/changes?scope=normal&cursor=0', { headers: apiHeaders })
            ).json()) as {
                notes: { id: string; title: string; content_version: number; deleted_at: number | null }[];
            };
        const markdownNote = (await sync()).notes.find((note) => note.title === 'Markdown 里的图片')!;
        const original = (await fetchNote(markdownNote.id)).markdown;

        await page().goto('/settings/backups');
        await expect(page().getByTestId('backup-save')).toBeVisible();
        if (!ctx.isMobile()) {
            // 卡片标题到第一项标题的间距：第一项不再叠加项与项之间的 18px（assets/css/settings.css 靠组件库的类名认）
            const card = page().locator('.n-card', { has: page().getByTestId('backup-enabled') });
            const header = (await card.locator('.n-card-header__main').boundingBox())!;
            const label = (await card.locator('.n-form-item-label__text').first().boundingBox())!;
            expect(label.y - (header.y + header.height)).toBeLessThan(16);
        }
        await page().getByTestId('backup-start').click();
        const item = page().getByTestId('backup-item').first();
        await expect(item.locator('[data-status="complete"]')).toBeVisible({ timeout: 60_000 });
        await ctx.screenshot('22-settings-backups');

        // 备份之后改掉一篇笔记，等一下用备份把它改回来
        const changed = await page().request.put(`/api/v1/notes/${markdownNote.id}/content`, {
            headers: { origin: ctx.origin(), ...apiHeaders },
            data: {
                mutation_id: randomUUID(),
                base_content_version: markdownNote.content_version,
                format: 'markdown',
                markdown: '备份之后改坏了',
                excerpt: '备份之后改坏了',
                schema_version: 0,
                attachment_ids: [],
            },
        });
        expect(changed.status()).toBe(200);

        // 浏览这份备份
        await item.getByTestId('backup-browse').click();
        const table = page().getByTestId('backup-notes');
        await reauthIfAsked(table);
        const filter = page().locator('[data-testid="backup-browser"] input[name="backup-filter"]');
        const checkRow = async (title: string) => {
            await filter.fill(title);
            // 桌面是带勾选的表格，移动端是可以勾选的列表
            const row = (ctx.isMobile() ? table.getByTestId('backup-note') : table.locator('tbody tr')).filter({
                hasText: title,
            });
            await expect(row).toHaveCount(1);
            await row.locator(ctx.isMobile() ? '.van-checkbox' : '.n-checkbox').click();
        };

        // 恢复为副本
        await checkRow('带图片的笔记');
        await page().getByTestId('restore-copy').click();
        await expect(page().getByTestId('restore-report')).toContainText('作为新笔记恢复 1 篇');

        // 覆盖现有的同一篇
        await checkRow('Markdown 里的图片');
        await page().getByTestId('restore-overwrite').click();
        await page().getByRole('button', { name: '覆盖现有的同一篇', exact: true }).last().click();
        await expect(page().getByTestId('restore-report')).toContainText('按原样写回 1 篇');
        expect((await fetchNote(markdownNote.id)).markdown).toBe(original);
        await ctx.screenshot('23-backup-restore');

        // 整体恢复：再改坏一次，备份里的全部写回；备份之后新建的（上面恢复出来的副本）不删
        const current = await fetchNote(markdownNote.id);
        const brokenAgain = await page().request.put(`/api/v1/notes/${markdownNote.id}/content`, {
            headers: { origin: ctx.origin(), ...apiHeaders },
            data: {
                mutation_id: randomUUID(),
                base_content_version: current.note.content_version,
                format: 'markdown',
                markdown: '整体恢复之前又改坏了',
                excerpt: '整体恢复之前又改坏了',
                schema_version: 0,
                attachment_ids: [],
            },
        });
        expect(brokenAgain.status()).toBe(200);
        await page().getByTestId('restore-all').click();
        await expect(page().getByText('之后新建的内容不受影响')).toBeVisible();
        await page().getByRole('button', { name: '整体恢复', exact: true }).last().click();
        const restoredCount = async () =>
            Number(/按原样写回 (\d+) 篇/.exec(await page().getByTestId('restore-report').innerText())?.[1] ?? 0);
        await expect.poll(restoredCount).toBeGreaterThan(1);
        expect((await fetchNote(markdownNote.id)).markdown).toBe(original);
        await ctx.screenshot('23b-backup-restore-whole');
        await (
            ctx.isMobile()
                ? page().getByTestId('backup-browser-close')
                : page().locator('[data-testid="backup-browser"] .n-card-header__close')
        ).click();

        // 验证码器（格式 3 起，M13 阶段 8）：网页碰不到它，让服务端从备份里原样写回。这个实例没有启用验证码器（要 App），
        // 清单里的验证码器和写回的进度是假的；服务端的写回有自己的测试（apps/server/test/backups.test.ts）
        const rekeyedAt = Date.now() - 3 * 86_400_000;
        await page().route('**/api/v1/backups/*/files/manifest.json', async (route) => {
            const response = await route.fetch();
            const manifest = (await response.json()) as Record<string, unknown>;
            await route.fulfill({
                response,
                json: { ...manifest, otp: { otp_id: randomUUID(), items: 3, rekeyed_at: rekeyedAt } },
            });
        });
        const restoreCalls: (number | undefined)[] = [];
        let otpExists = false;
        await page().route('**/api/v1/backups/*/otp-restore', async (route) => {
            if (otpExists) {
                await route.fulfill({ status: 409, json: { error: { code: 'otp_exists', message: 'in use' } } });
                return;
            }
            const from = (route.request().postDataJSON() as { from_chunk?: number }).from_chunk;
            restoreCalls.push(from);
            await route.fulfill({
                json: from === undefined ? { done: false, next_chunk: 1, items: 3 } : { done: true, items: 3 },
            });
        });
        await item.getByTestId('backup-browse').click();
        const otpGroup = page().getByTestId('backup-otp');
        await reauthIfAsked(otpGroup);
        await expect(otpGroup).toContainText('备份里有验证码器（3 条）');
        // 移动端它在能滚动的列表最后
        await page().getByTestId('backup-otp-restore').scrollIntoViewIfNeeded();
        await ctx.screenshot('23c-backup-otp');
        const restoreOtp = async () => {
            await page().getByTestId('backup-otp-restore').click();
            await page().getByRole('button', { name: '恢复验证码器', exact: true }).last().click();
        };
        // 确认框写明是哪一份备份、备份时的恢复密钥是什么时候换的，写回的是那时的密钥
        await page().getByTestId('backup-otp-restore').click();
        const time = '\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}';
        await expect(page().getByText(new RegExp(`把 ${time} 备份里的验证码器放回实例`))).toBeVisible();
        await expect(page().getByText(new RegExp(`备份时的恢复密钥是 ${time} 换的。`))).toBeVisible();
        const oldKeys = page().getByText(/写回的是换之前的密钥，要用当时的恢复密钥解锁。/);
        await expect(oldKeys).toBeVisible();
        // 等对话框的出场动画播完再截图（动画还没开始时 getAnimations() 也是空的，所以同时看透明度）
        await expect
            .poll(() =>
                oldKeys.evaluate((el) => {
                    const dialog = el.closest<HTMLElement>('.n-dialog, .van-dialog');
                    return !!dialog && getComputedStyle(dialog).opacity === '1' && dialog.getAnimations().length === 0;
                }),
            )
            .toBe(true);
        await ctx.screenshot('23d-backup-otp-confirm');
        await page().getByRole('button', { name: '取消', exact: true }).last().click();
        expect(restoreCalls).toEqual([]);
        await restoreOtp();
        await expect(page().getByText('验证码器已恢复，在 App 里解锁就能用。')).toBeVisible();
        // 一次一段：第二次带上第一次给的 next_chunk
        expect(restoreCalls).toEqual([undefined, 1]);
        otpExists = true;
        await restoreOtp();
        await expect(page().getByText('验证码器正在使用，先在 App 里停用或重置。')).toBeVisible();
        await page().unroute('**/api/v1/backups/*/otp-restore');
        await page().unroute('**/api/v1/backups/*/files/manifest.json');
        await (
            ctx.isMobile()
                ? page().getByTestId('backup-browser-close')
                : page().locator('[data-testid="backup-browser"] .n-card-header__close')
        ).click();

        // 副本是一篇新笔记，和原来那篇共用附件，图片能显示
        const copy = (await sync()).notes.find((note) => note.title === '带图片的笔记（从备份恢复）')!;
        expect(copy).toBeTruthy();
        const used = (await listAttachments()).items.find((entry) => entry.attachment.name === '小图.png')!;
        expect(used.notes.map((note) => note.id)).toContain(copy.id);

        // 下载：一个 ZIP
        const file = await downloadVia(page(), () => item.getByTestId('backup-download').click());
        if (file) {
            expect(file.suggestedFilename()).toMatch(/^securenote-backup-\d{12}\.zip$/);
            const stream = await file.createReadStream();
            const chunks: Buffer[] = [];
            for await (const chunk of stream) chunks.push(chunk as Buffer);
            const zip = Buffer.concat(chunks);
            expect(zip.subarray(0, 2).toString('latin1')).toBe('PK');
            expect(zip.includes(Buffer.from('markdown/'))).toBe(true);
        }

        // 改设置
        await page().locator('[data-testid="backup-keep"] input').fill('5');
        await page().getByTestId('backup-save').click();
        await reauthIfAsked(page().getByText('已保存', { exact: true }).last());
        const settings = (await (
            await page().request.get('/api/v1/instance/settings', { headers: apiHeaders })
        ).json()) as {
            backup: { keep: number };
        };
        expect(settings.backup.keep).toBe(5);

        // 删除
        await item.getByTestId('backup-remove').click();
        await page().getByRole('button', { name: '删除', exact: true }).last().click();
        await reauthIfAsked(page().getByText('还没有备份'));

        // 回到主界面：副本在列表里，打开能看到图片
        await page().goto(`/notes/${copy.id}`);
        await expect(titleInput()).toHaveValue('带图片的笔记（从备份恢复）');
        await expect
            .poll(() =>
                richBody()
                    .locator('img')
                    .evaluate((el: HTMLImageElement) => el.naturalWidth),
            )
            .toBe(1);
    });

    test('未启用附件的实例：工具栏没有上传按钮，设置里说明怎么启用（实例信息是伪造的）', async ({ browser }) => {
        const context = await browser.newContext({ storageState: await ctx.context().storageState() });
        const other = await context.newPage();
        try {
            // 伪造成默认部署：能力列表里没有 attachments，用量里存储未启用
            await rewriteJson<{ capabilities: string[] }>(other, '**/api/v1/meta', (body) => ({
                ...body,
                capabilities: body.capabilities.filter((name) => name !== 'attachments'),
            }));
            await rewriteJson<{ storage: Record<string, unknown> }>(other, '**/api/v1/usage', (body) => ({
                ...body,
                storage: { ...body.storage, enabled: false },
            }));
            await other.route('**/api/v1/instance/storage', (route) =>
                route.fulfill({
                    json: { source: 'none', enabled: true, active: false, s3: null, s3_unreadable: false },
                }),
            );
            const notes = (await (
                await other.request.get('/api/v1/sync/changes?scope=normal&cursor=0', { headers: apiHeaders })
            ).json()) as {
                notes: { id: string; title: string }[];
            };
            const withImage = notes.notes.find((note) => note.title === '带图片的笔记')!;
            await other.goto(`/notes/${withImage.id}`);
            await expect(other.getByTestId('editor-toolbar')).toBeVisible();
            await expect(other.getByTestId('tool-upload')).toHaveCount(0);
            // 「图片」的对话框里只能填外部地址
            await other.getByTestId('tool-image').click();
            await expect(other.getByTestId('image-url')).toBeVisible();
            await expect(other.getByTestId('image-upload')).toHaveCount(0);
            await other.keyboard.press('Escape');
            // 已有的附件显示成「附件不可用」的占位，正文不受影响
            await expect(other.locator('[data-testid="rich-editor"] .ProseMirror')).toContainText('附件不可用');
            await expect(other.locator('[data-testid="rich-editor"] .ProseMirror img')).toHaveCount(0);
            await other.goto('/settings/storage');
            await expect(other.getByTestId('storage-disabled')).toContainText('此实例未启用附件');
            // 两种启用方法：在这里填 R2 的访问密钥，或者开通 R2 之后重新部署
            await expect(other.getByTestId('storage-form')).toContainText('管理 API 令牌');
            await expect(other.getByTestId('storage-deploy')).toContainText('重新部署');
            await other.goto('/settings/backups');
            await expect(other.getByTestId('backups-disabled')).toContainText('定期备份需要先启用附件');
            await other.goto('/settings/usage');
            await expect(other.getByTestId('usage-storage')).toContainText('未启用');
        } finally {
            await context.close();
        }
    });

    test('外部图片点击后才加载，而且只请求那一张（在单独的上下文里，请求被拦在本机）', async ({ browser }) => {
        const other = await openSecondDevice(browser, ctx, `/notes/${ids.markdown}`);
        try {
            const external: string[] = [];
            await other.context.route(
                (url) => url.origin !== ctx.origin(),
                (route) => {
                    external.push(route.request().url());
                    return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('') });
                },
            );
            await other.page.getByTestId('view-preview').click();
            const placeholder = preview(other.page).locator('.sn-media-placeholder');
            await expect(placeholder).toBeVisible();
            await expect(preview(other.page).locator('.sn-diagram-ready svg')).toBeVisible();
            expect(external, '点击之前没有任何外部请求').toEqual([]);

            await other.page.getByTestId('external-media-load').click();
            // WebKit 可能把同一张请求两次，只看地址
            await expect.poll(() => [...new Set(external)]).toEqual(['https://img.example.com/photo.png']);
            await expect(other.page.getByTestId('external-media-notice')).toHaveCount(0);
        } finally {
            await other.close();
        }
    });

    test('外部图片设成「不加载」：只显示来源的占位，点了也不加载，没有任何第三方请求（docs/17-testing.md 第 7 节）', async ({
        browser,
    }) => {
        const setPolicy = async (value: 'never' | 'click') => {
            const res = await page().request.patch('/api/v1/preferences', {
                data: { external_media_normal: value },
                headers: { origin: ctx.origin(), ...apiHeaders },
            });
            expect(res.status()).toBe(200);
        };
        await setPolicy('never');
        const other = await openSecondDevice(browser, ctx, `/notes/${ids.markdown}`);
        try {
            const external: string[] = [];
            await other.context.route(
                (url) => url.origin !== ctx.origin(),
                (route) => {
                    external.push(route.request().url());
                    return route.abort();
                },
            );
            await other.page.getByTestId('view-preview').click();
            const placeholder = preview(other.page).locator('.sn-media-placeholder');
            await expect(placeholder).toContainText('img.example.com');
            await expect(preview(other.page).locator('.sn-diagram-ready svg')).toBeVisible();
            // 占位不是按钮，也没有「加载」的入口
            await expect(preview(other.page).locator('.sn-media-load')).toHaveCount(0);
            await expect(other.page.getByTestId('external-media-notice')).toContainText('按设置不加载');
            await expect(other.page.getByTestId('external-media-load')).toHaveCount(0);
            await placeholder.click();
            await other.page.reload();
            await other.page.getByTestId('view-preview').click();
            await expect(preview(other.page).locator('.sn-media-placeholder')).toBeVisible();
            expect(external).toEqual([]);
        } finally {
            await other.close();
            await setPolicy('click');
        }
    });

    test('外部图片设成「安全加载」：图片由实例代取，浏览器不碰图床；取不到的点「直接加载」才直连，视频点了才直连；全屏阅读一样，分享页照旧直连（在单独的上下文里，请求被拦在本机）', async ({
        browser,
    }) => {
        // 两个视口共用一个小图床，用域名分开
        const host = `${ctx.isMobile() ? 'mobile' : 'desktop'}.img.example.com`;
        const photo = `https://${host}/照片/sunset.png?size=large&sign=a%2Bb`;
        const missing = `https://${host}/missing.png`;
        const video = `https://${host}/waves.mp4`;
        const headers = { origin: ctx.origin(), ...apiHeaders };
        const media = (type: 'image' | 'video', src: string, alt: string) => ({ type, attrs: { src, alt } });
        const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
        const notes = {
            markdown: {
                title: '周末去海边',
                format: 'markdown',
                schema_version: 0,
                doc: null,
                markdown: [
                    '傍晚到的，正好赶上日落。',
                    `![日落](<${photo}>)`,
                    '第二天上午的那张找不到了：',
                    `![上午](${missing})`,
                    '还录了一段海浪：',
                    `![海浪](${video})`,
                ].join('\n\n'),
            },
            rich: {
                title: '周末去海边（富文本）',
                format: 'rich',
                schema_version: 1,
                doc: JSON.stringify({
                    type: 'doc',
                    content: [
                        paragraph('傍晚到的，正好赶上日落。'),
                        media('image', photo, '日落'),
                        media('video', video, '海浪'),
                    ],
                }),
                markdown: '傍晚到的，正好赶上日落。',
            },
        };
        const create = async (fields: Record<string, unknown>): Promise<string> => {
            const id = randomUUID();
            const res = await page().request.post('/api/v1/notes', {
                headers,
                data: { mutation_id: randomUUID(), id, folder_id: null, excerpt: '', pinned: false, ...fields },
            });
            expect(res.status(), await res.text()).toBe(200);
            return id;
        };
        const markdownId = await create(notes.markdown);
        const richId = await create(notes.rich);
        const pastedId = await create({
            title: '摘抄',
            format: 'rich',
            schema_version: 1,
            doc: JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] }),
            markdown: '',
        });
        /** 这个上下文里发往第三方的请求，拦在本机：图片用一张 1×1 的 PNG 应答 */
        const intercept = async (context: BrowserContext): Promise<string[]> => {
            const external: string[] = [];
            await context.route(
                (url) => url.origin !== ctx.origin(),
                (route) => {
                    const url = route.request().url();
                    external.push(url);
                    // 视频一直不答复：答一张图的话会变成「加载失败」
                    if (url !== video) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
                },
            );
            return external;
        };
        /** 一块正文里代取的图：原地址对，而且真的显示出来了 */
        const expectProxied = async (body: Locator) => {
            const image = body.locator(`img[src^="${EXTERNAL_IMAGES_PATH}"]`);
            await expect(image).toHaveCount(1);
            const src = new URL((await image.getAttribute('src'))!, ctx.origin());
            expect(src.searchParams.get('url')).toBe(photo);
            await image.scrollIntoViewIfNeeded();
            await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
        };

        await page().goto('/settings/preferences');
        await ctx.ui().choose('pref-external-media', '安全加载');
        await expect(page().getByText('图片由实例代取')).toBeVisible();
        await expect
            .poll(async () => {
                const res = await page().request.get('/api/v1/preferences', { headers: apiHeaders });
                return ((await res.json()) as Record<string, string>).external_media_normal;
            })
            .toBe('proxy');

        const { context, page: other, close } = await openSecondDevice(browser, ctx, '/');
        const visitorContext = await browser.newContext();
        try {
            const external = await intercept(context);
            const notice = other.getByTestId('external-media-notice');

            // 富文本编辑器：图片自动显示，视频是占位
            await other.goto(`/notes/${richId}`);
            await expectProxied(richBody(other));
            await expect(richBody(other).locator('.sn-media-video .sn-media-load')).toContainText(host);
            await expect(notice).toContainText('本篇有 1 个外部媒体未加载');

            // Markdown 预览：另外有一张取不到的，显示「图片无法加载」和「直接加载」
            await other.goto(`/notes/${markdownId}`);
            await other.getByTestId('view-preview').click();
            const body = preview(other);
            await expectProxied(body);
            const failed = body.locator('.sn-media-failed');
            await failed.or(body.locator('.sn-media-image').nth(1)).first().scrollIntoViewIfNeeded();
            await expect(failed).toContainText('图片无法加载');
            await expect(failed).toContainText(missing);
            await expect(failed.locator('.sn-media-direct')).toHaveText('直接加载');
            await expect(body.locator('.sn-media-video .sn-media-load')).toContainText(host);
            await expect(notice).toContainText('本篇有 1 个外部媒体未加载');
            await other.screenshot({ path: resultPath('62-external-safe.png'), animations: 'disabled' });

            // 全屏阅读：同样由实例代取，「全部加载」只管视频
            const layer = other.getByTestId('reading-layer');
            await other.getByTestId('open-reading').click();
            await expect(layer).toHaveAttribute('data-phase', 'ready');
            await expectProxied(layer);
            await expect(layer.locator('.sn-media-video .sn-media-load')).toBeVisible();
            await expect(layer.getByTestId('external-media-notice')).toContainText('本篇有 1 个外部媒体未加载');
            await layer.getByTestId('reading-close').click();
            await expect(layer).toHaveCount(0);

            // 从全屏阅读复制，粘进另一篇富文本笔记：存下的是原地址，不是代取地址
            await other.getByTestId('open-reading').click();
            await expect(layer).toHaveAttribute('data-phase', 'ready');
            await expectProxied(layer);
            await layer.locator('.sn-content').evaluate((el) => getSelection()!.selectAllChildren(el));
            await other.keyboard.press('ControlOrMeta+c');
            await layer.getByTestId('reading-close').click();
            await other.goto(`/notes/${pastedId}`);
            await richBody(other).click();
            await other.keyboard.press('ControlOrMeta+v');
            await expectProxied(richBody(other));
            await expect.poll(async () => (await fetchNote(pastedId)).doc).toContain(JSON.stringify(photo));
            const pasted = await fetchNote(pastedId);
            expect(`${pasted.doc}${pasted.markdown}`).not.toContain('external-images');
            await expectSaved(other);
            await other.goto(`/notes/${markdownId}`);
            await expect(failed).toBeVisible();

            // 到这里浏览器没有碰过第三方；小图床收到的是原地址
            expect(external, '没点过任何东西，不应当有第三方请求').toEqual([]);
            expect([...new Set(await fetchedByInstance(host))].sort()).toEqual([missing, new URL(photo).href].sort());

            // 点「直接加载」才向图床的原地址要
            await failed.locator('.sn-media-direct').click();
            await expect.poll(() => [...new Set(external)]).toEqual([missing]);
            await expect(body.locator(`img[src="${missing}"]`)).toBeVisible();
            await expect(failed).toHaveCount(0);

            // 「全部加载」：视频直连，图片还是代取的
            external.length = 0;
            await other.getByTestId('external-media-load').click();
            await expect(notice).toHaveCount(0);
            await expect(body.locator(`video[src="${video}"]`)).toHaveCount(1);
            await expect.poll(() => external).toContain(video);
            await expectProxied(body);

            // 点过「全部加载」再打开全屏阅读：视频不用再点，图片没有变成直连
            await other.getByTestId('open-reading').click();
            await expect(layer).toHaveAttribute('data-phase', 'ready');
            await expect(layer.locator(`video[src="${video}"]`)).toHaveCount(1);
            await expect(layer.locator('.sn-media-load')).toHaveCount(0);
            await expect(layer.getByTestId('external-media-notice')).toHaveCount(0);
            await expectProxied(layer);
            await expect(layer.locator('.sn-media-direct')).toBeVisible();
            await expect(layer.locator('img[src^="https:"]')).toHaveCount(0);
            expect(external).not.toContain(new URL(photo).href);

            // 分享页：访客照旧直连，不经过代取
            const shared = await page().request.post(`/api/v1/notes/${markdownId}/shares`, {
                headers,
                data: { expires_in_hours: 24 },
            });
            expect(shared.status(), await shared.text()).toBe(200);
            const direct = await intercept(visitorContext);
            const proxied: string[] = [];
            visitorContext.on('request', (request) => {
                if (new URL(request.url()).pathname === EXTERNAL_IMAGES_PATH) proxied.push(request.url());
            });
            const visitor = await visitorContext.newPage();
            await visitor.goto(((await shared.json()) as { url: string }).url);
            await expect(visitor.getByTestId('share-content').locator('img')).toHaveCount(2);
            await expect.poll(() => direct).toContain(new URL(photo).href);
            expect(proxied).toEqual([]);
        } finally {
            await visitorContext.close();
            await close();
            const reset = await page().request.patch('/api/v1/preferences', {
                headers,
                data: { external_media_normal: 'click' },
            });
            expect(reset.status()).toBe(200);
            for (const id of [markdownId, richId, pastedId]) {
                await page().request.delete(`/api/v1/notes/${id}`, { headers });
                await page().request.delete(`/api/v1/trash/note/${id}`, { headers });
            }
        }
    });
}

/** 用同一个登录状态再开一个浏览器上下文，当作另一台设备。它的请求不并入全程记录。 */
async function openSecondDevice(browser: Browser, ctx: LibraryContext, path: string) {
    const context = await browser.newContext({ storageState: await ctx.context().storageState() });
    const page = await context.newPage();
    await page.goto(path);
    return { context, page, close: () => context.close() };
}

/** 本地缓存里有多少篇笔记的元数据。 */
const cachedNoteCount = (page: Page): Promise<number> => storedCount(page, 'securenote-note-meta', 'notes');

/** 浏览器的 IndexedDB 里某个库的某张表有多少条。数据库还不存在时是 0。 */
function storedCount(page: Page, database: string, table: string): Promise<number> {
    return page.evaluate(
        async ([database, table]) => {
            const known = await indexedDB.databases();
            if (!known.some((db) => db.name === database)) return 0;
            return new Promise<number>((resolve, reject) => {
                const open = indexedDB.open(database);
                open.onerror = () => reject(open.error);
                open.onsuccess = () => {
                    const db = open.result;
                    if (!db.objectStoreNames.contains(table)) {
                        db.close();
                        resolve(0);
                        return;
                    }
                    const count = db.transaction(table).objectStore(table).count();
                    count.onsuccess = () => {
                        db.close();
                        resolve(count.result);
                    };
                    count.onerror = () => reject(count.error);
                };
            });
        },
        [database, table] as const,
    );
}
