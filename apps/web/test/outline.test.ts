// 目录、全屏阅读、专注编辑（D49）里不依赖页面的部分：目录怎么摆、阅读层的流程、Esc 归谁。
import type { DocNode } from '@securenote/editor';
import { describe, expect, it, vi } from 'vitest';
import {
    BODY_MAX_WIDTH_PX,
    centeredBodyStyle,
    centeredTitleStyle,
    normalizeFocusBodyWidth,
} from '../app/features/notes/core/body-width';
import { isLeavingEscape } from '../app/features/notes/core/escape';
import {
    createReadingLayer,
    FULLSCREEN_ESC_GRACE_MS,
    type FullscreenPort,
    readingMediaPolicy,
    toReadingDocument,
} from '../app/features/notes/core/reading-layer';
import { outlineRows } from '../app/utils/helper/outline';

describe('outlineRows', () => {
    it('没有标题时是空的', () => {
        expect(outlineRows([], '（空标题）')).toEqual([]);
    });

    it('从这篇里最高的一级算缩进：只有二级、三级时二级不缩进', () => {
        const rows = outlineRows(
            [
                { id: 'h0', level: 2, text: '概述' },
                { id: 'h1', level: 3, text: '细节' },
                { id: 'h2', level: 2, text: '结论' },
            ],
            '（空标题）',
        );
        expect(rows.map((row) => [row.id, row.depth])).toEqual([
            ['h0', 0],
            ['h1', 1],
            ['h2', 0],
        ]);
    });

    it('跳级照实缩进', () => {
        const rows = outlineRows(
            [
                { id: 'h0', level: 1, text: '一' },
                { id: 'h1', level: 4, text: '四' },
            ],
            '-',
        );
        expect(rows.map((row) => row.depth)).toEqual([0, 3]);
    });

    it('空标题显示占位、标成空的；首尾空白去掉', () => {
        const rows = outlineRows(
            [
                { id: 'h0', level: 1, text: '' },
                { id: 'h1', level: 1, text: '   ' },
                { id: 'h2', level: 1, text: '  标题  ' },
            ],
            '（空标题）',
        );
        expect(rows.map((row) => [row.label, row.empty])).toEqual([
            ['（空标题）', true],
            ['（空标题）', true],
            ['标题', false],
        ]);
    });
});

describe('专注编辑的正文宽度', () => {
    it('存着的值认不出来时按限宽居中', () => {
        expect(normalizeFocusBodyWidth('full')).toBe('full');
        expect(normalizeFocusBodyWidth('centered')).toBe('centered');
        for (const value of [null, undefined, '', 'FULL', 'wide', 1, true]) {
            expect(normalizeFocusBodyWidth(value)).toBe('centered');
        }
    });

    it('限宽居中和全屏阅读一样宽；Markdown 分栏时两栏各一份', () => {
        expect(BODY_MAX_WIDTH_PX).toBe(760);
        expect(centeredBodyStyle(1)).toEqual({ width: '100%', maxWidth: '760px', marginInline: 'auto' });
        expect(centeredBodyStyle(2).maxWidth).toBe('1520px');
    });

    it('标题和正文的字左边对齐：栏居中再往里 16 像素，右边有目录栏时扣掉它；标题框不超出那一栏的字', () => {
        expect(centeredTitleStyle(1, 0)).toEqual({
            row: { paddingLeft: 'max(16px, calc((100% - 760px) / 2 + 16px))' },
            title: { maxWidth: '728px', marginRight: 'auto' },
        });
        expect(centeredTitleStyle(1, 240).row.paddingLeft).toBe('max(16px, calc((100% - 1000px) / 2 + 16px))');
        expect(centeredTitleStyle(2, 0).title.maxWidth).toBe('1488px');
    });
});

