// Markdown 源码编辑器在真实浏览器里的表现。页面带着与线上相同的内容安全策略。
import type { Page } from '@playwright/test';
import {
    FLOWCHART,
    SEQUENCE,
    UPLOAD_HOLD,
    exec,
    expect,
    expectClean,
    getDocument,
    openDemo,
    previewReady,
    records,
    sendFile,
    setMarkdown,
    setSetting,
    setUpload,
    test,
    KEYS,
} from './support';

test.beforeEach(async ({ page, traffic }) => {
    void traffic;
    await openDemo(page, 'markdown');
});

/** 故意写得不规整的源码：各种会被「格式化」掉的细节都有 */
const MESSY = [
    '#  标题后面两个空格  ',
    '',
    '',
    '* 星号列表',
    '-   减号列表，三个空格',
    '+ 加号列表\t带制表符',
    '',
    '行尾两个空格  ',
    '下一行',
    '',
    '1) 括号编号',
    '',
    '| a|b |',
    '|-|:-:|',
    '',
    '<div align="center">原始 HTML</div>',
    '',
    '[^1]: 脚注定义',
    '',
    '```',
    '没闭合的代码块',
].join('\n');

test('源码取出后与输入逐字一致', async ({ page, traffic }) => {
    const variants: [string, string][] = [
        ['只有 \\n', MESSY],
        ['全部是 \\r\\n', MESSY.replace(/\n/g, '\r\n')],
        ['\\n 与 \\r\\n 混用', MESSY.replace('\n\n\n', '\r\n\n\r\n')],
        ['末尾有多个空行', `${MESSY}\n\n\n`],
        ['只有一行，没有换行', '一行'],
        ['空文档', ''],
        ['表情与生僻字', '😀 𠮷野家 \u200b零宽空格'],
    ];
    for (const [title, source] of variants) {
        await setMarkdown(page, source);
        const result = await getDocument(page);
        expect(result.format).toBe('markdown');
        expect(result.markdown, title).toBe(source);
        // 预览跑完之后再取一次：预览不会改动源码
        await previewReady(page);
        expect((await getDocument(page)).markdown, `${title}（预览之后）`).toBe(source);
    }
    expect((await records(page)).dirty).toBe(0);
    await expectClean(page, traffic);
});

test('输入、执行命令、取出内容', async ({ page, traffic }) => {
    await setMarkdown(page, '第一行\r\n第二行');
    await setSetting(page, 'view', 'source');
    const source = page.locator('.cm-content');
    await source.click();
    await page.keyboard.press(KEYS.docEnd);
    await page.keyboard.type(' 追加的字');
    // \r\n 的文档里新输入的换行也是 \r\n，原有的内容一个字节不变
    await page.keyboard.press('Enter');
    await page.keyboard.type('第三行');
    expect((await getDocument(page)).markdown).toBe('第一行\r\n第二行 追加的字\r\n第三行');
    expect((await records(page)).dirty).toBeGreaterThan(0);

    await setMarkdown(page, '加粗这几个字，然后是别的');
    await source.click();
    await page.keyboard.press(KEYS.docStart);
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('Shift+ArrowRight');
    // 命令名与富文本编辑器相同，实现是包裹语法；工具栏的按钮走的是同一个 exec
    await page.getByRole('button', { name: '粗体', exact: true }).click();
    expect((await getDocument(page)).markdown).toBe('**加粗这几个**字，然后是别的');
    expect((await records(page)).selection?.marks.bold).toBe(true);
    // 再执行一次去掉
    expect(await exec(page, 'bold')).toBe(true);
    expect((await getDocument(page)).markdown).toBe('加粗这几个字，然后是别的');
    expect(await exec(page, 'italic')).toBe(true);
    expect(await exec(page, 'heading', { level: 2 })).toBe(true);
    expect((await getDocument(page)).markdown).toBe('## *加粗这几个*字，然后是别的');
    await page.keyboard.press(KEYS.undo);
    await page.keyboard.press(KEYS.undo);
    expect((await getDocument(page)).markdown).toBe('加粗这几个字，然后是别的');

    // 插入之后选中的是刚插入的内容（方便直接改），每次先回到文档末尾
    await page.keyboard.press(KEYS.docEnd);
    expect(await exec(page, 'table', { rows: 2, cols: 2 })).toBe(true);
    await page.keyboard.press(KEYS.docEnd);
    expect(await exec(page, 'blockMath', { latex: 'x^2' })).toBe(true);
    await page.keyboard.press(KEYS.docEnd);
    expect(await exec(page, 'diagram', { code: 'graph TD\n  A-->B' })).toBe(true);
    await page.keyboard.press(KEYS.docEnd);
    expect(await exec(page, 'link', { href: 'https://example.com' })).toBe(true);
    // 富文本里的表格行列操作在源码里没有对应的命令
    expect(await exec(page, 'addRowAfter')).toBe(false);
    expect(await exec(page, 'image')).toBe(false);
    expect((await records(page)).notices).toEqual(['attachments-disabled']);
    const result = await getDocument(page);
    expect(result.markdown).toBe(
        [
            '加粗这几个字，然后是别的',
            '',
            '| 表头 | 表头 |',
            '| --- | --- |',
            '|    |    |',
            '',
            '$$',
            'x^2',
            '$$',
            '',
            '```mermaid',
            'graph TD',
            '  A-->B',
            '```[](https://example.com)',
        ].join('\n'),
    );
    expect(result.excerpt).toContain('加粗这几个字，然后是别的');
    await expectClean(page, traffic);
});

