// 富文本编辑器在真实浏览器里的表现。页面带着与线上相同的内容安全策略。
import type { Page } from '@playwright/test';
import {
    FLOWCHART,
    PIXEL,
    SEQUENCE,
    UPLOAD_HOLD,
    d,
    exec,
    expect,
    expectClean,
    getDocument,
    openDemo,
    records,
    sendFile,
    setRich,
    setSetting,
    setUpload,
    test,
    KEYS,
} from './support';

test.beforeEach(async ({ page, traffic }) => {
    void traffic;
    await openDemo(page, 'rich');
});

test('输入、Markdown 快捷输入、执行命令、取出内容', async ({ page, traffic }) => {
    await setRich(page, d.doc(d.p()));
    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('# 标题');
    await page.keyboard.press('Enter');
    await page.keyboard.type('正文 **粗体** 和 $E=mc^2$ 完');
    await page.keyboard.press('Enter');
    // 金额写法不应该变成公式
    await page.keyboard.type('花了 $5 和 $6 元');
    await page.keyboard.press('Enter');
    await page.keyboard.type('- 列表项');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    // 工具栏（宿主的按钮）通过 exec 驱动编辑器
    await page.getByRole('button', { name: '粗体', exact: true }).click();
    await page.keyboard.type('按钮加粗');

    const result = await getDocument(page);
    expect(result.format).toBe('rich');
    expect(result.markdown).toBe(
        ['# 标题', '正文 **粗体** 和 $E=mc^2$ 完', '花了 \\$5 和 \\$6 元', '- 列表项', '**按钮加粗**'].join('\n\n'),
    );
    expect(result.excerpt).toBe('标题 正文 粗体 和 E=mc^2 完 花了 $5 和 $6 元 列表项 按钮加粗');
    expect(result.attachmentIds).toEqual([]);
    expect((result.size as { exceeded: boolean }).exceeded).toBe(false);

    const recorded = await records(page);
    expect(recorded.dirty).toBeGreaterThan(0);
    expect(recorded.selection?.marks.bold).toBe(true);
    expect(recorded.selection?.can.undo).toBe(true);
    // 行内公式已经渲染出来
    await expect(page.locator('.sn-math .katex')).toHaveCount(1);
    await expectClean(page, traffic);
});

test('公式、流程图、时序图能显示；语法错误有提示且不影响其它内容', async ({ page, traffic }) => {
    await setRich(
        page,
        d.doc(
            d.p(d.text('行内公式 '), d.inlineMath('E = mc^2'), d.text(' 结束')),
            d.blockMath('\\int_0^1 x^2 \\, dx = \\frac{1}{3}'),
            d.code('mermaid', FLOWCHART),
            d.code('mermaid', SEQUENCE),
            d.p(d.text('写错的公式 '), d.inlineMath('\\frac{a}{'), d.text(' 后面的文字')),
            d.code('mermaid', 'flowchart TD\n    A --'),
            d.p(d.text('最后一段')),
        ),
    );
    // 两个正确的公式、两张正确的图
    await expect(page.locator('.sn-math:not(.sn-render-error) .katex')).toHaveCount(2);
    await expect(page.locator('.sn-diagram-view.sn-diagram-ready svg')).toHaveCount(2);
    for (const svg of await page.locator('.sn-diagram-ready svg').all()) {
        const box = await svg.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThan(50);
        expect(box?.height ?? 0).toBeGreaterThan(50);
    }
    // 流程图里的文字画成了 SVG 文本
    await expect(page.locator('.sn-diagram-ready').first()).toContainText('开始');
    await expect(page.locator('.sn-diagram-ready').nth(1)).toContainText('服务端');

    // 写错的公式：在公式的位置显示源码和哪里写错了
    const badMath = page.locator('.sn-math.sn-render-error');
    await expect(badMath).toHaveCount(1);
    await expect(badMath.locator('.sn-render-error-message')).toContainText(/少了|多了|不支持|写错了/);
    // 写错的图：显示错误信息，源码仍然可见
    const badDiagram = page.locator('.sn-diagram').nth(2);
    await expect(badDiagram.locator('.sn-diagram-error')).not.toBeEmpty();
    await expect(badDiagram.locator('pre')).toBeVisible();
    // 其它内容不受影响
    await expect(page.locator('.ProseMirror')).toContainText('后面的文字');
    await expect(page.locator('.ProseMirror')).toContainText('最后一段');
    // 出错不会在页面里留下 Mermaid 的临时元素
    expect(await page.locator('body > [id^="dsn-diagram"], body > [id^="sn-diagram"]').count()).toBe(0);
    await expectClean(page, traffic);
});

