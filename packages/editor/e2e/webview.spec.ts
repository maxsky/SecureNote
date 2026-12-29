// App 用的编辑页（packages/editor/webview）在 Chromium 里的表现：测试扮演 App，走一遍桥协议的各条消息
//（docs/15-mobile-client.md 第 5.2、5.3 节）。页面由 e2e/serve-webview.mjs 照 App 里回环服务的样子提供，
// 响应头带构建清单里的内容安全策略。真机、模拟器上的检查在 App 的集成测试里。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Page, test as base, expect } from '@playwright/test';

const WEBVIEW_URL = process.env.E2E_WEBVIEW_URL;
if (!WEBVIEW_URL)
    throw new Error('缺少环境变量 E2E_WEBVIEW_URL。请用 yarn workspace @securenote/editor e2e 运行浏览器测试。');
const ORIGIN = new URL(WEBVIEW_URL).origin;
const ATTACHMENT_BASE = new URL('../a/', WEBVIEW_URL).href;
/** 编辑页离线包的产物（yarn build:mobile-editor，e2e/run.mjs 先构建） */
const WEBVIEW_DIR = join(import.meta.dirname, '../../../apps/mobile/assets/editor');
const MANIFEST = JSON.parse(readFileSync(join(WEBVIEW_DIR, 'sn-editor.json'), 'utf8')) as {
    bridge: number;
    schemaVersion: number;
    csp: string;
};

const PIXEL = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
);

interface Message {
    v: number;
    id?: number;
    type: string;
    payload?: any;
}

declare global {
    interface Window {
        /** 网页发给「App」的全部消息 */
        __sent: Message[];
        /** 扮演 App 发一条请求，等网页回应 */
        __call(type: string, payload?: unknown): Promise<{ ok: boolean; result?: any; error?: string }>;
        /** 扮演 App 发一条通知（不带 id） */
        __notify(message: Omit<Message, 'id'>): void;
    }
}

/** 页面加载前装好「App」那一侧：addJavaScriptChannel 注入的 SnBridge，以及发请求、等回应的小工具 */
function installFakeApp() {
    const pending = new Map<number, (payload: unknown) => void>();
    let nextId = 0;
    window.__sent = [];
    window.SnBridge = {
        postMessage(text: string) {
            const message = JSON.parse(text) as Message;
            window.__sent.push(message);
            if (message.type === 'response' && message.id !== undefined) pending.get(message.id)?.(message.payload);
        },
    };
    window.__call = (type, payload = {}) =>
        new Promise((resolve) => {
            const id = ++nextId;
            pending.set(id, resolve as (payload: unknown) => void);
            window.snBridge!.receive({ v: 1, id, type, payload });
        });
    window.__notify = (message) => window.snBridge!.receive(message);
}

interface Traffic {
    external: string[];
    pageErrors: string[];
}

const test = base.extend<{ traffic: Traffic }>({
    traffic: async ({ page }, use) => {
        const traffic: Traffic = { external: [], pageErrors: [] };
        // 回环服务以外的请求一律不放行，只记下来；外部图片回一张 1×1 的 PNG，让「加载成功」的路径也能走到
        await page.route('**/*', async (route) => {
            const request = route.request();
            if (request.url().startsWith(`${ORIGIN}/`)) return route.continue();
            traffic.external.push(`${request.resourceType()} ${request.url()}`);
            if (request.resourceType() === 'image') {
                return route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL });
            }
            return route.abort();
        });
        page.on('pageerror', (error) => traffic.pageErrors.push(String(error)));
        await page.addInitScript(installFakeApp);
        await use(traffic);
    },
});

const sent = (page: Page) => page.evaluate(() => window.__sent);
const sentOf = async (page: Page, type: string) => (await sent(page)).filter((message) => message.type === type);
const call = async (page: Page, type: string, payload?: unknown) =>
    page.evaluate(([name, value]) => window.__call(name, value ?? undefined), [type, payload ?? null] as const);
