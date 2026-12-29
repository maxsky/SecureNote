// 编辑栏的视图模型：载入笔记、把编辑器和保存流程接起来、处理草稿、冲突和类型转换。
import type { Note, NoteDetail } from '@securenote/api-contract';
import type {
    CommandArgs,
    CommandName,
    DocumentInput,
    DocumentSnapshot,
    EditorHost,
    ExternalMediaInfo,
    ExternalMediaPolicy,
    NoteEditor,
    OutlineItem,
    SelectionState,
    ViewMode,
} from '@securenote/editor';
import { createEventHook, useDebounceFn, useDocumentVisibility, useEventListener, useOnline } from '@vueuse/core';
import { computed, onBeforeUnmount, reactive, type Ref, ref, shallowRef, watch } from 'vue';
import { ATTACHMENT_TEXT } from '../../attachments/core/texts';
import { useUploadsStore } from '../../attachments/core/uploads.store';
import { usePreferencesStore } from '../../settings/core/preferences.store';
import { isApiError, lastServerContact } from '../../shell/core/api';
import { useAppColorMode } from '../../shell/core/color-mode';
import { useInstanceStore } from '../../shell/core/instance.store';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { newMutationId, uuidv7 } from '../../../utils/helper/id';
import { formatDateTime, formatListTime } from '../../../utils/helper/time';
import { adoptServerVersion, copyStamp, createNoteCopy, type NoteCopyDeps, overwriteConflict } from './note-conflict';
import { type Draft, type NoteDocument, NoteSession, type SaveState } from './note-session';
import { NoteTitle } from './note-title';
import { readingMediaPolicy } from './reading-layer';
import { KEEP_DAYS, SESSION_IDLE_MS } from './kept-unsaved';
import { isBlankDocument, isBlankTitle } from './note-blank';
import { ContentTooLargeError } from './notes.gateway';
import { EMPTY_RICH_DOC } from './notes.store';
import { useLibrarySpace } from './space';
import { LIBRARY_TEXT } from './texts';
import { useLibraryNav } from './useLibraryNav';
import type { MenuAction } from '../../shell/core/menu';
import type { Tone } from '../../shell/core/tone';

/** 模板引用上的编辑器。两种编辑器的接口相同 */
export type EditorHandle = Omit<NoteEditor, 'destroy'>;

type Status = 'idle' | 'loading' | 'ready' | 'missing' | 'error';
type ReadOnlyReason = 'newer' | 'invalid' | 'unknown_format' | 'trashed';

/** 编辑器取出的内容 → 保存接口要的形状。 */
function toDocument(snapshot: DocumentSnapshot): NoteDocument {
    return snapshot.format === 'rich'
        ? {
              format: 'rich',
              doc: JSON.stringify(snapshot.doc),
              markdown: snapshot.markdown,
              excerpt: snapshot.excerpt,
              schemaVersion: snapshot.schemaVersion,
              attachmentIds: snapshot.attachmentIds,
          }
        : {
              format: 'markdown',
              doc: null,
              markdown: snapshot.markdown,
              excerpt: snapshot.excerpt,
              schemaVersion: 0,
              attachmentIds: snapshot.attachmentIds,
          };
}

/** 服务端的正文 → 编辑器要的输入。富文本的 JSON 解析不了时返回 null。 */
function toInput(format: string, doc: string | null, markdown: string, schemaVersion: number): DocumentInput | null {
    if (format === 'markdown') return { format: 'markdown', markdown };
    try {
        return { format: 'rich', doc: JSON.parse(doc ?? ''), schemaVersion };
    } catch {
        return null;
    }
}

const sameContent = (a: { doc: string | null; markdown: string }, b: { doc: string | null; markdown: string }) =>
    a.markdown === b.markdown && a.doc === b.doc;

/** 不同界面的差别。 */
export interface EditorPaneOptions {
    /**
     * Markdown 笔记有哪几种视图，第一个是没用过的笔记默认的那个。
     * 桌面三种都有，默认分栏；移动端屏幕窄，没有分栏，默认源码（docs/14-web-client.md 第 4.2 节）
     */
    views?: readonly ViewMode[];
}

const ALL_VIEWS: readonly ViewMode[] = ['split', 'source', 'preview'];