test('三种视图；预览在停止输入后更新；解析在 Worker 里', async ({ page, traffic }) => {
    await setMarkdown(page, '# 标题\n\n正文 **粗体**\n\n- [x] 完成\n- [ ] 未完成\n');
    const frame = page.locator('.sn-md');
    const source = page.locator('.sn-md-source');
    const preview = page.locator('.sn-md-preview');

    await setSetting(page, 'view', 'split');
    await expect(frame).toHaveAttribute('data-view', 'split');
    await expect(source).toBeVisible();
    await expect(preview).toBeVisible();
    await expect(preview.locator('h1')).toHaveText('标题');
    await expect(preview.locator('strong')).toHaveText('粗体');
    await expect(preview.locator('li[data-type="taskItem"]')).toHaveCount(2);

    // 输入之后预览跟着变
    await page.locator('.cm-content').click();
    await page.keyboard.press(KEYS.docEnd);
    await page.keyboard.type('\n新的一段 `代码`');
    await expect(preview.locator('code')).toHaveText('代码');
    // 只换了变化的块：标题那一块还是原来的元素
    const marked = await preview
        .locator('.sn-block')
        .first()
        .evaluate((el) => {
            el.setAttribute('data-test-mark', '1');
            return el.getAttribute('data-line');
        });
    expect(marked).toBe('0');
    await page.keyboard.type('，再加几个字');
    await expect(preview).toContainText('再加几个字');
    await expect(preview.locator('.sn-block').first()).toHaveAttribute('data-test-mark', '1');

    await setSetting(page, 'view', 'source');
    await expect(preview).toBeHidden();
    await expect(source).toBeVisible();
    await setSetting(page, 'view', 'preview');
    await expect(source).toBeHidden();
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('再加几个字');

    // 解析确实放在同源的 Worker 里
    const workers = page.workers().map((worker) => worker.url());
    expect(workers).toHaveLength(1);
    expect(workers[0]).toMatch(/\/assets\/preview-worker-[\w-]+\.js$/);
    await expectClean(page, traffic);
});

