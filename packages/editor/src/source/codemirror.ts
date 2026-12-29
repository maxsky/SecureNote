// CodeMirror 6 的配置（docs/13-editor-spec.md 10.2 节）：语法高亮、输入辅助、查找替换、自动换行。
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { bracketMatching, indentOnInput, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, type KeyBinding, drawSelection, keymap } from '@codemirror/view';
import { classHighlighter } from '@lezer/highlight';

import { uploadPlaceholders } from './upload';
import { SmartPunctuationGuard } from '../core/smart-punctuation';
import { EDITOR_LOCALE } from '../core/strings';

/**
 * 源码里用的是哪种换行。Markdown 笔记的源码要原样保存，一字不改（规范 10.1），
 * 而 CodeMirror 默认把 \r\n、\r、\n 都当作换行，取出来时统一成 \n。
 *
 *  - 只有 \n（或者没有换行）：用默认行为，返回 undefined；
 *  - 全部是 \r\n：以 \r\n 为换行，取出来还是 \r\n；
 *  - 混用：以 \n 为换行，零散的 \r 留在行里当普通字符。这种文件很少见，逐字保留比显示好看重要。
 */
export function detectLineSeparator(source: string): '\n' | '\r\n' | undefined {
    if (!source.includes('\r')) return undefined;
    const crlf = source.split('\r\n').length - 1;
    const cr = source.split('\r').length - 1;
    const lf = source.split('\n').length - 1;
    return crlf === cr && crlf === lf ? '\r\n' : '\n';
}

/** 查找替换面板上的文字 */
const PHRASES = {
    Find: '查找',
    Replace: '替换',
    next: '下一个',
    previous: '上一个',
    all: '全部',
    'match case': '区分大小写',
    regexp: '正则',
    'by word': '全词',
    replace: '替换',
    'replace all': '全部替换',
    close: '关闭',
    'current match': '当前匹配',
    'on line': '在第',
    'replaced $ matches': '替换了 $ 处',
    'replaced match on line $': '替换了第 $ 行的匹配',
    'Go to line': '跳到行',
    go: '跳转',
};

/**
 * 外观全部写成 CSS 变量，明暗主题在样式表里切换，这里不用知道当前是哪个主题。
 * 语法高亮同理：只给片段加 tok-* 的类名，颜色在样式表里。
 */
/** Markdown 语法树里算作代码的节点：围栏代码块（Mermaid 图表也是）、缩进代码块、行内代码 */
const CODE_NODES = new Set(['FencedCode', 'CodeBlock', 'InlineCode']);

function inCode(state: EditorState, pos: number): boolean {
    for (let node: { name: string; parent: unknown } | null = syntaxTree(state).resolveInner(pos, -1); node;) {
        if (CODE_NODES.has(node.name)) return true;
        node = node.parent as typeof node;
    }
    return false;
}

/**
 * 代码里智能标点换出来的弯引号、长破折号换回去（core/smart-punctuation.ts 里有怎么分辨）。
 * 中文输入法打的“”、组字中的、粘贴的都不换：粘贴不经过 inputHandler
 */
function smartPunctuationInCode(): Extension {
    const guard = new SmartPunctuationGuard();
    return [
        EditorView.domEventHandlers({
            keydown(event) {
                guard.keydown(event);
                return false;
            },
        }),
        EditorView.inputHandler.of((view, from, to, text) => {
            // 删除不用掉按键：智能标点换长破折号时先删掉前一个 -，再插入 —，两步对应同一次按键
            if (text === '') return false;
            const plain = guard.take(view.composing ? '' : text);
            if (plain === null || !inCode(view.state, from)) return false;
            view.dispatch({
                changes: { from, to, insert: plain },
                selection: { anchor: from + plain.length },
                userEvent: 'input.type',
            });
            return true;
        }),
    ];
}

