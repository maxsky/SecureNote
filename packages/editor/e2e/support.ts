// 浏览器测试共用的东西：打开演示页、记录网络请求、取页面上的记录。
import { type Page, test as base, expect } from '@playwright/test';

import type { DemoRecords } from '../demo/harness';

export { expect };

const MAC = process.platform === 'darwin';

/**
 * 移动光标、撤销的按键随系统不同。macOS 上 Home、End 只滚动页面，不移动光标：
 * 跳到文档两头是 ⌘↑、⌘↓，跳到行尾是 ⌘→；编辑器的快捷键（Mod-z 等）在 macOS 上是 ⌘。
 */
export const KEYS = {
    docStart: MAC ? 'Meta+ArrowUp' : 'Control+Home',
    docEnd: MAC ? 'Meta+ArrowDown' : 'Control+End',
    lineEnd: MAC ? 'Meta+ArrowRight' : 'End',
    undo: 'ControlOrMeta+z',
} as const;

/** 一个用例期间页面发出的请求 */
export interface Traffic {
    /** 发往本站（演示页的静态服务器）的请求地址 */
    local: string[];
    /** 发往别处的请求：`资源类型 地址`。测试里不会真的发出去，见下面的拦截 */
    external: string[];
    /** 经宿主代取的图片的原地址 */
    proxied: string[];
    /** 发往别处的请求带的 Referer 头（有就记下来；应当永远没有） */
    referers: string[];
    pageErrors: string[];
    dialogs: string[];
}

/** 1×1 的透明 PNG：拦下来的外部图片请求用它回应，让「加载成功」的路径也能走到；上传的用例也用它当文件 */
export const PIXEL_BASE64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
export const PIXEL = Buffer.from(PIXEL_BASE64, 'base64');

export const test = base.extend<{ traffic: Traffic }>({
    traffic: async ({ page, baseURL }, use) => {
        const origin = new URL(baseURL ?? '').origin;
        const traffic: Traffic = { local: [], external: [], proxied: [], referers: [], pageErrors: [], dialogs: [] };
        // 所有请求都经过这里。发往别处的一律不放行：测试不向任何第三方发请求，只记录「页面想发」
        await page.route('**/*', async (route) => {
            const request = route.request();
            const url = request.url();
            // 宿主的代取地址（演示页的 proxiedImageUrl）：坏图取不到，别的给一张图
            if (url.startsWith(`${origin}/proxied-image?`)) {
                const target = new URL(url).searchParams.get('url') ?? '';
                traffic.proxied.push(target);
                if (new URL(target).hostname === 'broken.example.com') return route.fulfill({ status: 502, body: '' });
                return route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL });
            }
            if (url.startsWith(`${origin}/`)) {
                traffic.local.push(url);
                return route.continue();
            }
            traffic.external.push(`${request.resourceType()} ${url}`);
            const referer = await request.headerValue('referer');
            if (referer) traffic.referers.push(referer);
            // broken.example.com 用来测「加载失败」
            if (new URL(url).hostname === 'broken.example.com') return route.fulfill({ status: 404, body: '' });
            if (request.resourceType() === 'image') {
                return route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL });
            }
            return route.abort();
        });
        page.on('pageerror', (error) => traffic.pageErrors.push(String(error)));
        page.on('dialog', (dialog) => {
            traffic.dialogs.push(dialog.message());
            void dialog.dismiss();
        });
        await use(traffic);
    },
});

export type DemoPage = 'rich' | 'markdown' | 'viewer';

/** 打开演示页（不载入默认内容），等组件挂载好 */
export async function openDemo(page: Page, name: DemoPage) {
    await page.goto(`/${name}.html?empty`);
    await page.waitForFunction(() => window.__sn?.ready === true);
}

export const records = (page: Page): Promise<DemoRecords> =>
    page.evaluate(() => JSON.parse(JSON.stringify(window.__sn.records)) as DemoRecords);

/** 载入一篇富文本笔记 */
export const setRich = (page: Page, doc: unknown, schemaVersion?: number) =>
    page.evaluate(
        ([value, version]) =>
            (window.__sn.editor.setDocument as (input: unknown) => void)({
                format: 'rich',
                doc: value,
                schemaVersion: version ?? undefined,
            }),
        [doc, schemaVersion ?? null] as const,
    );

/** 载入一篇 Markdown 笔记 */
export const setMarkdown = (page: Page, markdown: string) =>
    page.evaluate(
        (value) =>
            (window.__sn.editor.setDocument as (input: unknown) => void)({ format: 'markdown', markdown: value }),
        markdown,
    );

/** 只读查看器：显示一篇文档 */
export const setViewerDoc = (page: Page, doc: unknown) =>
    page.evaluate((value) => {
        window.__sn.extra.doc = value;
    }, doc);