test('预览里的公式、流程图、时序图；语法错误有提示且不影响其它内容', async ({ page, traffic }) => {
    await setMarkdown(
        page,
        [
            '行内公式 $E = mc^2$ 结束',
            '$$\n\\int_0^1 x^2 \\, dx\n$$',
            `\`\`\`mermaid\n${FLOWCHART}\n\`\`\``,
            `\`\`\`mermaid\n${SEQUENCE}\n\`\`\``,
            '写错的公式 $\\frac{a}{$ 后面的文字',
            '```mermaid\nflowchart TD\n    A --\n```',
            '```ts\nconst a: number = 1;\n```',
            '最后一段',
        ].join('\n\n'),
    );
    await setSetting(page, 'view', 'preview');
    const preview = page.locator('.sn-md-preview');
    await expect(preview.locator('.sn-math:not(.sn-render-error) .katex')).toHaveCount(2);
    await expect(preview.locator('.sn-diagram-view.sn-diagram-ready svg')).toHaveCount(2);
    await expect(preview.locator('.sn-math.sn-render-error')).toHaveCount(1);
    await expect(preview.locator('.sn-diagram-error:not(:empty)')).toHaveCount(1);
    // 代码高亮与富文本笔记是同一套
    await expect(preview.locator('pre .hljs-keyword')).toHaveText('const');
    await expect(preview).toContainText('后面的文字');
    await expect(preview).toContainText('最后一段');
    await expectClean(page, traffic);
});

test('原始 HTML 不渲染，危险地址被过滤；源码里原样保留', async ({ page, traffic }) => {
    const source = [
        '前 <script>alert(1)</script> 后',
        '<img src="https://tracker.example.com/raw-html.gif" onerror="alert(2)">',
        '<img src=x onerror=alert(3)>',
        '<iframe src="https://evil.example.com/frame"></iframe>',
        '<video src="https://evil.example.com/a.mp4" autoplay></video>',
        '<link rel="stylesheet" href="https://evil.example.com/a.css">',
        '<style>body{display:none}</style>',
        '<a href="javascript:alert(4)">点我</a>',
        '[链接](javascript:alert(5)) [数据](data:text/html,<script>alert(6)</script>)',
        '![图](javascript:alert(7))',
        '<span data-type="inline-math" data-latex="\\href{javascript:alert(8)}{x}"></span>',
        '<u onmouseover="alert(9)">带属性的放行标签</u>',
        '<u>下划线</u> <mark>高亮</mark> x<sup>2</sup> H<sub>2</sub>O 一<br>二',
        '正文[^1]。',
        '[^1]: 脚注内容',
    ].join('\n\n');
    await setMarkdown(page, source);
    await setSetting(page, 'view', 'preview');
    await previewReady(page);
    const preview = page.locator('.sn-md-preview');

    // 没有任何被解析出来的危险元素；事件属性、脚本地址都不存在
    await expect(preview.locator('script, iframe, video, audio, img, link, style, object, embed, form')).toHaveCount(0);
    const suspicious = await preview.evaluate((host) =>
        [...host.querySelectorAll('*')].flatMap((el) =>
            [...el.attributes]
                .filter((attr) => /^on/i.test(attr.name) || /^\s*(javascript|data|vbscript):/i.test(attr.value))
                .map((attr) => `${el.tagName.toLowerCase()}[${attr.name}=${attr.value}]`),
        ),
    );
    expect(suspicious).toEqual([]);
    await expect(preview.locator('a')).toHaveCount(0);
    await expect(preview.locator('.sn-math')).toHaveCount(0);
    // 它们按文字显示
    await expect(preview).toContainText('<script>alert(1)</script>');
    await expect(preview).toContainText('<img src="https://tracker.example.com/raw-html.gif" onerror="alert(2)">');
    await expect(preview).toContainText('<iframe src="https://evil.example.com/frame"></iframe>');
    await expect(preview).toContainText('[链接](javascript:alert(5))');
    await expect(preview).toContainText('[^1]: 脚注内容');
    // 放行的五个行内标签生效；带属性的不放行
    await expect(preview.locator('u')).toHaveText('下划线');
    await expect(preview.locator('mark')).toHaveText('高亮');
    await expect(preview.locator('sup')).toHaveText('2');
    await expect(preview.locator('sub')).toHaveText('2');
    await expect(preview.locator('br')).toHaveCount(1);
    await expect(preview).toContainText('<u onmouseover="alert(9)">带属性的放行标签</u>');
    // 页面没被 <style> 藏起来
    await expect(page.locator('.demo-bar')).toBeVisible();

    expect((await getDocument(page)).markdown).toBe(source);
    await expectClean(page, traffic);
});

