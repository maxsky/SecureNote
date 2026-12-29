// 实际下载量与预览性能的记录。这里的数字写进 e2e/.results/downloads.json，并打印出来。
//
// 「入口的体积」由 e2e/measure.mjs 从构建清单里算；这里量的是浏览器真正请求了哪些文件：
// 打开一篇纯文字笔记要下载多少，出现公式、流程图、时序图时各自多下载多少。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import type { Page } from '@playwright/test';

import { generateMarkdown } from '../test/fixtures/generate-markdown';
import {
    type DemoPage,
    FLOWCHART,
    SEQUENCE,
    type Traffic,
    d,
    expect,
    expectClean,
    openDemo,
    previewReady,
    setMarkdown,
    setRich,
    setViewerDoc,
    test,
    KEYS,
} from './support';

const distDir = process.env.E2E_DIST_DIR ?? '';
const resultsDir = join(import.meta.dirname, '.results');

interface Size {
    files: number;
    raw: number;
    gzip: number;
}

/** 一批请求地址对应的文件大小（脚本、样式、字体；重复的只算一次） */
function sizeOf(urls: string[]): Size {
    let raw = 0;
    let gzip = 0;
    const files = [...new Set(urls.map((url) => new URL(url).pathname))].filter((path) =>
        /\.(js|css|woff2)$/.test(path),
    );
    for (const path of files) {
        const bytes = readFileSync(join(distDir, path));
        raw += bytes.length;
        // 字体已经是压缩格式，按原大小算
        gzip += path.endsWith('.woff2') ? bytes.length : gzipSync(bytes, { level: 9 }).length;
    }
    return { files: files.length, raw, gzip };
}

const kib = (bytes: number) => `${(bytes / 1024).toFixed(1)} KiB`;
const show = (size: Size) => `${size.files} 个文件，${kib(size.raw)}（gzip ${kib(size.gzip)}）`;

const PLAIN = d.doc(
    { type: 'heading', attrs: { level: 1 }, content: [d.text('纯文字笔记')] },
    d.p(d.text('一段正文，'), d.text('粗体', 'bold'), d.text('，没有公式和图表。')),
    { type: 'bulletList', content: [{ type: 'listItem', content: [d.p(d.text('列表项'))] }] },
);
const PLAIN_MARKDOWN = '# 纯文字笔记\n\n一段正文，**粗体**，没有公式和图表。\n\n- 列表项\n';

/** 往页面里放一篇内容。Markdown 页面用等价的源码 */
async function show_(page: Page, name: DemoPage, kind: 'plain' | 'math' | 'flowchart' | 'sequence') {
    const doc = {
        plain: PLAIN,
        math: d.doc(d.p(d.text('公式 '), d.inlineMath('E = mc^2'))),
        flowchart: d.doc(d.code('mermaid', FLOWCHART)),
        sequence: d.doc(d.code('mermaid', SEQUENCE)),
    }[kind];
    const markdown = {
        plain: PLAIN_MARKDOWN,
        math: '公式 $E = mc^2$\n',
        flowchart: `\`\`\`mermaid\n${FLOWCHART}\n\`\`\`\n`,
        sequence: `\`\`\`mermaid\n${SEQUENCE}\n\`\`\`\n`,
    }[kind];
    if (name === 'viewer') await setViewerDoc(page, doc);
    else if (name === 'rich') await setRich(page, doc);
    else {
        await setMarkdown(page, markdown);
        await previewReady(page);
    }
    if (kind === 'math') await expect(page.locator('.sn-math .katex')).toHaveCount(1);
    if (kind === 'flowchart' || kind === 'sequence') await expect(page.locator('.sn-diagram-ready svg')).toHaveCount(1);
    // 等字体之类的后续请求发完
    await page.waitForTimeout(400);
}

const results: Record<string, unknown> = {};
test.afterAll(() => {
    if (!Object.keys(results).length) return;
    mkdirSync(resultsDir, { recursive: true });
    // 几个用例可能在不同的进程里跑，各自写各自的文件
    const name = `downloads-${Object.keys(results).join('+')}.json`;
    writeFileSync(join(resultsDir, name), `${JSON.stringify(results, null, 2)}\n`);
});

