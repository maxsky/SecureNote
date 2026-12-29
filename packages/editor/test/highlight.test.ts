// @vitest-environment node
// 代码高亮（docs/13-editor-spec.md 第 9 节）：只打包二十来种语言，其余按纯文本显示。
import { describe, expect, test } from 'vitest';

import { editorLowlight, lowlight } from '../src/viewer/highlight';
import { HIGHLIGHT_LANGUAGES, highlightLanguage } from '../src/viewer/languages';

describe('语言列表', () => {
    test('名字列表与实际打包的语法定义一致', () => {
        // languages.ts 只有名字（只读渲染器靠它决定要不要下载高亮的代码），highlight.ts 里是语法定义
        expect(Object.keys(HIGHLIGHT_LANGUAGES).sort()).toEqual(lowlight.listLanguages().sort());
    });

    test('大约二十种', () => {
        const count = Object.keys(HIGHLIGHT_LANGUAGES).length;
        expect(count).toBeGreaterThanOrEqual(18);
        expect(count).toBeLessThanOrEqual(26);
    });

    test('别名不重复，也不与语言名冲突', () => {
        const names = Object.keys(HIGHLIGHT_LANGUAGES);
        const aliases = Object.values(HIGHLIGHT_LANGUAGES).flat();
        expect(new Set(aliases).size).toBe(aliases.length);
        expect(aliases.filter((alias) => names.includes(alias))).toEqual([]);
    });

    test('语言标记不区分大小写，认别名；不在列表里的返回 null', () => {
        expect(highlightLanguage('typescript')).toBe('typescript');
        expect(highlightLanguage('TS')).toBe('typescript');
        expect(highlightLanguage(' js ')).toBe('javascript');
        expect(highlightLanguage('html')).toBe('xml');
        expect(highlightLanguage('sh')).toBe('bash');
        for (const unknown of ['mermaid', 'brainfuck', '', null, undefined, 42]) {
            expect(highlightLanguage(unknown), String(unknown)).toBeNull();
        }
    });
});

describe('交给富文本编辑器的 lowlight', () => {
    const flatten = (node: { value?: string; children?: unknown[] }): string =>
        node.value ?? (node.children ?? []).map((child) => flatten(child as never)).join('');

    test('每种语言和每个别名都能高亮，而且不改动代码的文字', () => {
        const code = 'const a = 1; // 注释\nfunction f() { return "x"; }';
        for (const name of [...Object.keys(HIGHLIGHT_LANGUAGES), ...Object.values(HIGHLIGHT_LANGUAGES).flat()]) {
            expect(editorLowlight.registered(name), name).toBe(true);
            expect(flatten(editorLowlight.highlight(name, code)), name).toBe(code);
        }
    });

    test('没有语言标记或语言不在列表里时不做自动识别，按纯文本显示', () => {
        const code = 'SELECT * FROM notes WHERE id = 1;';
        expect(editorLowlight.registered('brainfuck')).toBe(false);
        expect(editorLowlight.highlightAuto(code)).toEqual({ type: 'root', children: [{ type: 'text', value: code }] });
    });
});