test('摘要与附件引用；未启用附件时预览里显示「附件不可用」', async ({ page, traffic }) => {
    const id = '0195f3a2-7b1c-7e2d-9c4f-1a2b3c4d5e6f';
    await setMarkdown(
        page,
        [
            '# 标题',
            `![图](sn-attachment:${id})`,
            '![视频](sn-attachment:vid-1#video)',
            '[报告.pdf](sn-attachment:file-1)',
            '![外部](https://img.example.com/a.png)',
            '`sn-attachment:in-code`',
        ].join('\n\n'),
    );
    await setSetting(page, 'view', 'preview');
    await previewReady(page);
    const result = await getDocument(page);
    expect(result.attachmentIds).toEqual([id, 'vid-1', 'file-1']);
    expect(result.excerpt).toBe('标题 报告.pdf sn-attachment:in-code');
    const preview = page.locator('.sn-md-preview');
    await expect(preview.locator('.sn-media-image').first()).toHaveText('附件不可用');
    await expect(preview.locator('.sn-media-video')).toHaveText('附件不可用');
    await expect(preview.locator('.sn-file')).toContainText('附件不可用');
    // 外部图片是占位框，没有发请求
    await expect(preview.locator('.sn-media-load')).toContainText('img.example.com');
    expect((await records(page)).media).toEqual({ total: 1, pending: 1 });
    await expectClean(page, traffic);
});

test('上传：占位不进源码；成功后插入附件的写法，预览里显示出来', async ({ page, traffic }) => {
    await setMarkdown(page, '# 标题\n\n正文');
    await setSetting(page, 'attachments', true);
    // 先让上传停在半路
    await setUpload(page, 'delay', UPLOAD_HOLD);
    const source = page.locator('.cm-content');
    await source.click();
    await page.keyboard.press(KEYS.docEnd);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');

    // 粘贴一个文件
    await sendFile(page, '.cm-content', '截图 [1].png', 'paste');
    const placeholder = source.locator('.sn-upload');
    await expect(placeholder).toBeVisible();
    await expect(placeholder.locator('.sn-upload-name')).toHaveText('截图 [1].png');
    // 占位不在源码里；上传期间接着打字，打的字在占位后面
    expect((await getDocument(page)).markdown).toBe('# 标题\n\n正文\n\n');
    await page.keyboard.type('接着写');
    await expect(source.locator('.cm-line').last()).toHaveText(/^截图 \[1\]\.png正在上传 \d+%接着写$/);
    expect((await getDocument(page)).markdown).toBe('# 标题\n\n正文\n\n接着写');
    // 放行：上传完成
    await setUpload(page, 'delay', 0);
    await expect(placeholder).toHaveCount(0);
    let result = await getDocument(page);
    expect(result.markdown).toBe('# 标题\n\n正文\n\n![截图 \\[1\\]](sn-attachment:demo-1)接着写');
    expect(result.attachmentIds).toEqual(['demo-1']);
    // 预览里是真的图片，地址由宿主给出（这里是 Blob URL）
    await previewReady(page);
    const image = page.locator('.sn-md-preview .sn-media-image img');
    await expect(image).toHaveAttribute('src', /^blob:/);
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);

    // 拖入一个普通文件：插在放下的位置（第一行的开头），写成链接；预览里是可以点开的文件卡片
    await setUpload(page, 'delay', UPLOAD_HOLD);
    await sendFile(page, '.cm-line', '报告.pdf', { x: 1, y: 8 }, 'application/pdf');
    await expect(source.locator('.cm-line').first()).toHaveText(/^报告\.pdf正在上传 \d+%# 标题$/);
    await setUpload(page, 'delay', 0);
    await expect(placeholder).toHaveCount(0);
    result = await getDocument(page);
    expect(result.markdown).toBe(
        '[报告.pdf](sn-attachment:demo-2)# 标题\n\n正文\n\n![截图 \\[1\\]](sn-attachment:demo-1)接着写',
    );
    await previewReady(page);
    await page.locator('.sn-md-preview .sn-file').click();
    expect((await records(page)).opened).toEqual(['demo-2']);

    // 失败：只去掉占位，源码不变，编辑器不通知宿主
    await setUpload(page, 'delay', UPLOAD_HOLD);
    await sendFile(page, '.cm-content', '传不上去.png', 'paste');
    await expect(placeholder).toBeVisible();
    await setUpload(page, 'fail', true);
    await setUpload(page, 'delay', 0);
    await expect(placeholder).toHaveCount(0);
    const recorded = await records(page);
    expect(recorded.uploadErrors).toEqual(['传不上去.png']);
    expect(recorded.notices).toEqual([]);
    expect((await getDocument(page)).markdown).toBe(result.markdown);
    await expectClean(page, traffic);
});