describe('readingMediaPolicy', () => {
    it('点击后加载、编辑页上「全部加载」过：阅读层里直接加载', () => {
        expect(readingMediaPolicy('click', true)).toBe('always');
    });

    it('没点过的、别的设置：照设置', () => {
        expect(readingMediaPolicy('click', false)).toBe('click');
        expect(readingMediaPolicy('always', false)).toBe('always');
        expect(readingMediaPolicy('always', true)).toBe('always');
        // 安全加载：点过「全部加载」也不能变成直连，视频、音频由阅读层另外加载
        expect(readingMediaPolicy('proxy', true)).toBe('proxy');
        expect(readingMediaPolicy('proxy', false)).toBe('proxy');
        // 设成不加载时编辑页没有「全部加载」；万一记着，也不放行
        expect(readingMediaPolicy('never', true)).toBe('never');
    });
});

describe('isLeavingEscape', () => {
    const key = (init: Omit<Partial<KeyboardEvent>, 'target'> & { target?: unknown } = {}) =>
        ({
            key: 'Escape',
            defaultPrevented: false,
            isComposing: false,
            altKey: false,
            ctrlKey: false,
            metaKey: false,
            shiftKey: false,
            target: null,
            ...init,
        }) as unknown as KeyboardEvent;
    const none = () => false;

    it('单独按下的 Esc', () => {
        expect(isLeavingEscape(key(), none)).toBe(true);
    });

    it('别的键、带修饰键、输入法选字中的都不算', () => {
        expect(isLeavingEscape(key({ key: 'Enter' }), none)).toBe(false);
        expect(isLeavingEscape(key({ shiftKey: true }), none)).toBe(false);
        expect(isLeavingEscape(key({ isComposing: true }), none)).toBe(false);
    });

    it('富文本编辑器对 Esc 调用过 preventDefault 也照样算（它对每一下 Esc 都这样做）', () => {
        expect(isLeavingEscape(key({ defaultPrevented: true }), none)).toBe(true);
    });

    it('对话框、菜单开着时让给它们', () => {
        expect(isLeavingEscape(key(), () => true)).toBe(false);
    });

    it('在编辑器自己的浮层（链接、公式）里按的让给它们', () => {
        const target = { closest: (selector: string) => (selector === '.sn-popover' ? {} : null) };
        expect(isLeavingEscape(key({ target }), none)).toBe(false);
        const outside = { closest: () => null };
        expect(isLeavingEscape(key({ target: outside }), none)).toBe(true);
    });
});

describe('toReadingDocument', () => {
    it('富文本直接用编辑器的文档', async () => {
        const doc: DocNode = { type: 'doc', content: [{ type: 'paragraph' }] };
        expect(await toReadingDocument({ format: 'rich', doc })).toBe(doc);
    });

    it('Markdown 解析成同样的文档结构（和分享页一样）', async () => {
        const doc = await toReadingDocument({ format: 'markdown', markdown: '# 标题\n\n正文' });
        expect(doc.type).toBe('doc');
        expect(doc.content?.[0]).toMatchObject({ type: 'heading', attrs: { level: 1 } });
    });
});

/** 一个假的浏览器全屏：记下调用的顺序，进出由测试控制 */
function fakeScreen() {
    const state = { active: false, calls: [] as string[], refuse: false };
    const port: FullscreenPort = {
        active: () => state.active,
        enter: async () => {
            state.calls.push('enter');
            if (state.refuse) throw new Error('denied');
            state.active = true;
        },
        exit: async () => {
            state.calls.push('exit');
            state.active = false;
        },
    };
    return { state, port };
}

const DOC: DocNode = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '正文' }] }] };

function setup(read: () => Promise<DocNode> = async () => DOC) {
    const screen = fakeScreen();
    let now = 10_000;
    const layer = createReadingLayer({ read, fullscreen: screen.port, now: () => now });
    return {
        layer,
        screen,
        advance: (ms: number) => {
            now += ms;
        },
    };
}