test('图表：点击进入源码编辑；改错了保留上一次成功的图并显示错误，改对了重新画', async ({ page, traffic }) => {
    await setRich(
        page,
        d.doc(d.p(d.text('上')), d.code('mermaid', 'flowchart TD\n    A[甲] --> B[乙]'), d.p(d.text('下'))),
    );
    const diagram = page.locator('.sn-diagram');
    await expect(diagram.locator('.sn-diagram-ready svg')).toHaveCount(1);
    // 平时只显示图，源码隐藏
    await expect(diagram.locator('pre')).toBeHidden();

    await diagram.locator('.sn-diagram-view').click();
    await expect(diagram).toHaveClass(/sn-diagram-editing/);
    await expect(diagram.locator('pre')).toBeVisible();
    // 光标在源码开头：敲几个字把语法弄坏
    await page.keyboard.type('@@ ');
    await expect(diagram.locator('.sn-diagram-error')).not.toBeEmpty();
    // 上一次成功的图还在
    await expect(diagram.locator('.sn-diagram-svg svg')).toHaveCount(1);
    await expect(diagram.locator('.sn-diagram-svg')).toContainText('甲');

    // 改回来，再加一个节点
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Backspace');
    // 到源码第二行的行尾，另起一行
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press(KEYS.lineEnd);
    await page.keyboard.press('Enter');
    await page.keyboard.type('    B --> C[丙]');
    await expect(diagram.locator('.sn-diagram-error')).toBeEmpty();
    await expect(diagram.locator('.sn-diagram-svg')).toContainText('丙');

    // 光标离开图表：回到只显示图
    await page.locator('.ProseMirror > p').first().click();
    await expect(diagram.locator('pre')).toBeHidden();
    const result = await getDocument(page);
    expect(result.markdown).toBe('上\n\n```mermaid\nflowchart TD\n    A[甲] --> B[乙]\n    B --> C[丙]\n```\n\n下');
    await expectClean(page, traffic);
});

test('公式：点击进入源码编辑，公式本身实时预览；回车完成', async ({ page, traffic }) => {
    await setRich(page, d.doc(d.p(d.text('前 '), d.inlineMath('x^2'), d.text(' 后'))));
    const math = page.locator('.sn-math');
    await expect(math.locator('.katex')).toHaveCount(1);
    // 点公式上看得见的部分（KaTeX 另有一份给读屏软件的隐藏内容，会把元素的外框撑大）
    await math.locator('.katex-html').click();
    const input = page.locator('.sn-math-panel textarea');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('x^2');
    await input.fill('x^2 + \\frac{1}{');
    // 写到一半是错的：显示错误，不影响其它内容
    await expect(math).toHaveClass(/sn-render-error/);
    await input.fill('x^2 + \\frac{1}{y}');
    await expect(math).not.toHaveClass(/sn-render-error/);
    await expect(math.locator('.katex .mfrac')).toHaveCount(1);
    await input.press('Enter');
    await expect(page.locator('.sn-math-panel')).toHaveCount(0);
    // 光标回到公式后面，可以接着打字
    await page.keyboard.type('!');
    expect((await getDocument(page)).markdown).toBe('前 $x^2 + \\frac{1}{y}$! 后');

    // 在空行输入 $$ 回车：新建公式块并直接进入输入
    await page.keyboard.press(KEYS.docEnd);
    await page.keyboard.press('Enter');
    await page.keyboard.type('$$');
    await page.keyboard.press('Enter');
    const blockInput = page.locator('.sn-math-panel textarea');
    await expect(blockInput).toBeFocused();
    await blockInput.fill('a^2 + b^2 = c^2');
    await blockInput.press('Control+Enter');
    await expect(page.locator('.sn-math[data-type="block-math"] .katex')).toHaveCount(1);
    expect((await getDocument(page)).markdown).toContain('$$\na^2 + b^2 = c^2\n$$');
    await expectClean(page, traffic);
});