test('分栏视图的滚动同步', async ({ page, traffic }) => {
    const sections = Array.from({ length: 60 }, (_, index) =>
        [
            `## 第 ${index + 1} 节`,
            '',
            ...Array.from({ length: 6 }, (__, line) => `第 ${index + 1} 节的第 ${line + 1} 段文字。`.repeat(3)),
            '',
        ].join('\n\n'),
    );
    await setMarkdown(page, sections.join('\n'));
    await setSetting(page, 'view', 'split');
    await previewReady(page);
    const preview = page.locator('.sn-md-preview');
    await expect(preview.locator('h2')).toHaveCount(60);

    /**
     * 某一侧的视口顶部是第几节。每一行、每一段文字里都写着自己属于第几节，
     * 所以取视口里第一个露出来的元素就知道。
     */
    const topSection = (side: 'source' | 'preview') =>
        page.evaluate((which) => {
            const host = document.querySelector(which === 'source' ? '.cm-scroller' : '.sn-md-preview')!;
            const top = host.getBoundingClientRect().top;
            for (const el of host.querySelectorAll(which === 'source' ? '.cm-line' : 'h2, p')) {
                if (el.getBoundingClientRect().bottom <= top + 2) continue;
                const match = /第 (\d+) 节/.exec(el.textContent ?? '');
                if (match) return Number(match[1]);
            }
            return -1;
        }, side);
    const scrollTo = (selector: string, ratio: number) =>
        page.locator(selector).evaluate((el, value) => {
            el.scrollTop = (el.scrollHeight - el.clientHeight) * value;
        }, ratio);
    /** 两侧顶部所在的节相差不超过一节（块内部是线性插值，不要求逐行对齐） */
    const aligned = async () => {
        const [source, shown] = [await topSection('source'), await topSection('preview')];
        return source > 0 && Math.abs(source - shown) <= 1 ? 'aligned' : `源码第 ${source} 节，预览第 ${shown} 节`;
    };

    // 源码 → 预览
    await scrollTo('.cm-scroller', 0.5);
    await expect.poll(aligned, { timeout: 5000 }).toBe('aligned');
    expect(await topSection('source')).toBeGreaterThan(20);

    // 预览 → 源码（等上一次同步的互斥时间过去）
    await page.waitForTimeout(400);
    await scrollTo('.sn-md-preview', 0.85);
    await expect.poll(aligned, { timeout: 5000 }).toBe('aligned');
    expect(await topSection('preview')).toBeGreaterThan(40);

    // 一侧到头时另一侧也到头
    await page.waitForTimeout(400);
    await scrollTo('.sn-md-preview', 0);
    await expect.poll(() => page.locator('.cm-scroller').evaluate((el) => el.scrollTop), { timeout: 5000 }).toBe(0);
    await page.waitForTimeout(400);
    await scrollTo('.cm-scroller', 1);
    await expect
        .poll(() => preview.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop), { timeout: 5000 })
        .toBeLessThan(4);
    await expectClean(page, traffic);
});

