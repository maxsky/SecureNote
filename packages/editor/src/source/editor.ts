// Markdown 源码编辑器（docs/13-editor-spec.md 第 10 节）。基于 CodeMirror 6，不带工具栏。
// 源码就是全部：原样保存，一字不改。预览是把源码解析成与富文本笔记同一个 schema 的文档再显示。
import { SIZE_LIMITS, SIZE_WARNING_RATIO } from '../core/constants';
import { lastAtOrBefore } from '../core/outline';
import { createSizeWatcher, measureMarkdown } from '../core/size';
import type {
    CommandArgs,
    CommandName,
    DocumentSnapshot,
    EditorHost,
    NoteEditor,
    NoticeCode,
    ViewMode,
} from '../core/types';
import type { UploadContext } from '../core/upload';
import { setupRoot } from '../viewer';
import { setRenderTheme } from '../viewer/lazy';
import { MediaContext } from '../viewer/media';
import {
    activeIndexIn,
    activeLine,
    atScrollEnd,
    createOutlineState,
    frameThrottle,
    scrollToTop,
    visibleBand,
    watchResize,
} from '../viewer/outline';
import { type SourceView, createSourceView } from './codemirror';
import { commandKeys, execCommand, selectionState } from './commands';
import { createParseClient, createPreviewPane } from './preview';
import type { OutlineEntry } from './preview-engine';
import { createScrollSync } from './sync';
import { dropFiles, uploadFiles } from './upload';

/** 停止输入多久之后更新预览（规范 10.4）；源码视图里是更新目录 */
const PREVIEW_DELAY_MS = 300;
/** 源码超过这个长度时，预览的更新再让到浏览器空闲的时候 */
const IDLE_THRESHOLD = 100_000;
const SIZE_CHECK_DELAY_MS = 500;

export interface MarkdownEditor extends NoteEditor {
    /** 预览追上当前源码之后完成。测试和「切到预览后再截图」这类场景用 */
    whenPreviewReady(): Promise<void>;
}