test('表格的行列操作浮层和链接浮层', async ({ page, traffic }) => {
    await setRich(page, d.doc(d.p(d.text('见 官网'))));
    await page.locator('.ProseMirror').click();
    // 选中「官网」两个字
    await page.keyboard.press(KEYS.docEnd);
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.getByRole('button', { name: '链接', exact: true }).click();
    const linkInput = page.locator('.sn-link-popover input');
    await expect(linkInput).toBeFocused();
    await linkInput.fill('javascript:alert(1)');
    await linkInput.press('Enter');
    await expect(page.locator('.sn-link-popover .sn-popover-note')).not.toBeEmpty();
    await linkInput.fill('example.com/docs');
    await linkInput.press('Enter');
    await expect(page.locator('.ProseMirror a')).toHaveAttribute('href', 'https://example.com/docs');
    // 光标在链接上时浮层显示当前地址，「打开」交给宿主
    await page.locator('.ProseMirror a').click();
    await expect(page.locator('.sn-link-popover')).toBeVisible();
    await page.locator('.sn-link-popover').getByRole('button', { name: '打开' }).click();
    expect((await records(page)).links).toEqual(['https://example.com/docs']);

    // 表格
    await page.keyboard.press(KEYS.docEnd);
    await page.keyboard.press('Enter');
    expect(await exec(page, 'table', { rows: 2, cols: 2 })).toBe(true);
    await expect(page.locator('.ProseMirror tr')).toHaveCount(2);
    const bar = page.locator('.sn-table-bar');
    await expect(bar).toBeVisible();
    await bar.getByRole('button', { name: '下方插入行' }).click();
    await bar.getByRole('button', { name: '右侧插入列' }).click();
    await expect(page.locator('.ProseMirror tr')).toHaveCount(3);
    await expect(page.locator('.ProseMirror tr').first().locator('th')).toHaveCount(3);
    // 在单元格里打字
    await page.keyboard.type('单元格');
    await expect(page.locator('.ProseMirror table')).toContainText('单元格');
    await bar.getByRole('button', { name: '删除表格' }).click();
    await expect(page.locator('.ProseMirror table')).toHaveCount(0);
    await expect(bar).toBeHidden();
    await expectClean(page, traffic);
});

test('粘贴：HTML 只保留 schema 里有的内容；像 Markdown 的纯文本按 Markdown 解析', async ({ page, traffic }) => {
    await setRich(page, d.doc(d.p()));
    await page.locator('.ProseMirror').click();
    const paste = (data: Record<string, string>) =>
        page.evaluate((entries) => {
            const transfer = new DataTransfer();
            for (const [type, value] of Object.entries(entries)) transfer.setData(type, value);
            document
                .querySelector('.ProseMirror')!
                .dispatchEvent(
                    new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
                );
        }, data);

    await paste({
        'text/html':
            '<h2 style="color:red" onclick="alert(1)">粘贴的标题</h2>' +
            '<p>文字 <b>粗体</b> <span style="font-size:40px">大字</span></p>' +
            '<script>alert(2)</script><iframe src="https://evil.example.com/frame"></iframe>' +
            '<img src="https://tracker.example.com/pixel.gif" onerror="alert(3)" onload="alert(4)">' +
            '<img src="x" onerror="alert(5)">' +
            '<p><a href="javascript:alert(6)">坏链接</a></p>',
    });
    await expect(page.locator('.ProseMirror h2')).toHaveText('粘贴的标题');
    // 外部图片保留为外部图片，但在「点击后加载」下只是占位框：没有发出请求
    await expect(page.locator('.sn-media-load')).toHaveCount(1);
    await expect(page.locator('.sn-media-load')).toContainText('tracker.example.com');
    const html = await page.locator('.ProseMirror').innerHTML();
    for (const forbidden of ['<script', '<iframe', 'onclick', 'onerror', 'font-size', 'javascript:']) {
        expect(html, forbidden).not.toContain(forbidden);
    }
    await expect(page.locator('.ProseMirror img')).toHaveCount(0);

    // 从「安全加载」的正文里复制来的图：存下的是原地址，不是代取地址
    await page.keyboard.press(KEYS.docEnd);
    const origin = new URL(page.url()).origin;
    await paste({
        'text/html': `<p>图</p><img src="${origin}/proxied-image?url=x" data-src="https://img.example.com/a.png">`,
    });
    const saved = JSON.stringify((await getDocument(page)).doc);
    expect(saved).toContain('"src":"https://img.example.com/a.png"');
    expect(saved).not.toContain('proxied-image');

    await page.keyboard.press(KEYS.docEnd);
    await paste({ 'text/plain': '## 纯文本标题\n\n- 甲\n- 乙\n\n<img src="https://tracker.example.com/raw.gif">' });
    await expect(page.locator('.ProseMirror h2')).toHaveCount(2);
    await expect(page.locator('.ProseMirror li')).toHaveCount(2);
    // 纯文本里的原始 HTML 只是文字
    await expect(page.locator('.ProseMirror')).toContainText('<img src="https://tracker.example.com/raw.gif">');
    await expectClean(page, traffic);
});

