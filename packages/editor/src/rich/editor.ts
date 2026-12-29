// 富文本编辑器核心（docs/13-editor-spec.md 1.1、3、6、7 节）。基于 Tiptap 3，不带工具栏。
import { Editor, Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';

import { checkDocument, docToMarkdown } from '../convert';
import { attachmentIdsFromDoc } from '../core/attachments';
import { EDITOR_SCHEMA_VERSION } from '../core/constants';
import { docToExcerpt } from '../core/excerpt';
import { type HeadingEntry, headingLevel, headingsOfDoc, headingText, OUTLINE_DELAY_MS } from '../core/outline';
import { createSizeWatcher, measureRich } from '../core/size';
import { SmartPunctuationGuard } from '../core/smart-punctuation';
import { TEXT } from '../core/strings';
import type {
    CommandArgs,
    CommandName,
    ContentErrorInfo,
    DocNode,
    DocumentSnapshot,
    EditorHost,
    NoteEditor,
    NoticeCode,
} from '../core/types';
import type { UploadContext } from '../core/upload';
import { schemaExtensions } from '../schema/extensions';
import { setupRoot } from '../viewer';
import { setRenderTheme } from '../viewer/lazy';
import { MediaContext } from '../viewer/media';
import { createDomOutline } from '../viewer/outline';
import { renderNode } from '../viewer/render';
import { clearFormat, execCommand, selectionState } from './commands';
import { nodeViews } from './node-views';
import { handleDrop, handlePaste } from './paste';
import { createLinkPopover, createOverlay, createTableBar, openMathPanel } from './popovers';
import { UploadPlaceholders } from './upload';

/** 清除格式的快捷键（和 Google 文档、Word 一样是 Mod-\）。它不属于 schema，只在编辑器里有 */
const ClearFormatShortcut = Extension.create({
    name: 'snClearFormatShortcut',
    addKeyboardShortcuts() {
        return { 'Mod-\\': () => clearFormat(this.editor.chain().focus()).run() };
    },
});

/** 内容停止变化多久之后检查一次大小。检查要序列化整篇文档，不能每次按键都做 */
const SIZE_CHECK_DELAY_MS = 1000;
/** 文档的内容长度低于这个数时不可能接近上限，不必检查 */
const SIZE_CHECK_MIN_CONTENT = 4096;

export function createRichEditor(root: HTMLElement, host: EditorHost = {}): NoteEditor {
    const getHost = () => host;
    const notify = (code: NoticeCode) => host.onNotice?.(code);
    const media = new MediaContext(getHost);
    let attachments = false;
    /** 命令、粘贴、拖入共用：能不能上传，用什么上传 */
    const uploadContext: UploadContext = {
        notify,
        attachmentsEnabled: () => attachments,
        // 每次现取：宿主对象可能整体换掉（Vue 封装里的 host 属性）
        uploader: () => {
            const upload = host.uploadAttachment;
            return upload ? (file, onProgress) => upload.call(host, file, onProgress) : undefined;
        },
    };

    const mount = document.createElement('div');
    mount.className = 'sn-rich';
    // 版本过高或校验失败时在这里用只读渲染器显示，不创建编辑器
    const fallback = document.createElement('div');
    fallback.className = 'sn-content sn-readonly';
    fallback.hidden = true;
    root.append(mount, fallback);
    const overlay = createOverlay(root);

    // 点在编辑区外面的空白处（内容下方、两侧的留白）：光标放到文末，接着就能输入。
    // 只认直接点在外层容器上的：浮层、节点视图里的点击不归这里管
    const focusFromBlank = (event: MouseEvent): void => {
        if (event.button !== 0 || !editor?.isEditable) return;
        if (event.target !== root && event.target !== mount) return;
        event.preventDefault();
        editor.commands.focus('end');
    };
    root.addEventListener('mousedown', focusFromBlank);

    let editor: Editor | null = null;
    let teardownEditor: (() => void) | null = null;
    let sizeTimer: ReturnType<typeof setTimeout> | undefined;
    let outlineTimer: ReturnType<typeof setTimeout> | undefined;
    /** 目录各项在文档里的位置，和按哪一版文档算的。只读显示时是各项在只读渲染出的元素里排第几 */
    let headingPositions: number[] = [];
    let positionsOf: PMNode | null = null;
    /** 标题节点 → 文字。没改过的节点在新文档里还是同一个对象，打字时只取改过的那个标题的文字 */
    const headingTexts = new WeakMap<PMNode, string>();
    let statePending = false;
    const sizeWatcher = createSizeWatcher(notify);

    const teardownRoot = setupRoot(root, getHost, (anchor) => {
        // 可编辑时点普通链接是在放光标，要打开得走链接浮层上的「打开」；
        // 媒体占位里的链接（加载失败时的原地址、http:// 的媒体）不可编辑，点了就是要打开
        return !editor?.isEditable || anchor.closest('[contenteditable="false"]') !== null;
    });

    // 目录（规范第 6 节）：顶层的标题。标题就在正文里，跟着宿主的滚动区域滚
    const outline = createDomOutline({
        host: getHost,
        content: mount,
        element(index) {
            const position = headingPositions[index];
            if (position === undefined) return null;
            const dom = editor ? editor.view.nodeDOM(position) : fallback.childNodes[position];
            return dom instanceof Element ? dom : null;
        },
        // 停止输入的 300 毫秒里文档可能已经变了，位置是旧的：先按当前文档重取（目录变了就提前报）
        prepare() {
            if (editor && positionsOf !== editor.state.doc) refreshOutline(false);
        },
    });

    /** 按当前文档取目录：只看顶层节点，标题的文字按节点缓存 */
    function refreshOutline(first: boolean) {
        clearTimeout(outlineTimer);
        if (!editor) return;
        const doc = editor.state.doc;
        const entries: HeadingEntry[] = [];
        const positions: number[] = [];
        doc.forEach((node, offset) => {
            if (node.type.name !== 'heading') return;
            let text = headingTexts.get(node);
            if (text === undefined) {
                text = headingText(node.toJSON() as DocNode);
                headingTexts.set(node, text);
            }
            entries.push({ level: headingLevel(node.attrs.level), text });
            positions.push(offset);
        });
        headingPositions = positions;
        positionsOf = doc;
        outline.publish(entries, first);
    }

    function scheduleOutline() {
        clearTimeout(outlineTimer);
        outlineTimer = setTimeout(() => refreshOutline(false), OUTLINE_DELAY_MS);
    }

    function reportContentError(reason: ContentErrorInfo['reason'], message: string, schemaVersion: number) {
        host.onContentError?.({ reason, message, schemaVersion, editorSchemaVersion: EDITOR_SCHEMA_VERSION });
    }

    /** 合并同一轮里的多次变化，只通知宿主一次 */
    function scheduleState() {
        if (statePending) return;
        statePending = true;
        queueMicrotask(() => {
            statePending = false;
            if (editor && !editor.isDestroyed) host.onSelectionChange?.(selectionState(editor, uploadContext));
        });
    }

    function snapshot(current: Editor): DocumentSnapshot {
        const doc = current.getJSON() as DocNode;
        // 不用编辑器自带的「取 Markdown」：自写的转换规则对它不生效（规范 5.0）
        const markdown = docToMarkdown(doc);
        return {
            format: 'rich',
            doc,
            schemaVersion: EDITOR_SCHEMA_VERSION,
            markdown,
            excerpt: docToExcerpt(doc),
            attachmentIds: attachmentIdsFromDoc(doc),
            size: measureRich(JSON.stringify(doc), markdown),
        };
    }

    function scheduleSizeCheck() {
        clearTimeout(sizeTimer);
        sizeTimer = setTimeout(() => {
            if (!editor || editor.isDestroyed) return;
            if (editor.state.doc.content.size < SIZE_CHECK_MIN_CONTENT) return sizeWatcher.reset();
            sizeWatcher.update(snapshot(editor).size);
        }, SIZE_CHECK_DELAY_MS);
    }

    function unmount() {
        clearTimeout(sizeTimer);
        clearTimeout(outlineTimer);
        headingPositions = [];
        positionsOf = null;
        teardownEditor?.();
        teardownEditor = null;
        editor?.destroy();
        editor = null;
        media.reset();
        fallback.replaceChildren();
        fallback.hidden = true;
        mount.hidden = false;
    }

    function exec(command: CommandName, args?: CommandArgs): boolean {
        if (!editor) return false;
        return execCommand(editor, { ...uploadContext, editLink: () => linkPopover?.edit() ?? false }, command, args);
    }
    let linkPopover: ReturnType<typeof createLinkPopover> | null = null;

    function mountEditor(doc: DocNode, editable: boolean, schemaVersion: number) {
        const smartPunctuation = new SmartPunctuationGuard();
        const created: Editor = new Editor({
            element: mount,
            extensions: [
                ...schemaExtensions(nodeViews({ media, openMathPanel: (options) => openMathPanel(overlay, options) })),
                // 上传中的占位。它只是一个插件，不属于 schema，转换器和 Worker 里没有它
                UploadPlaceholders,
                ClearFormatShortcut,
            ],
            content: doc,
            editable,
            // 样式由 @securenote/editor/style.css 提供，不让 Tiptap 往页面里插样式
            injectCSS: false,
            // 内容校验（规范第 3 节）。文档在交给编辑器之前已经校验过一遍，这里是第二道
            enableContentCheck: true,
            onContentError: ({ error }) => reportContentError('invalid', error.message, schemaVersion),
            editorProps: {
                attributes: { class: 'sn-content', spellcheck: 'false' },
                // 打字时光标离下沿不到 24 像素就滚，并留出 24 像素（默认是超出了才滚、只留 5 像素）。
                // 手机上 Chromium 自己会先把光标滚到刚好贴着下沿，默认的设置就不再滚了，文末那一行贴着键盘上方的工具栏
                // （App 的中文输入法测试测出来的）；24 和编辑页在键盘弹出时留的边距一样
                scrollThreshold: { top: 0, bottom: 24, left: 0, right: 0 },
                scrollMargin: { top: 5, bottom: 24, left: 5, right: 5 },
                // iOS 的智能标点：代码块（Mermaid 图表也是）、行内代码里换出来的弯引号、长破折号换回去
                // （core/smart-punctuation.ts 里有怎么分辨）。中文输入法打的“”、组字中的不换；粘贴走 handlePaste，也不换
                handleKeyDown: (_view, event) => {
                    smartPunctuation.keydown(event);
                    return false;
                },
                handleTextInput: (view, from, to, text) => {
                    const plain = smartPunctuation.take(view.composing ? '' : text);
                    if (plain === null) return false;
                    const $from = view.state.doc.resolve(from);
                    const codeMark = view.state.schema.marks.code;
                    const inCode =
                        $from.parent.type.spec.code === true ||
                        (codeMark !== undefined &&
                            codeMark.isInSet(view.state.storedMarks ?? $from.marks()) !== undefined);
                    if (!inCode) return false;
                    view.dispatch(view.state.tr.insertText(plain, from, to));
                    return true;
                },
                handlePaste: (_view, event) => handlePaste(created, uploadContext, event),
                handleDrop: (_view, event, _slice, moved) => handleDrop(created, uploadContext, event, moved),
            },
            onUpdate: () => {
                host.onDirty?.();
                media.notify();
                scheduleSizeCheck();
                scheduleOutline();
            },
            onSelectionUpdate: scheduleState,
            onTransaction: scheduleState,
            onFocus: scheduleState,
        });
        editor = created;
        linkPopover = createLinkPopover(created, overlay, getHost);
        const tableBar = createTableBar(created, overlay, exec);
        teardownEditor = () => {
            linkPopover?.destroy();
            linkPopover = null;
            tableBar.destroy();
        };
        media.notify();
        scheduleState();
        scheduleSizeCheck();
        refreshOutline(true);
    }

    return {
        setDocument(input, options = {}) {
            if (input.format !== 'rich') throw new Error('The rich text editor can only load rich text notes');
            unmount();
            sizeWatcher.reset();
            const schemaVersion = input.schemaVersion ?? EDITOR_SCHEMA_VERSION;
            const checked = checkDocument(input.doc, schemaVersion);
            if (checked.editable) {
                mountEditor(checked.doc, options.editable ?? true, schemaVersion);
                return;
            }
            // 只读打开（规范第 3 节）。不能用「不可编辑的编辑器」来显示：它会把不认识的节点直接丢掉，
            // 只读渲染器则会显示占位文字
            mount.hidden = true;
            fallback.hidden = false;
            const notice = document.createElement('p');
            notice.className = 'sn-readonly-notice';
            notice.textContent = TEXT.readOnly[checked.reason];
            // 校验没通过的文档什么样子都有可能，只读渲染器对结构不对的地方按「没有」处理
            fallback.append(notice, renderNode(input.doc, { media }));
            media.notify();
            // 只读显示也有目录：标题是只读渲染出的顶层元素，排在提示之后
            const headings = headingsOfDoc(input.doc);
            headingPositions = headings.blocks.map((block) => block + 1);
            outline.publish(headings.entries, true);
            reportContentError(checked.reason, checked.message, schemaVersion);
        },

        async getDocument() {
            if (!editor) throw new Error('Nothing to save: no document is loaded, or it is shown read-only');
            const result = snapshot(editor);
            sizeWatcher.update(result.size);
            return result;
        },

        // 三种视图只属于 Markdown 笔记
        setView() {},
        getOutline: () => outline.items(),
        scrollToHeading: (id) => outline.scrollTo(id),
        exec,
        setEditable(value) {
            if (!editor || editor.isEditable === value) return;
            // 不发出更新事件：只是换了能不能改，内容没变，不能算成改动
            editor.setEditable(value, false);
            scheduleState();
        },
        focus: () => void editor?.commands.focus(),
        blur: () => void editor?.commands.blur(),

        setTheme(theme) {
            root.dataset.theme = theme;
            setRenderTheme(theme, root);
        },
        setExternalMedia: (policy) => media.setPolicy(policy),
        loadExternalMedia: () => media.loadAll(),
        setCapabilities(capabilities) {
            attachments = capabilities.attachments;
            media.setAttachments(attachments);
            // 能否上传变了，工具栏要跟着更新
            scheduleState();
        },

        destroy() {
            root.removeEventListener('mousedown', focusFromBlank);
            unmount();
            outline.destroy();
            overlay.remove();
            mount.remove();
            fallback.remove();
            teardownRoot();
        },
    };
}