export function createMarkdownEditor(root: HTMLElement, host: EditorHost = {}): MarkdownEditor {
    const getHost = () => host;
    const notify = (code: NoticeCode) => host.onNotice?.(code);
    const media = new MediaContext(getHost);
    const teardownRoot = setupRoot(root, getHost);
    let attachments = false;

    const frame = document.createElement('div');
    frame.className = 'sn-md';
    const sourcePane = document.createElement('div');
    sourcePane.className = 'sn-md-source';
    const previewPane = document.createElement('div');
    previewPane.className = 'sn-md-preview sn-content';
    frame.append(sourcePane, previewPane);
    root.append(frame);

    const parser = createParseClient();
    const pane = createPreviewPane(previewPane, media);
    const sizeWatcher = createSizeWatcher(notify);

    let mode: ViewMode = 'source';
    let source: SourceView | null = null;
    let sync: ReturnType<typeof createScrollSync> | null = null;
    let previewTimer: ReturnType<typeof setTimeout> | undefined;
    let sizeTimer: ReturnType<typeof setTimeout> | undefined;
    /** 每载入一篇文档加 1：上一篇文档还在路上的解析结果回来时据此丢弃 */
    let generation = 0;
    /** 预览已经反映的源码；与当前源码不同就说明预览过期了 */
    let previewed: string | null = null;
    let rendering: Promise<void> | null = null;
    /** 这一轮渲染进行期间又有人要求渲染：跑完之后再检查一遍 */
    let renderAgain = false;
    /** 预览面板里没有可以复用的块：下一次解析要把所有块的节点都带回来 */
    let fresh = true;
    let statePending = false;

    // 目录（规范第 6 节）：和预览出自 Worker 里的同一次解析。预览视图、分栏时随预览一起来；
    // 源码视图不画预览，单独向 Worker 要目录（解析有按块的缓存，只重新解析改过的块）
    const outline = createOutlineState(getHost);
    /** 目录各项在源码里的起始行（0 起），和 outline 的各项一一对应 */
    let outlineLines: number[] = [];
    /** 目录是从哪一版源码取的：和预览画的是同一版时，目录各项在预览里按行就能找到 */
    let outlineSource: string | null = null;
    /** 发出过几次带目录的请求；结果回来时比它旧的不用（Worker 出错改在主线程重做时顺序可能乱） */
    let outlineAsked = 0;
    let outlineApplied = 0;
    /** 载入文档后还没报过目录：下一次一样也要报 */
    let outlineFirst = true;
    let outlineBusy = false;
    let outlineAgain = false;
    let cancelScroll = () => {};
    const tracker = frameThrottle(() => {
        // 宿主不关心「正在看哪一节」（例如 App 的编辑页）就不量
        if (!host.onActiveHeadingChange) return;
        const index = activeIndex();
        if (index !== undefined) outline.setActive(index);
    });
    // 「正在看哪一节」：两栏各自滚动（源码栏在载入文档时重建，它的监听在那里挂）；
    // 窗口或编辑器自己变了大小（旁边展开了目录栏）也要重算，换行变了标题的位置就变了
    previewPane.addEventListener('scroll', tracker.schedule, { passive: true });
    window.addEventListener('resize', tracker.schedule, { passive: true });
    const unwatchResize = watchResize(frame, tracker.schedule);
    const unwatchScroll = () => {
        previewPane.removeEventListener('scroll', tracker.schedule);
        window.removeEventListener('resize', tracker.schedule);
        unwatchResize();
    };

    const applyMode = () => frame.setAttribute('data-view', mode);
    applyMode();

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
    function exec(command: CommandName, args?: CommandArgs): boolean {
        return source ? execCommand(source.view, uploadContext, command, args) : false;
    }

    /**
     * 让预览追上当前的源码。同一时间只有一次解析在路上，结果按顺序全部应用：
     * Worker 不重复传没变的块，漏掉一次结果的话后面的就补不全了。
     */
    function renderPreview(): Promise<void> {
        if (rendering) {
            // 已经有一轮在跑：让它跑完之后再检查一遍，而不是另起一个。
            // 不能只是把它返回了事：组件挂载时会按初始视图触发一次（那时还没有文档，这一轮什么都不做），
            // 紧接着载入文档时如果不要求它再检查，预览就永远不会画出来
            renderAgain = true;
            return rendering;
        }
        const run = (async () => {
            try {
                do {
                    renderAgain = false;
                    await renderLoop();
                } while (renderAgain);
            } finally {
                // 上面至少等待过一次，所以执行到这里时下面的赋值早已完成，可以放心清掉
                rendering = null;
            }
        })();
        rendering = run;
        return run;
    }

    async function renderLoop(): Promise<void> {
        while (source && mode !== 'source') {
            const current = generation;
            const markdown = source.getValue();
            if (markdown === previewed) break;
            const asked = (outlineAsked += 1);
            const { blocks, outline: entries } = await parser.preview(markdown, fresh);
            // 等结果的时候换了文档：这一份不能用，而且面板已经清空，下一次要带全
            if (current !== generation) {
                fresh = true;
                continue;
            }
            pane.apply(blocks);
            fresh = false;
            previewed = markdown;
            if (mode === 'split') sync?.align();
            applyOutline(entries, asked, markdown);
        }
    }

    /** 源码视图里取目录：同一时间只有一次在路上，期间又有改动就跑完再取一次 */
    async function refreshOutline(): Promise<void> {
        if (outlineBusy) {
            outlineAgain = true;
            return;
        }
        outlineBusy = true;
        try {
            do {
                outlineAgain = false;
                if (!source) break;
                const current = generation;
                const asked = (outlineAsked += 1);
                const markdown = source.getValue();
                const { outline: entries } = await parser.outline(markdown);
                if (current === generation) applyOutline(entries, asked, markdown);
            } while (outlineAgain);
        } finally {
            outlineBusy = false;
        }
    }

    function applyOutline(entries: OutlineEntry[], asked: number, markdown: string) {
        if (asked < outlineApplied) return;
        outlineApplied = asked;
        outlineSource = markdown;
        outlineLines = entries.map((entry) => entry.line);
        outline.publish(
            entries.map(({ level, text }) => ({ level, text })),
            outlineFirst,
        );
        outlineFirst = false;
        tracker.schedule();
    }

    /** 停止输入一会儿之后：预览、分栏时更新预览（目录随它一起来），源码视图只更新目录 */
    function schedulePreview() {
        clearTimeout(previewTimer);
        if (!source) return;
        const long = source.view.state.doc.length > IDLE_THRESHOLD;
        const run = () => void (mode === 'source' ? refreshOutline() : renderPreview());
        previewTimer = setTimeout(() => {
            if (long && typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1000 });
            else run();
        }, PREVIEW_DELAY_MS);
    }

    /**
     * 正在看第几个标题（规范第 6 节）。源码视图看源码栏：那条线落在哪一行，就是行号不超过它的最后一个标题；
     * 预览、分栏看预览栏：标题所在的块的上沿在那条线以上的最后一个。看不见时是 undefined
     */
    function activeIndex(): number | undefined {
        if (!source) return undefined;
        const count = outlineLines.length;
        if (mode !== 'source') {
            // 标题所在的块就是标题：块里只有它，块的上沿就是标题的上沿。量块不量标题：
            // 屏幕外的块用 content-visibility 跳过了布局，量里面的元素会逼浏览器把它排一遍
            return activeIndexIn(
                previewPane,
                count,
                (index) => pane.blockAt(outlineLines[index]!)?.getBoundingClientRect().top ?? null,
            );
        }
        const { view } = source;
        const band = visibleBand(view.scrollDOM);
        if (!band) return undefined;
        if (count > 0 && atScrollEnd(view.scrollDOM)) return count - 1;
        const height = activeLine(band) - view.documentTop;
        const block = view.lineBlockAtHeight(height);
        // 那条线在第一行之上（可见区域比源码的上边距还矮）时，一行都还没到
        const line = view.state.doc.lineAt(block.from).number - 1 - (height < block.top ? 1 : 0);
        return lastAtOrBefore(count, (index) => outlineLines[index]!, line);
    }

    /** 跳到目录第 index 项：源码视图滚源码栏，把那一行放到顶上；预览、分栏滚预览栏，分栏的源码栏由滚动同步跟上 */
    function scrollToEntry(index: number) {
        if (!source) return;
        const line = outlineLines[index]!;
        cancelScroll();
        if (mode === 'source') {
            const { view } = source;
            const pos = view.state.doc.line(Math.min(view.state.doc.lines, line + 1)).from;
            cancelScroll = scrollToTop(view.scrollDOM, () =>
                pos <= view.state.doc.length ? view.documentTop + view.lineBlockAt(pos).top : null,
            );
            return;
        }
        cancelScroll = scrollToTop(previewPane, () => pane.blockAt(line)?.getBoundingClientRect().top ?? null);
    }

    /** 量一下源码的大小，跨过 80% 或 100% 时提示。检查本身很便宜：先按字符数粗估，接近上限才逐字节数 */
    function checkSize() {
        if (!source) return;
        // 一个字符最多 3 个字节（代理对是 2 个单元 4 个字节）：离 80% 还远时不必精确计算
        if (source.view.state.doc.length * 3 < SIZE_LIMITS.markdownSource * SIZE_WARNING_RATIO) {
            return sizeWatcher.reset();
        }
        sizeWatcher.update(measureMarkdown(source.getValue()));
    }

    /** 输入时用：停下来一会儿再检查，不跟着每个字符算 */
    function scheduleSizeCheck() {
        clearTimeout(sizeTimer);
        sizeTimer = setTimeout(checkSize, SIZE_CHECK_DELAY_MS);
    }

    function scheduleState() {
        if (statePending) return;
        statePending = true;
        queueMicrotask(() => {
            statePending = false;
            if (source) host.onSelectionChange?.(selectionState(source.view, uploadContext));
        });
    }

    function unmount() {
        clearTimeout(previewTimer);
        clearTimeout(sizeTimer);
        cancelScroll();
        tracker.cancel();
        generation += 1;
        outline.clear();
        outlineLines = [];
        outlineSource = null;
        outlineFirst = true;
        sync?.destroy();
        sync = null;
        source?.destroy();
        source = null;
        previewed = null;
        fresh = true;
        pane.clear();
        media.reset();
    }

    return {
        setDocument(input, options = {}) {
            if (input.format !== 'markdown') throw new Error('The Markdown editor can only load Markdown notes');
            unmount();
            sizeWatcher.reset();
            const created = createSourceView({
                parent: sourcePane,
                doc: input.markdown,
                editable: options.editable ?? true,
                keys: commandKeys(exec),
                onChange() {
                    host.onDirty?.();
                    schedulePreview();
                    scheduleSizeCheck();
                },
                onSelection: scheduleState,
                onFiles(files, event) {
                    if (event) dropFiles(created.view, uploadContext, files, event);
                    else uploadFiles(created.view, uploadContext, files);
                },
            });
            source = created;
            sync = createScrollSync({
                view: created.view,
                preview: previewPane,
                lines: pane.lines,
                enabled: () => mode === 'split',
            });
            created.view.scrollDOM.addEventListener('scroll', tracker.schedule, { passive: true });
            scheduleState();
            // 打开时立刻检查大小，不排在定时器后面：大文档的预览要画好几秒，定时器要等它画完才轮得到，
            // 「快到上限了」的提示不应该跟着等
            checkSize();
            // 打开时不等防抖，直接画预览（目录随它一起来）；源码视图只取目录
            if (mode === 'source') void refreshOutline();
            else void renderPreview();
        },

        async getDocument(): Promise<DocumentSnapshot> {
            if (!source) throw new Error('Nothing to save: no document is loaded');
            const markdown = source.getValue();
            const size = measureMarkdown(markdown);
            sizeWatcher.update(size);
            // 摘要和附件引用要解析源码才知道，交给预览用的那个解析服务（它有按块的缓存）
            const { excerpt, attachmentIds } = await parser.analyze(markdown);
            return { format: 'markdown', markdown, excerpt, attachmentIds, size };
        },

        setView(next) {
            if (next === mode) return;
            mode = next;
            applyMode();
            cancelScroll();
            // 源码面板从隐藏变成可见之后要重新量尺寸
            source?.view.requestMeasure();
            if (mode !== 'source') void renderPreview();
            // 「正在看」换了依据（源码栏或预览栏）
            tracker.schedule();
        },

        getOutline: () => outline.items(),
        scrollToHeading(id) {
            const index = outline.indexOf(id);
            if (index < 0 || !source) return;
            // 预览、分栏时目录和预览出自同一次解析，按行就能找到；只有刚从源码视图切过来、
            // 预览还没画好时目录比预览新：画好了再滚（那时的目录和预览又是同一版了）
            if (mode === 'source' || outlineSource === previewed) return scrollToEntry(index);
            const current = generation;
            void renderPreview().then(() => {
                if (current === generation && mode !== 'source' && index < outline.count()) scrollToEntry(index);
            });
        },

        exec,
        setEditable(value) {
            source?.setEditable(value);
            scheduleState();
        },
        focus: () => source?.view.focus(),
        blur: () => source?.view.contentDOM.blur(),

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

        async whenPreviewReady() {
            clearTimeout(previewTimer);
            await renderPreview();
        },

        destroy() {
            unmount();
            unwatchScroll();
            parser.destroy();
            frame.remove();
            teardownRoot();
        },
    };
}