test('上传：占位不进文档，期间可以继续输入；成功后显示附件；失败只去掉占位', async ({ page, traffic }) => {
    await setRich(page, d.doc(d.p(d.text('前后'))));
    await setSetting(page, 'attachments', true);
    // 先让上传停在半路
    await setUpload(page, 'delay', UPLOAD_HOLD);
    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.press(KEYS.docEnd);
    await expect.poll(async () => (await records(page)).selection?.can.upload).toBe(true);

    // 工具栏（宿主的按钮）自己弹文件选择框，选中的文件交给 upload 命令
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '上传', exact: true }).click();
    await (await chooser).setFiles({ name: '照片.png', mimeType: 'image/png', buffer: PIXEL });
    const placeholder = editor.locator('.sn-upload');
    await expect(placeholder).toBeVisible();
    await expect(placeholder.locator('.sn-upload-name')).toHaveText('照片.png');
    await expect(placeholder.locator('.sn-upload-progress')).toHaveText(/^正在上传 \d+%$/);
    // 占位不在文档里
    expect((await getDocument(page)).markdown).toBe('前后');
    // 上传期间接着打字：打的字在占位后面
    await page.keyboard.type('接着写');
    await expect(editor.locator('p').first()).toHaveText(/^前后照片\.png正在上传 \d+%接着写$/);
    expect((await getDocument(page)).markdown).toBe('前后接着写');
    // 放行：上传完成
    await setUpload(page, 'delay', 0);
    const image = editor.locator('.sn-media-image img');
    await expect(image).toHaveCount(1);
    await expect(placeholder).toHaveCount(0);
    // 图片是从宿主给的地址（这里是 Blob URL）真的加载出来的
    await expect(image).toHaveAttribute('src', /^blob:/);
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
    let result = await getDocument(page);
    expect(result.markdown).toBe('前后\n\n![照片](sn-attachment:demo-1)\n\n接着写');
    expect(result.attachmentIds).toEqual(['demo-1']);

    // 文件：显示成卡片。点击它既选中了这个节点，也交给宿主打开
    await page.keyboard.press(KEYS.docEnd);
    expect(
        await page.evaluate(() =>
            (window.__sn.editor.exec as (c: string, a: unknown) => boolean)('upload', {
                files: [new File(['%PDF-1.7'], '报告.pdf', { type: 'application/pdf' })],
            }),
        ),
    ).toBe(true);
    const card = editor.locator('.sn-file');
    await expect(card).toHaveText('报告.pdf8 B');
    await expect(card).not.toHaveClass(/ProseMirror-selectednode/);
    await card.click();
    await expect(card).toHaveClass(/ProseMirror-selectednode/);
    expect((await records(page)).opened).toEqual(['demo-2']);
    // 选中之后按删除键可以删掉它
    await page.keyboard.press('Delete');
    await expect(card).toHaveCount(0);

    // 拖入：插在放下的位置（第一段的开头），不是光标的位置
    await setUpload(page, 'delay', UPLOAD_HOLD);
    await sendFile(page, '.ProseMirror > p', '拖入.png', { x: 1, y: 8 });
    await expect(editor.locator('p').first()).toHaveText(/^拖入\.png正在上传 \d+%前后$/);
    await setUpload(page, 'delay', 0);
    await expect(editor.locator('.sn-media-image img')).toHaveCount(2);
    result = await getDocument(page);
    expect(result.markdown).toBe('![拖入](sn-attachment:demo-3)\n\n前后\n\n![照片](sn-attachment:demo-1)\n\n接着写');

    // 失败：只去掉占位，文档不变，编辑器不通知宿主（原因由宿主自己告诉用户）
    await setUpload(page, 'delay', UPLOAD_HOLD);
    await sendFile(page, '.ProseMirror', '传不上去.png', 'paste');
    await expect(placeholder).toBeVisible();
    await setUpload(page, 'fail', true);
    await setUpload(page, 'delay', 0);
    await expect(placeholder).toHaveCount(0);
    const recorded = await records(page);
    expect(recorded.uploads).toEqual(['照片.png', '报告.pdf', '拖入.png', '传不上去.png']);
    expect(recorded.uploadErrors).toEqual(['传不上去.png']);
    expect(recorded.notices).toEqual([]);
    expect((await getDocument(page)).markdown).toBe(result.markdown);

    // 宿主不提供上传能力、实例没有启用附件：请宿主提示，不上传
    await setUpload(page, 'available', false);
    await sendFile(page, '.ProseMirror', '不能传.png', 'paste');
    await setSetting(page, 'attachments', false);
    await expect.poll(async () => (await records(page)).selection?.can.upload).toBe(false);
    await sendFile(page, '.ProseMirror', '不能传.png', 'paste');
    expect((await records(page)).notices).toEqual(['upload-unavailable', 'attachments-disabled']);
    expect((await records(page)).uploads).toHaveLength(4);
    // 没有启用附件时，已有的附件节点显示为「附件不可用」
    await expect(editor.locator('.sn-media-image').first()).toHaveText('附件不可用');
    await expectClean(page, traffic);
});

