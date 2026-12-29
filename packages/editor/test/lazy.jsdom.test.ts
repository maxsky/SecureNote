// @vitest-environment jsdom
// 公式与图表的渲染入口：规模上限，以及 KaTeX 在「按不可信输入」配置下的行为（docs/13-editor-spec.md 4.5 节）。
// 这里用的是真正的 KaTeX（它不依赖布局，jsdom 里能跑）。Mermaid 需要真实的浏览器，
// 它的安全配置在 e2e/viewer.spec.ts 里验证。
import { describe, expect, test } from 'vitest';

import { KATEX_OPTIONS, RENDER_LIMITS, renderDiagram, renderMath } from '../src/viewer/lazy';

const render = async (latex: string, display = false) => {
    const el = document.createElement(display ? 'div' : 'span');
    el.textContent = latex;
    const result = await renderMath(el, latex, display);
    return { el, result };
};

describe('KaTeX 的配置', () => {
    test('关闭 trust，限制宏展开次数和元素尺寸', () => {
        expect(KATEX_OPTIONS.trust).toBe(false);
        expect(KATEX_OPTIONS.maxExpand).toBe(1000);
        expect(KATEX_OPTIONS.maxSize).toBe(50);
    });

    test('普通公式渲染成功', async () => {
        const { el, result } = await render('\\frac{a}{b} + x^2');
        expect(result).toEqual({ ok: true, error: null });
        expect(el.querySelector('.katex')).not.toBeNull();
        expect(el.classList.contains('sn-render-error')).toBe(false);
    });

    test.each([
        ['\\href{javascript:alert(1)}{x}'],
        ['\\href{https://example.com}{x}'],
        ['\\url{javascript:alert(1)}'],
        ['\\includegraphics[height=1em]{https://evil.example.com/track.png}'],
        ['\\htmlClass{evil}{x}'],
        ['\\htmlId{evil}{x}'],
        ['\\htmlStyle{position:fixed;top:0}{x}'],
        ['\\htmlData{evil=1}{x}'],
    ])('能引入外部资源或改页面的命令无效：%s', async (latex) => {
        const { el } = await render(latex);
        expect(el.querySelectorAll('a, img')).toHaveLength(0);
        expect(el.querySelectorAll('.evil, #evil, [data-evil]')).toHaveLength(0);
        expect(
            [...el.querySelectorAll('[style]')].some((node) =>
                /position\s*:\s*fixed/.test(node.getAttribute('style')!),
            ),
        ).toBe(false);
    });

    test('公式里的标签只是文字', async () => {
        const { el } = await render('\\text{<script>alert(1)</script><img src=x onerror=alert(1)>}');
        expect(el.querySelectorAll('script, img')).toHaveLength(0);
        expect(el.textContent).toContain('<script>alert(1)</script>');
    });

    test.each([
        ['无限递归', '\\def\\x{\\x}\\x'],
        ['指数展开', '\\def\\a{\\a\\a}\\a'],
        ['互相递归', '\\def\\a{\\b}\\def\\b{\\a}\\a'],
    ])('恶意的宏很快报错，不会卡死页面：%s', async (_title, latex) => {
        const started = performance.now();
        const { el, result } = await render(latex);
        expect(performance.now() - started).toBeLessThan(2000);
        expect(result.ok).toBe(false);
        expect(result.error).toBe('宏展开的次数太多');
        expect(el.classList.contains('sn-render-error')).toBe(true);
    });

    test('一个公式里定义的宏不会泄漏到另一个公式', async () => {
        await render('\\gdef\\leaked{LEAKED}');
        const { result } = await render('\\leaked');
        expect(result.ok).toBe(false);
    });

    test('语法错误：在公式的位置显示源码和一句短话，引擎的原文在悬停提示里', async () => {
        const { el, result } = await render('\\frac{a}{');
        expect(result.ok).toBe(false);
        expect(el.querySelector('code')!.textContent).toBe('\\frac{a}{');
        const note = el.querySelector<HTMLElement>('.sn-render-error-message')!;
        expect(note.textContent).toBe('少了 }');
        expect(note.title).toMatch(/^Expected '}'|^Unexpected end of input/);
        // 改对之后恢复正常
        expect((await renderMath(el, '\\frac{a}{b}', false)).ok).toBe(true);
        expect(el.classList.contains('sn-render-error')).toBe(false);
        expect(el.querySelector('.katex')).not.toBeNull();
    });
});

describe('公式的报错说人话', () => {
    test.each([
        ["\\sideset{}{'}\\sum", '不支持 \\sideset'],
        ['\\begin{foo}x\\end{foo}', '不支持环境 foo'],
        ['\\begin{matrix}x\\end{pmatrix}', '\\begin{matrix} 和 \\end{pmatrix} 对不上'],
        ['\\frac{a}{b}}', '多了 }'],
        ['\\left( x', '少了 \\right'],
        ['x^', '^ 后面少了内容'],
        ['\\sqrt', '\\sqrt 后面少了内容'],
        ['x^2^3', '连着两个上标或下标，用 {} 分开'],
        ['\\text{\\frac12}', '\\frac 不能放在文字里'],
        ['\\color{nope!}x', '颜色写错了：nope!'],
        ['\\href{https://a.example}{x}', '公式里不能放链接'],
        ['1 + \\url{https://a.example}', '公式里不能放链接'],
        ['\\includegraphics{https://a.example/x.png}', '公式里不能放图片'],
        ['\\htmlClass{a}{x}', '不支持 \\htmlClass'],
        ['x \\rule{1foo}{1em}', '第 8 个字符附近写错了'],
    ])('%s → %s', async (latex, message) => {
        const { el, result } = await render(latex);
        expect(result.error).toBe(message);
        expect(result.detail).toBeTruthy();
        // 原文里逐字加的下划线不带出来
        expect(result.detail).not.toMatch(/\u0332/);
        expect(el.querySelector('code')!.textContent).toBe(latex);
        expect(el.querySelector('.katex')).toBeNull();
    });

    test('很长的命令截短，不把一行撑开', async () => {
        const { result } = await render(`\\${'a'.repeat(200)}`);
        expect(result.error!.length).toBeLessThan(40);
    });
});

describe('规模上限', () => {
    test('公式过长或为空时不渲染', async () => {
        const long = await render(`${'x+'.repeat(RENDER_LIMITS.latexLength / 2)}x`);
        expect(long.result).toEqual({ ok: false, error: '公式过长' });
        expect(long.el.textContent).toContain('公式过长');
        expect(long.el.querySelector('.katex')).toBeNull();
        const empty = await render('  ');
        expect(empty.result.ok).toBe(false);
        expect(empty.el.textContent).toBe('空公式');
    });

    test('图表源码过长或为空时不交给 Mermaid', async () => {
        const view = document.createElement('div');
        const long = `flowchart TD\n${'  A --> B\n'.repeat(RENDER_LIMITS.diagramLength / 10 + 10)}`;
        expect(await renderDiagram(view, long)).toEqual({ ok: false, error: '图表源码过长' });
        expect(view.querySelector('.sn-diagram-error')!.textContent).toBe('图表源码过长');
        expect(view.classList.contains('sn-diagram-ready')).toBe(false);
        expect(await renderDiagram(view, '   ')).toEqual({ ok: false, error: '空图表' });
    });
});
