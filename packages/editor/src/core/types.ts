// 编辑器包对外的类型：宿主接口、命令、状态（docs/13-editor-spec.md 第 6 节）。
// 这个文件只有类型，不引入任何运行时代码，所有入口都可以放心引用。

/**
 * 文档 JSON 的节点。结构与 Tiptap 的 JSONContent 相同，但不依赖 Tiptap 的类型，
 * 只读渲染器因此可以不带上编辑器。
 */
export type DocMark = { type: string; attrs?: Record<string, any> };
export type DocNode = {
    type?: string;
    attrs?: Record<string, any>;
    content?: DocNode[];
    marks?: DocMark[];
    text?: string;
};

export type NoteFormat = 'rich' | 'markdown';
export type ThemeName = 'light' | 'dark';
/** Markdown 笔记的三种视图（规范 10.3） */
export type ViewMode = 'source' | 'split' | 'preview';
/** 外部媒体的加载策略（规范 4.4.1）：始终加载 / 点击后加载 / 安全加载 / 不加载。
 * `proxy`（安全加载）：图片向宿主的 `proxiedImageUrl` 要代取地址，不用点；视频和音频点击后直连。
 * 宿主没有提供代取地址时，图片和「点击后加载」一样 */
export type ExternalMediaPolicy = 'always' | 'click' | 'proxy' | 'never';
export type MediaKind = 'image' | 'video' | 'audio';

export interface Capabilities {
    /** 当前实例是否启用了附件。未启用时附件节点显示「附件不可用」，上传入口关闭 */
    attachments: boolean;
    /**
     * 不提供的附件种类，和代替它们显示的一句说明。用在分享页上：主人可以不让访客拿到视频和文件。
     * 这些种类的附件不向宿主要地址，文件卡片也点不开。不带这一项时保持原样，null 表示全部提供。
     * 只有只读渲染器理会它，两种编辑器忽略。
     */
    blocked?: BlockedAttachments | null;
}

export interface BlockedAttachments {
    kinds: readonly (MediaKind | 'file')[];
    note: string;
}

/** `resolveAttachment` 的结果：可加载的地址，和一个「用完后释放」的回调 */
export interface ResolvedAttachment {
    url: string;
    release(): void;
}

/** `uploadAttachment` 的结果。编辑器按 `kind` 决定插入图片、视频、音频还是文件卡片 */
export interface UploadedAttachment {
    /** 附件 id：写进节点的 `attachmentId`，或 Markdown 源码里的 `sn-attachment:<id>` */
    id: string;
    /** 文件名。图片的说明、视频和音频的标题用它去掉扩展名的部分；文件卡片用全名 */
    name: string;
    /** 字节数，显示在文件卡片上 */
    size: number;
    kind: MediaKind | 'file';
}

/**
 * 需要宿主向用户显示的提示。
 * - `attachments-disabled`：此实例未启用附件（插入、粘贴或拖入文件时）
 * - `upload-unavailable`：实例启用了附件，但宿主没有提供上传能力（没有 `uploadAttachment`）
 * - `size-warning`：正文达到上限的 80%
 * - `size-exceeded`：正文超过上限，应拒绝保存并建议拆分
 * - `external-media-rejected`：要插入的媒体地址不是 `https://`
 */
export type NoticeCode =
    'attachments-disabled' | 'upload-unavailable' | 'size-warning' | 'size-exceeded' | 'external-media-rejected';

export interface ContentErrorInfo {
    /** `newer`：笔记由更新版本的编辑器创建；`invalid`：内容不符合 schema */
    reason: 'newer' | 'invalid';
    message: string;
    /** 笔记保存时的 schema 版本 */
    schemaVersion: number;
    /** 本编辑器认识的最高版本 */
    editorSchemaVersion: number;
}

export interface ExternalMediaInfo {
    /** 本篇里外部媒体（`https://` 的图片、视频、音频）的个数 */
    total: number;
    /** 其中还没有加载的个数 */
    pending: number;
}