test('底部留白：宿主不设时和原来一样；设了以后两栏都能把最后一行滚到中间，滚动同步照样到头', async ({
    page,
    traffic,
}) => {
    const markdown = Array.from({ length: 80 }, (_, index) => `第 ${index + 1} 段文字。`).join('\n\n');
    await setMarkdown(page, markdown);
    await setSetting(page, 'view', 'split');
    await previewReady(page);
    const source = page.locator('.cm-scroller');
    const preview = page.locator('.sn-md-preview');
    const padding = () =>
        page.evaluate(() => ({
            pane: document.querySelector<HTMLElement>('.sn-md')!.clientHeight,
            source: parseFloat(getComputedStyle(document.querySelector('.cm-content')!).paddingBottom),
            preview: parseFloat(getComputedStyle(document.querySelector('.sn-md-preview')!).paddingBottom),
        }));
    /** 滚到底以后，最后一行（最后一段）的底边在可见高度的几成处 */
    const lastLineAt = (selector: string, last: string) =>
        page.evaluate(
            ([scrollerSelector, lastSelector]) => {
                const scroller = document.querySelector<HTMLElement>(scrollerSelector)!;
                scroller.scrollTop = scroller.scrollHeight;
                const box = scroller.getBoundingClientRect();
                const items = scroller.querySelectorAll(lastSelector);
                const bottom = items[items.length - 1]!.getBoundingClientRect().bottom;
                return (bottom - box.top) / box.height;
            },
            [selector, last] as const,
        );

    // 不设：只有普通的内边距，最后一行贴着底边
    expect(await padding()).toMatchObject({ source: 16, preview: 16 });
    await expect.poll(() => lastLineAt('.cm-scroller', '.cm-line')).toBeGreaterThan(0.9);

    // 设成一半：两栏底部都留出可见高度的一半，最后一行停在中间一带
    await page.locator('.demo-stage').evaluate((el) => el.style.setProperty('--sn-end-space', '0.5'));
    const half = await padding();
    expect(Math.abs(half.source - half.pane * 0.5)).toBeLessThan(2);
    expect(Math.abs(half.preview - half.pane * 0.5)).toBeLessThan(2);
    await expect.poll(() => lastLineAt('.cm-scroller', '.cm-line')).toBeLessThan(0.55);
    await page.waitForTimeout(400);
    await expect.poll(() => lastLineAt('.sn-md-preview', 'p')).toBeLessThan(0.55);

    // 滚动同步：源码到头时预览也到头（预览的最后一块不因为留白被拉长）
    await page.waitForTimeout(400);
    await source.evaluate((el) => (el.scrollTop = 0));
    await page.waitForTimeout(400);
    await source.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect
        .poll(() => preview.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop), { timeout: 5000 })
        .toBeLessThan(4);
    await expectClean(page, traffic);
});

test('大小上限：达到 80% 时提示，超过后取出的结果里标明超限', async ({ page, traffic }) => {
    const limit = 768 * 1024;
    const line = `${'一行文字，用来把源码撑到接近上限。'.repeat(4)}\n\n`;
    const bytesPerLine = new TextEncoder().encode(line).length;
    const build = (bytes: number) => line.repeat(Math.ceil(bytes / bytesPerLine));

    await setMarkdown(page, build(limit * 0.82));
    await expect.poll(async () => (await records(page)).notices).toEqual(['size-warning']);
    let result = await getDocument(page);
    expect(result.size).toMatchObject({ warning: true, exceeded: false, markdown: { limit } });

    await setMarkdown(page, build(limit + 1024));
    result = await getDocument(page);
    expect(result.size).toMatchObject({ warning: true, exceeded: true });
    expect((await records(page)).notices).toContain('size-exceeded');
    await expectClean(page, traffic);
});

/** 智能标点的样子：键盘上按的是 key（keydown），进来的却是 text */
async function smartKey(page: Page, key: string, text: string) {
    await page.evaluate((name) => {
        document.activeElement?.dispatchEvent(
            new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
        );
    }, key);
    await page.keyboard.insertText(text);
}

