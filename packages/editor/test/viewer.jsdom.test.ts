// @vitest-environment jsdom
// 只读渲染器：节点与标记的显示、外部媒体的加载策略、附件占位、链接的处理。
// 公式、图表的真实渲染和网络请求在浏览器测试里验证（e2e/viewer.spec.ts）。
import { afterEach, describe, expect, test, vi } from 'vitest';

import { type DocNode, type EditorHost, highlightColorFor, textColorFor } from '../src';
import { type Viewer, createViewer } from '../src/viewer';

vi.mock('../src/viewer/lazy', () => ({
    renderMath: vi.fn(async () => ({ ok: true, error: null })),
    renderDiagram: vi.fn(async () => ({ ok: true, error: null })),
    setRenderTheme: vi.fn(),
}));

const text = (value: string, ...marks: (string | { type: string; attrs?: Record<string, unknown> })[]): DocNode => ({
    type: 'text',
    text: value,
    ...(marks.length ? { marks: marks.map((mark) => (typeof mark === 'string' ? { type: mark } : mark)) } : {}),
});
const paragraph = (...content: DocNode[]): DocNode => ({ type: 'paragraph', content });
const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });

let cleanup: (() => void)[] = [];
afterEach(() => {
    cleanup.forEach((run) => run());
    cleanup = [];
});

function mount(content: DocNode, host: EditorHost = {}): { root: HTMLElement; viewer: Viewer } {
    const root = document.createElement('div');
    document.body.append(root);
    const viewer = createViewer(root, host);
    viewer.setDocument(content);
    cleanup.push(() => {
        viewer.destroy();
        root.remove();
    });
    return { root, viewer };
}