export const getDocument = (page: Page) =>
    page.evaluate(() => (window.__sn.editor.getDocument as () => Promise<Record<string, unknown>>)());

export const exec = (page: Page, command: string, args?: Record<string, unknown>) =>
    page.evaluate(
        ([name, value]) => (window.__sn.editor.exec as (c: string, a?: unknown) => boolean)(name, value ?? undefined),
        [command, args ?? null] as const,
    );

export const setSetting = (page: Page, key: 'theme' | 'externalMedia' | 'attachments' | 'view', value: unknown) =>
    page.evaluate(
        ([name, next]) => {
            (window.__sn.settings as Record<string, unknown>)[name] = next;
        },
        [key, value] as const,
    );

/** 假上传器的 delay 设成它，上传就停在半路；之后设回 0 才有结果。用例靠它安排先后，不靠掐时间 */
export const UPLOAD_HOLD = 600_000;

/** 假上传器的设置：每个文件传多久、是否模拟失败、宿主是否提供上传能力 */
export const setUpload = (page: Page, key: 'delay' | 'fail' | 'available', value: number | boolean) =>
    page.evaluate(
        ([name, next]) => {
            (window.__sn.upload as Record<string, unknown>)[name] = next;
        },
        [key, value] as const,
    );

/**
 * 在页面里造一个带文件的事件派发到 selector 上：粘贴，或者在元素的 (x, y) 处放下（坐标相对元素的左上角）。
 * 文件的内容是那张 1×1 的 PNG。
 */
export const sendFile = (
    page: Page,
    selector: string,
    name: string,
    how: 'paste' | { x: number; y: number },
    type = 'image/png',
) =>
    page.evaluate(
        ([target, fileName, fileType, base64, at]) => {
            const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
            const transfer = new DataTransfer();
            transfer.items.add(new File([bytes], fileName, { type: fileType }));
            const element = document.querySelector(target)!;
            if (at === 'paste') {
                element.dispatchEvent(
                    new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
                );
                return;
            }
            const box = element.getBoundingClientRect();
            element.dispatchEvent(
                new DragEvent('drop', {
                    dataTransfer: transfer,
                    clientX: box.left + at.x,
                    clientY: box.top + at.y,
                    bubbles: true,
                    cancelable: true,
                }),
            );
        },
        [selector, name, type, PIXEL_BASE64, how] as const,
    );

/** Markdown 编辑器：等预览追上当前的源码 */
export const previewReady = (page: Page) =>
    page.evaluate(() => (window.__sn.editor.whenPreviewReady as () => Promise<void>)());

/**
 * 全程零内容安全策略违规、零脚本执行、零页面错误。allowedExternal 是这个用例里预期会发出的外部请求。
 * 服务端收到的违规报告也要是空的（所有用例共用一个服务器，所以它查的是到目前为止的全部）。
 */
export async function expectClean(page: Page, traffic: Traffic, allowedExternal: string[] = []) {
    const recorded = await records(page);
    expect(recorded.csp, '内容安全策略违规').toEqual([]);
    expect(recorded.xss, 'alert / confirm / prompt 被调用').toEqual([]);
    expect(traffic.dialogs, '弹出了对话框').toEqual([]);
    expect(traffic.pageErrors, '页面错误').toEqual([]);
    expect(traffic.external, '第三方请求').toEqual(allowedExternal);
    expect(traffic.referers, '第三方请求带了 Referer').toEqual([]);
    const reports = await page.request.get('/__csp-reports');
    expect(await reports.json(), '服务端收到的违规报告').toEqual([]);
}

const text = (value: string, ...marks: string[]) => ({
    type: 'text',
    text: value,
    ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
/** 构造文档 JSON 的小工具 */
export const d = {
    text,
    p: (...content: unknown[]) => ({ type: 'paragraph', content }),
    doc: (...content: unknown[]) => ({ type: 'doc', content }),
    code: (language: string | null, source: string) => ({
        type: 'codeBlock',
        attrs: { language },
        content: [text(source)],
    }),
    inlineMath: (latex: string) => ({ type: 'inlineMath', attrs: { latex } }),
    blockMath: (latex: string) => ({ type: 'blockMath', attrs: { latex } }),
    image: (src: string, alt = '') => ({ type: 'image', attrs: { src, alt } }),
};

export const FLOWCHART =
    'flowchart TD\n    A[开始] --> B{判断}\n    B -->|是| C[处理]\n    B -->|否| D[结束]\n    C --> D';
export const SEQUENCE =
    'sequenceDiagram\n    participant 浏览器\n    participant 服务端\n    浏览器->>服务端: 请求\n    服务端-->>浏览器: 响应';
