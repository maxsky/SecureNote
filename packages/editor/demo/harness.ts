// 演示页的公共部分：一个最简单的宿主。它做四件事——
//   1. 像真正的宿主那样实现 EditorHost，并把收到的回调记下来；
//   2. 画一排原生按钮当工具栏（编辑器包自己不带工具栏），方便手工试用；地址里带 outline 时右边多一栏目录；
//   3. 把编辑器和这些记录挂到 window.__sn 上，浏览器测试通过它驱动页面；
//   4. 提供一个假的上传器：文件只留在页面的内存里，延时、上报进度、可以模拟失败。
// 页面由 e2e/serve.mjs 用与线上相同的内容安全策略提供，所以这里不能有内联脚本和内联事件属性。
import '@securenote/editor/style.css';
import './demo.css';

import type {
    CommandArgs,
    CommandName,
    ContentErrorInfo,
    EditorHost,
    ExternalMediaInfo,
    ExternalMediaPolicy,
    NoticeCode,
    OutlineItem,
    SelectionState,
    ThemeName,
    UploadedAttachment,
    ViewMode,
} from '@securenote/editor';
import { type Component, createApp, defineComponent, h, reactive, ref } from 'vue';

export interface DemoRecords {
    dirty: number;
    notices: NoticeCode[];
    contentErrors: ContentErrorInfo[];
    links: string[];
    /** 交给假上传器的文件名，按调用的先后 */
    uploads: string[];
    /** 假上传器模拟失败的文件名。真正的宿主会在这时自己告诉用户原因，编辑器不再通知 */
    uploadErrors: string[];
    /** 点开的附件 id */
    opened: string[];
    selection: SelectionState | null;
    media: ExternalMediaInfo | null;
    /** 最近一次 onOutlineChange 给的目录；还没报过是 null */
    outline: OutlineItem[] | null;
    /** onOutlineChange 被调用了几次 */
    outlineCalls: number;
    /** 最近一次 onActiveHeadingChange 给的值 */
    active: string | null;
    /** onActiveHeadingChange 依次给过的值 */
    activeHistory: (string | null)[];
    /** 内容安全策略的违规 */
    csp: { directive: string; blocked: string }[];
    /** alert / confirm / prompt 被调用的记录：正常情况下永远是空的 */
    xss: string[];
}

export interface DemoHandle {
    /** 组件通过模板引用暴露的方法 */
    editor: Record<string, (...args: never[]) => unknown>;
    records: DemoRecords;
    settings: { theme: ThemeName; externalMedia: ExternalMediaPolicy; attachments: boolean; view: ViewMode };
    /** 假上传器的设置 */
    upload: {
        /** 每个文件传多久（毫秒）。期间大约每 50 毫秒上报一次进度。可以随时改，正在传的文件也跟着变 */
        delay: number;
        /** 模拟失败：传到一半时拒绝。同样可以随时改 */
        fail: boolean;
        /** 宿主是否提供上传能力。关掉之后编辑器会通知 upload-unavailable */
        available: boolean;
    };
    /** 组件自己的其它属性，例如只读查看器的 doc */
    extra: Record<string, unknown>;
    /** 组件已经挂载、可以调用 editor 上的方法 */
    ready: boolean;
}

declare global {
    interface Window {
        __sn: DemoHandle;
    }
}

const TOOLBAR: [string, CommandName, CommandArgs?][] = [
    ['粗体', 'bold'],
    ['斜体', 'italic'],
    ['删除线', 'strike'],
    ['代码', 'code'],
    ['高亮', 'highlight'],
    ['H2', 'heading', { level: 2 }],
    ['引用', 'blockquote'],
    ['列表', 'bulletList'],
    ['编号', 'orderedList'],
    ['任务', 'taskList'],
    ['代码块', 'codeBlock'],
    ['链接', 'link'],
    ['表格', 'table'],
    ['公式', 'inlineMath', { latex: 'E = mc^2' }],
    ['公式块', 'blockMath'],
    ['图表', 'diagram'],
    ['撤销', 'undo'],
    ['重做', 'redo'],
];

/** 假上传器按文件的类型决定插入什么，真正的宿主由服务端返回 */
function kindOf(file: File): UploadedAttachment['kind'] {
    const type = file.type.split('/')[0];
    return type === 'image' || type === 'video' || type === 'audio' ? type : 'file';
}