test('iOS 的智能标点：代码块、行内代码里换出来的弯引号和长破折号换回去；正文、中文输入法打的、粘贴的不换；图表出错时提示', async ({
    page,
    traffic,
}) => {
    await setMarkdown(page, ['正文', '```mermaid\nflowchart LR\n  A\n```', '行内 `ab` 结束'].join('\n\n'));
    await setSetting(page, 'view', 'source');
    const line = (pattern: RegExp) => page.locator('.cm-line').filter({ hasText: pattern });

    // 正文：不换
    await line(/^正文$/).click();
    await page.keyboard.press(KEYS.lineEnd);
    await smartKey(page, '"', '“');
    await page.keyboard.insertText('好');
    await smartKey(page, '"', '”');
    // 围栏代码块（Mermaid 图表）里：换回直引号；智能标点把第二个 - 连同前一个换成长破折号（替换前一个字），换回 --
    await line(/^\s+A$/).click();
    await page.keyboard.press(KEYS.lineEnd);
    await page.keyboard.type(' -');
    await page.keyboard.press('Shift+ArrowLeft');
    await smartKey(page, '-', '—');
    await page.keyboard.type('> B[');
    await smartKey(page, '"', '“');
    await page.keyboard.insertText('同步');
    await smartKey(page, '"', '”');
    await page.keyboard.type(']');
    // 行内代码里：「行内 `a|b`」
    await line(/^行内/).click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowRight');
    await smartKey(page, "'", '’');
    expect((await getDocument(page)).markdown).toBe(
        '正文“好”\n\n```mermaid\nflowchart LR\n  A --> B["同步"]\n```\n\n行内 `a\'b` 结束',
    );

    // 中文输入法直接打出来的“”：没有按键事件的（软键盘的中文标点）、按键交给输入法的（Process）、组字的，代码里也不换。
    // 「行内 `|a'b`」
    await line(/^行内/).click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowRight');
    await page.keyboard.insertText('“');
    await smartKey(page, 'Process', '”');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: '“', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.insertText', { text: '“' });
    await expect.poll(async () => (await getDocument(page)).markdown).toContain("行内 `“”“a'b` 结束");

    // 粘贴进代码块的：原样保留（用户有意放进去的）
    await line(/^\s+A -->/).click();
    await page.keyboard.press(KEYS.lineEnd);
    await page.locator('.cm-content').evaluate((el) => {
        const data = new DataTransfer();
        data.setData('text/plain', ' %% “粘贴的”');
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    expect((await getDocument(page)).markdown).toContain('  A --> B["同步"] %% “粘贴的”\n');

    // 以前写的、粘贴进来的图表里有弯引号、长破折号：错误下面多一句智能标点的提示
    await setMarkdown(page, '```mermaid\nflowchart LR\n  A —> B\n```');
    await setSetting(page, 'view', 'preview');
    await expect(page.locator('.sn-md-preview .sn-diagram-error')).toContainText('智能标点');
    await expectClean(page, traffic);
});

test('改成只读再改回来：源码不动，切换本身不算改动', async ({ page, traffic }) => {
    await setMarkdown(page, '# 标题');
    const content = page.locator('.cm-content');
    const dirty = (await records(page)).dirty;
    const setEditable = (value: boolean) =>
        page.evaluate((next) => (window.__sn.editor.setEditable as (value: boolean) => void)(next), value);

    await setEditable(false);
    await expect(content).toHaveAttribute('contenteditable', 'false');
    await content.click();
    await page.keyboard.type('断网后');
    expect((await getDocument(page)).markdown).toBe('# 标题');

    await setEditable(true);
    await expect(content).toHaveAttribute('contenteditable', 'true');
    await content.click();
    await page.keyboard.press(KEYS.docEnd);
    await page.keyboard.type('，连上以后');
    expect((await getDocument(page)).markdown).toBe('# 标题，连上以后');
    expect((await records(page)).dirty).toBeGreaterThan(dirty);
    await expectClean(page, traffic);
});