/** 发请求，并断言网页回应成功 */
async function request(page: Page, type: string, payload?: unknown) {
    const response = await call(page, type, payload);
    expect(response, `${type} 的回应`).toMatchObject({ ok: true });
    return response.result;
}

async function open(page: Page, query = '') {
    const response = await page.goto(`${WEBVIEW_URL}${query}`);
    await expect.poll(async () => (await sentOf(page, 'ready')).length).toBe(1);
    return response!;
}

/** 整个用例里没有内容安全策略的拦截、页面报错，也没有发出预期以外的外部请求 */
async function expectClean(page: Page, traffic: Traffic, allowedExternal: string[] = []) {
    const messages = await sent(page);
    expect(messages.filter((message) => message.type === 'cspViolation')).toEqual([]);
    expect(messages.filter((message) => ['jsError', 'fatal', 'error'].includes(message.type))).toEqual([]);
    expect(traffic.pageErrors).toEqual([]);
    expect(traffic.external).toEqual(allowedExternal);
}

const text = (value: string, ...marks: string[]) => ({
    type: 'text',
    text: value,
    ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const p = (...content: unknown[]) => ({ type: 'paragraph', content });
const doc = (...content: unknown[]) => ({ type: 'doc', content });

test('加载完发 ready；语言和主题来自地址；内容安全策略是清单里的那份', async ({ page, traffic }) => {
    const response = await open(page, '?lang=en&theme=dark');
    expect(response.headers()['content-security-policy']).toBe(MANIFEST.csp);
    const [ready] = await sentOf(page, 'ready');
    expect(ready!.v).toBe(MANIFEST.bridge);
    expect(ready!.payload).toMatchObject({ bridge: MANIFEST.bridge, schemaVersion: MANIFEST.schemaVersion });
    expect(ready!.payload.userAgent).toContain('Chrome');
    expect(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dataset.theme])).toEqual([
        'en',
        'dark',
    ]);
    expect(await request(page, 'init', { theme: 'light' })).toEqual({
        bridge: MANIFEST.bridge,
        schemaVersion: MANIFEST.schemaVersion,
    });
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
    await request(page, 'setTheme', { theme: 'dark' });
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
    await expectClean(page, traffic);
});

test('富文本：载入、改动只发一次 dirty、取回内容、执行命令', async ({ page, traffic }) => {
    await open(page);
    await request(page, 'init', {});
    expect(await request(page, 'setDocument', { format: 'rich', doc: doc(p(text('第一段'))) })).toEqual({
        kind: 'rich',
        reused: false,
    });
    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('，接着写');
    await expect(editor).toHaveText('第一段，接着写');
    // 连续输入只发一次 dirty：App 收到后防抖再取全文
    expect(await sentOf(page, 'dirty')).toHaveLength(1);
    const snapshot = await request(page, 'getDocument');
    expect(snapshot).toMatchObject({
        format: 'rich',
        markdown: '第一段，接着写',
        excerpt: '第一段，接着写',
        attachmentIds: [],
        schemaVersion: MANIFEST.schemaVersion,
    });
    // 取过之后的第一次改动再发一次
    await page.keyboard.type('。');
    await expect.poll(async () => (await sentOf(page, 'dirty')).length).toBe(2);

    // 原生工具栏的按钮：选中全部再加粗，选区状态跟着变
    await page.keyboard.press('ControlOrMeta+a');
    expect(await request(page, 'exec', { command: 'bold' })).toBe(true);
    await expect
        .poll(async () => (await sentOf(page, 'selection')).at(-1)?.payload?.marks?.bold, { message: '选区状态' })
        .toBe(true);
    expect((await request(page, 'getDocument')).markdown).toBe('**第一段，接着写。**');

    // 同一种编辑器打开另一篇时复用
    expect(await request(page, 'setDocument', { format: 'rich', doc: doc(p(text('另一篇'))) })).toEqual({
        kind: 'rich',
        reused: true,
    });
    await expect(editor).toHaveText('另一篇');
    await expectClean(page, traffic);
});