export function mountDemo(component: Component, options: { views?: boolean; upload?: boolean } = {}) {
    const records: DemoRecords = reactive({
        dirty: 0,
        notices: [],
        contentErrors: [],
        links: [],
        uploads: [],
        uploadErrors: [],
        opened: [],
        selection: null,
        media: null,
        outline: null,
        outlineCalls: 0,
        active: null,
        activeHistory: [],
        csp: [],
        xss: [],
    });
    const settings = reactive<DemoHandle['settings']>({
        theme: 'light',
        externalMedia: 'click',
        attachments: false,
        view: 'split',
    });

    document.addEventListener('securitypolicyviolation', (event) => {
        records.csp.push({ directive: event.effectiveDirective, blocked: event.blockedURI });
    });
    for (const name of ['alert', 'confirm', 'prompt'] as const) {
        (window as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
            records.xss.push(`${name}(${args.map(String).join(', ')})`);
        };
    }

    const upload = reactive<DemoHandle['upload']>({ delay: 1500, fail: false, available: true });
    /** 「传上去」的文件：只留在页面的内存里 */
    const stored = new Map<string, File>();

    function fakeUpload(file: File, onProgress?: (ratio: number) => void): Promise<UploadedAttachment> {
        records.uploads.push(file.name);
        const started = performance.now();
        return new Promise((resolve, reject) => {
            // 设置每次现读，正在传的文件也按新的来。把 delay 调得很大再调回 0，上传就停在半路、
            // 想什么时候有结果就什么时候有：浏览器测试靠它，不靠掐时间
            const tick = () => {
                const elapsed = performance.now() - started;
                const ratio = upload.delay > 0 ? Math.min(1, elapsed / upload.delay) : 1;
                if (upload.fail && ratio >= 0.5) {
                    records.uploadErrors.push(file.name);
                    reject(new Error('演示：上传失败'));
                    return;
                }
                onProgress?.(ratio);
                if (ratio < 1) {
                    setTimeout(tick, 50);
                    return;
                }
                const id = `demo-${stored.size + 1}`;
                stored.set(id, file);
                resolve({ id, name: file.name, size: file.size, kind: kindOf(file) });
            };
            tick();
        });
    }

    const host: EditorHost = {
        // 用 getter：关掉「提供上传」之后，宿主对象上就没有这个接口
        get uploadAttachment() {
            return upload.available ? fakeUpload : undefined;
        },
        proxiedImageUrl: (src) => `/proxied-image?url=${encodeURIComponent(src)}`,
        async resolveAttachment(id) {
            const file = stored.get(id);
            if (!file) throw new Error(`演示：没有附件 ${id}`);
            const url = URL.createObjectURL(file);
            return { url, release: () => URL.revokeObjectURL(url) };
        },
        // 演示页不生成缩略图：视频没有封面，照常播放
        resolveThumbnail: (id) => Promise.reject(new Error(`演示：附件 ${id} 没有缩略图`)),
        openAttachment: (id) => records.opened.push(id),
        onDirty: () => (records.dirty += 1),
        onNotice: (code) => records.notices.push(code),
        onContentError: (info) => records.contentErrors.push(info),
        onSelectionChange: (state) => (records.selection = state),
        onExternalMediaChange: (info) => (records.media = info),
        openLink: (href) => records.links.push(href),
        onOutlineChange(items) {
            records.outline = items;
            records.outlineCalls += 1;
        },
        onActiveHeadingChange(id) {
            records.active = id;
            records.activeHistory.push(id);
        },
    };
    /** 手工试用目录：地址里带 outline 时显示（浏览器测试不带，版面和原来一样） */
    const showOutline = location.search.includes('outline');

    const extra = reactive<Record<string, unknown>>({});
    const handle: DemoHandle = { editor: {}, records, settings, upload, extra, ready: false };
    window.__sn = handle;

    const App = defineComponent({
        setup() {
            const editor = ref<DemoHandle['editor'] | null>(null);
            const exec = (command: CommandName, args?: CommandArgs) =>
                (editor.value?.exec as ((c: CommandName, a?: CommandArgs) => boolean) | undefined)?.(command, args);
            const button = (label: string, onClick: () => void, active = false) =>
                h('button', { type: 'button', class: { active }, onClick }, label);
            const cycle = <T>(values: T[], current: T) => values[(values.indexOf(current) + 1) % values.length]!;
            // 工具栏自己弹文件选择框，选中之后交给 upload 命令
            const picker = ref<HTMLInputElement | null>(null);
            const pick = () => {
                const files = [...(picker.value?.files ?? [])];
                if (picker.value) picker.value.value = '';
                (editor.value?.exec as ((c: CommandName, a?: CommandArgs) => boolean) | undefined)?.('upload', {
                    files,
                });
            };
            const uploadBar = () => [
                h('input', { ref: picker, type: 'file', multiple: true, hidden: true, onChange: pick }),
                button('上传', () => picker.value?.click()),
                button(`附件：${settings.attachments ? '已启用' : '未启用'}`, () => {
                    settings.attachments = !settings.attachments;
                }),
                button(`宿主上传：${upload.available ? '提供' : '不提供'}`, () => {
                    upload.available = !upload.available;
                }),
                button(`上传结果：${upload.fail ? '失败' : '成功'}`, () => {
                    upload.fail = !upload.fail;
                }),
            ];

            // 目录栏：点一项跳过去，正在看的那一项加粗
            const outlinePanel = () =>
                h(
                    'nav',
                    { class: 'demo-outline' },
                    (records.outline ?? []).map((entry) =>
                        h(
                            'button',
                            {
                                type: 'button',
                                class: { active: entry.id === records.active },
                                style: { paddingLeft: `${entry.level * 12}px` },
                                onClick: () =>
                                    (editor.value?.scrollToHeading as ((id: string) => void) | undefined)?.(entry.id),
                            },
                            entry.text || '（空标题）',
                        ),
                    ),
                );

            return () => {
                const state = records.selection;
                return h('div', { class: 'demo' }, [
                    h('div', { class: 'demo-bar' }, [
                        ...TOOLBAR.map(([label, command, args]) =>
                            button(
                                label,
                                () => exec(command, args),
                                !!state?.marks[command as never] || !!state?.blocks[command as never],
                            ),
                        ),
                        button(
                            `主题：${settings.theme}`,
                            () => (settings.theme = cycle(['light', 'dark'], settings.theme)),
                        ),
                        button(
                            `外部媒体：${settings.externalMedia}`,
                            () =>
                                (settings.externalMedia = cycle(
                                    ['click', 'proxy', 'always', 'never'],
                                    settings.externalMedia,
                                )),
                        ),
                        ...(options.views
                            ? [
                                  button(
                                      `视图：${settings.view}`,
                                      () => (settings.view = cycle(['split', 'source', 'preview'], settings.view)),
                                  ),
                              ]
                            : []),
                        ...(options.upload ? uploadBar() : []),
                        // 编辑器请宿主显示的提示、假上传器的失败：手工试用时看得到
                        records.notices.length
                            ? h('span', { class: 'demo-note' }, `提示：${records.notices.at(-1)}`)
                            : null,
                        records.uploadErrors.length
                            ? h('span', { class: 'demo-note' }, `上传失败：${records.uploadErrors.at(-1)}`)
                            : null,
                        records.media?.total
                            ? h('span', { class: 'demo-note' }, [
                                  `本篇有 ${records.media.total} 个外部媒体，${records.media.pending} 个未加载 `,
                                  button('全部加载', () =>
                                      (editor.value?.loadExternalMedia as (() => void) | undefined)?.(),
                                  ),
                              ])
                            : null,
                    ]),
                    showOutline ? outlinePanel() : null,
                    h('div', { class: 'demo-stage', 'data-theme': settings.theme }, [
                        h(component, {
                            ref: (instance: unknown) => {
                                editor.value = instance as DemoHandle['editor'] | null;
                                handle.editor = editor.value ?? {};
                                handle.ready = editor.value !== null;
                            },
                            host,
                            theme: settings.theme,
                            externalMedia: settings.externalMedia,
                            attachments: settings.attachments,
                            ...(options.views ? { view: settings.view } : {}),
                            ...extra,
                        }),
                    ]),
                ]);
            };
        },
    });

    createApp(App).mount('#app');
    return handle;
}
