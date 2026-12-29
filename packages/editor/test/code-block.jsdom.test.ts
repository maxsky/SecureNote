// @vitest-environment jsdom
// 代码块的外壳（2026-12-14）：上面一条是语言名和「复制」，只读渲染器和富文本编辑器同一份 DOM；
// 点「复制」交给宿主的 copyText，没有时用浏览器的剪贴板；复制的只有代码，按钮上说一声成没成。
// 另外是语言的显示名和 .env、properties 这些按 ini 着色的别名。
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { DocNode } from '../src';
import { createViewer } from '../src/viewer';
import { codeLanguageLabel, highlightLanguage } from '../src/viewer/languages';
import { cleanupEditors, doc, docOf, mountRich, text } from './rich';

const codeBlock = (language: string | null, value: string): DocNode => ({
    type: 'codeBlock',
    attrs: { language },
    content: [text(value)],
});

const SOURCE = 'const a = 1;\nconsole.log(a);';

afterEach(() => {
    cleanupEditors();
    document.body.replaceChildren();
    vi.useRealTimers();
});

function mountViewer(host = {}) {
    const root = document.createElement('div');
    document.body.append(root);
    const viewer = createViewer(root, host);
    viewer.setDocument(doc(codeBlock('ts', SOURCE)));
    return root;
}

const button = (root: ParentNode) => root.querySelector<HTMLElement>('.sn-code-copy')!;
const click = async (el: HTMLElement) => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(el.getAttribute('data-label')).not.toBe('复制'));
};

describe('代码块的外壳', () => {
    test('只读渲染器：语言名、复制按钮在 data-label 里，代码的文字里不带它们', () => {
        const root = mountViewer();
        const block = root.querySelector('.sn-code')!;
        expect(block.querySelector('.sn-code-lang')!.getAttribute('data-label')).toBe('TypeScript');
        expect(button(block).getAttribute('data-label')).toBe('复制');
        expect(button(block).getAttribute('aria-label')).toBe('复制代码');
        expect(block.querySelector('pre > code')!.textContent).toBe(SOURCE);
        // 工具栏本身没有文字节点：选中整块复制时不会带上「TypeScript」「复制」
        expect(block.querySelector('.sn-code-bar')!.textContent).toBe('');
    });

    test('没写语言时不显示语言名', () => {
        const root = document.createElement('div');
        document.body.append(root);
        createViewer(root).setDocument(doc(codeBlock(null, 'x')));
        expect(root.querySelector('.sn-code-lang')!.getAttribute('data-label')).toBe('');
    });

    test('点「复制」交给宿主的 copyText，只复制代码；按钮说已复制，1.5 秒后换回来', async () => {
        const copyText = vi.fn();
        const root = mountViewer({ copyText });
        await click(button(root));
        expect(copyText).toHaveBeenCalledWith(SOURCE);
        expect(button(root).getAttribute('data-label')).toBe('已复制');
        expect(button(root).classList.contains('sn-code-copied')).toBe(true);
        await vi.waitFor(() => expect(button(root).getAttribute('data-label')).toBe('复制'), { timeout: 3000 });
    });

    test('没有宿主接管时用浏览器的剪贴板；失败时按钮说复制失败', async () => {
        const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
        const root = mountViewer();
        await click(button(root));
        expect(writeText).toHaveBeenCalledWith(SOURCE);
        expect(button(root).getAttribute('data-label')).toBe('已复制');

        const other = mountViewer();
        await click(button(other));
        expect(button(other).getAttribute('data-label')).toBe('复制失败');
        expect(button(other).classList.contains('sn-code-copied')).toBe(false);
    });

    test('富文本编辑器：同一个外壳，复制拿到的是当前的代码；改语言时语言名跟着变', async () => {
        const copyText = vi.fn();
        const { root, editor } = mountRich(doc(codeBlock('python', 'print(1)')), { copyText });
        expect(root.querySelector('.sn-code-lang')!.getAttribute('data-label')).toBe('Python');
        await click(button(root));
        expect(copyText).toHaveBeenCalledWith('print(1)');
        // 复制不改文档
        expect(await docOf(editor)).toEqual(doc(codeBlock('python', 'print(1)')));

        editor.setDocument({ format: 'rich', doc: doc(codeBlock('env', 'A=1')) });
        expect(root.querySelector('.sn-code-lang')!.getAttribute('data-label')).toBe('.env');
    });
});

describe('语言名和别名', () => {
    test.each([
        ['ts', 'TypeScript'],
        ['TSX', 'TSX'],
        ['py', 'Python'],
        ['html', 'HTML'],
        ['env', '.env'],
        ['.env', '.env'],
        ['properties', 'Properties'],
        ['  sql ', 'SQL'],
        ['haskell', 'haskell'],
        ['', ''],
    ])('%s 显示成 %s', (language, label) => {
        expect(codeLanguageLabel(language)).toBe(label);
    });

    test('不是字符串时为空，太长的截到 24 个字符', () => {
        expect(codeLanguageLabel(null)).toBe('');
        expect(codeLanguageLabel('x'.repeat(40))).toBe('x'.repeat(24));
    });

    test.each(['env', 'dotenv', '.env', 'properties', 'cfg', 'conf', 'toml'])('%s 按 ini 着色', (alias) => {
        expect(highlightLanguage(alias)).toBe('ini');
    });
});
