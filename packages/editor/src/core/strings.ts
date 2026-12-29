// 编辑区内部显示的文字（占位框、浮层按钮）。工具栏和提示条由宿主实现，不在这里。
//
// 语言由宿主通过 <html lang> 告诉编辑器（docs/14-web-client.md 第 9 节）：en 开头用英文，其余用中文。
// 编辑器的代码是按需加载的，载入时宿主早已设好 lang，所以在这里读一次就定下来；不需要宿主调用任何函数，
// 也不会为了设语言把编辑器拉进首屏。预览的 Worker 里没有 document，按中文：它只做解析，不产生给人看的文字。

export type EditorLocale = 'zh-CN' | 'en';

export const EDITOR_LOCALE: EditorLocale =
    typeof document !== 'undefined' && /^en(?:-|$)/i.test(document.documentElement.lang) ? 'en' : 'zh-CN';

const ZH = {
    attachmentUnavailable: '附件不可用',
    attachmentLoading: '正在加载附件…',
    attachmentFailed: '附件加载失败',
    fileFallbackName: '附件',
    uploading: '正在上传',
    externalKind: { image: '外部图片', video: '外部视频', audio: '外部音频' },
    externalClickToLoad: '点击加载',
    externalLoadDirectly: '直接加载',
    externalDisabled: '已设置为不加载外部媒体',
    externalFailed: { image: '图片无法加载', video: '视频无法加载', audio: '音频无法加载' },
    externalInvalid: '无法显示的媒体地址',
    unknownNode: (type: string) => `[此内容需要更新版本才能显示：${type}]`,
    mathTooLong: '公式过长',
    mathEmpty: '空公式',
    mathPlaceholder: '输入 LaTeX 公式',
    math: {
        unsupported: (command: string) => `不支持 ${command}`,
        unsupportedEnvironment: (name: string) => `不支持环境 ${name}`,
        mismatch: (begin: string, end: string) => `\\begin{${begin}} 和 \\end{${end}} 对不上`,
        extra: (what: string) => `多了 ${what}`,
        missing: (what: string) => `少了 ${what}`,
        missingAfter: (what: string) => `${what} 后面少了内容`,
        missingArgument: (command: string) => `${command} 后面少了内容`,
        doubleScript: '连着两个上标或下标，用 {} 分开',
        notInText: (command: string) => `${command} 不能放在文字里`,
        onlyInText: (command: string) => `${command} 只能放在 \\text{} 里`,
        badColor: (color: string) => `颜色写错了：${color}`,
        tooManyExpansions: '宏展开的次数太多',
        noLinks: '公式里不能放链接',
        noImages: '公式里不能放图片',
        wrongAt: (position: number) => `第 ${position} 个字符附近写错了`,
        wrong: '公式写错了',
    },
    diagramTooLong: '图表源码过长',
    diagramEmpty: '空图表',
    diagramExternal: '图表不能引用外部图片或样式',
    diagramSmartPunctuation:
        '源码里有弯引号（“”‘’）或长破折号（—），可能是 iPhone 的「智能标点」改的：图表要用直引号和 --。可以在 iPhone 的「设置 › 通用 › 键盘」里关掉「智能标点」。',
    /** 插入图表时的示例 */
    diagramTemplate: 'flowchart TD\n    A[开始] --> B[结束]',
    done: '完成',
    /** 代码块右上角（触屏是顶上一行）的复制按钮 */
    code: {
        copy: '复制',
        copied: '已复制',
        failed: '复制失败',
        copyLabel: '复制代码',
    },
    link: {
        placeholder: 'https://',
        apply: '确定',
        open: '打开',
        remove: '移除链接',
        invalid: '只支持 http、https 和 mailto 链接',
    },
    table: {
        addRowBefore: '上方插入行',
        addRowAfter: '下方插入行',
        deleteRow: '删除行',
        addColumnBefore: '左侧插入列',
        addColumnAfter: '右侧插入列',
        deleteColumn: '删除列',
        toggleHeaderRow: '表头',
        deleteTable: '删除表格',
        /** Markdown 里插入表格时，表头单元格里的占位字 */
        headerCell: '表头',
    },
    readOnly: {
        newer: '这篇笔记由更新版本创建，请升级后再编辑',
        invalid: '这篇笔记的内容异常，已改为只读显示',
    },
};