describe('节点与标记', () => {
    test('不认识的节点显示占位文字，不报错；行内和块里用不同的元素', () => {
        const { root } = mount(
            doc(
                { type: 'callout', content: [paragraph(text('看不到'))] },
                paragraph(text('前'), { type: 'mention', attrs: { id: 1 } }, text('后')),
                { attrs: {} },
            ),
        );
        const unknown = [...root.querySelectorAll('.sn-unknown')];
        expect(unknown.map((el) => [el.tagName, el.textContent])).toEqual([
            ['DIV', '[此内容需要更新版本才能显示：callout]'],
            ['SPAN', '[此内容需要更新版本才能显示：mention]'],
            ['DIV', '[此内容需要更新版本才能显示：?]'],
        ]);
        expect(root.querySelector('p')!.textContent).toBe('前[此内容需要更新版本才能显示：mention]后');
    });

    test('结构不对的文档不抛错：按「没有」处理', () => {
        const broken = [
            null,
            '字符串',
            42,
            [],
            { type: 'doc', content: '不是数组' },
            {
                type: 'doc',
                content: [null, 1, '文字', { type: 'paragraph', content: [null, { type: 'text', text: 7 }] }],
            },
            { type: 'paragraph', attrs: '不是对象', marks: '不是数组' },
            {
                type: 'doc',
                content: [{ type: 'text', text: '字', marks: [null, 'bold', { type: 7 }, { type: 'bold' }] }],
            },
            {
                type: 'doc',
                content: [{ type: 'image', attrs: { src: { toString: () => 'https://x' }, attachmentId: {} } }],
            },
            { type: 'doc', content: [{ type: 'codeBlock', attrs: { language: {} }, content: [{ type: 'text' }] }] },
        ];
        for (const value of broken) {
            const { root, viewer } = mount(doc());
            expect(() => viewer.setDocument(value as never), JSON.stringify(value)).not.toThrow();
            expect(root.querySelector('.sn-content')).not.toBeNull();
        }
        const { root } = mount({
            type: 'doc',
            content: [{ type: 'text', text: '字', marks: [null, { type: 'bold' }] }],
        } as never);
        expect(root.querySelector('.sn-content')!.innerHTML).toBe('<strong>字</strong>');
    });

    test('类型名是数据：与对象原型上的属性同名时也只是「不认识」', () => {
        const { root } = mount(
            doc(
                { type: 'constructor', content: [paragraph(text('x'))] },
                { type: '__proto__' },
                { type: 'toString' },
                paragraph(text('字', 'constructor', 'hasOwnProperty', 'bold')),
            ),
        );
        expect([...root.querySelectorAll('.sn-unknown')].map((el) => el.textContent)).toEqual([
            '[此内容需要更新版本才能显示：constructor]',
            '[此内容需要更新版本才能显示：__proto__]',
            '[此内容需要更新版本才能显示：toString]',
        ]);
        expect(root.querySelector('p')!.innerHTML).toBe('<strong>字</strong>');
    });

    test('嵌套极深的文档不会把调用栈撑爆', () => {
        let deep: DocNode = paragraph(text('最里面'));
        for (let i = 0; i < 20_000; i += 1) deep = { type: 'blockquote', content: [deep] };
        const { root } = mount(doc(deep));
        expect(root.querySelectorAll('blockquote').length).toBeLessThan(200);
        expect(root.querySelector('.sn-unknown')).not.toBeNull();
    });

    test('自定义的颜色：浅色主题的色值写在属性上，深色主题的放在变量里，和编辑器一样', () => {
        const { root } = mount(
            doc(
                paragraph(
                    text('甲', { type: 'textColor', attrs: { color: '#336699' } }),
                    text('丙', { type: 'highlight', attrs: { color: '#FFCC00' } }),
                ),
            ),
        );
        const span = root.querySelector<HTMLElement>('span.sn-color[data-color="#336699"]')!;
        expect(span.style.color).toBeTruthy();
        expect(span.style.getPropertyValue('--sn-color-dark')).toBe(textColorFor('#336699', 'dark'));
        const mark = root.querySelector<HTMLElement>('mark[data-color="#ffcc00"]')!;
        expect(mark.style.getPropertyValue('--sn-color-dark')).toBe(highlightColorFor('#ffcc00', 'dark'));
    });

    test('不认识的标记只显示文字', () => {
        const { root } = mount(doc(paragraph(text('文字', 'color', 'bold'))));
        expect(root.querySelector('p')!.innerHTML).toBe('<strong>文字</strong>');
    });

    test('链接只对 http、https、mailto 生成 <a>，并带上 rel 和 target', () => {
        const link = (href: unknown) => ({ type: 'link', attrs: { href } as Record<string, unknown> });
        const { root } = mount(
            doc(
                paragraph(
                    text('好', link('https://example.com/a?b=1')),
                    text('邮', link('mailto:a@example.com')),
                    text('坏', link('javascript:alert(1)')),
                    text('数', link('data:text/html,x')),
                    text('空', link(null)),
                ),
            ),
        );
        const anchors = [...root.querySelectorAll('a')];
        expect(anchors.map((a) => a.getAttribute('href'))).toEqual([
            'https://example.com/a?b=1',
            'mailto:a@example.com',
        ]);
        for (const anchor of anchors) {
            expect(anchor.getAttribute('rel')).toBe('noopener noreferrer nofollow');
            expect(anchor.getAttribute('target')).toBe('_blank');
        }
        expect(root.querySelector('p')!.textContent).toBe('好邮坏数空');
    });

    test('文字一律作为文本节点插入，不会被当成 HTML', () => {
        const hostile = '<img src=x onerror=alert(1)><script>alert(2)</script>';
        const { root } = mount(
            doc(paragraph(text(hostile)), {
                type: 'codeBlock',
                attrs: { language: '"><script>alert(3)</script>' },
                content: [text(hostile)],
            }),
        );
        expect(root.querySelectorAll('img, script')).toHaveLength(0);
        expect(root.querySelector('p')!.textContent).toBe(hostile);
        // 语言名只留安全的字符
        expect(root.querySelector('pre code')!.className).toBe('language-scriptalert3script');
    });

    test('标题级别、列表起始编号、表格对齐、任务项', () => {
        const { root } = mount(
            doc(
                { type: 'heading', attrs: { level: 9 }, content: [text('超出范围的级别')] },
                {
                    type: 'orderedList',
                    attrs: { start: 5 },
                    content: [{ type: 'listItem', content: [paragraph(text('五'))] }],
                },
                {
                    type: 'table',
                    content: [
                        {
                            type: 'tableRow',
                            content: [
                                { type: 'tableHeader', attrs: { align: 'center' }, content: [paragraph(text('头'))] },
                                {
                                    type: 'tableCell',
                                    attrs: { align: 'evil;color:red' },
                                    content: [paragraph(text('格'))],
                                },
                            ],
                        },
                    ],
                },
                {
                    type: 'taskList',
                    content: [{ type: 'taskItem', attrs: { checked: true }, content: [paragraph(text('完成'))] }],
                },
            ),
        );
        expect(root.querySelector('h4')!.textContent).toBe('超出范围的级别');
        expect(root.querySelector('ol')!.getAttribute('start')).toBe('5');
        expect(root.querySelector('th')!.style.textAlign).toBe('center');
        expect(root.querySelector('td')!.getAttribute('style')).toBeNull();
        const box = root.querySelector<HTMLInputElement>('li[data-type="taskItem"] input')!;
        expect(box.checked).toBe(true);
        expect(box.disabled).toBe(true);
    });
});