test('笔记的版本高于编辑器时只读打开，不认识的节点显示占位', async ({ page, traffic }) => {
    await setRich(
        page,
        d.doc(d.p(d.text('认识的内容')), { type: 'callout', content: [d.p(d.text('新版本的节点'))] }),
        99,
    );
    await expect(page.locator('.sn-readonly-notice')).toHaveText('这篇笔记由更新版本创建，请升级后再编辑');
    await expect(page.locator('.sn-unknown')).toContainText('callout');
    await expect(page.locator('.sn-readonly')).toContainText('认识的内容');
    await expect(page.locator('.ProseMirror')).toHaveCount(0);
    expect((await records(page)).contentErrors).toMatchObject([{ reason: 'newer', schemaVersion: 99 }]);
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

test('iOS 的智能标点：代码块（图表）、行内代码、公式的输入框里换出来的弯引号和长破折号换回去；正文、中文输入法打的不换', async ({
    page,
    traffic,
}) => {
    await setRich(
        page,
        d.doc(
            d.p(d.text('正文')),
            d.code('mermaid', 'flowchart LR\n  A'),
            d.p(d.text('前 '), d.text('ab', 'code'), d.text(' 后')),
            d.p(d.text('公式 '), d.inlineMath('x')),
        ),
    );
    // 正文：不换
    await page.locator('.ProseMirror > p').first().click();
    await page.keyboard.press(KEYS.lineEnd);
    await smartKey(page, '"', '“');
    await page.keyboard.insertText('好');
    await smartKey(page, '"', '”');
    // 图表的源码（mermaid 代码块）：点进去，到第二行行尾
    const diagram = page.locator('.sn-diagram');
    await diagram.locator('.sn-diagram-view').click();
    await expect(diagram).toHaveClass(/sn-diagram-editing/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press(KEYS.lineEnd);
    await page.keyboard.type(' -');
    // 智能标点把第二个 - 连同前一个换成长破折号（替换前一个字），换回 --
    await page.keyboard.press('Shift+ArrowLeft');
    await smartKey(page, '-', '—');
    await page.keyboard.type('> B[');
    await smartKey(page, '"', '“');
    await page.keyboard.insertText('同步');
    await smartKey(page, '"', '”');
    await page.keyboard.type(']');
    await expect(diagram.locator('.sn-diagram-error')).toBeEmpty();
    await expect(diagram.locator('.sn-diagram-svg')).toContainText('同步');
    // 行内代码里：「前 a|b 后」
    await page.locator('.ProseMirror > p').nth(1).click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowRight');
    await smartKey(page, "'", '’');
    // 公式的输入框
    await page.locator('.sn-math .katex-html').click();
    const input = page.locator('.sn-math-panel textarea');
    await expect(input).toBeFocused();
    await input.press('End');
    await smartKey(page, '-', '—');
    await smartKey(page, '"', '“');
    await expect(input).toHaveValue('x--"');
    await input.press('Enter');
    expect((await getDocument(page)).markdown).toBe(
        '正文“好”\n\n```mermaid\nflowchart LR\n  A --> B["同步"]\n```\n\n前 `a\'b` 后\n\n公式 $x--"$',
    );

    // 中文输入法直接打出来的“”：没有按键事件的（软键盘的中文标点）、按键交给输入法的（Process）、组字的，代码里也不换。
    // 「前 a'|b 后」
    await page.locator('.ProseMirror > p').nth(1).click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowRight');
    await page.keyboard.insertText('“');
    await smartKey(page, 'Process', '”');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: '“', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.insertText', { text: '“' });
    await expect.poll(async () => (await getDocument(page)).markdown).toContain("前 `a'“”“b` 后");
    await expectClean(page, traffic);
});

test('底部留白：宿主不设时和原来一样；滚动区域设了容器和比例以后，最后一段能滚到中间', async ({ page, traffic }) => {
    await setRich(page, d.doc(...Array.from({ length: 80 }, (_, index) => d.p(d.text(`第 ${index + 1} 段`)))));
    const stage = page.locator('.demo-stage');
    const paddingBottom = () =>
        page.locator('.ProseMirror').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
    /** 滚到底以后，最后一段的底边在可见高度的几成处 */
    const lastAt = () =>
        stage.evaluate((el) => {
            el.scrollTop = el.scrollHeight;
            const box = el.getBoundingClientRect();
            return (
                (el.querySelector('.ProseMirror > p:last-child')!.getBoundingClientRect().bottom - box.top) / box.height
            );
        });

    expect(await paddingBottom()).toBe(16);
    expect(await lastAt()).toBeGreaterThan(0.9);

    // 宿主的滚动区域是容器，留白按它的可见高度算
    await stage.evaluate((el) => {
        el.style.containerType = 'size';
        el.style.setProperty('--sn-end-space', '0.5');
    });
    const height = await stage.evaluate((el) => el.clientHeight);
    expect(Math.abs((await paddingBottom()) - height * 0.5)).toBeLessThan(2);
    await expect.poll(lastAt).toBeLessThan(0.55);
    await expectClean(page, traffic);
});

test('改成只读再改回来：内容和撤销记录都还在，切换本身不算改动', async ({ page, traffic }) => {
    await setRich(page, d.doc(d.p()));
    const editor = page.locator('.ProseMirror');
    await editor.click();
    await page.keyboard.type('断网前写的');
    const dirty = (await records(page)).dirty;
    const setEditable = (value: boolean) =>
        page.evaluate((next) => (window.__sn.editor.setEditable as (value: boolean) => void)(next), value);

    await setEditable(false);
    await expect(editor).toHaveAttribute('contenteditable', 'false');
    await expect.poll(async () => (await records(page)).selection?.can.bold).toBe(false);
    expect((await records(page)).dirty).toBe(dirty);
    // 只读时打字不进去
    await editor.click();
    await page.keyboard.type('断网后');
    expect((await getDocument(page)).markdown).toBe('断网前写的');

    await setEditable(true);
    await expect(editor).toHaveAttribute('contenteditable', 'true');
    expect((await records(page)).dirty).toBe(dirty);
    // 撤销记录还在：撤销一次，断网前写的那段没了
    await editor.click();
    await page.keyboard.press(KEYS.undo);
    await expect.poll(async () => (await getDocument(page)).markdown).toBe('');
    await expectClean(page, traffic);
});
