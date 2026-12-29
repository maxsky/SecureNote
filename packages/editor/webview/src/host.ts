// 编辑器宿主：按 App 的消息创建、复用、销毁编辑器，把编辑器的回调转成桥消息（docs/15-mobile-client.md 第 5.3 节）。
// 三种编辑器在这个模块里一起加载：WebView 预先建好之后，打开任何一篇笔记都不用再下载代码
//（KaTeX、Mermaid、代码高亮仍然是编辑器包内部按需加载）。
import '@securenote/editor/style.css';

import {
    type CommandArgs,
    type CommandName,
    type DocNode,
    docToExcerpt,
    EDITOR_SCHEMA_VERSION,
    type EditorHost,
    type ExternalMediaPolicy,
    type NoteEditor,
    type ThemeName,
    type UploadedAttachment,
    type ViewMode,
    measureRich,
} from '@securenote/editor';
import { type ComposeInput, composeNote, docToMarkdown, markdownToDoc } from '@securenote/editor/convert';
import { createMarkdownEditor, type MarkdownEditor } from '@securenote/editor/markdown';
import { createRichEditor } from '@securenote/editor/rich';
import { createViewer, type Viewer } from '@securenote/editor/viewer';

import { BRIDGE_VERSION, on, post } from './bridge';

type Kind = 'rich' | 'markdown' | 'viewer';
interface Current {
    kind: Kind;
    el: HTMLElement;
    rich?: NoteEditor;
    markdown?: MarkdownEditor;
    viewer?: Viewer;
}

const container = document.getElementById('editor')!;
// 附件都从回环服务的 /<令牌>/a/<id> 取：页面在 /<令牌>/app/ 下，同源，不需要经过桥问 App 要地址（第 5.4 节）
const attachmentBase = new URL('../a/', location.href).href;
// 缩略图（视频的封面）在 /<令牌>/t/<id>（M10 阶段 7）
const thumbnailBase = new URL('../t/', location.href).href;

// 外部图片的代取地址（D50）：App 带着会话向实例要，再从回环服务给出来
const externalImageBase = new URL('../x/', location.href).href;

