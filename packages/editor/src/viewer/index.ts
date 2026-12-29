// @securenote/editor/viewer：只读渲染器。
// 这个入口不引入 Tiptap 和 CodeMirror，分享页只加载它；公式、图表、代码高亮在文档里出现时才下载。
import { headingsOfDoc } from '../core/outline';
import { TEXT } from '../core/strings';
import type { Capabilities, DocNode, EditorHost, ExternalMediaPolicy, OutlineAccess, ThemeName } from '../core/types';
import { setRenderTheme } from './lazy';
import { MediaContext } from './media';
import { createDomOutline } from './outline';
import { renderNode } from './render';

export { MediaContext, type MediaAttrs } from './media';
export { renderNode, type RenderEnv } from './render';

/** 只读渲染器。目录（getOutline、scrollToHeading）在 setDocument 之后就有 */
export interface Viewer extends OutlineAccess {
    /** 显示一篇文档（文档 JSON）。不认识的节点显示占位文字 */
    setDocument(doc: DocNode): void;
    setTheme(theme: ThemeName): void;
    setExternalMedia(policy: ExternalMediaPolicy): void;
    /** 「点击后加载」策略下，一次加载这篇文档里的全部外部媒体 */
    loadExternalMedia(): void;
    setCapabilities(capabilities: Capabilities): void;
    destroy(): void;
}

/**
 * 根元素上的公共设置：类名、主题、链接点击。三种入口（只读、富文本、Markdown）共用。
 * shouldOpen 用来排除「点链接只是为了放光标」的情况（可编辑的富文本）。
 */
export function setupRoot(
    root: HTMLElement,
    host: () => EditorHost,
    shouldOpen: (anchor: Element) => boolean = () => true,
): () => void {
    root.classList.add('sn-root');
    if (!root.dataset.theme) root.dataset.theme = 'light';
    const onClick = (event: MouseEvent) => {
        const copy = event.target instanceof Element ? event.target.closest('.sn-code-copy') : null;
        if (copy instanceof HTMLElement && root.contains(copy)) {
            event.preventDefault();
            void copyCodeBlock(copy, host());
            return;
        }
        const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
        if (!target || !root.contains(target) || !shouldOpen(target)) return;
        const open = host().openLink;
        // 没有宿主接管时保留浏览器的默认行为（链接带 target="_blank" 和 noopener）
        if (!open) return;
        event.preventDefault();
        open.call(host(), target.getAttribute('href') ?? '');
    };
    root.addEventListener('click', onClick);
    return () => {
        root.removeEventListener('click', onClick);
        root.classList.remove('sn-root');
    };
}

/** 「复制」之后按钮上的字停留多久再换回来 */
const COPY_FEEDBACK_MS = 1500;
const copyTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

/** 复制代码块里的文字（只要代码，不带语言名和按钮），按钮上说一声成没成 */
async function copyCodeBlock(button: HTMLElement, host: EditorHost): Promise<void> {
    const text = button.closest('.sn-code')?.querySelector('pre > code')?.textContent ?? '';
    let ok = true;
    try {
        if (host.copyText) await host.copyText.call(host, text);
        else await navigator.clipboard.writeText(text);
    } catch {
        ok = false;
    }
    button.setAttribute('data-label', ok ? TEXT.code.copied : TEXT.code.failed);
    button.classList.toggle('sn-code-copied', ok);
    clearTimeout(copyTimers.get(button));
    copyTimers.set(
        button,
        setTimeout(() => {
            button.setAttribute('data-label', TEXT.code.copy);
            button.classList.remove('sn-code-copied');
        }, COPY_FEEDBACK_MS),
    );
}

export function createViewer(root: HTMLElement, host: EditorHost = {}): Viewer {
    const media = new MediaContext(() => host);
    const teardown = setupRoot(root, () => host);
    const content = document.createElement('div');
    content.className = 'sn-content';
    root.append(content);
    let current: DocNode | null = null;
    /** 目录第 i 项是第几个顶层节点；画出来的元素和顶层节点一一对应 */
    let headingBlocks: number[] = [];
    // 目录（规范第 6 节）：顶层的标题。正文在宿主的滚动区域里滚（分享页是整页，全屏阅读是阅读层）
    const outline = createDomOutline({
        host: () => host,
        content,
        element(index) {
            const block = headingBlocks[index];
            const node = block === undefined ? undefined : content.childNodes[block];
            return node instanceof Element ? node : null;
        },
    });

    const paint = () => {
        media.clear();
        content.replaceChildren(current ? renderNode(current, { media }) : '');
        media.notify();
    };

    return {
        setDocument(doc) {
            current = doc;
            media.reset();
            paint();
            const headings = headingsOfDoc(doc);
            headingBlocks = headings.blocks;
            outline.publish(headings.entries, true);
        },
        getOutline: () => outline.items(),
        scrollToHeading: (id) => outline.scrollTo(id),
        setTheme(theme) {
            root.dataset.theme = theme;
            setRenderTheme(theme, root);
        },
        setExternalMedia: (policy) => media.setPolicy(policy),
        loadExternalMedia: () => media.loadAll(),
        setCapabilities(capabilities) {
            // 先定下哪些种类不提供，再打开附件：反过来的话，这些附件会先被加载一次
            if ('blocked' in capabilities) media.setBlocked(capabilities.blocked ?? null);
            media.setAttachments(capabilities.attachments);
        },
        destroy() {
            outline.destroy();
            media.clear();
            content.remove();
            teardown();
        },
    };
}
