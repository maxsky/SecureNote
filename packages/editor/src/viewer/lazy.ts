// KaTeX 和 Mermaid 的按需加载，以及「按不可信输入」的配置（docs/13-editor-spec.md 4.5 节）。
//
// 两个库只在这个文件的 import() 里出现：文档里没有公式或图表时，它们的代码不会被下载。
// 公式和图表的源码来自笔记内容（包括粘贴进来的、别人分享的），一律按不可信输入处理。

// 下面要 import 一个样式文件。这个包以源码的形式被 Web 应用引用，由对方的 TypeScript 配置检查；
// 那边不一定全局引入了 Vite 的类型声明，所以在这里自己引用
/// <reference types="vite/client" />
import { hasSmartPunctuation } from '../core/smart-punctuation';
import { TEXT } from '../core/strings';
import type { ThemeName } from '../core/types';
import { cssLoadsExternal, diagramLoadsExternal } from './diagram-guard';
import { describeBlocked, describeMathError } from './math-error';

export const KATEX_OPTIONS = {
    throwOnError: true, // 自己捕获，显示错误信息
    trust: false, // 禁止 \href \url \includegraphics \htmlClass \htmlId \htmlStyle \htmlData
    strict: 'ignore',
    maxExpand: 1000, // 宏展开次数上限，防止恶意公式卡死页面。这是 KaTeX 的默认值，显式写出来以免被改成 Infinity
    maxSize: 50, // 元素最大尺寸（em），防止 \rule{9999em}{9999em} 盖住页面
    output: 'htmlAndMathml',
} as const;

/** KaTeX 没有总耗时上限、Mermaid 的布局耗时随规模增长，所以在调用之前先卡住输入的规模 */
export const RENDER_LIMITS = {
    latexLength: 10_000,
    diagramLength: 20_000,
    diagramEdges: 500,
} as const;

export interface RenderResult {
    ok: boolean;
    error: string | null;
    /** 公式：引擎的原文，悬停时看 */
    detail?: string;
}

type Katex = typeof import('katex').default;
type Mermaid = typeof import('mermaid').default;

let katexPromise: Promise<Katex> | null = null;

export function loadKatex(): Promise<Katex> {
    // 样式表里的字体地址都指向本站的打包产物，不引用任何外部地址
    katexPromise ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(
        ([module]) => module.default,
    );
    return katexPromise;
}

/**
 * 同一个元素上可能先后发起几次异步渲染（连续修改公式时）。
 * 每次渲染先领一个号，完成时发现号已经过期就放弃，不让旧结果盖住新结果。
 */
const tickets = new WeakMap<HTMLElement, number>();
function claim(el: HTMLElement): () => boolean {
    const ticket = (tickets.get(el) ?? 0) + 1;
    tickets.set(el, ticket);
    return () => tickets.get(el) === ticket;
}

const messageOf = (error: unknown) => String((error as Error)?.message ?? error);

/** 在公式的位置显示源码和错误信息。全部用 textContent：错误信息里可能带着用户输入 */
function showMathError(
    el: HTMLElement,
    source: string,
    { message, detail }: { message: string; detail?: string },
): RenderResult {
    const code = document.createElement('code');
    code.textContent = source;
    const note = document.createElement('span');
    note.className = 'sn-render-error-message';
    note.textContent = message;
    if (detail) code.title = note.title = detail;
    el.replaceChildren(code, note);
    el.classList.add('sn-render-error');
    return { ok: false, error: message, ...(detail ? { detail } : {}) };
}

/** 把公式渲染进 el。库还没加载完时 el 里保持调用方放进去的内容（通常是源码） */
export async function renderMath(el: HTMLElement, latex: string, displayMode: boolean): Promise<RenderResult> {
    const current = claim(el);
    if (!latex.trim()) {
        return showMathError(el, '', { message: TEXT.mathEmpty });
    }
    if (latex.length > RENDER_LIMITS.latexLength) {
        return showMathError(el, `${latex.slice(0, 200)}…`, { message: TEXT.mathTooLong });
    }
    try {
        const katex = await loadKatex();
        if (!current()) return { ok: false, error: 'stale' };
        // 一律不放行，只记下是哪个命令：KaTeX 自己只把命令名标红，看不出原因
        let blocked: string | null = null;
        const trust = ({ command }: { command: string }) => {
            blocked ??= command;
            return KATEX_OPTIONS.trust;
        };
        katex.render(latex, el, { ...KATEX_OPTIONS, trust, displayMode });
        if (blocked) return showMathError(el, latex, describeBlocked(blocked));
        el.classList.remove('sn-render-error');
        return { ok: true, error: null };
    } catch (error) {
        if (!current()) return { ok: false, error: 'stale' };
        return showMathError(el, latex, describeMathError(error));
    }
}

// ---------------------------------------------------------------------------
// Mermaid
// ---------------------------------------------------------------------------

let theme: ThemeName = 'light';
let mermaidPromise: Promise<Mermaid> | null = null;
let configuredTheme: ThemeName | null = null;