/** 目录里的一项：文档里的一个标题（规范第 6 节的「目录」） */
export interface OutlineItem {
    /** 这一版目录里的编号，按出现顺序 `h0`、`h1`……；文档改了就重新编，只在拿到它的那一版目录里有效 */
    id: string;
    /** 1–4（schema 的标题只有四级，第 4 节） */
    level: 1 | 2 | 3 | 4;
    /** 标题的纯文字：去掉标记，公式取源码，首尾空白去掉、中间连续的空白压成一个；空标题是空串，宿主自己显示占位 */
    text: string;
}

/** 两种编辑器共用的命令名。Markdown 源码编辑器里的实现是插入或包裹对应的语法 */
export type CommandName =
    | 'bold'
    | 'italic'
    | 'strike'
    | 'code'
    | 'underline'
    | 'highlight'
    | 'superscript'
    | 'subscript'
    | 'paragraph'
    | 'heading'
    | 'blockquote'
    | 'bulletList'
    | 'orderedList'
    | 'taskList'
    | 'codeBlock'
    | 'horizontalRule'
    | 'link'
    | 'unlink'
    | 'table'
    | 'addRowBefore'
    | 'addRowAfter'
    | 'deleteRow'
    | 'addColumnBefore'
    | 'addColumnAfter'
    | 'deleteColumn'
    | 'toggleHeaderRow'
    | 'deleteTable'
    | 'inlineMath'
    | 'blockMath'
    | 'diagram'
    | 'image'
    | 'video'
    | 'audio'
    | 'upload'
    | 'indent'
    | 'outdent'
    | 'undo'
    | 'redo'
    | 'find'
    /** 文字颜色（只有富文本）：args.color 是 TEXT_COLORS 里的一个或者 #rrggbb，null 表示去掉颜色 */
    | 'textColor'
    /** 清除格式（只有富文本）：去掉选中文字的加粗、颜色等行内格式，链接和段落结构不变 */
    | 'clearFormat';

/**
 * 文字颜色的预设（schema v2）。预设存的是名字，明暗主题下各用一组合适的色值。
 * schema v3 起也可以是自定义的颜色：#rrggbb（小写），两种主题下都按原样显示。
 */
export const TEXT_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'] as const;
export type TextColor = (typeof TEXT_COLORS)[number];

/** 高亮（背景色）的预设（schema v3）。yellow 是默认的那种，存的时候不写颜色 */
export const HIGHLIGHT_COLORS = ['yellow', 'red', 'orange', 'green', 'blue', 'purple', 'gray'] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

/** 颜色：预设的名字，或者 #rrggbb */
export type ColorValue = string;

/** 自定义的颜色只认六位的 #rrggbb：不让文档里出现别的写法（url()、表达式之类） */
export const isCustomColor = (value: unknown): value is string =>
    typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);

/** 规范成存储的写法：预设原样，自定义的转小写。不认识的返回 null */
export function normalizeColor(value: unknown, presets: readonly string[]): ColorValue | null {
    if (typeof value !== 'string') return null;
    if (presets.includes(value)) return value;
    return isCustomColor(value) ? value.toLowerCase() : null;
}

/** 各命令的参数。没列出的命令不带参数 */
export interface CommandArgs {
    /** `heading`：1–4 */
    level?: number;
    /** `link`：地址。不传时富文本编辑器打开链接浮层，源码编辑器插入待填的链接语法 */
    href?: string;
    /** `codeBlock`：语言名 */
    language?: string;
    /** `table`：行数、列数、是否带表头 */
    rows?: number;
    cols?: number;
    withHeaderRow?: boolean;
    /** `inlineMath` / `blockMath`：公式源码 */
    latex?: string;
    /** `diagram`：Mermaid 源码 */
    code?: string;
    /** `image` / `video` / `audio`：外部地址（只接受 `https://`）与说明文字 */
    src?: string;
    alt?: string;
    title?: string;
    /** `upload`：要上传的文件。宿主的工具栏自己弹文件选择框，把选中的文件交过来 */
    files?: File[];
    /**
     * `textColor`：预设的名字或者 #rrggbb；null 表示去掉颜色。
     * `highlight`：同上（预设见 HIGHLIGHT_COLORS）；null 表示去掉高亮；不给时在默认的黄色高亮和没有之间切换
     */
    color?: ColorValue | null;
}