const settings = {
    theme: (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') as ThemeName,
    editable: true,
    attachments: true,
    externalMedia: 'click' as ExternalMediaPolicy,
};
let current: Current | null = null;
/** Markdown 笔记此刻的视图（编辑器没有读视图的接口，这里自己记） */
let markdownMode: ViewMode = 'source';

// ---------------------------------------------------------------------------
// 编辑器的回调 → 桥消息
// ---------------------------------------------------------------------------

/** dirty 只在「上次取过内容之后第一次改动」时发一次：App 收到后防抖再取全文，取的时候清掉 */
let dirtySent = false;
let pendingSelection: unknown = null;
let selectionFrame = 0;

interface PendingUpload {
    resolve(value: UploadedAttachment): void;
    reject(reason: Error): void;
    promise: Promise<UploadedAttachment>;
    onProgress?: (ratio: number) => void;
}
const uploadsByFile = new WeakMap<File, PendingUpload>();
const uploadsByToken = new Map<string, PendingUpload>();

const host: EditorHost = {
    resolveAttachment: async (id) => ({ url: attachmentBase + encodeURIComponent(id), release() {} }),
    resolveThumbnail: async (id) => ({ url: thumbnailBase + encodeURIComponent(id), release() {} }),
    proxiedImageUrl: (src) => `${externalImageBase}?url=${encodeURIComponent(src)}`,
    // 附件由 App 用原生的选择器选取、加密、上传（beginUpload 那一组消息）。粘贴、拖入的文件不经过 App，不接受
    uploadAttachment(file, onProgress) {
        const pending = uploadsByFile.get(file);
        if (!pending) return Promise.reject(new Error('uploads come from the app'));
        pending.onProgress = onProgress;
        return pending.promise;
    },
    openLink: (href) => post('openLink', { href }),
    // 代码块的「复制」：WebView 里不一定能用网页的剪贴板接口，交给 App 写系统剪贴板（按钮上的「已复制」由编辑器显示）
    copyText: (text) => post('copyText', { text }),
    openAttachment: (id) => post('openAttachment', { id }),
    onDirty() {
        if (dirtySent) return;
        dirtySent = true;
        post('dirty');
    },
    // 选区一秒可能变几十次，合并到每帧最多一条
    onSelectionChange(state) {
        pendingSelection = state;
        selectionFrame ||= requestAnimationFrame(() => {
            selectionFrame = 0;
            post('selection', pendingSelection);
        });
    },
    onContentError: (info) => post('contentError', info),
    onNotice: (code) => post('notice', { code }),
    // 这三样编辑器和盖在上面的阅读层都会报：阅读层开着时只报它的，编辑器的先记下，关掉时补报（见 openReading）。
    // 目录（D49）编辑、预览、阅读视图都有，App 用原生的面板显示
    onExternalMediaChange(info) {
        report.externalMedia = info;
        if (!reading) post('externalMedia', info);
    },
    onOutlineChange(items) {
        report.outline = { items };
        if (!reading) post('outline', report.outline);
    },
    onActiveHeadingChange(id) {
        report.activeHeading = { id };
        if (!reading) post('activeHeading', report.activeHeading);
    },
};

/** 当前显示的东西最近报过的 */
const report: { externalMedia: unknown; outline: unknown; activeHeading: unknown } = {
    externalMedia: { total: 0, pending: 0 },
    outline: { items: [] },
    activeHeading: { id: null },
};

// ---------------------------------------------------------------------------
// 创建与复用：同一种编辑器连续打开几篇笔记时复用，换了种类才重建
// ---------------------------------------------------------------------------

function destroyCurrent() {
    closeReading(false);
    if (!current) return;
    current.rich?.destroy();
    current.markdown?.destroy();
    current.viewer?.destroy();
    current.el.remove();
    current = null;
}

function ensure(kind: Kind): { current: Current; reused: boolean } {
    if (current?.kind === kind) return { current, reused: true };
    destroyCurrent();
    // 新建的编辑器从「还没到第一个标题」算起，不会再报一次：告诉 App 上一个编辑器报的作废
    host.onActiveHeadingChange!(null);
    const el = document.createElement('div');
    el.className = `sn-host is-${kind}`;
    el.dataset.theme = settings.theme;
    container.append(el);
    const next: Current = { kind, el };
    if (kind === 'rich') next.rich = createRichEditor(el, host);
    else if (kind === 'markdown') next.markdown = createMarkdownEditor(el, host);
    else next.viewer = createViewer(el, host);
    const target = next.rich ?? next.markdown ?? next.viewer!;
    target.setTheme(settings.theme);
    target.setCapabilities({ attachments: settings.attachments });
    target.setExternalMedia(settings.externalMedia);
    current = next;
    return { current: next, reused: false };
}

/**
 * 编辑区的底部留白（2026-12-12 定的，D46；App 2026-12-15 跟上）：写到最后时，最后一行可以往上滚，不必贴着底边或键盘。
 * App 按设置给出可见高度的几成，0 是关掉（只剩普通的内边距，滚到最后一行就停）。交给编辑器包的样式：
 * CSS 变量 --sn-end-space（docs/13-editor-spec.md 第 6.1 节；富文本的那条规则在 page.css）
 */
function setEndSpace(ratio: number) {
    const style = document.documentElement.style;
    if (ratio > 0) style.setProperty('--sn-end-space', String(Math.min(ratio, 1)));
    else style.removeProperty('--sn-end-space');
}

/** 全屏阅读（D49）：正文限宽居中，底部留白按编辑区的设置（page.css）；平时的阅读视图不变 */
function setFullscreen(on: boolean) {
    document.documentElement.toggleAttribute('data-fullscreen', on);
}

const editorOf = (c: Current | null): NoteEditor | null => c?.rich ?? c?.markdown ?? null;
/** 当前显示的东西：编辑器或只读视图。主题、外部媒体这些两者都有 */
const displayOf = (c: Current | null): NoteEditor | Viewer | null => editorOf(c) ?? c?.viewer ?? null;

// ---------------------------------------------------------------------------
// 从编辑里进的全屏阅读（D49）：只读渲染器盖在编辑器上面，和网页的阅读层一样。编辑器留着不动，
// 光标、滚动的位置、撤销记录都在。平时的阅读视图进全屏不用它，只换样子（setFullscreen）
// ---------------------------------------------------------------------------

let reading: { el: HTMLElement; viewer: Viewer } | null = null;

async function openReading() {
    const c = current;
    const editor = editorOf(c);
    if (!c || !editor || reading) return;
    const ratio = scrollRatio(c);
    const snapshot = await editor.getDocument();
    if (current !== c || reading) return;
    const doc = snapshot.format === 'rich' ? snapshot.doc! : markdownToDoc(snapshot.markdown).doc;
    const el = document.createElement('div');
    el.className = 'sn-host is-viewer is-reading';
    el.dataset.theme = settings.theme;
    container.append(el);
    const viewer = createViewer(el, {
        ...host,
        onExternalMediaChange: (info) => post('externalMedia', info),
        onOutlineChange: (items) => post('outline', { items }),
        onActiveHeadingChange: (id) => post('activeHeading', { id }),
    });
    reading = { el, viewer };
    // 盖住的编辑器点不到、读屏读不到
    c.el.inert = true;
    setFullscreen(true);
    post('activeHeading', { id: null });
    viewer.setTheme(settings.theme);
    viewer.setCapabilities({ attachments: settings.attachments });
    viewer.setExternalMedia(settings.externalMedia);
    viewer.setDocument(doc);
    restoreScroll(() => (reading?.viewer === viewer ? el : null), ratio);
}

/** resume：编辑器接着用，把它的目录、外部媒体补报给 App；销毁编辑器时不用 */
function closeReading(resume = true) {
    if (!reading) return;
    reading.viewer.destroy();
    reading.el.remove();
    reading = null;
    setFullscreen(false);
    if (!resume || !current) return;
    current.el.inert = false;
    post('outline', report.outline);
    post('activeHeading', report.activeHeading);
    post('externalMedia', report.externalMedia);
}

interface SetDocumentPayload {
    format: 'rich' | 'markdown';
    /** 保持滚动的位置（按比例）：同一篇笔记在阅读和编辑之间切换时，不跳回开头 */
    keepScroll?: boolean;
    /** edit：编辑；read：用只读渲染器显示（阅读视图） */
    view?: 'edit' | 'read';
    doc?: DocNode;
    schemaVersion?: number;
    markdown?: string;
    editable?: boolean;
    /** Markdown 笔记的视图：source 或 preview */
    mode?: ViewMode;
    /** 全屏阅读 */
    fullscreen?: boolean;
}

/** 当前显示的内容在哪个元素里滚动：富文本和只读视图是容器本身，Markdown 是源码或预览那一栏 */
function scrollerOf(c: Current | null): HTMLElement | null {
    if (!c) return null;
    if (!c.markdown) return c.el;
    return c.el.querySelector<HTMLElement>(markdownMode === 'preview' ? '.sn-md-preview' : '.cm-scroller');
}

function scrollRatio(c: Current | null): number {
    const scroller = scrollerOf(c);
    if (!scroller) return 0;
    const range = scroller.scrollHeight - scroller.clientHeight;
    return range > 0 ? scroller.scrollTop / range : 0;
}

/** 内容排好之后再滚：公式、代码高亮这类是之后才排出来的，等两帧大体就稳了 */
function restoreScroll(scrollerNow: () => HTMLElement | null, ratio: number) {
    const apply = () => {
        const scroller = scrollerNow();
        if (!scroller) return;
        scroller.scrollTop = ratio * Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    };
    if (ratio <= 0) {
        apply();
        return;
    }
    requestAnimationFrame(() => requestAnimationFrame(apply));
}

async function setDocument(payload: SetDocumentPayload) {
    closeReading(false);
    if (current) current.el.inert = false;
    dirtySent = false;
    const kind: Kind = payload.view === 'read' ? 'viewer' : payload.format;
    const ratio = payload.keepScroll ? scrollRatio(current) : 0;
    const { current: c, reused } = ensure(kind);
    setFullscreen(payload.fullscreen ?? false);
    const editable = payload.editable ?? settings.editable;
    if (c.viewer) {
        const doc = payload.format === 'rich' ? payload.doc! : markdownToDoc(payload.markdown ?? '').doc;
        c.viewer.setDocument(doc);
    } else if (c.rich) {
        c.rich.setDocument({ format: 'rich', doc: payload.doc!, schemaVersion: payload.schemaVersion }, { editable });
    } else if (c.markdown) {
        c.markdown.setDocument({ format: 'markdown', markdown: payload.markdown ?? '' }, { editable });
        markdownMode = payload.mode ?? 'source';
        c.markdown.setView(markdownMode);
        if (payload.mode === 'preview') await c.markdown.whenPreviewReady();
    }
    restoreScroll(() => (current === c ? scrollerOf(c) : null), ratio);
    return { kind, reused };
}

/**
 * Markdown 笔记转成富文本（和 Web 的「转换笔记类型」同一种算法）：源码解析成文档，再派生出 Markdown 和摘要。
 * 富文本转 Markdown 不用经过这里：直接用富文本笔记派生的 Markdown。
 */
function toRich(p: { markdown: string }) {
    const doc = markdownToDoc(p.markdown ?? '').doc;
    const json = JSON.stringify(doc);
    const markdown = docToMarkdown(doc);
    return {
        doc: json,
        markdown,
        excerpt: docToExcerpt(doc),
        schemaVersion: EDITOR_SCHEMA_VERSION,
        exceeded: measureRich(json, markdown).exceeded,
    };
}

// ---------------------------------------------------------------------------
// 键盘弹出、WebView 变矮之后，把光标滚回可见范围（docs/15-mobile-client.md 第 5.6 节）。
// 两种编辑器都只在内容或选区变化时滚动，窗口变矮时不管：M9 实测光标会留在键盘后面
// ---------------------------------------------------------------------------

const CARET_MARGIN = 24;

function caretRect(root: HTMLElement): DOMRect | null {
    const selection = window.getSelection();
    if (selection?.rangeCount && root.contains(selection.focusNode)) {
        const range = selection.getRangeAt(0).cloneRange();
        range.collapse(false);
        const rect = range.getBoundingClientRect();
        if (rect.height) return rect;
        // 空行里的光标没有大小，用它所在的元素
        const node = selection.focusNode;
        const element = node instanceof Element ? node : node?.parentElement;
        if (element) return element.getBoundingClientRect();
    }
    // CodeMirror 自己画的光标
    return root.querySelector('.cm-cursor')?.getBoundingClientRect() ?? null;
}

function keepCaretVisible() {
    const c = current;
    if (!c || c.kind === 'viewer' || !c.el.contains(document.activeElement)) return;
    const rect = caretRect(c.el);
    if (!rect) return;
    const scroller = c.markdown ? c.el.querySelector<HTMLElement>('.cm-scroller') : c.el;
    if (!scroller) return;
    const view = scroller.getBoundingClientRect();
    const bottom = Math.min(view.bottom, window.innerHeight) - CARET_MARGIN;
    if (rect.bottom > bottom) scroller.scrollTop += rect.bottom - bottom;
    else if (rect.top < view.top + CARET_MARGIN) scroller.scrollTop -= view.top + CARET_MARGIN - rect.top;
}

let lastHeight = window.innerHeight;
let settle: ReturnType<typeof setTimeout> | undefined;
window.addEventListener('resize', () => {
    const shrunk = window.innerHeight < lastHeight;
    lastHeight = window.innerHeight;
    if (!shrunk) return;
    requestAnimationFrame(keepCaretVisible);
    // 键盘弹出时 WebView 是一帧一帧变矮的，其间 Chromium 自己也会滚一次焦点所在的元素（按当时的高度），
    // 会盖掉上面的调整（富文本实测）。等变矮停下来之后再滚一次
    clearTimeout(settle);
    settle = setTimeout(keepCaretVisible, 200);
});

// ---------------------------------------------------------------------------
// 消息处理
// ---------------------------------------------------------------------------

export function start(boot: { entryMs: number }): void {
    on(
        'init',
        (p: {
            theme?: ThemeName;
            editable?: boolean;
            attachments?: boolean;
            externalMedia?: ExternalMediaPolicy;
            /** 底部留白：可见高度的几成（0 到 1），0 是关掉 */
            endSpace?: number;
        }) => {
            if (p.theme) settings.theme = p.theme;
            if (p.editable !== undefined) settings.editable = p.editable;
            if (p.attachments !== undefined) settings.attachments = p.attachments;
            if (p.externalMedia) settings.externalMedia = p.externalMedia;
            if (typeof p.endSpace === 'number') setEndSpace(p.endSpace);
            document.documentElement.dataset.theme = settings.theme;
            const shown = displayOf(current);
            shown?.setTheme(settings.theme);
            shown?.setCapabilities({ attachments: settings.attachments });
            shown?.setExternalMedia(settings.externalMedia);
            reading?.viewer.setTheme(settings.theme);
            reading?.viewer.setCapabilities({ attachments: settings.attachments });
            reading?.viewer.setExternalMedia(settings.externalMedia);
            return { bridge: BRIDGE_VERSION, schemaVersion: EDITOR_SCHEMA_VERSION };
        },
    );
    on('setDocument', setDocument);
    on('toRich', toRich);
    // 接收别的 App 分享来的内容（M12 阶段 6）：文字和准备好的附件拼成正文，不碰正在显示的笔记
    on('compose', (p: ComposeInput) => {
        const note = composeNote(p);
        return { ...note, doc: note.doc ? JSON.stringify(note.doc) : undefined };
    });
    on('getDocument', async () => {
        const editor = editorOf(current);
        if (!editor) throw new Error('no editor');
        dirtySent = false;
        return editor.getDocument();
    });
    on(
        'exec',
        (p: { command: CommandName; args?: CommandArgs }) => editorOf(current)?.exec(p.command, p.args) ?? false,
    );
    on('setView', async (p: { mode: ViewMode }) => {
        const markdown = current?.markdown;
        if (!markdown) return;
        markdownMode = p.mode;
        markdown.setView(p.mode);
        if (p.mode === 'preview') await markdown.whenPreviewReady();
    });
    on('setTheme', (p: { theme: ThemeName }) => {
        settings.theme = p.theme;
        document.documentElement.dataset.theme = p.theme;
        displayOf(current)?.setTheme(p.theme);
        reading?.viewer.setTheme(p.theme);
    });
    on('loadExternalMedia', () => (reading?.viewer ?? displayOf(current))?.loadExternalMedia());
    on('setFullscreen', (p: { on: boolean }) => setFullscreen(p.on));
    on('scrollToHeading', (p: { id: string }) => (reading?.viewer ?? displayOf(current))?.scrollToHeading(p.id));
    on('openReading', openReading);
    on('closeReading', () => closeReading());
    // 能不能改（私密笔记断网时只读，D46）：内容和撤销记录不动，连上后恢复
    on('setEditable', (p: { editable: boolean }) => editorOf(current)?.setEditable(p.editable));
    on('focus', () => editorOf(current)?.focus());
    on('blur', () => editorOf(current)?.blur());
    // 离开编辑页、上锁时：销毁编辑器，正文不再留在页面里
    on('clear', () => {
        destroyCurrent();
        setFullscreen(false);
    });

    // 插入附件：App 用原生的选择器选好文件、自己加密上传，编辑器只显示占位和进度，最后插入节点。
    // 编辑器包的上传入口要的是浏览器的 File，这里给一个空的 File 占位（编辑器只用到它的文件名）
    on('beginUpload', (p: { token: string; name: string }) => {
        let resolve!: (value: UploadedAttachment) => void;
        let reject!: (reason: Error) => void;
        const promise = new Promise<UploadedAttachment>((ok, fail) => {
            resolve = ok;
            reject = fail;
        });
        const pending: PendingUpload = { resolve, reject, promise };
        const file = new File([], p.name);
        uploadsByFile.set(file, pending);
        uploadsByToken.set(p.token, pending);
        return editorOf(current)?.exec('upload', { files: [file] }) ?? false;
    });
    on('uploadProgress', (p: { token: string; ratio: number }) => uploadsByToken.get(p.token)?.onProgress?.(p.ratio));
    on('finishUpload', (p: { token: string; attachment: UploadedAttachment }) => {
        uploadsByToken.get(p.token)?.resolve(p.attachment);
        uploadsByToken.delete(p.token);
    });
    on('failUpload', (p: { token: string; reason?: string }) => {
        uploadsByToken.get(p.token)?.reject(new Error(p.reason ?? 'failed'));
        uploadsByToken.delete(p.token);
    });

    // 页面里的报错和内容安全策略的拦截都报给 App，日志里能看到
    window.addEventListener('error', (event) => post('jsError', { message: event.message, source: event.filename }));
    window.addEventListener('unhandledrejection', (event) =>
        post('jsError', { message: String(event.reason?.message ?? event.reason) }),
    );
    document.addEventListener('securitypolicyviolation', (event) =>
        post('cspViolation', { directive: event.effectiveDirective, blocked: event.blockedURI }),
    );

    post('ready', {
        bridge: BRIDGE_VERSION,
        schemaVersion: EDITOR_SCHEMA_VERSION,
        userAgent: navigator.userAgent,
        editContext: 'EditContext' in window,
        // 从导航开始算起的毫秒数：入口脚本开始执行、编辑器加载完
        timing: { entry: boot.entryMs, ready: performance.now() },
    });
}