for (const name of ['viewer', 'rich', 'markdown'] as const) {
    test(`${name}：纯文字文档不加载 KaTeX 和 Mermaid；公式和图表出现时才下载`, async ({ page, traffic }) => {
        await openDemo(page, name);
        const step = async (kind: Parameters<typeof show_>[2], seen: Traffic) => {
            const before = seen.local.length;
            await show_(page, name, kind);
            return seen.local.slice(before);
        };

        await show_(page, name, 'plain');
        const baseline = [...traffic.local];
        expect(baseline.filter((url) => /katex|mermaid/i.test(url))).toEqual([]);

        const math = await step('math', traffic);
        expect(math.some((url) => /katex-[\w-]+\.js$/.test(url))).toBe(true);
        expect(math.filter((url) => /mermaid/i.test(url))).toEqual([]);

        const flowchart = await step('flowchart', traffic);
        expect(flowchart.some((url) => /mermaid\.core-[\w-]+\.js$/.test(url))).toBe(true);
        // 布局用 dagre，不下载 1.4 MB 的 ELK
        expect(flowchart.filter((url) => /elk/i.test(url))).toEqual([]);
        const sequence = await step('sequence', traffic);

        const report = {
            纯文字文档: sizeOf(baseline),
            出现公式时多下载: sizeOf(math),
            出现流程图时多下载: sizeOf(flowchart),
            再出现时序图时多下载: sizeOf(sequence),
        };
        results[name] = report;
        console.log(`\n[${name}] 实际下载（脚本、样式、字体）`);
        for (const [title, size] of Object.entries(report)) console.log(`  ${title}：${show(size)}`);
        await expectClean(page, traffic);
    });
}

test('Markdown 预览的耗时：768 KiB 的源码（规范允许的上限）', async ({ page, traffic }) => {
    test.setTimeout(180_000);
    await openDemo(page, 'markdown');
    // 留一点余量，后面还要往里打字
    const source = generateMarkdown(760 * 1024);
    await page.evaluate(() => {
        const tasks: number[] = [];
        new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) tasks.push(entry.duration);
        }).observe({ entryTypes: ['longtask'] });
        (window as unknown as { __longTasks: number[] }).__longTasks = tasks;
    });
    const longTasks = () =>
        page.evaluate(() => {
            const tasks = (window as unknown as { __longTasks: number[] }).__longTasks;
            const taken = tasks.splice(0);
            return {
                count: taken.length,
                longest: Math.round(Math.max(0, ...taken)),
                total: Math.round(taken.reduce((a, b) => a + b, 0)),
            };
        });

    const first = await page.evaluate(async (markdown) => {
        const started = performance.now();
        (window.__sn.editor.setDocument as (input: unknown) => void)({ format: 'markdown', markdown });
        await (window.__sn.editor.whenPreviewReady as () => Promise<void>)();
        return Math.round(performance.now() - started);
    }, source);
    const blocks = await page.locator('.sn-md-preview > .sn-block').count();
    const firstTasks = await longTasks();
    // 预览出来之后，公式和代码高亮还要按需加载对应的库再逐个渲染
    await page.waitForTimeout(3000);
    const settleTasks = await longTasks();
    const formulas = await page.locator('.sn-md-preview .sn-math .katex').count();

    // 在文档中间打一个字，等预览更新
    await page.locator('.cm-content').click();
    await page.keyboard.press(KEYS.docStart);
    await page.keyboard.type('预览增量更新的标记');
    const incremental = await page.evaluate(async () => {
        const started = performance.now();
        await (window.__sn.editor.whenPreviewReady as () => Promise<void>)();
        return Math.round(performance.now() - started);
    });
    await expect(page.locator('.sn-md-preview > .sn-block').first()).toContainText('预览增量更新的标记');
    const incrementalTasks = await longTasks();

    // 连续打字时主线程有没有被预览卡住
    await page.keyboard.type('abcdefghijklmnopqrstuvwxyz', { delay: 40 });
    await page.evaluate(() => (window.__sn.editor.whenPreviewReady as () => Promise<void>)());
    const typingTasks = await longTasks();
    const snapshot = await page.evaluate(() =>
        (window.__sn.editor.getDocument as () => Promise<{ markdown: string }>)(),
    );
    expect(snapshot.markdown.startsWith('预览增量更新的标记abcdefghijklmnopqrstuvwxyz')).toBe(true);

    const report = {
        源码字节数: new TextEncoder().encode(source).length,
        顶层块数: blocks,
        首次预览毫秒: first,
        首次预览期间的长任务: firstTasks,
        公式个数: formulas,
        随后渲染公式和代码高亮期间的长任务: settleTasks,
        改一处之后预览更新毫秒: incremental,
        增量更新期间的长任务: incrementalTasks,
        连续输入26个字符期间的长任务: typingTasks,
    };
    results.preview = report;
    console.log('\n[markdown] 预览耗时', JSON.stringify(report));
    // 只设很宽的上限：这里记录数字，不做性能回归的门槛
    expect(first).toBeLessThan(60_000);
    expect(incremental).toBeLessThan(10_000);
    await expectClean(page, traffic);
});
