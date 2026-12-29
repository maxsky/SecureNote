// 编辑区内部的几个浮层：链接编辑、表格的行列操作、公式的源码编辑。
// 编辑器包不依赖任何 UI 库，这些都用最简单的原生元素实现；工具栏由宿主实现，不在这里。
import { type Editor, findParentNode } from '@tiptap/core';

import { isAllowedLinkHref } from '../core/media-kind';
import { SmartPunctuationGuard, undoSmartPunctuationAtCaret } from '../core/smart-punctuation';
import { TEXT } from '../core/strings';
import type { CommandName, EditorHost } from '../core/types';

function element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs: Record<string, string> = {},
    children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    el.append(...children);
    return el;
}

/** 浮层所在的那一层：盖在编辑区上面，自己不接收鼠标事件，里面的浮层接收 */
export function createOverlay(root: HTMLElement): HTMLElement {
    const overlay = element('div', { class: 'sn-overlay' });
    root.append(overlay);
    return overlay;
}

interface Rect {
    left: number;
    top: number;
    bottom: number;
}

/** 把浮层放到某个矩形（视口坐标）的上方或下方，并且不超出编辑区的左右边界 */
function place(overlay: HTMLElement, popover: HTMLElement, rect: Rect, where: 'above' | 'below') {
    const origin = overlay.getBoundingClientRect();
    popover.hidden = false;
    const maxLeft = Math.max(0, overlay.clientWidth - popover.offsetWidth);
    const left = Math.min(Math.max(0, rect.left - origin.left), maxLeft);
    const top = where === 'below' ? rect.bottom - origin.top + 6 : rect.top - origin.top - popover.offsetHeight - 6;
    popover.style.left = `${left}px`;
    popover.style.top = `${Math.max(0, top)}px`;
}

// ---------------------------------------------------------------------------
// 链接
// ---------------------------------------------------------------------------

/** 用户输入的地址：没写协议的补上 https://；不在白名单里的返回 null */
export function normalizeLinkInput(input: string): string | null {
    const value = input.trim();
    if (!value) return null;
    if (isAllowedLinkHref(value)) return value;
    // 已经带了别的协议（javascript:、ftp:……）的不补
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || /\s/.test(value)) return null;
    return `https://${value}`;
}

export function createLinkPopover(editor: Editor, overlay: HTMLElement, host: () => EditorHost) {
    const input = element('input', { type: 'text', class: 'sn-popover-input', placeholder: TEXT.link.placeholder });
    input.setAttribute('aria-label', TEXT.link.placeholder);
    const apply = element('button', { type: 'submit' }, [TEXT.link.apply]);
    const open = element('button', { type: 'button' }, [TEXT.link.open]);
    const remove = element('button', { type: 'button' }, [TEXT.link.remove]);
    const note = element('span', { class: 'sn-popover-note' });
    const form = element('form', { class: 'sn-popover sn-link-popover' }, [input, apply, open, remove, note]);
    form.hidden = true;
    overlay.append(form);

    /** 用户正在浮层里操作（输入框有焦点）：这时选区变化不应该把它关掉 */
    let pinned = false;
    /** 由「插入链接」命令主动打开，光标不在已有的链接上 */
    let creating = false;

    const currentHref = (): string | null => {
        const href = editor.getAttributes('link').href;
        return typeof href === 'string' && href ? href : null;
    };

    const hide = () => {
        form.hidden = true;
        creating = false;
        note.textContent = '';
    };

    const show = () => {
        const { from, to } = editor.state.selection;
        const start = editor.view.coordsAtPos(from);
        const end = editor.view.coordsAtPos(to);
        place(overlay, form, { left: start.left, top: start.top, bottom: Math.max(start.bottom, end.bottom) }, 'below');
    };

    function update() {
        if (pinned) return;
        const href = currentHref();
        if (!editor.isEditable || (!href && !creating)) return hide();
        if (href !== null) {
            input.value = href;
            creating = false;
        }
        open.hidden = remove.hidden = href === null;
        show();
    }

    form.addEventListener('focusin', () => (pinned = true));
    form.addEventListener('focusout', (event) => {
        if (event.relatedTarget instanceof Node && form.contains(event.relatedTarget)) return;
        pinned = false;
        creating = false;
        update();
    });
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const href = normalizeLinkInput(input.value);
        if (!href) {
            note.textContent = TEXT.link.invalid;
            return;
        }
        pinned = false;
        creating = false;
        const chain = editor.chain().focus();
        if (editor.state.selection.empty && currentHref() === null) {
            // 没有选中文字：把地址本身作为链接文字插入
            chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
        } else {
            chain.extendMarkRange('link').setLink({ href }).run();
        }
    });
    form.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        pinned = false;
        hide();
        editor.commands.focus();
    });
    open.addEventListener('click', () => {
        const href = currentHref();
        if (href) host().openLink?.(href);
    });
    remove.addEventListener('click', () => {
        pinned = false;
        editor.chain().focus().extendMarkRange('link').unsetLink().run();
    });

    editor.on('selectionUpdate', update);
    editor.on('transaction', update);
    editor.on('blur', update);

    return {
        /** 「插入链接」命令没带地址时调用：打开浮层等用户输入 */
        edit() {
            if (!editor.isEditable) return false;
            creating = true;
            pinned = false;
            input.value = currentHref() ?? '';
            update();
            input.focus();
            input.select();
            return true;
        },
        destroy() {
            editor.off('selectionUpdate', update);
            editor.off('transaction', update);
            editor.off('blur', update);
            form.remove();
        },
    };
}