export function useNoteEditorPane(noteId: Ref<string | null>, options: EditorPaneOptions = {}) {
    const text = LIBRARY_TEXT.editor;
    const notify = useNotify();
    const nav = useLibraryNav();
    const space = useLibrarySpace();
    const { gateway, drafts } = space;
    const notes = space.useNotes();
    const instance = useInstanceStore();
    const preferences = usePreferencesStore();
    const { isDark } = useAppColorMode();
    const visibility = useDocumentVisibility();
    // 附件怎么显示、怎么上传随空间不同：普通区是接口的地址，私密笔记本是解密后的 Blob URL
    const attachments = space.useAttachments();
    const uploads = useUploadsStore();

    const status = ref<Status>('idle');
    const note = ref<Note | null>(null);
    const title = ref('');
    const saveState = ref<SaveState>('clean');
    const readOnly = ref<ReadOnlyReason | null>(null);
    const selection = shallowRef<SelectionState | null>(null);
    /** 设置里这个空间的外部媒体按哪种策略 */
    const externalMediaSetting = computed(() => preferences.preferences[space.externalMedia.preference]);
    const externalMedia = ref<ExternalMediaInfo>({ total: 0, pending: 0 });
    /** 这一篇这次打开期间在编辑页上点过「全部加载」：全屏阅读里也直接加载（只记在内存里，换一篇就清掉） */
    const externalMediaLoaded = ref(false);
    // 点过的只对当时的策略算数（编辑器也是这样）：「安全加载」时只同意了视频和音频，换成「点击后加载」后图片不能跟着直连。
    // 同步清掉：阅读层不能先拿到新策略、旧的「点过」
    watch(externalMediaSetting, () => (externalMediaLoaded.value = false), { flush: 'sync' });
    const errorMessage = ref<string | null>(null);
    /** 编辑器报告的目录，和正在看的是哪一节（D49） */
    const outline = shallowRef<OutlineItem[]>([]);
    const activeHeading = ref<string | null>(null);
    /** 编辑栏收起了（登出、私密笔记本上锁）：全屏阅读跟着关 */
    const ended = createEventHook<void>();
    /**
     * 服务端还没有的一篇（pending-notes.ts）：刚点了「新建」，或者断网时新建、留在这台设备上的。
     * 标题或正文第一次有输入时去建；空着离开就丢掉，什么都不留下（2026-12-12 定的）
     */
    const fresh = ref(false);
    /** 断网时打开了留在本机的那一篇：编辑器装好内容以后要标成有改动，正文才会存上去 */
    let dirtyOnAttach = false;
    /** 这一篇是在这次打开期间建的（从 fresh 变过来的）。离开时标题和正文都空着，就把它彻底删掉 */
    let createdHere = false;
    /** 最近存上的正文是空的。只对 createdHere 的那一篇有用 */
    let savedBlank = true;

    /**
     * 每篇 Markdown 笔记上次用的视图（记在这台设备上）。没用过的（包括刚新建的）用这个界面默认的那个：
     * 桌面是分栏，左边写源码，右边看效果。记下的视图这个界面没有时（移动端没有分栏）也用默认的
     */
    const allowedViews = options.views ?? ALL_VIEWS;
    const defaultView = allowedViews[0] ?? 'split';
    const views = space.remember<Record<string, ViewMode>>('sn-note-views', {});
    const view = computed<ViewMode>({
        get: () => {
            const remembered = note.value ? views.value[note.value.id] : undefined;
            return remembered && allowedViews.includes(remembered) ? remembered : defaultView;
        },
        set: (mode) => {
            if (note.value) views.value = { ...views.value, [note.value.id]: mode };
        },
    });

    const conflict = reactive<{ show: boolean; current: Note | null; busy: boolean }>({
        show: false,
        current: null,
        busy: false,
    });
    const draftPrompt = reactive<{ show: boolean; draft: Draft | null }>({ show: false, draft: null });
    const convertDialog = reactive<{ show: boolean; busy: boolean }>({ show: false, busy: false });

    let editor: EditorHandle | null = null;
    let session: NoteSession | null = null;
    /** 笔记已经载入，但编辑器组件还没挂载好时，先把要显示的内容放在这里 */
    let pendingInput: { input: DocumentInput; editable: boolean } | null = null;
    /** 每换一篇笔记加 1：慢的旧请求回来时发现号码对不上，就把结果丢掉 */
    let generation = 0;

    const format = computed(() => note.value?.format ?? null);
    /**
     * 私密笔记本里断网时只读（2026-12-12 定的，D46）：浏览器说断了网，或者保存时连不上服务器，
     * 或者新建的这一篇因为断网建不成。内容和撤销记录不动，连上（保存重试成功）后恢复编辑。
     * 断网之前写的、还没存上的改动照常重试，连上就存上
     */
    const online = useOnline();
    const offlineLocked = computed(() => {
        if (space.features.offlineWrites || status.value !== 'ready') return false;
        if (!online.value || saveState.value === 'offline') return true;
        return fresh.value && note.value !== null && notes.unsentReason(note.value.id) === 'offline';
    });
    const editable = computed(() => status.value === 'ready' && readOnly.value === null && !offlineLocked.value);
    const saveLabel = computed(() => text.save[saveState.value]);

    // ---------------------------------------------------------------- 编辑器与宿主接口

    const host: EditorHost = {
        onDirty: () => {
            session?.markDirty();
            touched();
        },
        onSelectionChange: (state) => {
            selection.value = state;
        },
        onContentError: (info) => {
            readOnly.value = info.reason;
        },
        onNotice: (code) => {
            // 「这里不能用附件」的说法随空间不同
            const message = code === 'attachments-disabled' ? space.text.attachmentsDisabled : text.notice[code];
            if (code === 'size-warning') notify.info(message);
            else notify.error(message);
        },
        onExternalMediaChange: (info) => {
            externalMedia.value = info;
        },
        // 目录（D49）：给的数组是冻结的，直接放进去，不改它
        onOutlineChange: (items) => {
            outline.value = items;
        },
        onActiveHeadingChange: (id) => {
            activeHeading.value = id;
        },
        openLink: (href) => {
            window.open(href, '_blank', 'noopener,noreferrer');
        },
        resolveAttachment: (id) => attachments.resolve(id),
        resolveThumbnail: (id) => attachments.resolveThumbnail(id),
        uploadAttachment: (file, onProgress) => attachments.upload(file, onProgress),
        // 文件卡片：一律下载，不在浏览器里打开
        openAttachment: (id) => attachments.open(id),
        // 「安全加载」的代取地址。私密笔记本没有这一项，编辑器就不会向实例要
        proxiedImageUrl: space.externalMedia.proxiedImageUrl,
    };

    /**
     * 最近一次放进编辑器的内容。版本更高、只读显示的笔记从编辑器里取不出内容（getDocument 会拒绝），
     * 全屏阅读就用这一份：只读的笔记不会有改动
     */
    let shownInput: DocumentInput | null = null;

    function show(input: DocumentInput, canEdit: boolean): void {
        shownInput = input;
        if (editor) editor.setDocument(input, { editable: canEdit });
        else pendingInput = { input, editable: canEdit };
    }

    /** 编辑器组件挂载好（或卸载）时由界面调用。 */
    function attach(handle: EditorHandle | null): void {
        editor = handle;
        if (handle && pendingInput) {
            handle.setDocument(pendingInput.input, { editable: pendingInput.editable && !offlineLocked.value });
            pendingInput = null;
            if (dirtyOnAttach) {
                dirtyOnAttach = false;
                session?.markDirty();
            }
        }
    }

    /**
     * 离开一篇笔记时从编辑器里读出来的内容。换页面时编辑栏连同编辑器一起卸载，
     * 离开时的那次保存（先存标题、或者等正在进行的那次保存）走到读正文这一步时编辑器可能已经没了，
     * 所以在还没卸载的那一刻先读出来，保存用这一份。
     */
    let parting: Promise<NoteDocument> | null = null;

    async function readDocument(): Promise<NoteDocument> {
        if (parting) return parting;
        if (!editor) throw new Error('The editor is not ready yet');
        const snapshot = await editor.getDocument();
        if (snapshot.size.exceeded) throw new ContentTooLargeError();
        return toDocument(snapshot);
    }

    const exec = (command: CommandName, args?: CommandArgs): boolean => editor?.exec(command, args) ?? false;

    // ---------------------------------------------------------------- 新建的笔记

    /** 在服务端建好这一篇（还是 fresh 时）。保存标题、保存正文之前都先等它 */
    async function ensureCreated(id: string): Promise<void> {
        const creating = notes.materialize(id);
        if (!creating) return;
        const created = await creating;
        if (note.value?.id !== id || !fresh.value) return;
        fresh.value = false;
        createdHere = true;
        note.value = { ...created, format: note.value.format };
        // 标题框里的（断网时写的、留在本机的那份）还没存上
        if (title.value !== created.title) {
            titles.input(title.value);
            void flushTitle();
        }
    }

    /**
     * 有了输入：马上去建，列表里随即出现这一篇。建不成不在这里提示：断网、暂停写入时编辑页上有说明，
     * 别的原因保存的时候会再试、会提示
     */
    function touched(): void {
        const current = note.value;
        if (!fresh.value || !current) return;
        void ensureCreated(current.id).catch(() => {
            // 这一篇留在本机了：把标题记下（列表上显示它）
            if (notes.pendingStatus(current.id) === 'unsent') notes.editPending(current.id, { title: title.value });
        });
    }

    /**
     * 离开服务端还没有的那一篇。标题和正文都空着：丢掉。否则普通区留在这台设备上（列表里标「未上传」），
     * 连上以后自动上传；私密笔记本不留，说明写的没留下
     */
    async function leaveUnsent(current: Note, parted: NoteDocument | null): Promise<void> {
        const id = current.id;
        const latest = parted ?? (await drafts.get(id).catch(() => null))?.document ?? null;
        if (isBlankTitle(title.value) && (!latest || isBlankDocument(latest))) {
            notes.discard(id);
            await drafts.remove(id).catch(() => undefined);
            return;
        }
        if (notes.keepsUnsent && notes.pendingStatus(id) === 'unsent') {
            notes.editPending(id, {
                title: title.value,
                excerpt: latest?.excerpt ?? '',
                format: latest?.format ?? current.format,
                updated_at: Date.now(),
            });
            notes.setOpen(id, false);
            return;
        }
        notes.discard(id);
        await drafts.remove(id).catch(() => undefined);
        notify.error(text.newNoteLost);
    }

    /** 离开时标题和正文都是空的、这次打开期间才建的笔记：彻底删掉，和没建过一样。删不掉就留着 */
    async function dropBlank(id: string): Promise<void> {
        try {
            await notes.trash(id);
            await gateway.purge('note', id);
            notes.remove(id);
            await drafts.remove(id).catch(() => undefined);
        } catch {
            // 一篇空笔记留在列表里，用户自己能删
        }
    }

    function createSession(current: Note): NoteSession {
        return new NoteSession(current.id, current.content_version, {
            // 还没在服务端建的那一篇：先建好再存正文
            gateway: {
                saveContent: async (id, body) => {
                    await ensureCreated(id);
                    return gateway.saveContent(id, body);
                },
            },
            // 留在本机、还没上传的那一篇：草稿写好时顺便更新列表上的摘要（不用等离开编辑页）
            drafts: {
                get: (id) => drafts.get(id),
                remove: (id) => drafts.remove(id),
                set: async (id, draft) => {
                    await drafts.set(id, draft);
                    if (notes.pendingStatus(id) === 'unsent') {
                        notes.editPending(id, { excerpt: draft.document.excerpt, updated_at: draft.savedAt });
                    }
                },
            },
            read: readDocument,
            now: () => Date.now(),
            newMutationId,
            maxIntervalMs: () => (instance.meta?.client_hints.autosave_max_interval_sec ?? 30) * 1000,
            writesPaused: () => instance.writesPaused(),
            onState: (state) => {
                saveState.value = state;
            },
            onSaved: ({ contentVersion, changeSeq, document, savedAt }) => {
                if (!note.value || note.value.id !== current.id) return;
                savedBlank = isBlankDocument(document);
                note.value = {
                    ...note.value,
                    content_version: contentVersion,
                    change_seq: changeSeq,
                    excerpt: document.excerpt,
                    format: document.format,
                    schema_version: document.schemaVersion,
                    updated_at: savedAt,
                };
                notes.apply(note.value);
            },
            onConflict: (latest) => {
                Object.assign(conflict, { show: true, current: latest, busy: false });
            },
            onGone: () => void saveAsNewNote(text.gone),
            onRejected: (error) => {
                notify.error(error instanceof ContentTooLargeError ? text.tooLarge : describeCommonError(error));
            },
        });
    }

    /**
     * 离开这一篇。discardBlank：这次打开期间新建的笔记，离开时标题和正文都是空的，就删掉
     *（换一篇、关掉编辑页时是；登出、私密笔记本上锁时不删，只管存上）
     */
    async function closeSession(discardBlank = false): Promise<void> {
        const closing = session;
        session = null;
        if (!closing) return;
        const current = note.value;
        if (
            current &&
            fresh.value &&
            notes.pendingStatus(current.id) === 'fresh' &&
            closing.currentState === 'clean' &&
            !titles.pending
        ) {
            // 新建之后什么都没写：服务端没有它，丢掉就是
            notes.discard(current.id);
            await closing.dispose();
            return;
        }
        // 还有没存上的改动：趁编辑器还在，同步地把内容读出来（见 parting）
        if (editor && closing.currentState !== 'clean') parting ??= readDocument();
        parting?.catch(() => undefined);
        const parted = parting;
        await flushTitle();
        // 尽量在离开之前存上；存不上的留在草稿里
        await closing.flush().catch(() => undefined);
        await closing.dispose();
        parting = null;
        if (!current) return;
        // 新建的这一篇到最后也没建成（断网、暂停写入）
        if (fresh.value) await leaveUnsent(current, (await parted?.catch(() => null)) ?? null);
        else if (
            discardBlank &&
            createdHere &&
            closing.currentState === 'clean' &&
            !titles.pending &&
            savedBlank &&
            isBlankTitle(title.value)
        ) {
            await dropBlank(current.id);
        }
    }

    /** 不再保存，没保存的改动留在草稿里。 */
    async function stashSession(): Promise<void> {
        const closing = session;
        session = null;
        titles.reset();
        await closing?.dispose();
    }

    function applyDetail(detail: NoteDetail): void {
        note.value = detail.note;
        title.value = detail.note.title;
        selection.value = null;
        externalMedia.value = { total: 0, pending: 0 };
        saveState.value = 'clean';

        const input = toInput(detail.note.format, detail.doc, detail.markdown, detail.note.schema_version);
        if (detail.note.format !== 'rich' && detail.note.format !== 'markdown') {
            readOnly.value = 'unknown_format';
            return;
        }
        if (!input) {
            readOnly.value = 'invalid';
            return;
        }
        readOnly.value = detail.note.deleted_at !== null ? 'trashed' : null;
        show(input, readOnly.value === null && !offlineLocked.value);
    }

    async function load(id: string | null): Promise<void> {
        const mine = ++generation;
        // 重新载入同一篇（转换类型之后、冲突后取最新的）不算离开：空着也不删，仍记得是这次打开期间新建的
        const reloading = id !== null && note.value?.id === id;
        await closeSession(!reloading);
        if (mine !== generation) return;
        fresh.value = false;
        if (!reloading) {
            createdHere = false;
            savedBlank = true;
        }
        dirtyOnAttach = false;
        editor = null;
        pendingInput = null;
        Object.assign(conflict, { show: false, current: null });
        Object.assign(draftPrompt, { show: false, draft: null });
        convertDialog.show = false;
        note.value = null;
        shownInput = null;
        externalMediaLoaded.value = false;
        // 换一篇（或重新载入）时编辑器重新建，它载入文档后再报目录；同一个编辑器里换内容（冲突后载入最新的）它自己会报
        outline.value = [];
        activeHeading.value = null;
        errorMessage.value = null;
        if (id === null) {
            status.value = 'idle';
            return;
        }

        // 后台正在补传这一篇（断网时新建的）：等它传完，再按服务端的打开
        status.value = 'loading';
        await notes.settleUpload(id);
        if (mine !== generation) return;
        // 服务端还没有的那一篇：刚点了「新建」的是空的；断网时新建、留在本机的，正文在它的草稿里
        const prepared = notes.prepared(id);
        if (prepared) {
            notes.setOpen(id, true);
            const unsent = notes.pendingStatus(id) === 'unsent';
            const draft = unsent ? await drafts.get(id).catch(() => null) : null;
            if (mine !== generation) {
                notes.setOpen(id, false);
                return;
            }
            const document = draft?.document;
            const current: Note = document
                ? { ...prepared, format: document.format, schema_version: document.schemaVersion }
                : prepared;
            applyDetail({
                note: current,
                doc: document ? document.doc : current.format === 'rich' ? EMPTY_RICH_DOC : null,
                markdown: document?.markdown ?? '',
            });
            fresh.value = true;
            status.value = 'ready';
            session = createSession(current);
            if (unsent) {
                // 正文还没存上过：编辑器装好内容就标成有改动；现在就试着建一次
                dirtyOnAttach = document !== undefined;
                touched();
            }
            return;
        }

        try {
            const detail = await gateway.get(id);
            if (mine !== generation) return;
            applyDetail(detail);
            // 重新载入的可能是别处写了内容的：有内容就不算空，离开时不能删
            if (detail.markdown.trim() !== '') savedBlank = false;
            status.value = 'ready';
            if (readOnly.value !== null) return;
            session = createSession(detail.note);

            // 上次没来得及保存的内容
            const draft = await drafts.get(id).catch(() => null);
            if (mine !== generation || !draft) return;
            if (sameContent(draft.document, detail)) await drafts.remove(id).catch(() => undefined);
            else Object.assign(draftPrompt, { show: true, draft });
        } catch (error) {
            if (mine !== generation) return;
            if (isApiError(error) && (error.code === 'not_found' || error.code === 'invalid_request')) {
                status.value = 'missing';
            } else {
                status.value = 'error';
                errorMessage.value = describeCommonError(error);
            }
        }
    }

    watch(noteId, (id) => void load(id), { immediate: true });

    // ---------------------------------------------------------------- 标题

    // 输入、保存，别处的修改到了时标题框换不换，都在 note-title.ts（和双端联合测试共用）
    const titles = new NoteTitle({
        note: () => note.value,
        read: () => title.value,
        write: (value) => {
            title.value = value;
        },
        save: async (id, value) => {
            await ensureCreated(id);
            return (await notes.patch(id, { title: value, updated_at: Date.now() })).note;
        },
        saved: (result) => {
            if (note.value) note.value = { ...note.value, ...result };
        },
        failed: (error) => {
            // 留在本机、还没上传的那一篇：编辑页上已经说明了，标题记在本机
            if (note.value && notes.pendingStatus(note.value.id) === 'unsent') return;
            notify.error(describeCommonError(error));
        },
    });
    async function flushTitle(): Promise<void> {
        await titles.flush();
    }
    const scheduleTitle = useDebounceFn(() => void flushTitle(), 800);
    function onTitleInput(value: string): void {
        titles.input(value);
        if (note.value && notes.pendingStatus(note.value.id) === 'unsent')
            notes.editPending(note.value.id, { title: value });
        touched();
        void scheduleTitle();
    }

    // ---------------------------------------------------------------- 草稿

    async function restoreDraft(): Promise<void> {
        const draft = draftPrompt.draft;
        draftPrompt.show = false;
        if (!draft || !note.value || !session) return;
        const input = toInput(
            draft.document.format,
            draft.document.doc,
            draft.document.markdown,
            draft.document.schemaVersion,
        );
        if (!input) return;
        // 草稿是基于它当时的版本写的。服务端后来又有改动的话，保存时会提示冲突，不会悄悄覆盖
        await session.adopt(draft.baseVersion);
        if (draft.document.format !== note.value.format) {
            // 草稿的类型与现在的不同：界面会换一个编辑器，内容等新的编辑器挂载好再放进去
            note.value = { ...note.value, format: draft.document.format };
            editor = null;
        }
        show(input, true);
        session.markDirty();
        notify.success(text.draft.restored);
    }

    async function discardDraft(): Promise<void> {
        draftPrompt.show = false;
        if (note.value) await drafts.remove(note.value.id).catch(() => undefined);
    }

    // ---------------------------------------------------------------- 冲突

    // 怎么处理在 note-conflict.ts：双端联合测试里的 Web 一侧走的是同样的几步

    /** 冲突处理要的东西，都取编辑页此刻的状态 */
    const copyDeps: NoteCopyDeps = {
        gateway,
        note: () => note.value,
        title: () => title.value,
        readDocument,
        newMutationId,
        newId: uuidv7,
        untitled: LIBRARY_TEXT.notes.untitled,
    };

    /** 把服务端当前的内容载入编辑器，放弃本地的改动。 */
    async function reloadFromServer(): Promise<void> {
        if (!session) return;
        const detail = await adoptServerVersion({ ...copyDeps, session });
        if (!detail) return;
        applyDetail(detail);
        notes.apply(detail.note);
    }

    /** 用编辑器里现在的内容另建一篇笔记。返回新笔记。 */
    async function createCopy(suffix: string): Promise<Note | null> {
        const copy = await createNoteCopy(copyDeps, suffix);
        if (copy) notes.apply(copy);
        return copy;
    }

    async function resolveConflict(choice: 'overwrite' | 'copy' | 'discard'): Promise<void> {
        if (conflict.busy || !session) return;
        conflict.busy = true;
        try {
            if (choice === 'overwrite') {
                // 以服务端的最新版本为基准重新提交。拿不到版本号时先问一次服务端
                await overwriteConflict({ ...copyDeps, session }, conflict.current, () => (conflict.show = false));
            } else {
                if (choice === 'copy') {
                    await createCopy(text.conflict.copySuffix(copyStamp(Date.now())));
                    notify.success(text.conflict.copied);
                }
                await reloadFromServer();
                conflict.show = false;
            }
        } catch (error) {
            notify.error(error instanceof ContentTooLargeError ? text.tooLarge : describeCommonError(error));
        } finally {
            conflict.busy = false;
        }
    }

    /** 原笔记已经没有了：把编辑器里的内容另存为一篇新笔记，并打开它。 */
    async function saveAsNewNote(message: string): Promise<void> {
        try {
            const copy = await createCopy('');
            if (!copy) return;
            await session?.adopt(session.version);
            session = null;
            notes.remove(noteId.value ?? '');
            notify.info(message);
            await nav.openNote(copy.id);
        } catch (error) {
            notify.error(describeCommonError(error));
        }
    }

    // ---------------------------------------------------------------- 别处的修改

    const stopListening = space.sync.onRemoteNoteChange((event) => {
        const current = note.value;
        if (!current || !session) return;
        if (event.type === 'purged') {
            if (event.id !== current.id) return;
            if (saveState.value === 'clean') status.value = 'missing';
            else void saveAsNewNote(text.gone);
            return;
        }
        if (event.note.id !== current.id) return;
        const remote = event.note;
        // 不比手里的新：自己刚写的回声（私密笔记本改标题、存正文之前都先拉一次），或慢的请求带回来的旧行
        if (!titles.isNewer(remote)) return;
        if (remote.content_version > session.version) {
            // 自己没有改动时直接载入最新内容；有改动时不动，保存时会走冲突的流程
            if (saveState.value === 'clean') {
                void reloadFromServer()
                    .then(() => notify.info(text.remoteUpdated))
                    .catch(() => undefined);
            }
            return;
        }
        // 只是元数据变了（标题、所在文件夹、置顶、进出回收站）
        note.value = { ...current, ...remote, content_version: current.content_version };
        // 标题框里有没存上的输入、这篇的标题还在保存途中时不换
        titles.takeRemote(remote);
        if (remote.deleted_at !== null && readOnly.value === null) void load(current.id);
    });

    // ---------------------------------------------------------------- 类型转换

    const convertTarget = computed(() => (format.value === 'rich' ? 'markdown' : 'rich'));

    /** 把编辑器里的内容转换成另一种类型。转不了时抛错。 */
    async function convertDocument(): Promise<NoteDocument> {
        const source = await readDocument();
        if (source.format === 'rich') {
            return {
                format: 'markdown',
                doc: null,
                markdown: source.markdown,
                excerpt: source.excerpt,
                schemaVersion: 0,
                attachmentIds: source.attachmentIds,
            };
        }
        // 转换器带着 Tiptap 的 schema 和 Markdown 解析器，用到时才加载
        const [{ markdownToDoc, docToMarkdown }, { docToExcerpt, measureRich, EDITOR_SCHEMA_VERSION }] =
            await Promise.all([import('@securenote/editor/convert'), import('@securenote/editor')]);
        const doc = markdownToDoc(source.markdown).doc;
        const json = JSON.stringify(doc);
        const markdown = docToMarkdown(doc);
        if (measureRich(json, markdown).exceeded) throw new ContentTooLargeError();
        return {
            format: 'rich',
            doc: json,
            markdown,
            excerpt: docToExcerpt(doc),
            schemaVersion: EDITOR_SCHEMA_VERSION,
            // 转换不增减附件：引用的还是原来那些
            attachmentIds: source.attachmentIds,
        };
    }

    async function convert(asCopy: boolean): Promise<void> {
        const current = note.value;
        if (convertDialog.busy || !current || !session) return;
        convertDialog.busy = true;
        try {
            // 新建之后还没写过的：先在服务端建好（离开时还空着会删掉）
            await ensureCreated(current.id);
            // 先把现有的改动存上，转换以保存后的版本为基准
            await session.flush();
            const converted = await convertDocument();
            const body = {
                format: converted.format,
                doc: converted.doc,
                markdown: converted.markdown,
                excerpt: converted.excerpt,
                schema_version: converted.schemaVersion,
                ...(converted.attachmentIds ? { attachment_ids: converted.attachmentIds } : {}),
            };
            if (asCopy) {
                const result = await gateway.create({
                    mutation_id: newMutationId(),
                    id: uuidv7(),
                    folder_id: current.folder_id,
                    title: title.value,
                    pinned: false,
                    ...body,
                });
                notes.apply(result.note);
                notify.success(text.convert.copied);
                convertDialog.show = false;
                await nav.openNote(result.note.id);
                return;
            }
            // 转换是一次普通的正文保存，走同样的并发控制，笔记 id 不变
            await gateway.saveContent(current.id, {
                mutation_id: newMutationId(),
                base_content_version: session.version,
                updated_at: Date.now(),
                ...body,
            });
            convertDialog.show = false;
            notify.success(text.convert.converted);
            await load(current.id);
        } catch (error) {
            if (error instanceof ContentTooLargeError) notify.error(text.convert.tooLarge);
            else if (isApiError(error) && error.code === 'conflict') {
                Object.assign(conflict, { show: true, current: (error.details.note as Note | null) ?? null });
                convertDialog.show = false;
            } else notify.error(describeCommonError(error));
        } finally {
            convertDialog.busy = false;
        }
    }

    // ---------------------------------------------------------------- 离开

    // 页面转到后台时立刻保存：之后浏览器随时可能冻结或关掉这个标签页
    watch(visibility, (state) => {
        if (state === 'hidden') {
            void flushTitle();
            void session?.flush().catch(() => undefined);
        }
    });
    // 私密笔记本断网、连上：编辑器跟着换只读或可编辑（只读显示的文档不动）
    watch(offlineLocked, (locked) => {
        if (readOnly.value === null) editor?.setEditable(!locked);
    });
    // 网络恢复：存不上的改动马上重试（不等重试的定时器）；断网时新建、写了东西的那一篇马上去建。
    // 还没写过的那一篇不建：空的不存
    useEventListener(window, 'online', () => {
        if (saveState.value === 'offline') void session?.retry();
        else if (note.value && notes.pendingStatus(note.value.id) === 'unsent') touched();
    });
    // 写保护、D1 的额度用完解除后，把攒在草稿里的改动存上
    watch(
        () => instance.writeProtectedUntil,
        (until) => {
            if (until === null && saveState.value === 'write_protected') void session?.retry();
        },
    );
    watch(
        () => instance.quotaExhaustedUntil,
        (until) => {
            if (until === null && saveState.value === 'quota_exhausted') void session?.retry();
        },
    );
    // 还有没保存的改动时关闭页面，浏览器会先问一句。内容此时已经在草稿里了，这只是多一道提醒
    // 还有文件在上传时也问：离开页面上传就断了
    useEventListener(window, 'beforeunload', (event) => {
        if (saveState.value !== 'clean' || uploads.busy) event.preventDefault();
    });
    // 登出时：先尽量存上，登出之后不再保存、不再写草稿
    // 私密笔记本上锁时也一样：先尽量存上，存不上的留进草稿，然后停手
    const stopTracking = space.openNotes.track({
        flush: async () => {
            await flushTitle();
            await session?.flush();
        },
        close: (save) => {
            void ended.trigger();
            return save ? closeSession() : stashSession();
        },
        abandon: () => {
            void ended.trigger();
            titles.reset();
            session?.abandon();
            session = null;
        },
    });
    // ---------------------------------------------------------------- 目录、全屏阅读（D49）

    /** 全屏阅读要显示的：编辑器里此刻的内容，包括还没保存的改动 */
    async function readForReading(): Promise<DocumentInput> {
        if (editor && readOnly.value === null) {
            const snapshot = await editor.getDocument();
            return snapshot.format === 'rich'
                ? { format: 'rich', doc: snapshot.doc, schemaVersion: snapshot.schemaVersion }
                : { format: 'markdown', markdown: snapshot.markdown };
        }
        // 只读显示的（回收站里的、版本更高的）：没有改动，就是载入时的那份
        if (shownInput) return shownInput;
        throw new Error('The note has not been loaded yet');
    }

    /** 全屏阅读里只读渲染器的宿主接口：附件、链接、外部图片的代取地址和编辑器的一样（按笔记所在的空间） */
    const viewerHost: EditorHost = {
        openLink: host.openLink,
        resolveAttachment: host.resolveAttachment,
        resolveThumbnail: host.resolveThumbnail,
        openAttachment: host.openAttachment,
        proxiedImageUrl: host.proxiedImageUrl,
    };

    onBeforeUnmount(() => {
        stopTracking();
        stopListening();
        generation++;
        void closeSession(true);
    });

    return {
        text,
        status,
        note,
        format,
        title,
        onTitleInput,
        editable,
        readOnly,
        readOnlyMessage: computed(() => (readOnly.value ? text.readOnly[readOnly.value] : null)),
        saveState,
        saveLabel,
        /** 显示保存状态。刚新建、还没写过的那一篇不显示：它还没有存，也不需要存 */
        saveVisible: computed(() => editable.value && !(fresh.value && saveState.value === 'clean')),
        /**
         * 新建的这一篇存不到服务器上（断网、暂停写入）时编辑页上的说明。普通区先留在这台设备上；
         * 私密笔记本不留，说明写的内容存不下来
         */
        /** 私密笔记本断网时只读的说明。新建的那一篇有自己的说明（unsentNotice），不重复 */
        vaultOfflineNotice: computed(() => {
            if (!offlineLocked.value) return null;
            const current = note.value;
            return fresh.value && current && notes.unsentReason(current.id) ? null : text.vaultOffline;
        }),
        unsentNotice: computed(() => {
            const current = note.value;
            if (!fresh.value || !current) return null;
            const reason = notes.unsentReason(current.id);
            if (!reason) return null;
            if (!notes.keepsUnsent) return text.unsentVault[reason];
            // 断网时：网页登录大约什么时候失效（失效了也不丢，重新登录后上传，kept-unsaved.ts）
            const contact = lastServerContact();
            const idle = SESSION_IDLE_MS[preferences.preferences.web_session_idle];
            if (reason !== 'offline' || !contact || !idle) return text.unsent[reason];
            return `${text.unsent[reason]}${text.unsentExpiry(formatDateTime(contact + idle), KEEP_DAYS)}`;
        }),
        /** 保存状态的色调：没改或正在存是默认，改了没存是蓝色，出错是黄色 */
        saveTone: computed<Tone>(() => {
            if (saveState.value === 'clean' || saveState.value === 'saving') return 'default';
            return saveState.value === 'dirty' ? 'info' : 'warning';
        }),
        selection,
        view,
        host,
        attach,
        exec,
        outline,
        activeHeading,
        /** 点了目录里的一项：编辑器滚到那个标题（不动光标、不抢焦点、不算改动） */
        jumpToHeading: (id: string): void => editor?.scrollToHeading(id),
        /** 内容能显示（载入好了、类型认识、内容没坏）：目录、全屏阅读可以用 */
        readable: computed(
            () =>
                status.value === 'ready' &&
                note.value !== null &&
                readOnly.value !== 'unknown_format' &&
                readOnly.value !== 'invalid',
        ),
        readForReading,
        viewerHost,
        onEnded: ended.on,
        theme: computed(() => (isDark.value ? 'dark' : 'light') as 'dark' | 'light'),
        externalMediaPolicy: externalMediaSetting,
        /** 全屏阅读里外部媒体的策略：编辑页上「全部加载」过的直接加载 */
        readingExternalMedia: computed<ExternalMediaPolicy>(() =>
            readingMediaPolicy(externalMediaSetting.value, externalMediaLoaded.value),
        ),
        /** 编辑页上点过「全部加载」：阅读层里还要点的（「安全加载」时的视频、音频）也一起加载 */
        externalMediaLoaded,
        attachmentsEnabled: computed(() => space.features.attachments && instance.hasCapability('attachments')),
        /** 这个空间里的笔记可以分享，实例开着分享（分享页每日请求预算不是 0），而且这篇笔记不在回收站里 */
        canShare: computed(
            () =>
                space.features.share &&
                instance.hasCapability('shares') &&
                note.value?.deleted_at === null &&
                // 还没在服务端建的那一篇没法分享
                !fresh.value,
        ),
        uploadingLabel: computed(() => (uploads.busy ? ATTACHMENT_TEXT.uploading(uploads.active) : '')),
        /** 正在下载并解密一个大的私密附件时的进度。没有时是空串 */
        attachmentActivity: attachments.activity,
        externalMedia,
        /** 设成「不加载」时顶部的提示只说明，不给「全部加载」：编辑器在这种策略下不会放行 */
        canLoadExternalMedia: computed(() => externalMediaSetting.value !== 'never'),
        loadExternalMedia: (): void => {
            if (!editor) return;
            editor.loadExternalMedia();
            externalMediaLoaded.value = true;
        },
        /** 用户主动要求保存：出过错的重试一次，否则立刻保存 */
        saveNow: async () => {
            if (!session) return;
            if (saveState.value === 'clean' || saveState.value === 'dirty') await session.flush();
            else await session.retry();
        },
        errorMessage,
        reload: () => load(noteId.value),
        back: () => nav.closeNote(),
        conflict,
        resolveConflict,
        draftPrompt,
        draftTime: computed(() => (draftPrompt.draft ? formatListTime(draftPrompt.draft.savedAt) : '')),
        restoreDraft,
        discardDraft,
        convertDialog,
        convertTarget,
        convert,
        /** 编辑页「更多」里的菜单项 */
        moreActions: computed<MenuAction[]>(() => [
            {
                key: 'convert',
                label: convertTarget.value === 'markdown' ? text.convert.toMarkdown : text.convert.toRich,
                icon: 'lucide:replace',
                run: () => {
                    convertDialog.show = true;
                },
            },
        ]),
    };
}