const theme = EditorView.theme({
    '&': { height: '100%', color: 'var(--sn-text)', backgroundColor: 'transparent' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
        overflow: 'auto',
        fontFamily: 'var(--sn-font-mono)',
        fontSize: 'var(--sn-source-font-size)',
        lineHeight: '1.7',
    },
    // 底部留白：宿主用 --sn-end-space 给出可见高度的几成，按 .sn-md 的高度算（styles/editor.css 的 .sn-host-rich 那一段）
    '.cm-content': {
        padding: '16px 0 max(16px, calc(var(--sn-end-space, 0) * 100cqh))',
        caretColor: 'var(--sn-text)',
    },
    '.cm-line': { padding: '0 16px' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--sn-text)' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
        backgroundColor: 'var(--sn-selection)',
    },
    '.cm-selectionMatch': { backgroundColor: 'var(--sn-highlight)' },
    '.cm-searchMatch': { backgroundColor: 'var(--sn-highlight)', outline: '1px solid var(--sn-border)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--sn-selection)' },
    '.cm-panels': {
        backgroundColor: 'var(--sn-surface)',
        color: 'var(--sn-text)',
        borderColor: 'var(--sn-border)',
    },
    '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--sn-border)' },
    '.cm-textfield, .cm-button': {
        backgroundColor: 'var(--sn-bg)',
        backgroundImage: 'none',
        color: 'var(--sn-text)',
        border: '1px solid var(--sn-border)',
        borderRadius: '4px',
    },
});

export interface SourceView {
    view: EditorView;
    /** 源码原文，与载入的内容逐字对应 */
    getValue(): string;
    setEditable(editable: boolean): void;
    destroy(): void;
}

export function createSourceView(options: {
    parent: HTMLElement;
    doc: string;
    editable: boolean;
    keys: KeyBinding[];
    onChange(): void;
    onSelection(): void;
    /** 粘贴或拖入了文件。event 只在拖入时有，用来算放下的位置 */
    onFiles(files: File[], event?: DragEvent): void;
}): SourceView {
    const separator = detectLineSeparator(options.doc);
    const editable = new Compartment();
    const editableExtension = (value: boolean): Extension => [
        EditorState.readOnly.of(!value),
        EditorView.editable.of(value),
    ];

    const view = new EditorView({
        parent: options.parent,
        state: EditorState.create({
            doc: options.doc,
            extensions: [
                separator
                    ? [
                          EditorState.lineSeparator.of(separator),
                          // 指定了换行符之后，粘贴进来的文字里别的换行写法不会被识别，这里先统一
                          EditorView.clipboardInputFilter.of((text) =>
                              text.replace(/\r\n?/g, '\n').replace(/\n/g, separator),
                          ),
                      ]
                    : [],
                editable.of(editableExtension(options.editable)),
                history(),
                drawSelection(),
                indentOnInput(),
                bracketMatching(),
                // 成对符号自动补全
                closeBrackets(),
                highlightSelectionMatches(),
                search({ top: false }),
                syntaxHighlighting(classHighlighter),
                // GFM（表格、任务列表、删除线）。自带列表和引用的自动续行；围栏代码块里的语言按需加载
                markdown({ base: markdownLanguage, codeLanguages: languages }),
                // 自动换行
                EditorView.lineWrapping,
                // iOS 的智能标点：代码块、行内代码里换出来的弯引号、长破折号换回去（core/smart-punctuation.ts）
                smartPunctuationInCode(),
                // 查找替换面板：中文界面用这份翻译，英文界面用 CodeMirror 自带的英文
                ...(EDITOR_LOCALE === 'zh-CN' ? [EditorState.phrases.of(PHRASES)] : []),
                theme,
                keymap.of([
                    ...options.keys,
                    ...closeBracketsKeymap,
                    ...defaultKeymap,
                    ...searchKeymap,
                    ...historyKeymap,
                    // Tab 缩进
                    indentWithTab,
                ]),
                // 上传中的占位
                uploadPlaceholders,
                // 粘贴或拖入文件：上传成附件，再插入附件的写法（upload.ts）
                EditorView.domEventHandlers({
                    paste(event) {
                        const data = event.clipboardData;
                        if (!data || data.files.length === 0 || data.getData('text/plain')) return false;
                        options.onFiles([...data.files]);
                        return true;
                    },
                    drop(event) {
                        if (!event.dataTransfer?.files.length) return false;
                        event.preventDefault();
                        options.onFiles([...event.dataTransfer.files], event);
                        return true;
                    },
                }),
                EditorView.updateListener.of((update) => {
                    if (update.docChanged) options.onChange();
                    if (update.docChanged || update.selectionSet || update.focusChanged) options.onSelection();
                }),
            ],
        }),
    });

    return {
        view,
        // sliceDoc 用的是这篇文档自己的换行符；doc.toString() 一律用 \n，会把 \r\n 改掉
        getValue: () => view.state.sliceDoc(),
        setEditable: (value) => view.dispatch({ effects: editable.reconfigure(editableExtension(value)) }),
        destroy: () => view.destroy(),
    };
}