test('Markdown：源码原样取回，切换到预览；公式的字体只用 woff2', async ({ page, traffic }) => {
    await open(page);
    await request(page, 'init', {});
    const source = '# 标题\n\n正文 *强调*\n\n![图](sn-attachment:att-md)\n\n$$\nx^2 + y^2\n$$\n';
    await request(page, 'setDocument', { format: 'markdown', markdown: source, mode: 'source' });
    await expect(page.locator('.cm-content')).toContainText('# 标题');
    expect(await request(page, 'getDocument')).toMatchObject({
        format: 'markdown',
        markdown: source,
        attachmentIds: ['att-md'],
    });
    await request(page, 'setView', { mode: 'preview' });
    await expect(page.locator('.sn-host h1')).toHaveText('标题');
    // 预览里的附件图片从回环服务取
    const image = page.locator('.sn-host img');
    await expect(image).toHaveAttribute('src', `${ATTACHMENT_BASE}att-md`);
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
    // 视频的封面是缩略图，也从回环服务取（/t/<id>，M10 阶段 7）
    await expect
        .poll(async () => (await (await page.request.get(`${ORIGIN}/__attachments`)).json()) as string[])
        .toContain('thumb:att-video');
    // 公式用 KaTeX 渲染。离线包里只有 woff2 字体（webview/vite.config.ts），要能从回环服务加载上
    await expect(page.locator('.sn-host .katex').first()).toBeVisible();
    await expect
        .poll(() =>
            page.evaluate(() =>
                [...document.fonts]
                    .filter((face) => face.family.replaceAll('"', '') === 'KaTeX_Main' && face.status === 'loaded')
                    .map((face) => face.status),
            ),
        )
        .not.toEqual([]);
    const fontRequests = await page.evaluate(() =>
        performance
            .getEntriesByType('resource')
            .map((entry) => entry.name)
            .filter((name) => /\.(?:woff2?|ttf)$/.test(name)),
    );
    expect(fontRequests.length).toBeGreaterThan(0);
    expect(fontRequests.every((name) => name.endsWith('.woff2'))).toBe(true);
    await request(page, 'setView', { mode: 'source' });
    await expect(page.locator('.cm-content')).toBeVisible();
    await expectClean(page, traffic);
});

test('阅读视图：只读渲染，附件从回环服务取，点链接、点文件交给 App', async ({ page, traffic }) => {
    await open(page);
    await request(page, 'init', {});
    const content = doc(
        p({ type: 'text', text: '官网', marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }] }),
        { type: 'image', attrs: { attachmentId: 'att-img', alt: '图' } },
        { type: 'file', attrs: { attachmentId: 'att-file', name: '报告.pdf', size: 1234 } },
        { type: 'video', attrs: { attachmentId: 'att-video', title: '视频' } },
    );
    expect(await request(page, 'setDocument', { format: 'rich', view: 'read', doc: content })).toEqual({
        kind: 'viewer',
        reused: false,
    });
    const root = page.locator('.sn-host.is-viewer');
    const image = root.locator('img');
    await expect(image).toHaveAttribute('src', `${ATTACHMENT_BASE}att-img`);
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
    // 视频的封面是缩略图，也从回环服务取（/t/<id>，M10 阶段 7）
    await expect
        .poll(async () => (await (await page.request.get(`${ORIGIN}/__attachments`)).json()) as string[])
        .toContain('thumb:att-video');
    expect(await root.locator('[contenteditable="true"]').count()).toBe(0);
    await root.getByRole('link', { name: '官网' }).click();
    await root.getByText('报告.pdf').click();
    expect((await sentOf(page, 'openLink')).map((message) => message.payload)).toEqual([
        { href: 'https://example.com/' },
    ]);
    expect((await sentOf(page, 'openAttachment')).map((message) => message.payload)).toEqual([{ id: 'att-file' }]);
    // 阅读视图里没有可取的内容
    expect(await call(page, 'getDocument')).toEqual({ ok: false, error: 'no editor' });
    await expectClean(page, traffic);
});