export type MarkName =
    'bold' | 'italic' | 'strike' | 'code' | 'underline' | 'highlight' | 'superscript' | 'subscript' | 'link';

export type BlockName =
    'paragraph' | 'heading' | 'blockquote' | 'bulletList' | 'orderedList' | 'taskList' | 'codeBlock' | 'table';

/** 选区变化时给工具栏的状态 */
export interface SelectionState {
    /** 选区是否是一个光标（没有选中内容） */
    empty: boolean;
    /** 当前生效的标记 */
    marks: Record<MarkName, boolean>;
    /** 光标所在的块（含外层的引用、列表、表格） */
    blocks: Record<BlockName, boolean>;
    /** 光标在标题里时是几级标题，否则为 null */
    headingLevel: number | null;
    /** 光标在链接上时的地址，否则为 null */
    linkHref: string | null;
    /** 光标处文字的颜色（预设的名字或 #rrggbb），没有设颜色时为 null。Markdown 笔记里始终是 null */
    textColor: ColorValue | null;
    /** 光标处高亮的颜色（默认的是 yellow），没有高亮时为 null。Markdown 笔记里始终是 null */
    highlightColor: ColorValue | null;
    /** 每个命令此刻能否执行 */
    can: Record<CommandName, boolean>;
}

/** 编辑器需要外部能力时调用的接口。全部可选：没提供的能力对应的功能不出现或不生效 */
export interface EditorHost {
    /** 把附件 id 变成可加载的地址 */
    resolveAttachment?(id: string): Promise<ResolvedAttachment>;
    /** 同上，取缩略图。目前只用在视频附件的封面上；取不到（Promise 拒绝）不影响播放 */
    resolveThumbnail?(id: string): Promise<ResolvedAttachment>;
    /** 外部图片的代取地址（同源）。「安全加载」时用，见 `ExternalMediaPolicy` */
    proxiedImageUrl?(src: string): string;
    /**
     * 上传一个文件。`upload` 命令、粘贴文件、拖入文件都走这里，每个文件调用一次，互不等待：
     * 要限制同时上传的个数、排队、重试，都由宿主在这个函数里做。
     *
     * - `onProgress` 的参数是 0–1 的进度，编辑器显示在占位上；不调用也可以。
     * - 上传期间编辑器在插入位置显示一个占位（不进入文档），成功后换成真正的内容。
     * - 失败时让 Promise 拒绝（reject）。编辑器只去掉占位，**不会**再调用 `onNotice`：
     *   失败的原因（超出配额、文件太大、网络断开……）只有宿主知道，由宿主自己告诉用户。
     * - 上传期间换了文档或编辑器被销毁，结果会被丢弃、不插入。编辑器没有办法取消上传，
     *   这时附件已经传上去但没有被任何笔记引用，按未引用附件的规则回收。
     */
    uploadAttachment?(file: File, onProgress?: (ratio: number) => void): Promise<UploadedAttachment>;
    /** 用户点击了链接 */
    openLink?(href: string): void;
    /**
     * 把文字放进剪贴板（代码块的「复制」）。不提供时用浏览器的剪贴板接口；App 由宿主写系统剪贴板。
     * Promise 拒绝时按钮显示「复制失败」
     */
    copyText?(text: string): Promise<void> | void;
    /** 用户点击了文件卡片。图片、视频、音频附件直接在正文里显示和播放，不经过这里 */
    openAttachment?(id: string): void;
    /** 内容有改动 */
    onDirty?(): void;
    /** 选区变化 */
    onSelectionChange?(state: SelectionState): void;
    /** 内容校验失败，或笔记的 schema 版本高于编辑器：文档已改为只读显示 */
    onContentError?(info: ContentErrorInfo): void;
    /** 需要宿主向用户显示一条提示 */
    onNotice?(code: NoticeCode): void;
    /**
     * 本篇外部媒体的个数有变化。规范的接口表里没有这一项，是为宿主的
     * 「本篇有 N 个外部媒体 · 全部加载」提示补的：不给个数，宿主画不出这一行。
     */
    onExternalMediaChange?(info: ExternalMediaInfo): void;
    /**
     * 目录变了：载入文档后一次；之后标题增、删、改了，停止输入约 300 毫秒后。没有标题时是空数组。
     * 内容没变时不重复调用。数组和各项都是冻结的，和 `getOutline()` 返回的是同一个
     */
    onOutlineChange?(items: OutlineItem[]): void;
    /**
     * 正在看的是哪一节变了：可见区域顶部往下四分之一高度那条线以上的最后一个标题；还没到第一个标题时是 null。
     * 滚动、改内容、换文档时按需调用，值没变不调用
     */
    onActiveHeadingChange?(id: string | null): void;
}