type Strings = typeof ZH;

const EN: Strings = {
    attachmentUnavailable: 'Attachment unavailable',
    attachmentLoading: 'Loading attachment…',
    attachmentFailed: "The attachment couldn't be loaded",
    fileFallbackName: 'Attachment',
    uploading: 'Uploading',
    externalKind: { image: 'External image', video: 'External video', audio: 'External audio' },
    externalClickToLoad: 'Click to load',
    externalLoadDirectly: 'Load directly',
    externalDisabled: 'External media is set not to load',
    externalFailed: {
        image: "The image couldn't be loaded",
        video: "The video couldn't be loaded",
        audio: "The audio couldn't be loaded",
    },
    externalInvalid: "This media URL can't be displayed",
    unknownNode: (type) => `[A newer version is needed to show this content: ${type}]`,
    mathTooLong: 'Formula too long',
    mathEmpty: 'Empty formula',
    mathPlaceholder: 'Enter a LaTeX formula',
    math: {
        unsupported: (command: string) => `${command} isn't supported`,
        unsupportedEnvironment: (name: string) => `The ${name} environment isn't supported`,
        mismatch: (begin: string, end: string) => `\\begin{${begin}} doesn't match \\end{${end}}`,
        extra: (what: string) => `Extra ${what}`,
        missing: (what: string) => `Missing ${what}`,
        missingAfter: (what: string) => `Nothing after ${what}`,
        missingArgument: (command: string) => `Nothing after ${command}`,
        doubleScript: 'Two superscripts or subscripts in a row; separate them with {}',
        notInText: (command: string) => `${command} can't be used in text`,
        onlyInText: (command: string) => `${command} only works inside \\text{}`,
        badColor: (color: string) => `Invalid color: ${color}`,
        tooManyExpansions: 'Too many macro expansions',
        noLinks: "Formulas can't contain links",
        noImages: "Formulas can't contain images",
        wrongAt: (position: number) => `Error near character ${position}`,
        wrong: 'Error in the formula',
    },
    diagramTooLong: 'Diagram source too long',
    diagramEmpty: 'Empty diagram',
    diagramExternal: 'Diagrams cannot use external images or styles',
    diagramSmartPunctuation:
        "The source contains curly quotes (“” ‘’) or an em dash (—), possibly from the iPhone's Smart Punctuation. Diagrams need straight quotes and --. You can turn off Smart Punctuation in Settings › General › Keyboard on the iPhone.",
    diagramTemplate: 'flowchart TD\n    A[Start] --> B[End]',
    done: 'Done',
    code: {
        copy: 'Copy',
        copied: 'Copied',
        failed: 'Copy failed',
        copyLabel: 'Copy code',
    },
    link: {
        placeholder: 'https://',
        apply: 'OK',
        open: 'Open',
        remove: 'Remove link',
        invalid: 'Only http, https and mailto links are supported',
    },
    table: {
        addRowBefore: 'Insert row above',
        addRowAfter: 'Insert row below',
        deleteRow: 'Delete row',
        addColumnBefore: 'Insert column left',
        addColumnAfter: 'Insert column right',
        deleteColumn: 'Delete column',
        toggleHeaderRow: 'Header row',
        deleteTable: 'Delete table',
        headerCell: 'Header',
    },
    readOnly: {
        newer: 'This note was created by a newer version. Upgrade before editing.',
        invalid: 'This note has malformed content and is shown read-only.',
    },
};

export const TEXT: Strings = EDITOR_LOCALE === 'en' ? EN : ZH;