describe('外部媒体', () => {
    const image = (src: string, alt = '说明'): DocNode => ({ type: 'image', attrs: { src, alt, width: 320 } });
    const media = doc(
        image('https://img.example.com/a.png'),
        { type: 'video', attrs: { src: 'https://cdn.example.com/v.mp4', title: '视频' } },
        { type: 'audio', attrs: { src: 'https://cdn.example.com/a.mp3', title: '音频' } },
    );

    test('默认是点击后加载：占位框写着来源域名，页面里没有会发请求的元素', () => {
        const { root } = mount(media);
        expect(root.querySelectorAll('img, video, audio')).toHaveLength(0);
        const placeholders = [...root.querySelectorAll('button.sn-media-load')];
        expect(placeholders.map((el) => el.textContent)).toEqual([
            '外部图片img.example.com点击加载',
            '外部视频cdn.example.com点击加载',
            '外部音频cdn.example.com点击加载',
        ]);
    });

    test('点击只加载那一个；媒体标签带 referrerpolicy="no-referrer"', () => {
        const onExternalMediaChange = vi.fn();
        const { root } = mount(media, { onExternalMediaChange });
        expect(onExternalMediaChange).toHaveBeenLastCalledWith({ total: 3, pending: 3 });
        root.querySelector<HTMLButtonElement>('button.sn-media-load')!.click();
        const loaded = root.querySelector('img')!;
        expect(loaded.getAttribute('src')).toBe('https://img.example.com/a.png');
        expect(loaded.getAttribute('referrerpolicy')).toBe('no-referrer');
        expect(loaded.getAttribute('alt')).toBe('说明');
        expect(loaded.getAttribute('width')).toBe('320');
        expect(root.querySelectorAll('video, audio')).toHaveLength(0);
        expect(onExternalMediaChange).toHaveBeenLastCalledWith({ total: 3, pending: 2 });
    });

    test('loadExternalMedia 一次加载全部；视频和音频同样带 referrerpolicy', () => {
        const { root, viewer } = mount(media);
        viewer.loadExternalMedia();
        expect(root.querySelectorAll('button.sn-media-load')).toHaveLength(0);
        for (const tag of ['img', 'video', 'audio']) {
            expect(root.querySelector(tag)!.getAttribute('referrerpolicy'), tag).toBe('no-referrer');
        }
        expect(root.querySelector('video')!.getAttribute('title')).toBe('视频');
        expect(root.querySelector('video')!.hasAttribute('controls')).toBe(true);
    });

    test('始终加载与不加载；策略可以随时切换', () => {
        const { root, viewer } = mount(media);
        viewer.setExternalMedia('always');
        expect(root.querySelectorAll('img, video, audio')).toHaveLength(3);
        viewer.setExternalMedia('never');
        expect(root.querySelectorAll('img, video, audio')).toHaveLength(0);
        expect(root.querySelectorAll('button')).toHaveLength(0);
        expect(root.querySelector('.sn-media-placeholder')!.textContent).toBe(
            '外部图片img.example.com已设置为不加载外部媒体',
        );
        // 不加载时「全部加载」没有效果
        viewer.loadExternalMedia();
        expect(root.querySelectorAll('img, video, audio')).toHaveLength(0);
    });

    test('换一篇文档之后恢复为占位框（加载是一次性的）', () => {
        const { root, viewer } = mount(media);
        viewer.loadExternalMedia();
        expect(root.querySelectorAll('img')).toHaveLength(1);
        viewer.setDocument(media);
        expect(root.querySelectorAll('img')).toHaveLength(0);
        expect(root.querySelectorAll('button.sn-media-load')).toHaveLength(3);
    });

    test('http:// 的地址显示为指向原地址的链接，不交给浏览器加载', () => {
        const { root, viewer } = mount(doc(image('http://img.example.com/a.png', '不安全')));
        viewer.setExternalMedia('always');
        expect(root.querySelectorAll('img')).toHaveLength(0);
        const anchor = root.querySelector('a.sn-media-link')!;
        expect(anchor.getAttribute('href')).toBe('http://img.example.com/a.png');
        expect(anchor.textContent).toBe('不安全');
    });

    test.each(['javascript:alert(1)', 'data:image/png;base64,AAAA', './local.png', '//cdn.example.com/a.png', ''])(
        '其它地址不显示：%s',
        (src) => {
            const { root, viewer } = mount(doc(image(src)));
            viewer.setExternalMedia('always');
            expect(root.querySelectorAll('img, a')).toHaveLength(0);
            expect(root.querySelector('.sn-media')!.textContent).toContain('无法显示的媒体地址');
        },
    );

    test('加载失败时显示提示和原地址，不影响其它内容', () => {
        const { root, viewer } = mount(doc(paragraph(text('前')), image('https://img.example.com/gone.png')));
        viewer.setExternalMedia('always');
        root.querySelector('img')!.dispatchEvent(new Event('error'));
        expect(root.querySelector('img')).toBeNull();
        const failed = root.querySelector('.sn-media-failed')!;
        expect(failed.textContent).toBe('图片无法加载https://img.example.com/gone.png');
        expect(failed.querySelector('a')!.getAttribute('href')).toBe('https://img.example.com/gone.png');
        expect(root.querySelector('p')!.textContent).toBe('前');
    });
});

