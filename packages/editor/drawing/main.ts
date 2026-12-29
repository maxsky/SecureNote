// 桌面版的画图页（docs/25-desktop-client.md 第 5 节）：Mermaid 图表，和 SwiftMath 画不了的公式。
// 由小进程（apps/desktop/macos/Sources/Drawing）打开，画好后它把 #out 那一块存成 PDF 交回去。
import './drawing.css';

import { renderDiagram, renderMath, setRenderTheme } from '../src/viewer/lazy';

interface Job {
    kind: 'diagram' | 'math' | 'block-math';
    source: string;
    dark: boolean;
    /** 正文的字号，公式用 */
    fontSize: number;
}

interface Drawn {
    error?: string;
    /** 引擎的原文，悬停时看 */
    detail?: string;
    x: number;
    y: number;
    width: number;
    height: number;
    /** 公式的基线离上边多远 */
    baseline: number;
}

const NOTHING = { x: 0, y: 0, width: 0, height: 0, baseline: 0 };

async function draw({ kind, source, dark, fontSize }: Job): Promise<Drawn> {
    const out = document.getElementById('out')!;
    out.replaceChildren();
    out.removeAttribute('class');
    document.body.classList.toggle('dark', dark);
    out.style.fontSize = `${fontSize}px`;
    out.classList.toggle('diagram', kind === 'diagram');
    let probe: HTMLElement | null = null;
    let picture: Element = out;
    if (kind === 'diagram') {
        setRenderTheme(dark ? 'dark' : 'light');
        const { error } = await renderDiagram(out, source);
        if (error) return { ...NOTHING, error };
        picture = out.querySelector('svg') ?? out;
    } else {
        const math = document.createElement('span');
        probe = document.createElement('span');
        probe.className = 'baseline';
        out.append(math, probe);
        const { error, detail } = await renderMath(math, source, kind === 'block-math');
        if (error) return { ...NOTHING, error, detail };
    }
    // 用到的字体是排版时才开始载的
    out.getBoundingClientRect();
    await document.fonts.ready;
    const { x, y, width, height } = picture.getBoundingClientRect();
    return { x, y, width, height, baseline: probe ? probe.getBoundingClientRect().bottom - y : height };
}

Object.assign(globalThis, { snDraw: draw });