test('外部媒体：点击加载时先占位，loadExternalMedia 一次加载全部', async ({ page, traffic }) => {
    await open(page);
    await request(page, 'init', { externalMedia: 'click' });
    const a = 'https://img.example.com/a.png';
    const b = 'https://img.example.com/b.png';
    await request(page, 'setDocument', {
        format: 'rich',
        view: 'read',
        doc: doc({ type: 'image', attrs: { src: a, alt: '甲' } }, { type: 'image', attrs: { src: b, alt: '乙' } }),
    });
    const root = page.locator('.sn-host');
    await expect(root.locator('button.sn-media-load')).toHaveCount(2);
    await expect
        .poll(async () => (await sentOf(page, 'externalMedia')).at(-1)?.payload)
        .toEqual({ total: 2, pending: 2 });
    expect(traffic.external).toEqual([]);
    // App 的「全部加载」
    await request(page, 'loadExternalMedia');
    const images = root.locator('.sn-media img');
    await expect(images).toHaveCount(2);
    await expect
        .poll(async () => (await sentOf(page, 'externalMedia')).at(-1)?.payload)
        .toEqual({ total: 2, pending: 0 });
    // 图片元素出现之后请求才发出去，机器忙的时候要等一会儿
    await expect.poll(() => [...traffic.external].sort()).toEqual([`image ${a}`, `image ${b}`]);
    await expect
        .poll(() => images.evaluateAll((els) => els.map((el) => (el as HTMLImageElement).naturalWidth)))
        .toEqual([1, 1]);
    await expectClean(page, traffic, [...traffic.external]);
});

test('外部图片的安全加载：向回环服务的 /x/ 要，不直接连图床', async ({ page, traffic }) => {
    const proxied: string[] = [];
    await page.route(`${ORIGIN}/**/x/?url=*`, (route) => {
        proxied.push(new URL(route.request().url()).searchParams.get('url') ?? '');
        return route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL });
    });
    await open(page);
    await request(page, 'init', { externalMedia: 'proxy' });
    const src = 'https://img.example.com/a.png?x=1&y=中文';
    await request(page, 'setDocument', {
        format: 'rich',
        view: 'read',
        doc: doc({ type: 'image', attrs: { src, alt: '甲' } }),
    });
    const image = page.locator('.sn-host .sn-media img');
    await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(1);
    expect(proxied).toEqual([src]);
    await expectClean(page, traffic);
});

test('插入附件：占位和进度，完成后换成附件节点；失败只去掉占位', async ({ page, traffic }) => {
    await open(page);
    await request(page, 'init', { attachments: true });
    await request(page, 'setDocument', { format: 'rich', doc: doc(p(text('前'))) });
    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.press('ControlOrMeta+End');

    expect(await request(page, 'beginUpload', { token: 'u1', name: '照片.png' })).toBe(true);
    const placeholder = editor.locator('.sn-upload');
    await expect(placeholder.locator('.sn-upload-name')).toHaveText('照片.png');
    await request(page, 'uploadProgress', { token: 'u1', ratio: 0.5 });
    await expect(placeholder.locator('.sn-upload-progress')).toHaveText('正在上传 50%');
    // 占位不进文档
    expect((await request(page, 'getDocument')).attachmentIds).toEqual([]);
    await request(page, 'finishUpload', {
        token: 'u1',
        attachment: { id: 'att-new', name: '照片.png', size: 68, kind: 'image' },
    });
    await expect(placeholder).toHaveCount(0);
    const image = editor.locator('.sn-media-image img');
    await expect(image).toHaveAttribute('src', `${ATTACHMENT_BASE}att-new`);
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
    // 视频的封面是缩略图，也从回环服务取（/t/<id>，M10 阶段 7）
    await expect
        .poll(async () => (await (await page.request.get(`${ORIGIN}/__attachments`)).json()) as string[])
        .toContain('thumb:att-video');
    expect((await request(page, 'getDocument')).attachmentIds).toEqual(['att-new']);

    await request(page, 'beginUpload', { token: 'u2', name: '传不上去.png' });
    await expect(placeholder).toHaveCount(1);
    await request(page, 'failUpload', { token: 'u2', reason: 'quota' });
    await expect(placeholder).toHaveCount(0);
    expect((await request(page, 'getDocument')).attachmentIds).toEqual(['att-new']);
    // 失败的原因由 App 自己提示，编辑器不再发 notice
    expect(await sentOf(page, 'notice')).toEqual([]);
    await expectClean(page, traffic);
});