describe('附件', () => {
    const attachments = doc(
        { type: 'image', attrs: { attachmentId: 'img-1', alt: '图' } },
        { type: 'video', attrs: { attachmentId: 'vid-1' } },
        { type: 'file', attrs: { attachmentId: 'file-1', name: '报告.pdf', size: 5 * 1024 * 1024 } },
    );

    test('未启用附件时显示「附件不可用」，不向宿主要地址', () => {
        const resolveAttachment = vi.fn();
        const { root } = mount(attachments, { resolveAttachment });
        expect([...root.querySelectorAll('.sn-media')].map((el) => el.textContent)).toEqual([
            '附件不可用',
            '附件不可用',
        ]);
        expect(root.querySelector('.sn-file')!.textContent).toBe('报告.pdf5.0 MB附件不可用');
        expect(resolveAttachment).not.toHaveBeenCalled();
    });

    test('启用后向宿主要地址；宿主失败时显示提示；关闭时释放地址', async () => {
        const release = vi.fn();
        const resolveAttachment = vi.fn(async (id: string) => {
            if (id === 'vid-1') throw new Error('没有这个附件');
            return { url: `blob:https://note.example.com/${id}`, release };
        });
        const openAttachment = vi.fn();
        const { root, viewer } = mount(attachments, { resolveAttachment, openAttachment });
        viewer.setCapabilities({ attachments: true });
        await vi.waitFor(() => expect(root.querySelector('img')).not.toBeNull());
        expect(root.querySelector('img')!.getAttribute('src')).toBe('blob:https://note.example.com/img-1');
        await vi.waitFor(() => expect(root.querySelector('.sn-media-video')!.textContent).toBe('附件加载失败'));
        // 文件卡片可以点开
        expect(root.querySelector('.sn-file')!.textContent).toBe('报告.pdf5.0 MB');
        root.querySelector<HTMLElement>('.sn-file')!.click();
        expect(openAttachment).toHaveBeenCalledWith('file-1');
        // 关掉附件：回到占位，并把地址还给宿主
        viewer.setCapabilities({ attachments: false });
        expect(release).toHaveBeenCalledTimes(1);
        expect(root.querySelector('img')).toBeNull();
    });

    test('音频附件同样：未启用时显示「附件不可用」，启用后显示播放器', async () => {
        const resolveAttachment = vi.fn(async (id: string) => ({
            url: `blob:https://note.example.com/${id}`,
            release() {},
        }));
        const { root, viewer } = mount(doc({ type: 'audio', attrs: { attachmentId: 'aud-1', title: '录音' } }), {
            resolveAttachment,
        });
        expect(root.querySelector('.sn-media-audio')!.textContent).toBe('附件不可用');
        expect(resolveAttachment).not.toHaveBeenCalled();
        viewer.setCapabilities({ attachments: true });
        await vi.waitFor(() => expect(root.querySelector('audio')).not.toBeNull());
        expect(root.querySelector('audio')!.getAttribute('src')).toBe('blob:https://note.example.com/aud-1');
    });

    test('不提供的种类：显示宿主给的说明，不向宿主要地址，文件卡片点不开；图片照常', async () => {
        const resolveAttachment = vi.fn(async (id: string) => ({
            url: `blob:https://note.example.com/${id}`,
            release() {},
        }));
        const openAttachment = vi.fn();
        const { root, viewer } = mount(attachments, { resolveAttachment, openAttachment });
        viewer.setCapabilities({
            attachments: true,
            blocked: { kinds: ['video', 'audio', 'file'], note: '分享者未开放下载' },
        });
        await vi.waitFor(() => expect(root.querySelector('img')).not.toBeNull());
        expect(root.querySelector('.sn-media-video')!.textContent).toBe('分享者未开放下载');
        expect(root.querySelector('.sn-file')!.textContent).toBe('报告.pdf5.0 MB分享者未开放下载');
        root.querySelector<HTMLElement>('.sn-file')!.click();
        expect(openAttachment).not.toHaveBeenCalled();
        expect(resolveAttachment.mock.calls.map(([id]) => id)).toEqual(['img-1']);

        // 不带这一项时保持原样；传 null 表示全部提供
        viewer.setCapabilities({ attachments: true });
        expect(root.querySelector('.sn-media-video')!.textContent).toBe('分享者未开放下载');
        viewer.setCapabilities({ attachments: true, blocked: null });
        await vi.waitFor(() => expect(root.querySelector('video')).not.toBeNull());
        root.querySelector<HTMLElement>('.sn-file')!.click();
        expect(openAttachment).toHaveBeenCalledWith('file-1');
    });

    test('未启用附件时点文件卡片没有反应', () => {
        const openAttachment = vi.fn();
        const { root } = mount(attachments, { openAttachment });
        root.querySelector<HTMLElement>('.sn-file')!.click();
        expect(openAttachment).not.toHaveBeenCalled();
    });
});