function mermaidConfig(): Parameters<Mermaid['initialize']>[0] {
    return {
        startOnLoad: false,
        // 禁用点击回调和脚本
        securityLevel: 'strict',
        // 标签文字画成 SVG 文本，不解析为 HTML。只设 strict 是不够的：标签里的
        // <img src="https://…"> 仍然会在渲染时发出请求，绕过外部媒体「点击后加载」的设置
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        // 关掉了 HTML 标签，仍有几处按 HTML 画：带 $$公式$$ 的文字（时序图、类图）、架构图的图标文字。
        // 放进页面之前先去掉会加载资源的标签和属性
        dompurifyConfig: {
            FORBID_TAGS: ['style', 'image', 'feimage'],
            FORBID_ATTR: ['src', 'srcset', 'poster', 'background'],
        },
        // 默认的 ELK 布局引擎一张最简单的流程图要多下载约 1.4 MB
        layout: 'dagre',
        maxTextSize: RENDER_LIMITS.diagramLength,
        maxEdges: RENDER_LIMITS.diagramEdges,
        // 出错时不要往 body 里插错误图，错误由我们自己显示
        suppressErrorRendering: true,
        theme: theme === 'dark' ? 'dark' : 'default',
        fontFamily: 'system-ui, sans-serif',
        // 图表源码里的初始化指令（%%{init: …}%%）和 front matter 不允许改这些键。
        // Mermaid 按键名在任意层级上过滤，所以 flowchart.htmlLabels 也在其中
        secure: [
            'secure',
            'securityLevel',
            'startOnLoad',
            'maxTextSize',
            'maxEdges',
            'suppressErrorRendering',
            'htmlLabels',
            'layout',
            'dompurifyConfig',
        ],
    };
}

export function loadMermaid(): Promise<Mermaid> {
    mermaidPromise ??= import('mermaid').then((module) => module.default);
    return mermaidPromise.then((mermaid) => {
        if (configuredTheme !== theme) {
            mermaid.initialize(mermaidConfig());
            configuredTheme = theme;
        }
        return mermaid;
    });
}

/**
 * 渲染结果插入页面之前再清理一遍：在不会发起请求的 <template> 里解析，去掉图片、外链等元素。
 * 源码查过（diagram-guard.ts）、又关掉了 HTML 标签，正常情况下这里什么都删不到，留着是为了在 Mermaid 升级改变默认行为时
 * 多一道防线。
 */
function sanitizeSvg(svg: string): DocumentFragment {
    const template = document.createElement('template');
    template.innerHTML = svg;
    const banned =
        'img, image, picture, source, video, audio, iframe, object, embed, script, link, meta, base, form, input, button, foreignObject';
    for (const element of template.content.querySelectorAll(banned)) element.remove();
    // 图里的链接一律去掉地址：不让 SVG 里的 <a> 直接导航
    for (const anchor of template.content.querySelectorAll('a')) {
        for (const name of ['href', 'xlink:href', 'target']) anchor.removeAttribute(name);
    }
    for (const element of template.content.querySelectorAll('*')) {
        if (element.localName === 'style' && cssLoadsExternal(element.textContent ?? '')) element.remove();
        for (const { name, value } of [...element.attributes]) {
            if (cssLoadsExternal(value)) element.removeAttribute(name);
        }
    }
    return template.content;
}

/** 每个图表容器当前的源码，主题切换后据此重画 */
const diagramSources = new WeakMap<HTMLElement, string>();
let diagramSeq = 0;

function child(parent: HTMLElement, className: string): HTMLElement {
    let el = parent.querySelector<HTMLElement>(`:scope > .${className}`);
    if (!el) {
        el = document.createElement('div');
        el.className = className;
        parent.append(el);
    }
    return el;
}

/**
 * 把图表画进 view（里面有两个子元素：图和错误信息）。
 * 语法错误时保留上一次成功的图，只更新错误信息；成功后给 view 加上 sn-diagram-ready。
 */
export async function renderDiagram(view: HTMLElement, code: string): Promise<RenderResult> {
    const current = claim(view);
    const picture = child(view, 'sn-diagram-svg');
    const note = child(view, 'sn-diagram-error');
    diagramSources.set(view, code);

    const fail = (message: string): RenderResult => {
        note.textContent = message;
        view.classList.add('sn-render-error');
        return { ok: false, error: message };
    };
    if (!code.trim()) return fail(TEXT.diagramEmpty);
    if (code.length > RENDER_LIMITS.diagramLength) return fail(TEXT.diagramTooLong);
    if (diagramLoadsExternal(code)) return fail(TEXT.diagramExternal);

    const id = `sn-diagram-${(diagramSeq += 1)}`;
    try {
        const mermaid = await loadMermaid();
        const { svg } = await mermaid.render(id, code);
        if (!current()) return { ok: false, error: 'stale' };
        picture.replaceChildren(sanitizeSvg(svg));
        note.textContent = '';
        view.classList.remove('sn-render-error');
        view.classList.add('sn-diagram-ready');
        return { ok: true, error: null };
    } catch (error) {
        // 出错时 Mermaid 可能在 body 里留下量尺寸用的临时元素
        document.getElementById(id)?.remove();
        document.getElementById(`d${id}`)?.remove();
        if (!current()) return { ok: false, error: 'stale' };
        // 源码里有弯引号、长破折号：多半是 iPhone 的智能标点改的（以前写的、粘贴进来的），告诉用户怎么回事
        const message = messageOf(error);
        return fail(hasSmartPunctuation(code) ? `${message}\n${TEXT.diagramSmartPunctuation}` : message);
    }
}

/** 明暗主题。图表的配色是渲染时定下的，切换后要把 root 里已经画好的图重画一遍 */
export function setRenderTheme(next: ThemeName, root?: HTMLElement) {
    theme = next;
    if (!root || !mermaidPromise) return;
    for (const view of root.querySelectorAll<HTMLElement>('.sn-diagram-view')) {
        const code = diagramSources.get(view);
        if (code !== undefined) void renderDiagram(view, code);
    }
}