test('转换：Markdown 转成富文本（和 Web 同一种算法）；阅读和编辑之间切换时保持滚动的位置', async ({
    page,
    traffic,
}) => {
    await open(page);
    await request(page, 'init', {});
    const converted = await request(page, 'toRich', { markdown: '# 标题\n\n**加粗**的一段' });
    expect(converted).toMatchObject({
        markdown: '# 标题\n\n**加粗**的一段',
        excerpt: expect.stringContaining('标题'),
        schemaVersion: MANIFEST.schemaVersion,
        exceeded: false,
    });
    expect(JSON.parse(converted.doc)).toMatchObject({
        type: 'doc',
        content: [{ type: 'heading' }, { type: 'paragraph' }],
    });

    // 一篇很长的笔记：阅读时滚到一半，换成编辑器还在一半左右；没有 keepScroll 时回到开头
    const long = doc(...Array.from({ length: 200 }, (_, i) => p(text(`第 ${i + 1} 段`))));
    await request(page, 'setDocument', { format: 'rich', view: 'read', doc: long });
    const ratio = () =>
        page.evaluate(() => {
            const el = document.querySelector<HTMLElement>('.sn-host')!;
            return el.scrollTop / (el.scrollHeight - el.clientHeight);
        });
    await page.evaluate(() => {
        const el = document.querySelector<HTMLElement>('.sn-host')!;
        el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    });
    await request(page, 'setDocument', { format: 'rich', view: 'edit', doc: long, keepScroll: true });
    await expect.poll(ratio).toBeGreaterThan(0.4);
    expect(await ratio()).toBeLessThan(0.6);
    await request(page, 'setDocument', { format: 'rich', view: 'read', doc: long });
    await expect.poll(ratio).toBe(0);
    await expectClean(page, traffic);
});