describe('视频附件的封面', () => {
    const video = doc(
        { type: 'image', attrs: { attachmentId: 'img-1' } },
        { type: 'video', attrs: { attachmentId: 'vid-1', title: '演示' } },
    );
    const resolved = (release = vi.fn()) =>
        vi.fn(async (id: string) => ({ url: `blob:https://note.example.com/${id}`, release }));

    test('宿主提供了 resolveThumbnail 时用它做封面；只有视频要缩略图；用完和附件的地址一起释放', async () => {
        const releaseFile = vi.fn();
        const releaseThumbnail = vi.fn();
        const resolveThumbnail = vi.fn(async (id: string) => ({
            url: `blob:https://note.example.com/thumb-${id}`,
            release: releaseThumbnail,
        }));
        const { root, viewer } = mount(video, { resolveAttachment: resolved(releaseFile), resolveThumbnail });
        viewer.setCapabilities({ attachments: true });
        await vi.waitFor(() =>
            expect(root.querySelector('video')?.getAttribute('poster')).toBe(
                'blob:https://note.example.com/thumb-vid-1',
            ),
        );
        expect(root.querySelector('video')!.getAttribute('src')).toBe('blob:https://note.example.com/vid-1');
        expect(resolveThumbnail.mock.calls).toEqual([['vid-1']]);
        expect(releaseThumbnail).not.toHaveBeenCalled();
        // 换一篇文档：图片的地址、视频的地址、视频的封面各释放一次
        viewer.setDocument(doc(paragraph(text('别的'))));
        expect(releaseFile).toHaveBeenCalledTimes(2);
        expect(releaseThumbnail).toHaveBeenCalledTimes(1);
    });

    test.each([
        ['Promise 被拒绝', () => Promise.reject(new Error('没有缩略图'))],
        [
            '同步抛错',
            () => {
                throw new Error('没有缩略图');
            },
        ],
    ])('取不到缩略图（%s）不影响播放：视频照常显示，只是没有封面', async (_title, resolveThumbnail) => {
        const { root, viewer } = mount(video, { resolveAttachment: resolved(), resolveThumbnail });
        viewer.setCapabilities({ attachments: true });
        await vi.waitFor(() => expect(root.querySelector('video')).not.toBeNull());
        // 等缩略图那一边的失败传回来
        await new Promise((resolve) => setTimeout(resolve, 0));
        const player = root.querySelector('video')!;
        expect(player.getAttribute('src')).toBe('blob:https://note.example.com/vid-1');
        expect(player.hasAttribute('poster')).toBe(false);
        expect(root.querySelector('.sn-media-video')!.textContent).not.toContain('附件加载失败');
    });

    test('宿主没有 resolveThumbnail：视频照常显示', async () => {
        const { root, viewer } = mount(video, { resolveAttachment: resolved() });
        viewer.setCapabilities({ attachments: true });
        await vi.waitFor(() => expect(root.querySelector('video')).not.toBeNull());
        expect(root.querySelector('video')!.hasAttribute('poster')).toBe(false);
    });

    test('缩略图回来之前节点已经重画：缩略图立刻释放，不留在手里', async () => {
        const releaseThumbnail = vi.fn();
        let deliver: (() => void) | undefined;
        const resolveThumbnail = vi.fn(
            (id: string) =>
                new Promise<{ url: string; release(): void }>((resolve) => {
                    deliver = () =>
                        resolve({ url: `blob:https://note.example.com/thumb-${id}`, release: releaseThumbnail });
                }),
        );
        const { root, viewer } = mount(video, { resolveAttachment: resolved(), resolveThumbnail });
        viewer.setCapabilities({ attachments: true });
        await vi.waitFor(() => expect(resolveThumbnail).toHaveBeenCalled());
        viewer.setCapabilities({ attachments: false });
        deliver!();
        await vi.waitFor(() => expect(releaseThumbnail).toHaveBeenCalledTimes(1));
        expect(root.querySelector('video')).toBeNull();
    });
});

