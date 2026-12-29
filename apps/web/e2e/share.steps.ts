// 分享的端到端测试：访客看到的分享页，以及主人创建和管理分享的界面。
// 接在文件夹和笔记的流程之后。访客用的是全新的浏览器上下文：没有主人的会话，什么都没缓存。
//
// 分享页只有一套界面，桌面和移动视口都要过；主人侧的分享面板和设置两种界面各有一套。
import { randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { type Browser, type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import type { LibraryContext } from './library.steps';
import {
    apiHeaders,
    loadChunkReport,
    packagesIn,
    Recorder,
    resultPath,
    thirdPartyRequests,
    workerKindOf,
} from './support';

interface CreatedShare {
    share: { id: string; note_id: string; expires_at: number };
    token: string;
    url: string;
}

/** 一张 1×1 的 PNG */
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
);

const MARKDOWN = [
    '# 出差安排',
    '',
    '周三出发，**周五**返回。预算 $E = mc^2$ 元。',
    '',
    '- [x] 订机票',
    '- [ ] 订酒店',
    '',
    '![外部图片](https://img.example.com/photo.png)',
    '',
    '<script>window.__e2eXss = 1</script>',
    '<img src="https://tracker.example.com/pixel.png" onerror="window.__e2eXss = 1">',
    '',
].join('\n');

/** 几种常用的 Mermaid 图，外加一段写错的（方括号没有闭合） */
const DIAGRAMS = [
    '# 图表',
    '',
    '```mermaid',
    'sequenceDiagram',
    '    Alice->>Bob: 你好',
    '    Bob-->>Alice: 收到',
    '```',
    '',
    '```mermaid',
    'gantt',
    '    title 出差计划',
    '    dateFormat YYYY-MM-DD',
    '    section 准备',
    '    订机票 :a1, 2026-12-01, 2d',
    '    订酒店 :after a1, 1d',
    '```',
    '',
    '```mermaid',
    'mindmap',
    '  root((旅行))',
    '    交通',
    '    住宿',
    '```',
    '',
    '```mermaid',
    'flowchart TD',
    '    A[开始 --> B',
    '```',
    '',
].join('\n');

export function registerShareTests(ctx: LibraryContext): void {
    const page = () => ctx.page();
    const api = () => page().request;
    const headers = () => ({ origin: ctx.origin(), ...apiHeaders });

    /** 用接口建一篇笔记。分享页在两种视口下都要测，而建笔记的界面只有桌面版。 */
    async function createNote(fields: Record<string, unknown>): Promise<string> {
        const id = randomUUID();
        const res = await api().post('/api/v1/notes', {
            headers: headers(),
            data: { mutation_id: randomUUID(), id, excerpt: '', ...fields },
        });
        expect(res.status(), await res.text()).toBe(200);
        return id;
    }

    const createMarkdownNote = (title: string, markdown: string) =>
        createNote({ title, format: 'markdown', markdown, schema_version: 0 });

    async function createShare(noteId: string, body: Record<string, unknown> = {}): Promise<CreatedShare> {
        const res = await api().post(`/api/v1/notes/${noteId}/shares`, {
            headers: headers(),
            data: { expires_in_hours: 24, ...body },
        });
        expect(res.status(), await res.text()).toBe(200);
        return (await res.json()) as CreatedShare;
    }

    /** 访客：一个全新的浏览器上下文。外部图片的请求拦在本机，不真的发出去。 */
    async function openVisitor(browser: Browser) {
        const context: BrowserContext = await browser.newContext();
        const recorder = new Recorder();
        await recorder.attach(context);
        const external: string[] = [];
        await context.route(
            (url) => url.origin !== ctx.origin(),
            (route) => {
                external.push(route.request().url());
                return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
            },
        );
        const visitor: Page = await context.newPage();
        return { context, recorder, external, page: visitor, close: () => context.close() };
    }

    const failure = (target: Page) => target.getByTestId('share-failure');
    const content = (target: Page) => target.getByTestId('share-content');

    /** 这个上下文加载的脚本里，名字符合 pattern 的包。 */
    function loadedPackages(recorder: Recorder, pattern: RegExp): string[] {
        const scripts = recorder.resources.filter((r) => r.type === 'script').map((r) => r.url);
        const { packages } = packagesIn(
            scripts.filter((url) => workerKindOf(url) === null),
            loadChunkReport(),
        );
        return [...packages].filter((name) => pattern.test(name)).sort();
    }

    test('分享页：访客不登录就能看到笔记；公式能显示，外部图片直接加载，源码里的 HTML 不被执行', async ({
        browser,
    }) => {
        const noteId = await createMarkdownNote('出差安排', MARKDOWN);
        const share = await createShare(noteId);
        expect(share.url).toBe(`${ctx.origin()}/s/${share.share.id}#${share.token}`);

        const visitor = await openVisitor(browser);
        try {
            await visitor.page.goto(share.url);
            await expect(visitor.page.getByTestId('share-title')).toHaveText('出差安排');
            await expect(visitor.page).toHaveTitle('出差安排');
            await expect(visitor.page.getByTestId('share-meta')).toContainText('只读分享');
            await expect(visitor.page.getByTestId('share-meta')).toContainText('最后修改于');
            await expect(visitor.page.getByTestId('share-meta')).toContainText('失效');
            // 底部有源代码的链接（AGPL 要求让访客也能拿到），地址取自仓库根目录 package.json 的 repository
            await expect(visitor.page.getByTestId('share-footer')).toContainText('由 SecureNote 提供');
            await expect(visitor.page.getByTestId('share-source')).toHaveAttribute(
                'href',
                'https://github.com/maxsky/SecureNote',
            );

            // Markdown 笔记显示的是渲染后的效果，不是源码
            await expect(content(visitor.page).locator('h1')).toHaveText('出差安排');
            await expect(content(visitor.page).locator('strong')).toHaveText('周五');
            await expect(content(visitor.page).locator('input[type="checkbox"]')).toHaveCount(2);
            await expect(content(visitor.page)).not.toContainText('**');
            // 公式的渲染库是用到时才下载的
            await expect(content(visitor.page).locator('.katex').first()).toBeVisible();

            // 外部图片直接加载（「点击后加载」是主人自己的浏览偏好，不适用于访客）。WebKit 会把它请求两次，只看地址
            await expect.poll(() => [...new Set(visitor.external)]).toEqual(['https://img.example.com/photo.png']);
            // 源码里的 HTML 只是文字：脚本没有执行，埋的图片也没有请求
            expect(await visitor.page.evaluate(() => (window as unknown as { __e2eXss?: number }).__e2eXss)).toBe(
                undefined,
            );
            await expect(content(visitor.page)).toContainText('<script>window.__e2eXss = 1</script>');

            // 访客的页面只用到访客的接口：不读实例信息，不碰主人的会话
            const apiCalls = visitor.recorder.requests
                .filter((url) => url.startsWith(`${ctx.origin()}/api/`))
                .map((url) => new URL(url).pathname);
            expect(apiCalls.length).toBeGreaterThan(0);
            expect(apiCalls.filter((path) => !path.startsWith('/api/v1/public/'))).toEqual([]);
            // 令牌只在请求头里，不出现在任何请求的地址里
            expect(visitor.recorder.requests.filter((url) => url.includes(share.token))).toEqual([]);

            // 两套界面库都不加载，源码编辑器也不加载。
            // Markdown 笔记要把源码解析成文档，这一步用到了富文本的结构定义，所以这里不查它
            expect(loadedPackages(visitor.recorder, /^(naive-ui$|vant$|@vant\/|@codemirror\/)/)).toEqual([]);

            expect(visitor.recorder.cspViolations).toEqual([]);
            expect(visitor.recorder.pageErrors).toEqual([]);
            expect(visitor.recorder.consoleErrors).toEqual([]);
            expect([...new Set(thirdPartyRequests(visitor.recorder.requests, ctx.origin()))]).toEqual([
                'https://img.example.com/photo.png',
            ]);
            await visitor.page.screenshot({
                path: resultPath('30-share-page.png'),
                fullPage: true,
            });
        } finally {
            await visitor.close();
        }
    });

    test('分享页的目录：宽屏在正文右边一栏，窄屏点右下角的按钮从底部弹出；点一项跳过去，正在看的那一节高亮', async ({
        browser,
    }) => {
        const filler = Array.from({ length: 6 }, () =>
            '这一段是正文，用来把页面撑长，好看出目录跳转和正在看的那一节。'.repeat(3),
        ).join('\n\n');
        const markdown = ['# 出差手册', filler, '## 第一天', filler, '## 第二天', filler, '### 上午', filler]
            .concat(['## 返程', filler, filler])
            .join('\n\n');
        const share = await createShare(await createMarkdownNote('出差手册', markdown));
        const headings = ['出差手册', '第一天', '第二天', '上午', '返程'];
        const wide = !ctx.isMobile();
        // 访客的浏览器：桌面这条链用宽屏，移动这条链用手机的大小
        const context = await browser.newContext(
            wide
                ? { viewport: { width: 1440, height: 900 } }
                : { viewport: { width: 412, height: 839 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 },
        );
        const visitor = await context.newPage();
        /** 截图放在 e2e/.results/outline/ */
        const shot = (name: string) => {
            const path = resultPath(`${name}.png`);
            return visitor.screenshot({ path: join(dirname(path), 'outline', basename(path)) });
        };
        /** 这个标题停在可见区域的顶上往下一点（跳转是平滑滚动，中途会经过别的位置） */
        const nearTop = (text: string) =>
            content(visitor)
                .locator('h1, h2, h3')
                .filter({ hasText: text })
                .evaluate((element) => {
                    const top = element.getBoundingClientRect().top;
                    return top >= 0 && top < 40;
                });
        try {
            await visitor.goto(share.url);
            await expect(visitor.getByTestId('share-title')).toHaveText('出差手册');
            const fab = visitor.getByTestId('share-outline-open');
            if (wide) {
                const side = visitor.getByTestId('share-outline');
                const items = side.getByTestId('share-outline-item');
                await expect(side).toBeVisible();
                await expect(items).toHaveText(headings);
                await expect(fab).toHaveCount(0);
                // 目录在正文右边
                const article = (await visitor.locator('article').boundingBox())!;
                const aside = (await side.boundingBox())!;
                expect(aside.x).toBeGreaterThan(article.x + article.width);
                await expect(side.locator('[data-active="true"]')).toHaveText('出差手册');

                await items.filter({ hasText: '第二天' }).click();
                await expect.poll(() => nearTop('第二天')).toBe(true);
                await expect(side.locator('[data-active="true"]')).toHaveText('第二天');
                await expect(side.locator('[aria-current="location"]')).toHaveText('第二天');
                // 不改地址（令牌还在 # 后面）；随页面滚动时目录固定在可见区域里
                expect(new URL(visitor.url()).hash).toBe(`#${share.token}`);
                const stuck = (await side.boundingBox())!;
                expect(stuck.y).toBeGreaterThanOrEqual(0);
                expect(stuck.y).toBeLessThan(48);
                await shot('04-share-outline');

                // 收起：右下角是按钮；收起记在这个浏览器里，刷新后还是收起的
                await visitor.getByTestId('share-outline-hide').click();
                await expect(side).toHaveCount(0);
                await expect(fab).toBeVisible();
                await visitor.reload();
                await expect(visitor.getByTestId('share-title')).toHaveText('出差手册');
                await expect(fab).toBeVisible();
                await expect(side).toHaveCount(0);
                await fab.click();
                await expect(side).toBeVisible();
            } else {
                // 窄屏：没有侧栏，右下角的按钮点了从底部弹出
                /** 历史记录上「盖着一层」的标记（shell/core/useCloseOnBack.ts）。没有是 null */
                const layerMark = () =>
                    visitor.evaluate(() => (history.state as { snLayer?: unknown } | null)?.snLayer ?? null);
                const onSharePage = async () => {
                    const url = new URL(visitor.url());
                    expect(url.pathname).toBe(new URL(share.url).pathname);
                    expect(url.hash).toBe(`#${share.token}`);
                    await expect(visitor.getByTestId('share-title')).toHaveText('出差手册');
                };
                await expect(visitor.getByTestId('share-outline')).toHaveCount(0);
                await expect(fab).toBeVisible();
                await fab.click();
                const sheet = visitor.getByTestId('share-outline-sheet');
                const items = sheet.getByTestId('share-outline-item');
                await expect(sheet).toBeVisible();
                await expect(items).toHaveText(headings);
                // 返回（手机的返回手势）：先收起弹层，还在分享页上（地址、令牌不变）
                await expect.poll(layerMark).not.toBeNull();
                await visitor.goBack();
                await expect(sheet).toBeHidden();
                await onSharePage();
                expect(await layerMark()).toBeNull();

                await fab.click();
                await expect(sheet).toBeVisible();
                await expect.poll(layerMark).not.toBeNull();
                await items.filter({ hasText: '第二天' }).click();
                await expect(sheet).toBeHidden();
                await expect.poll(() => nearTop('第二天')).toBe(true);
                // 点一项收起时压的那条记录退掉，滚到的位置不变
                await expect.poll(layerMark).toBeNull();
                await expect.poll(() => nearTop('第二天')).toBe(true);
                await fab.click();
                await expect(sheet.locator('[data-active="true"]')).toHaveText('第二天');
                await shot('04-share-outline-sheet');
                // Esc 关掉：记录同样退掉
                await expect.poll(layerMark).not.toBeNull();
                await visitor.keyboard.press('Escape');
                await expect(sheet).toBeHidden();
                await expect.poll(layerMark).toBeNull();
                await onSharePage();
                // 再返回就离开分享页
                await visitor.goBack();
                await expect.poll(() => new URL(visitor.url()).pathname).not.toBe(new URL(share.url).pathname);
            }
        } finally {
            await context.close();
        }
    });

    test('分享页：富文本笔记只用只读渲染器，不加载编辑器、Markdown 的解析器和任何一套界面库', async ({ browser }) => {
        const noteId = await createNote({
            title: '富文本笔记',
            format: 'rich',
            doc: JSON.stringify({
                type: 'doc',
                content: [
                    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '小标题' }] },
                    {
                        type: 'paragraph',
                        content: [
                            { type: 'text', text: '一段' },
                            { type: 'text', text: '加粗', marks: [{ type: 'bold' }] },
                            { type: 'text', text: '的文字' },
                        ],
                    },
                    // 这个页面不认识的节点：显示占位文字，不报错
                    { type: 'hologram', attrs: { depth: 3 } },
                ],
            }),
            markdown: '## 小标题\n\n一段**加粗**的文字',
            schema_version: 1,
        });
        const share = await createShare(noteId);
        const visitor = await openVisitor(browser);
        try {
            await visitor.page.goto(share.url);
            await expect(content(visitor.page).locator('h2')).toHaveText('小标题');
            await expect(content(visitor.page).locator('strong')).toHaveText('加粗');
            await expect(content(visitor.page)).toContainText('此内容需要更新版本才能显示');

            expect(
                loadedPackages(
                    visitor.recorder,
                    /^(naive-ui$|vant$|@vant\/|@codemirror\/|@tiptap\/|prosemirror-|marked$|katex$|mermaid$)/,
                ),
            ).toEqual([]);
            expect(visitor.recorder.pageErrors).toEqual([]);
            expect(visitor.recorder.consoleErrors).toEqual([]);
        } finally {
            await visitor.close();
        }
    });

    test('图表：时序图、甘特图、思维导图在编辑器的预览和分享页上都画出来；写错的一段显示错误，不影响别的', async ({
        browser,
    }) => {
        const noteId = await createMarkdownNote('各种图表', DIAGRAMS);

        /** 在 root 里核对四段图表的样子 */
        const expectDiagrams = async (root: Locator) => {
            const drawn = root.locator('.sn-diagram-ready .sn-diagram-svg svg');
            await expect(drawn).toHaveCount(3);
            await expect(drawn.nth(0)).toContainText('Alice');
            await expect(drawn.nth(1)).toContainText('订机票');
            await expect(drawn.nth(2)).toContainText('旅行');
            // 写错的那段：没有图，给出错误信息，源码照样显示，读者能看出写了什么
            const broken = root.locator('.sn-render-error');
            await expect(broken).toHaveCount(1);
            await expect(broken.locator('.sn-diagram-error')).not.toBeEmpty();
            await expect(root.locator('.sn-diagram:has(> .sn-render-error) > pre')).toContainText('A[开始 --> B');
        };

        await page().goto(`/notes/${noteId}`);
        await page().getByTestId('view-preview').click();
        await expectDiagrams(page().locator('[data-testid="markdown-editor"] .sn-md-preview'));
        await ctx.screenshot('31b-diagrams');

        const share = await createShare(noteId);
        const visitor = await openVisitor(browser);
        try {
            await visitor.page.goto(share.url);
            await expectDiagrams(content(visitor.page));
            expect(visitor.recorder.cspViolations).toEqual([]);
            expect(visitor.recorder.pageErrors).toEqual([]);
            expect(visitor.recorder.consoleErrors).toEqual([]);
            await visitor.page.screenshot({ path: resultPath('31c-share-diagrams.png'), fullPage: true });
        } finally {
            await visitor.close();
        }
    });

    test('分享页：活链接。主人改了笔记，访客刷新后看到新的内容', async ({ browser }) => {
        const noteId = await createMarkdownNote('会改的笔记', '第一版');
        const share = await createShare(noteId);
        const visitor = await openVisitor(browser);
        try {
            await visitor.page.goto(share.url);
            await expect(content(visitor.page)).toContainText('第一版');

            const saved = await api().put(`/api/v1/notes/${noteId}/content`, {
                headers: headers(),
                data: {
                    mutation_id: randomUUID(),
                    base_content_version: 1,
                    format: 'markdown',
                    markdown: '第二版',
                    excerpt: '第二版',
                    schema_version: 0,
                },
            });
            expect(saved.status(), await saved.text()).toBe(200);
            await visitor.page.reload();
            await expect(content(visitor.page)).toContainText('第二版');
            await expect(content(visitor.page)).not.toContainText('第一版');
        } finally {
            await visitor.close();
        }
    });

    test('分享页：有访问密码时先输密码；不对有提示，对了才看到内容', async ({ browser }) => {
        const noteId = await createMarkdownNote('带密码的笔记', '只有知道密码的人能看到这一句');
        const share = await createShare(noteId, { password: 'correct horse' });
        const visitor = await openVisitor(browser);
        try {
            await visitor.page.goto(share.url);
            await expect(visitor.page.getByTestId('share-password-form')).toBeVisible();
            await expect(visitor.page.locator('body')).not.toContainText('只有知道密码的人');
            // 没输密码时按钮点不了
            await expect(visitor.page.getByTestId('share-password-submit')).toBeDisabled();

            await visitor.page.getByTestId('share-password').fill('wrong horse');
            await visitor.page.getByTestId('share-password-submit').click();
            await expect(visitor.page.getByTestId('share-password-error')).toHaveText('密码不正确。');
            await expect(visitor.page.getByTestId('share-password')).toHaveValue('');

            await visitor.page.getByTestId('share-password').fill('correct horse');
            await visitor.page.getByTestId('share-password').press('Enter');
            await expect(content(visitor.page)).toContainText('只有知道密码的人能看到这一句');

            // 刷新之后不用再输：访问 cookie 还在
            await visitor.page.reload();
            await expect(content(visitor.page)).toContainText('只有知道密码的人能看到这一句');
            await visitor.page.screenshot({ path: resultPath('31-share-password.png') });
        } finally {
            await visitor.close();
        }
    });

    test('分享页：撤销、笔记被删除之后立刻失效；链接不完整时说明原因', async ({ browser }) => {
        const noteId = await createMarkdownNote('会被撤销的笔记', '内容');
        const revoked = await createShare(noteId);
        const deleted = await createShare(noteId);
        const visitor = await openVisitor(browser);
        try {
            await visitor.page.goto(revoked.url);
            await expect(content(visitor.page)).toContainText('内容');

            const res = await api().delete(`/api/v1/shares/${revoked.share.id}`, { headers: headers() });
            expect(res.status()).toBe(204);
            await visitor.page.reload();
            await expect(failure(visitor.page)).toHaveText('分享已失效');
            await expect(visitor.page.locator('body')).not.toContainText('内容');

            // 同一篇笔记的另一条分享还在；笔记进回收站之后它也失效
            await visitor.page.goto(deleted.url);
            await expect(content(visitor.page)).toContainText('内容');
            const removed = await api().delete(`/api/v1/notes/${noteId}`, { headers: headers() });
            expect(removed.status(), await removed.text()).toBe(200);
            await visitor.page.reload();
            await expect(failure(visitor.page)).toHaveText('分享已失效');

            // 没有令牌、令牌被改过
            await visitor.page.goto(`/s/${deleted.share.id}`);
            await expect(failure(visitor.page)).toHaveText('链接不正确');
            await visitor.page.goto(`/s/${deleted.share.id}#${'A'.repeat(43)}`);
            await visitor.page.reload();
            await expect(failure(visitor.page)).toBeVisible();
            // 内容很短时，「由 SecureNote 提供 · 源代码」贴在视口的底部，水平居中
            const viewport = visitor.page.viewportSize()!;
            const footer = (await visitor.page.getByTestId('share-footer').boundingBox())!;
            expect(viewport.height - (footer.y + footer.height)).toBeLessThanOrEqual(32);
            expect(Math.abs(footer.x + footer.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
            await visitor.page.screenshot({ path: resultPath('32-share-gone.png') });
        } finally {
            await visitor.close();
        }
    });

    test('分享页：笔记里的图片附件能显示；通过分享读不到别的笔记的附件', async ({ browser }) => {
        const upload = async (name: string): Promise<string> => {
            const id = randomUUID();
            const init = await api().post('/api/v1/attachments', {
                headers: headers(),
                data: { id, kind: 'image', size: PNG.length, name, mime: 'image/png' },
            });
            expect(init.status(), await init.text()).toBe(200);
            const put = await api().put(`/api/v1/attachments/${id}/body`, {
                headers: { ...headers(), 'content-type': 'application/octet-stream' },
                data: PNG,
            });
            expect(put.status()).toBe(204);
            const done = await api().post(`/api/v1/attachments/${id}/complete`, { headers: headers(), data: {} });
            expect(done.status()).toBe(200);
            return id;
        };
        const imageNote = (title: string, attachmentId: string) =>
            createNote({
                title,
                format: 'rich',
                doc: JSON.stringify({
                    type: 'doc',
                    content: [
                        { type: 'paragraph', content: [{ type: 'text', text: '下面是一张图' }] },
                        { type: 'image', attrs: { attachmentId, alt: '小图' } },
                    ],
                }),
                markdown: `下面是一张图\n\n![小图](sn-attachment:${attachmentId})`,
                schema_version: 1,
                attachment_ids: [attachmentId],
            });

        const shownId = await upload('分享出去的.png');
        const privateId = await upload('没分享的.png');
        const share = await createShare(await imageNote('带图的笔记', shownId));
        await imageNote('另一篇笔记', privateId);

        const visitor = await openVisitor(browser);
        try {
            await visitor.page.goto(share.url);
            const image = content(visitor.page).locator('img');
            await expect(image).toHaveAttribute('src', `/api/v1/public/shares/${share.share.id}/files/${shownId}`);
            await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);

            // 访客拿着这条分享的访问 cookie 去读另一篇笔记的附件：读不到
            const other = await visitor.page.request.get(`/api/v1/public/shares/${share.share.id}/files/${privateId}`, {
                headers: apiHeaders,
            });
            expect(other.status()).toBe(404);
            // 主人自己用的附件接口对访客关着
            expect((await visitor.page.request.get(`/api/v1/files/${shownId}`, { headers: apiHeaders })).status()).toBe(
                401,
            );
        } finally {
            await visitor.close();
        }
    });
    // ---------------------------------------------------------------- 主人侧的界面

    /** 修改限额、解除熔断需要再次验证；会话刚验证过的话不会问。问了就答 */
    async function reauthIfAsked(then: Locator): Promise<void> {
        const dialog = page().getByTestId('reauth-dialog');
        await expect(dialog.or(then).first()).toBeVisible();
        if (await dialog.isVisible()) {
            await page().locator('[data-testid="reauth-password"] input').fill(ctx.password());
            await page().getByRole('button', { name: '验证', exact: true }).click();
        }
        await expect(then).toBeVisible();
    }

    test('分享：在笔记上创建带密码的分享链接，访客能用它打开；在面板里撤销后立刻失效', async ({ browser }) => {
        const noteId = await createMarkdownNote('要分享的笔记', '分享出去的内容');
        await page().goto(`/notes/${noteId}`);
        await page().getByTestId('note-share').click();
        const dialog = page().getByTestId('share-dialog');
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText('分享「要分享的笔记」');
        await expect(dialog).toContainText('这篇笔记还没有分享');
        // 最长有效期是 90 天，四个快捷选项都在
        await expect(dialog.getByTestId('share-ttl')).toContainText('30 天');
        await expect(dialog).toContainText('最长 90 天');

        // 表单的校验：密码太短、自定义的有效期没填
        const password = dialog.locator('[data-testid="share-password-input"] input');
        await password.fill('123');
        await dialog.getByTestId('share-create').click();
        await expect(dialog.getByTestId('share-form-error')).toHaveText('访问密码至少 4 个字符。');
        await password.fill('correct horse');
        await dialog.getByText('自定义', { exact: true }).click();
        await dialog.locator('[data-testid="share-ttl-value"] input').fill('');
        await dialog.getByTestId('share-create').click();
        await expect(dialog.getByTestId('share-form-error')).toHaveText('请填写有效期。');
        await dialog.locator('[data-testid="share-ttl-value"] input').fill('2');

        await dialog.getByTestId('share-create').click();
        await expect(dialog.getByTestId('share-created')).toBeVisible();
        await expect(dialog.getByTestId('share-created')).toContainText('只显示这一次');
        const url = await dialog.locator('[data-testid="share-url"] input').inputValue();
        expect(url).toMatch(new RegExp(`^${ctx.origin()}/s/[A-Za-z0-9_-]{16}#[A-Za-z0-9_-]{43}$`));
        await dialog.getByTestId('share-copy').click();
        await expect(page().getByText('链接已复制')).toBeVisible();
        await expect(dialog.getByTestId('share-item')).toHaveCount(1);
        await expect(dialog.getByTestId('share-item')).toContainText('有访问密码');
        await expect(dialog.getByTestId('share-item')).toContainText('已访问约 0 次');
        // 密码不留在表单里
        await expect(password).toHaveValue('');
        await ctx.screenshot('33-share-dialog');

        // 服务端存的有效期是两天
        const listed = (await (
            await api().get(`/api/v1/shares?note_id=${noteId}`, { headers: apiHeaders })
        ).json()) as {
            items: { id: string; expires_at: number; created_at: number; has_password: boolean }[];
        };
        expect(listed.items).toHaveLength(1);
        expect(listed.items[0]!.expires_at - listed.items[0]!.created_at).toBe(48 * 60 * 60 * 1000);

        const visitor = await openVisitor(browser);
        try {
            await visitor.page.goto(url);
            await visitor.page.getByTestId('share-password').fill('correct horse');
            await visitor.page.getByTestId('share-password-submit').click();
            await expect(content(visitor.page)).toContainText('分享出去的内容');

            // 主人再打开面板：链接不会再显示，访问次数涨了
            await page().reload();
            await page().getByTestId('note-share').click();
            await expect(dialog.getByTestId('share-item')).toContainText('已访问约 1 次');
            await expect(dialog.getByTestId('share-created')).toHaveCount(0);

            await dialog.getByTestId('share-revoke').click();
            await page().getByRole('button', { name: '撤销', exact: true }).last().click();
            await expect(page().getByText('已撤销', { exact: true })).toBeVisible();
            await expect(dialog.getByTestId('share-item')).toHaveCount(0);

            await visitor.page.reload();
            await expect(failure(visitor.page)).toHaveText('分享已失效');
        } finally {
            await visitor.close();
        }

        // 按小时的有效期：自定义 5 小时，服务端存的正好是 5 小时
        await dialog.getByText('自定义', { exact: true }).click();
        await dialog.locator('[data-testid="share-ttl-value"] input').fill('5');
        if (ctx.isMobile()) {
            await dialog.getByTestId('share-ttl-unit').getByText('小时', { exact: true }).click();
        } else {
            await dialog.getByTestId('share-ttl-unit').click();
            await page()
                .locator('.n-base-select-option')
                .filter({ hasText: /^小时$/ })
                .click();
        }
        await dialog.getByTestId('share-create').click();
        await expect(dialog.getByTestId('share-created')).toBeVisible();
        await expect(dialog.getByTestId('share-item')).toHaveCount(1);
        await expect(dialog.getByTestId('share-item')).not.toContainText('有访问密码');
        const hourly = (await (
            await api().get(`/api/v1/shares?note_id=${noteId}`, { headers: apiHeaders })
        ).json()) as {
            items: { expires_at: number; created_at: number }[];
        };
        expect(hourly.items).toHaveLength(1);
        expect(hourly.items[0]!.expires_at - hourly.items[0]!.created_at).toBe(5 * 60 * 60 * 1000);
    });

    test('设置 · 分享：列出所有分享，批量撤销；调整限额；预算设为 0 时停用分享', async () => {
        const noteId = await createMarkdownNote('设置里能看到的笔记', '内容');
        await createShare(noteId, { max_views: 5 });
        await createShare(noteId, { password: 'hunter22' });

        await page().goto('/settings/shares');
        const rows = page().getByTestId('shares-row');
        await expect(rows.filter({ hasText: '设置里能看到的笔记' })).toHaveCount(2);
        await expect(rows.filter({ hasText: '0 / 5' })).toHaveCount(1);
        await expect(page().getByTestId('shares-count')).toContainText('上限 50 个');
        // 没有配置 API 令牌：说明熔断是可选的，分享照常可用
        await expect(page().getByTestId('breaker-state')).toContainText('未配置');
        await ctx.screenshot('34-settings-shares');

        // 点笔记的名字回到那篇笔记，再回来
        await rows.filter({ hasText: '设置里能看到的笔记' }).first().getByRole('button').first().click();
        await expect(page()).toHaveURL(new RegExp(`/notes/${noteId}$`));
        // 等编辑器的代码载入完再离开：载入中途换页，WebKit 会在控制台记一条模块载入失败
        await expect(page().getByTestId('markdown-editor')).toBeVisible();
        await page().goto('/settings/shares');

        // 全选之后批量撤销（前面的用例也留下了一些分享，一并撤销）
        await (
            ctx.isMobile()
                ? page().getByTestId('shares-check-all')
                : page().locator('[data-testid="shares-table"] thead .n-checkbox')
        ).click();
        const revokeSelected = page().getByTestId('shares-revoke-selected');
        await expect(revokeSelected).toBeEnabled();
        await revokeSelected.click();
        await page().getByRole('button', { name: '撤销', exact: true }).last().click();
        await expect(
            page()
                .getByText(/已撤销/)
                .last(),
        ).toBeVisible();
        await expect(rows).toHaveCount(0);
        await expect(page().getByTestId('shares-count')).toContainText('当前有效 0 个');

        // 用量面板里也有分享的用量
        await page().goto('/settings/usage');
        await expect(page().getByTestId('usage-shares')).toContainText('有效分享 0 / 50 个');
        await expect(page().getByTestId('usage-shares')).toContainText('预算 5,000');

        // 把预算设为 0：分享停用，笔记上的分享按钮消失
        await page().goto('/settings/shares');
        const budget = page().locator('[data-testid="limit-daily_share_requests"] input');
        await expect(budget).toHaveValue('5000');
        // 最长有效期按天填（接口存小时）
        await expect(page().locator('[data-testid="limit-share_max_ttl_hours"] input')).toHaveValue('90');
        await budget.fill('0');
        await page().getByTestId('shares-limits-save').click();
        await reauthIfAsked(page().getByTestId('shares-disabled'));
        await page().goto(`/notes/${noteId}`);
        await expect(page().getByTestId('markdown-editor')).toBeVisible();
        await expect(page().getByTestId('note-share')).toHaveCount(0);
        const refused = await api().post(`/api/v1/notes/${noteId}/shares`, {
            headers: headers(),
            data: { expires_in_hours: 1 },
        });
        expect(refused.status()).toBe(403);

        // 调回来之后入口重新出现
        await page().goto('/settings/shares');
        await budget.fill('5000');
        await page().getByTestId('shares-limits-save').click();
        await reauthIfAsked(page().getByText('已保存', { exact: true }).last());
        await expect(page().getByTestId('shares-disabled')).toHaveCount(0);
        await page().goto(`/notes/${noteId}`);
        await expect(page().getByTestId('note-share')).toBeVisible();
        await expect(page().getByTestId('markdown-editor')).toBeVisible();
    });
}