test('清单里有颜色面板的预设，和编辑器包的一致', async () => {
    const manifest = MANIFEST as unknown as {
        colors: {
            text: string[];
            highlight: string[];
            swatches: Record<string, Record<string, Record<string, string>>>;
        };
    };
    expect(manifest.colors.text).toEqual(['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray']);
    expect(manifest.colors.highlight[0]).toBe('yellow');
    for (const kind of ['text', 'highlight']) {
        for (const theme of ['light', 'dark']) {
            for (const name of manifest.colors[kind === 'text' ? 'text' : 'highlight']) {
                expect(manifest.colors.swatches[kind]![theme]![name]).toMatch(/^#[0-9a-f]{6}$/i);
            }
        }
    }
});

test('licenses.json：每一项带着分组，打进离线包的库都有许可全文', () => {
    // App 启动时把它登记进许可页：每项 { packages, text, group }，同一组里全文相同的合成一项，按包名排序
    const entries = JSON.parse(readFileSync(join(WEBVIEW_DIR, 'licenses.json'), 'utf8')) as unknown;
    expect(Array.isArray(entries)).toBe(true);
    const list = entries as { packages: string[]; text: string; group: string }[];
    const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
    for (const entry of list) {
        expect(Object.keys(entry).sort()).toEqual(['group', 'packages', 'text']);
        expect(entry.packages.length).toBeGreaterThan(0);
        expect(entry.packages).toEqual([...entry.packages].sort(byCodePoint));
        expect(entry.text.trim()).not.toBe('');
    }
    expect(new Set(list.map((entry) => `${entry.group}\n${entry.text}`)).size).toBe(list.length);
    const firsts = list.map((entry) => entry.packages[0]!);
    expect(firsts).toEqual([...firsts].sort(byCodePoint));

    const names = list.flatMap((entry) => entry.packages);
    const textsOf = (name: string) => list.filter((entry) => entry.packages.includes(name)).map((entry) => entry.text);
    for (const name of ['@tiptap/core', 'prosemirror-model', '@codemirror/view', 'katex', 'mermaid', 'dompurify']) {
        expect(names, name).toContain(name);
    }
    // 一个包只在一组里；离线包里只有编辑器用的几组，出现「界面和基础库」说明新加的依赖没归类
    const groupsOf = (name: string) => [
        ...new Set(list.filter((entry) => entry.packages.includes(name)).map((entry) => entry.group)),
    ];
    for (const name of new Set(names)) expect(groupsOf(name), name).toHaveLength(1);
    expect(new Set(list.map((entry) => entry.group))).toEqual(new Set(['code', 'richtext', 'diagrams']));
    expect(groupsOf('@codemirror/view')).toEqual(['code']);
    expect(groupsOf('@tiptap/core')).toEqual(['richtext']);
    expect(groupsOf('katex')).toEqual(['diagrams']);
    // 本项目自己的包不算第三方
    expect(names.filter((name) => name.startsWith('@securenote/'))).toEqual([]);
    // 离线包带着 KaTeX 的字体：附 SIL OFL 1.1
    expect(readdirSync(join(WEBVIEW_DIR, 'assets')).some((name) => name.endsWith('.woff2'))).toBe(true);
    expect(textsOf('katex').some((text) => text.includes('KaTeX_') && text.includes('SIL Open Font License'))).toBe(
        true,
    );
    // elkjs 是 EPL-2.0 或 GPL-3.0-or-later，写明按 EPL-2.0 用
    expect(textsOf('elkjs').some((text) => text.includes('Eclipse Public License - v 2.0'))).toBe(true);
    expect(textsOf('elkjs').some((text) => text.includes('SecureNote uses elkjs under the EPL-2.0'))).toBe(true);
});

test('底部留白（D46）：富文本、Markdown 的源码和预览按 init 给的比例留，0 是不留', async ({ page, traffic }) => {
    await page.setViewportSize({ width: 400, height: 800 });
    await open(page);
    const paddingOf = (selector: string) =>
        page.locator(selector).evaluate((element) => parseFloat(getComputedStyle(element).paddingBottom));

    await request(page, 'init', { endSpace: 0.5 });
    await request(page, 'setDocument', { format: 'rich', doc: doc(p(text('一段'))) });
    // 按 WebView 的可见高度算（#editor 是容器），不是按内容
    expect(await paddingOf('.ProseMirror')).toBeCloseTo(400, 0);
    // 内容很短时不出现滚动（内边距算在「至少占满」里）
    const scroller = page.locator('.sn-host.is-rich');
    expect(await scroller.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);

    // 关掉：只剩普通的内边距，滚到最后一行就停
    await request(page, 'init', { endSpace: 0 });
    expect(await paddingOf('.ProseMirror')).toBe(16);

    await request(page, 'init', { endSpace: 0.3 });
    await request(page, 'setDocument', { format: 'markdown', markdown: '# 标题\n\n正文', mode: 'source' });
    expect(await paddingOf('.cm-content')).toBeCloseTo(240, 0);
    await request(page, 'setView', { mode: 'preview' });
    expect(await paddingOf('.sn-md-preview')).toBeCloseTo(240, 0);

    // 阅读视图不留
    await request(page, 'setDocument', { format: 'rich', view: 'read', doc: doc(p(text('一段'))) });
    expect(await paddingOf('.sn-host.is-viewer')).toBe(24);
    await expectClean(page, traffic);
});

test('setEditable（私密笔记断网时只读，D46）：编辑器切成只读再恢复，内容不动', async ({ page, traffic }) => {
    await open(page);
    await request(page, 'init', {});
    await request(page, 'setDocument', { format: 'rich', doc: doc(p(text('写到一半'))) });
    const rich = page.locator('.ProseMirror');
    await expect(rich).toHaveAttribute('contenteditable', 'true');
    await request(page, 'setEditable', { editable: false });
    await expect(rich).toHaveAttribute('contenteditable', 'false');
    await expect(rich).toHaveText('写到一半');
    await request(page, 'setEditable', { editable: true });
    await expect(rich).toHaveAttribute('contenteditable', 'true');

    await request(page, 'setDocument', { format: 'markdown', markdown: '源码', mode: 'source' });
    const source = page.locator('.cm-content');
    await request(page, 'setEditable', { editable: false });
    await expect(source).toHaveAttribute('contenteditable', 'false');
    await request(page, 'setEditable', { editable: true });
    await expect(source).toHaveAttribute('contenteditable', 'true');
    expect((await request(page, 'getDocument')).markdown).toBe('源码');
    await expectClean(page, traffic);
});

test('clear 销毁编辑器；不认识的消息和不对的版本报错', async ({ page, traffic }) => {
    await open(page);
    await request(page, 'init', {});
    await request(page, 'setDocument', { format: 'rich', doc: doc(p(text('机密'))) });
    await expect(page.locator('.ProseMirror')).toHaveText('机密');
    await request(page, 'clear');
    await expect(page.locator('#editor')).toBeEmpty();
    expect(await page.evaluate(() => document.body.innerText)).not.toContain('机密');

    expect(await call(page, 'evaluate', { code: '1' })).toEqual({ ok: false, error: 'unknown message type: evaluate' });
    await page.evaluate(() => window.__notify({ v: 2, type: 'focus' }));
    expect((await sentOf(page, 'error')).map((message) => message.payload)).toEqual([
        { type: 'focus', error: 'bridge version 2 is not supported' },
    ]);
    const messages = await sent(page);
    expect(messages.filter((message) => message.type === 'cspViolation')).toEqual([]);
    expect(traffic.pageErrors).toEqual([]);
    expect(traffic.external).toEqual([]);
});

test('目录（D49）：编辑、阅读都报标题和正在看的一节，能跳过去；换了种类先清掉旧的；全屏阅读限宽、带底部留白', async ({
    page,
    traffic,
}) => {
    await open(page);
    await request(page, 'init', { theme: 'light', endSpace: 0.5 });
    const filler = Array.from({ length: 30 }, (_, i) => `第 ${i} 段`).join('\n\n');
    const markdown = `# 一\n\n${filler}\n\n## 二\n\n${filler}\n\n# 三\n\n末尾`;
    const last = async (type: string) => (await sentOf(page, type)).at(-1)?.payload;
    const items = [
        { id: 'h0', level: 1, text: '一' },
        { id: 'h1', level: 2, text: '二' },
        { id: 'h2', level: 1, text: '三' },
    ];

    await request(page, 'setDocument', { format: 'markdown', markdown, view: 'read' });
    await expect.poll(() => last('outline')).toEqual({ items });
    await request(page, 'scrollToHeading', { id: 'h1' });
    await expect.poll(() => last('activeHeading')).toEqual({ id: 'h1' });
    const topOf = (index: number) =>
        page
            .locator('.sn-content :is(h1, h2)')
            .nth(index)
            .evaluate((el) => el.getBoundingClientRect().top);
    await expect.poll(() => topOf(1)).toBeLessThan(40);

    // 全屏阅读：横屏时限宽居中；底部留白让最后一个标题也能到靠上的位置
    await page.setViewportSize({ width: 1000, height: 600 });
    await request(page, 'setFullscreen', { on: true });
    // 正文 760，另有左右各 16 的内边距
    expect((await page.locator('.sn-content').boundingBox())!.width).toBe(792);
    await request(page, 'scrollToHeading', { id: 'h2' });
    await expect.poll(() => last('activeHeading')).toEqual({ id: 'h2' });
    await expect.poll(() => topOf(2)).toBeLessThan(310);

    // 切到编辑：另一种编辑器，先报「没有正在看的」，再报自己的目录；全屏的样子跟着去掉
    const before = (await sent(page)).length;
    await request(page, 'setDocument', { format: 'markdown', markdown, view: 'edit' });
    await expect
        .poll(
            async () =>
                (await sent(page))
                    .slice(before)
                    .filter((m) => m.type === 'outline')
                    .at(-1)?.payload,
        )
        .toEqual({ items });
    const first = (await sent(page)).slice(before).find((m) => m.type === 'activeHeading');
    expect(first?.payload).toEqual({ id: null });
    await expect(page.locator('html[data-fullscreen]')).toHaveCount(0);
    await request(page, 'scrollToHeading', { id: 'h1' });
    await expect.poll(() => last('activeHeading')).toEqual({ id: 'h1' });
    await expectClean(page, traffic);
});

for (const format of ['rich', 'markdown'] as const) {
    test(`从编辑里进全屏阅读（D49，${format}）：盖在编辑器上面，退出后内容、位置、撤销记录都在`, async ({
        page,
        traffic,
    }) => {
        await open(page);
        await request(page, 'init', { theme: 'dark', endSpace: 0.5 });
        const lines = Array.from({ length: 40 }, (_, i) => `第 ${i} 段`);
        const markdown = `# 一\n\n${lines.join('\n\n')}\n\n# 二\n\n末尾`;
        const text = (value: string) => ({ type: 'text', text: value });
        const heading = (value: string) => ({ type: 'heading', attrs: { level: 1 }, content: [text(value)] });
        const doc = {
            type: 'doc',
            content: [
                heading('一'),
                ...lines.map((line) => ({ type: 'paragraph', content: [text(line)] })),
                heading('二'),
                { type: 'paragraph', content: [text('末尾')] },
            ],
        };
        await request(page, 'setDocument', {
            format,
            markdown,
            doc,
            schemaVersion: MANIFEST.schemaVersion,
            view: 'edit',
        });
        // 点最后一段文字右边的空白，光标落在段尾（macOS 上 End 只滚动、不移光标）
        const scroller = page.locator(format === 'rich' ? '.sn-host.is-rich' : '.cm-scroller');
        await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
        await page
            .locator(format === 'rich' ? '.ProseMirror > p' : '.cm-line')
            .last()
            .click();
        await page.keyboard.type('刚写的');
        await request(page, 'blur');
        await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        const scrolled = await scroller.evaluate((el) => el.scrollTop);

        await request(page, 'openReading');
        const layer = page.locator('.is-reading');
        await expect(layer).toContainText('末尾刚写的');
        // 接着刚才的位置，盖住编辑器；跳转跳的是阅读层，编辑器不动
        await expect.poll(() => layer.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        const before = (await sent(page)).length;
        await request(page, 'scrollToHeading', { id: 'h0' });
        await expect.poll(() => layer.evaluate((el) => el.scrollTop)).toBeLessThan(10);
        expect(await scroller.evaluate((el) => el.scrollTop)).toBe(scrolled);
        expect((await sent(page)).slice(before).filter((m) => m.type === 'dirty')).toEqual([]);

        await request(page, 'closeReading');
        await expect(layer).toHaveCount(0);
        await expect(page.locator('html[data-fullscreen]')).toHaveCount(0);
        expect(await scroller.evaluate((el) => el.scrollTop)).toBe(scrolled);
        // 目录按编辑器的补报
        expect((await sentOf(page, 'outline')).at(-1)?.payload.items).toHaveLength(2);
        await request(page, 'exec', { command: 'undo' });
        const undone = await request(page, 'getDocument');
        expect(undone.markdown).not.toContain('刚写的');
        expect(undone.markdown).toContain('末尾');

        // 阅读层开着时换了内容（别处改了这篇）：阅读层先关，编辑器能用
        await request(page, 'openReading');
        await request(page, 'setDocument', {
            format,
            markdown: '新的',
            doc: { type: 'doc', content: [{ type: 'paragraph', content: [text('新的')] }] },
            schemaVersion: MANIFEST.schemaVersion,
            view: 'edit',
        });
        await expect(layer).toHaveCount(0);
        await page.locator('[contenteditable=true]').click();
        await page.keyboard.type('能写');
        expect((await request(page, 'getDocument')).markdown).toContain('能写');
        await expectClean(page, traffic);
    });
}