// ---------------------------------------------------------------------------
// 表格
// ---------------------------------------------------------------------------

const TABLE_ACTIONS: CommandName[] = [
    'addRowBefore',
    'addRowAfter',
    'deleteRow',
    'addColumnBefore',
    'addColumnAfter',
    'deleteColumn',
    'toggleHeaderRow',
    'deleteTable',
];

/** 光标在表格里时，表格上方出现一排行列操作 */
export function createTableBar(editor: Editor, overlay: HTMLElement, exec: (command: CommandName) => boolean) {
    const bar = element('div', { class: 'sn-popover sn-table-bar', role: 'toolbar' });
    bar.hidden = true;
    for (const command of TABLE_ACTIONS) {
        const button = element('button', { type: 'button', 'data-command': command }, [
            TEXT.table[command as keyof typeof TEXT.table],
        ]);
        // 不让按钮抢走编辑器的焦点，否则点完之后光标就不在表格里了
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => exec(command));
        bar.append(button);
    }
    overlay.append(bar);

    function update() {
        const table = editor.isEditable
            ? findParentNode((node) => node.type.name === 'table')(editor.state.selection)
            : undefined;
        const dom = table ? editor.view.nodeDOM(table.pos) : null;
        if (!(dom instanceof HTMLElement) || !editor.isFocused) {
            bar.hidden = true;
            return;
        }
        place(overlay, bar, dom.getBoundingClientRect(), 'above');
    }

    editor.on('selectionUpdate', update);
    editor.on('transaction', update);
    editor.on('focus', update);
    editor.on('blur', update);

    return {
        destroy() {
            editor.off('selectionUpdate', update);
            editor.off('transaction', update);
            editor.off('focus', update);
            editor.off('blur', update);
            bar.remove();
        },
    };
}

// ---------------------------------------------------------------------------
// 公式
// ---------------------------------------------------------------------------

/**
 * 公式的源码编辑：公式下方出现一个输入框，每次输入都写回节点，公式本身就是实时预览。
 * 写错时公式的位置显示源码和 KaTeX 给出的错误位置，不影响其它内容。
 */
export function openMathPanel(
    overlay: HTMLElement,
    options: {
        anchor: HTMLElement;
        latex: string;
        display: boolean;
        /** 打开后是否直接把焦点放进输入框 */
        focus: boolean;
        onInput(latex: string): void;
        onDone(): void;
    },
): () => void {
    const textarea = element('textarea', {
        class: 'sn-popover-input',
        rows: options.display ? '4' : '1',
        spellcheck: 'false',
        placeholder: TEXT.mathPlaceholder,
        'aria-label': TEXT.mathPlaceholder,
    });
    textarea.value = options.latex;
    const done = element('button', { type: 'button' }, [TEXT.done]);
    const panel = element('div', { class: 'sn-popover sn-math-panel' }, [textarea, done]);
    overlay.append(panel);

    const reposition = () => place(overlay, panel, options.anchor.getBoundingClientRect(), 'below');
    // iOS 的智能标点把 LaTeX 里的 -- 和引号换掉了：换回去再交出去（core/smart-punctuation.ts）
    const smartPunctuation = new SmartPunctuationGuard();
    textarea.addEventListener('keydown', (event) => smartPunctuation.keydown(event));
    textarea.addEventListener('input', (event) => {
        undoSmartPunctuationAtCaret(textarea, event, smartPunctuation);
        options.onInput(textarea.value);
        // 公式变高或变矮之后浮层要跟着走
        requestAnimationFrame(reposition);
    });
    textarea.addEventListener('keydown', (event) => {
        // 行内公式回车即完成；公式块里回车是换行，用 Ctrl/⌘ + 回车完成
        const confirm = event.key === 'Enter' && (!options.display || event.ctrlKey || event.metaKey);
        if (event.key !== 'Escape' && !confirm) return;
        event.preventDefault();
        options.onDone();
    });
    done.addEventListener('mousedown', (event) => event.preventDefault());
    done.addEventListener('click', () => options.onDone());

    reposition();
    // 等编辑器把这一次选区变化处理完再拿焦点
    if (options.focus) setTimeout(() => panel.isConnected && textarea.focus(), 0);
    return () => panel.remove();
}