/** 目录的两个方法：两种编辑器和只读渲染器都有（规范第 6 节） */
export interface OutlineAccess {
    /** 当前这一版目录（和最近一次 onOutlineChange 给的相同；冻结的，不能改） */
    getOutline(): OutlineItem[];
    /**
     * 滚到这个标题：标题的上沿停在可见区域顶部往下约 16 像素。平滑滚动，用户设了「减少动态效果」时直接跳。
     * 不移动光标、不抢焦点、不改地址栏的 hash、不算改动（不调 onDirty）。id 不在当前目录里时什么都不做
     */
    scrollToHeading(id: string): void;
}

/** `setDocument` 的输入 */
export type DocumentInput =
    | {
          format: 'rich';
          doc: DocNode;
          /** 笔记保存时的 schema 版本。不传时按当前版本处理 */
          schemaVersion?: number;
      }
    | { format: 'markdown'; markdown: string };

export interface SetDocumentOptions {
    /** 默认 true */
    editable?: boolean;
}

export interface SizePart {
    bytes: number;
    limit: number;
}

/** 正文大小与上限的比较（规范第 8 节） */
export interface SizeReport {
    /** 任何一项超过上限。为 true 时宿主应拒绝保存并建议拆分 */
    exceeded: boolean;
    /** 任何一项达到上限的 80% */
    warning: boolean;
    /** 富文本笔记的文档 JSON；Markdown 笔记没有这一项 */
    doc?: SizePart;
    /** 富文本笔记派生的 Markdown，或 Markdown 笔记的源码 */
    markdown: SizePart;
}

interface SnapshotCommon {
    /** 摘要：纯文本，最长 200 字符 */
    excerpt: string;
    /** 引用的附件 id，去重，按出现顺序 */
    attachmentIds: string[];
    size: SizeReport;
}

export type DocumentSnapshot =
    | (SnapshotCommon & {
          format: 'rich';
          doc: DocNode;
          /** 保存时应写入的 schema 版本（即本编辑器的版本） */
          schemaVersion: number;
          /** 派生的 Markdown */
          markdown: string;
      })
    | (SnapshotCommon & {
          format: 'markdown';
          /** 源码，与输入逐字一致 */
          markdown: string;
      });

/** 两种编辑器共同的对外接口（规范第 6 节的第二张表） */
export interface NoteEditor extends OutlineAccess {
    /** 载入笔记。`format` 必须与这个编辑器的类型一致 */
    setDocument(input: DocumentInput, options?: SetDocumentOptions): void;
    /**
     * 取出内容。没有载入文档、或文档因版本过高、校验失败而只读显示时会拒绝（reject）：
     * 这两种情况下没有可以保存的内容。
     */
    getDocument(): Promise<DocumentSnapshot>;
    /** 仅 Markdown 笔记有效；富文本编辑器忽略 */
    setView(mode: ViewMode): void;
    /** 执行命令。返回是否执行了 */
    exec(command: CommandName, args?: CommandArgs): boolean;
    /**
     * 改成可编辑或只读，内容、撤销记录、光标都不动（例如私密笔记断网时只读，连上后恢复）。
     * 没有载入文档、或者文档只能只读显示（版本过高、校验失败）时什么都不做
     */
    setEditable(editable: boolean): void;
    focus(): void;
    blur(): void;
    setTheme(theme: ThemeName): void;
    setExternalMedia(policy: ExternalMediaPolicy): void;
    /** 「点击后加载」策略下，一次加载当前笔记里的全部外部媒体 */
    loadExternalMedia(): void;
    setCapabilities(capabilities: Capabilities): void;
    destroy(): void;
}