describe('createReadingLayer', () => {
    it('打开：先是载入中，读到内容后显示', async () => {
        const { layer } = setup();
        const opening = layer.open();
        expect(layer.phase.value).toBe('loading');
        await opening;
        expect(layer.phase.value).toBe('ready');
        expect(layer.doc.value).toBe(DOC);
    });

    it('读不出来时说明，重试后显示', async () => {
        const read = vi.fn<() => Promise<DocNode>>().mockRejectedValueOnce(new Error('gone')).mockResolvedValue(DOC);
        const { layer } = setup(read);
        await layer.open();
        expect(layer.phase.value).toBe('failed');
        await layer.retry();
        expect(layer.phase.value).toBe('ready');
    });

    it('关掉以后，慢的读取回来也不再显示', async () => {
        let resolve: (doc: DocNode) => void = () => undefined;
        const { layer } = setup(() => new Promise((done) => (resolve = done)));
        const opening = layer.open();
        layer.close();
        resolve(DOC);
        await opening;
        expect(layer.phase.value).toBe('closed');
        expect(layer.doc.value).toBeNull();
    });

    it('窗口内按 Esc：关掉', async () => {
        const { layer } = setup();
        await layer.open();
        expect(layer.escape()).toBe(true);
        expect(layer.phase.value).toBe('closed');
        expect(layer.doc.value).toBeNull();
    });

    it('铺满屏幕时按 Esc：回到窗口内，阅读层还开着', async () => {
        const { layer, screen } = setup();
        await layer.open();
        await layer.toggleFullscreen();
        expect(screen.state.active).toBe(true);
        expect(layer.escape()).toBe(true);
        expect(screen.state.active).toBe(false);
        expect(layer.phase.value).toBe('ready');
    });

    it('浏览器自己用 Esc 退出全屏后又把这一下交给页面：不关；过一会儿再按才关', async () => {
        const { layer, screen, advance } = setup();
        await layer.open();
        await layer.toggleFullscreen();
        // 浏览器先退出了全屏（页面收到状态变化），紧接着同一下 Esc 到了页面
        screen.state.active = false;
        layer.fullscreenChanged(false);
        advance(50);
        layer.escape();
        expect(layer.phase.value).toBe('ready');
        advance(FULLSCREEN_ESC_GRACE_MS);
        layer.escape();
        expect(layer.phase.value).toBe('closed');
    });

    it('页面自己退出的全屏（页面收到了 Esc、点了按钮）没有宽限：紧接着再按 Esc 就关', async () => {
        const { layer, screen, advance } = setup();
        await layer.open();
        await layer.toggleFullscreen();
        layer.escape();
        layer.fullscreenChanged(screen.state.active);
        expect(screen.state.active).toBe(false);
        advance(50);
        layer.escape();
        expect(layer.phase.value).toBe('closed');
    });

    it('关掉时先退出铺满屏幕，再把内容拿掉', async () => {
        const { layer, screen } = setup();
        await layer.open();
        await layer.toggleFullscreen();
        let docWhenExiting: DocNode | null | undefined;
        const exit = screen.port.exit;
        screen.port.exit = async () => {
            docWhenExiting = layer.doc.value;
            await exit();
        };
        layer.close();
        expect(docWhenExiting).toBe(DOC);
        expect(screen.state.calls).toEqual(['enter', 'exit']);
        expect(layer.doc.value).toBeNull();
    });

    it('浏览器拒绝全屏时留在窗口内', async () => {
        const { layer, screen } = setup();
        await layer.open();
        screen.state.refuse = true;
        await layer.toggleFullscreen();
        expect(screen.state.active).toBe(false);
        expect(layer.phase.value).toBe('ready');
    });

    it('关着时 Esc、全屏切换都不做事', async () => {
        const { layer, screen } = setup();
        expect(layer.escape()).toBe(false);
        await layer.toggleFullscreen();
        expect(screen.state.calls).toEqual([]);
    });
});