describe('宿主', () => {
    test('点击链接交给宿主；没有宿主接管时保留浏览器的默认行为', () => {
        const linked = doc(paragraph(text('官网', { type: 'link', attrs: { href: 'https://example.com' } })));
        const openLink = vi.fn();
        const withHost = mount(linked, { openLink });
        const handled = new MouseEvent('click', { bubbles: true, cancelable: true });
        withHost.root.querySelector('a')!.dispatchEvent(handled);
        expect(openLink).toHaveBeenCalledWith('https://example.com');
        expect(handled.defaultPrevented).toBe(true);

        const withoutHost = mount(linked);
        const untouched = new MouseEvent('click', { bubbles: true, cancelable: true });
        withoutHost.root.querySelector('a')!.dispatchEvent(untouched);
        expect(untouched.defaultPrevented).toBe(false);
    });

    test('setTheme 切换根元素上的主题标记；销毁后不留下内容', () => {
        const { root, viewer } = mount(doc(paragraph(text('正文'))));
        expect(root.dataset.theme).toBe('light');
        viewer.setTheme('dark');
        expect(root.dataset.theme).toBe('dark');
        viewer.destroy();
        expect(root.children).toHaveLength(0);
        expect(root.classList.contains('sn-root')).toBe(false);
    });
});
