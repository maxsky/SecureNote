// 笔记列表栏的视图模型：当前文件夹里的笔记（或搜索结果）、新建、置顶、移动、删除。
import type { Folder, Note } from '@securenote/api-contract';
import { storeToRefs } from 'pinia';
import { tryOnScopeDispose } from '@vueuse/core';
import { computed, reactive, ref, watch } from 'vue';
import { usePreferencesStore } from '../../settings/core/preferences.store';
import { useInstanceStore } from '../../shell/core/instance.store';
import type { MenuAction } from '../../shell/core/menu';
import { useNotify } from '../../shell/core/notify';
import { libraryShortcut } from '../../shell/core/shortcuts';
import { CLIENT_ERROR, isApiError } from '../../shell/core/api';
import { useConfirm } from '../../shell/core/confirm';
import { describeCommonError, whenToRetry } from '../../shell/core/texts';
import { formatListTime } from '../../../utils/helper/time';
import { flattenTree } from '../../folders/core/folder-tree';
import type { NoteListTarget } from './notes.gateway';
import type { NoteFormat } from './notes.store';
import { describeChangeError } from './change-error';
import { useLibrarySpace } from './space';
import { LIBRARY_TEXT } from './texts';
import { useLibraryNav } from './useLibraryNav';
import { useZoneMoveEntry } from './useZoneMove';

/** 正文搜索失败的提示：今天的额度用完时说清楚本地搜到的还在，其余交给通用的说法 */
function describeSearchError(error: unknown): string {
    if (isApiError(error) && (error.code === 'budget_exhausted' || error.code === 'quota_exhausted')) {
        return LIBRARY_TEXT.search.budgetExhausted(whenToRetry(error.details.retry_after));
    }
    return describeCommonError(error);
}

/** 「移动到…」的对话框。 */
interface MoveDialog {
    show: boolean;
    noteId: string | null;
    /** 选中的目标文件夹。null 表示最外层 */
    folderId: string | null;
    submitting: boolean;
}

/** 搜索关键词的长度上限，与服务端一致（docs/10-api.md 第 3 节）。 */
const MAX_KEYWORD_CHARS = 100;

export interface NoteListPaneOptions {
    /**
     * 搜索框清空（或者提交了空的关键词）时去哪里。folder：回到搜索之前看的文件夹（桌面，搜索框就在列表上面）；
     * search：留在搜索页（移动端，搜索是单独的一屏；在这一屏里换关键词不往历史里加，返回直接离开搜索）
     */
    clearSearchTo?: 'folder' | 'search';
}

export function useNoteListPane(options: NoteListPaneOptions = {}) {
    const space = useLibrarySpace();
    const store = space.useNotes();
    const folders = space.useFolders();
    const preferences = usePreferencesStore();
    const instance = useInstanceStore();
    const { items, loading, hasMore, ready } = storeToRefs(store);
    const nav = useLibraryNav();
    const notify = useNotify();
    const text = LIBRARY_TEXT;
    const zoneMove = useZoneMoveEntry();
    const confirm = useConfirm();

    const searching = computed(() => nav.searchKeyword.value !== null);
    const heading = computed(() => {
        if (nav.searchKeyword.value !== null) return text.search.heading(nav.searchKeyword.value);
        if (nav.recent.value) return text.recent;
        const id = nav.folderId.value;
        return id === null ? text.root : (folders.byId.get(id)?.name ?? '');
    });
    /**
     * 当前文件夹（或者最外层）下面的子文件夹，排在笔记前面：在同一个列表里，文件夹始终在上面。
     * 「最新」和搜索结果里没有：那两处列的是所有文件夹里的笔记，不是某一层的内容。
     */
    const subfolders = computed<Folder[]>(() =>
        nav.recent.value || searching.value ? [] : folders.childrenOf(nav.folderId.value),
    );
    const empty = computed(
        () => ready.value && !loading.value && items.value.length === 0 && subfolders.value.length === 0,
    );
    const emptyText = computed(() => (searching.value ? text.search.empty : text.notes.empty));
    const defaultFormat = computed<NoteFormat>(() => preferences.preferences.default_note_format);

    // 选中的文件夹或搜索的关键词变了就换列表。列表是从本地的元数据里筛出来的；
    // 只有搜索正文要问服务端，失败时提示，本地搜到的照样显示
    watch(
        [nav.folderId, nav.recent, nav.searchKeyword],
        ([folderId, recent, keyword]) => {
            let target: NoteListTarget;
            if (keyword !== null) target = { kind: 'search', keyword };
            else if (recent) target = { kind: 'recent' };
            else target = { kind: 'folder', folderId };
            store.open(target).catch((error: unknown) => notify.error(describeSearchError(error)));
        },
        { immediate: true },
    );
    void preferences.ensureLoaded();

    // ---------------------------------------------------------------- 搜索

    /** 搜索框里的文字。按回车才搜索：每搜一次服务端都要扫一遍全部笔记的正文，不适合边输入边搜 */
    const searchInput = ref(nav.searchKeyword.value ?? '');
    watch(nav.searchKeyword, (keyword) => {
        searchInput.value = keyword ?? '';
    });

    const goSearch = options.clearSearchTo === 'search' ? nav.changeSearch : nav.openSearch;
    const leaveSearch = () =>
        options.clearSearchTo === 'search'
            ? goSearch('')
            : nav.recent.value && nav.openRecent
              ? nav.openRecent()
              : nav.openFolder(nav.folderId.value);

    function submitSearch(): void {
        const keyword = [...searchInput.value.trim()].slice(0, MAX_KEYWORD_CHARS).join('');
        if (keyword === '') void leaveSearch();
        else void goSearch(keyword);
    }

    /** 清空搜索框：桌面回到搜索之前看的文件夹，移动端留在搜索页。 */
    function clearSearch(): void {
        searchInput.value = '';
        if (nav.searchKeyword.value !== null) void leaveSearch();
    }

    // ---------------------------------------------------------------- 笔记的操作

    /**
     * 新建一篇笔记，放在当前选中的文件夹里（正在看「最新」时放在最外层）。
     * 这时只打开编辑页，不在服务端建：标题或正文有了输入才建，空着离开就不留下（pending-notes.ts）。
     * 断网时普通区照样能新建，先留在这台设备上；私密笔记本不行，先确认连得上服务器
     */
    async function create(format: NoteFormat = defaultFormat.value): Promise<void> {
        try {
            if (!store.keepsUnsent) {
                try {
                    await space.gateway.syncHead();
                } catch (error) {
                    if (isApiError(error) && error.code === CLIENT_ERROR.network) {
                        notify.error(text.notes.offlineVault);
                        return;
                    }
                    throw error;
                }
            }
            const schemaVersion = instance.meta?.editor_schema_version ?? 1;
            const note = store.prepare(format, schemaVersion, nav.folderId.value);
            await nav.openNote(note.id);
        } catch (error) {
            notify.error(describeCommonError(error));
        }
    }

    async function togglePin(note: Note): Promise<void> {
        try {
            await store.patch(note.id, { pinned: !note.pinned });
        } catch (error) {
            notify.error(describeChangeError(space, error));
        }
    }

    async function remove(note: Note): Promise<void> {
        // 还没上传的不进回收站（服务端没有它）：问过以后直接删
        if (store.isUnsent(note.id)) return discardUnsent(note);
        try {
            await store.trash(note.id);
            notify.success(text.notes.removed);
            if (nav.noteId.value === note.id) await nav.closeNote();
        } catch (error) {
            notify.error(describeChangeError(space, error));
        }
    }

    // 快捷键：新建笔记，或者把光标放进搜索框（界面看到这个数变了就去聚焦）
    const focusSearchRequest = ref(0);
    const { off: stopShortcuts } = libraryShortcut.on((action) => {
        if (action === 'newNote') void create();
        else focusSearchRequest.value++;
    });
    tryOnScopeDispose(stopShortcuts);

    const moveDialog = reactive<MoveDialog>({ show: false, noteId: null, folderId: null, submitting: false });

    function startMove(note: Note): void {
        Object.assign(moveDialog, { show: true, noteId: note.id, folderId: note.folder_id });
    }

    async function submitMove(): Promise<void> {
        if (moveDialog.submitting || moveDialog.noteId === null) return;
        moveDialog.submitting = true;
        try {
            const result = await store.patch(moveDialog.noteId, { folder_id: moveDialog.folderId });
            notify.success(result.adjusted ? LIBRARY_TEXT.folders.adjusted : text.notes.moved);
            moveDialog.show = false;
        } catch (error) {
            notify.error(describeChangeError(space, error));
        } finally {
            moveDialog.submitting = false;
        }
    }

    /** 删掉一篇断网时新建、还没上传的：它只在这台设备上，删了找不回来，先问一句 */
    async function discardUnsent(note: Note): Promise<void> {
        const agreed = await confirm({
            title: text.notes.discardUnsentTitle,
            message: text.notes.discardUnsentMessage(note.title || text.notes.untitled),
            confirmText: text.notes.discardUnsent,
            danger: true,
        });
        if (!agreed) return;
        store.discard(note.id);
        await space.drafts.remove(note.id).catch(() => undefined);
        if (nav.noteId.value === note.id) await nav.closeNote();
    }

    /** 一篇笔记的菜单项：桌面的右键菜单、移动端的动作面板 */
    function noteActions(note: Note): MenuAction[] {
        // 还没上传的只能删：置顶、移动这些都要服务端先有这一篇（打开它接着写时文件夹不变）
        if (store.isUnsent(note.id)) {
            return [
                {
                    key: 'remove',
                    label: text.notes.discardUnsent,
                    icon: 'lucide:trash-2',
                    danger: true,
                    run: () => discardUnsent(note),
                },
            ];
        }
        const actions: MenuAction[] = [
            {
                key: 'pin',
                label: note.pinned ? text.notes.unpin : text.notes.pin,
                icon: note.pinned ? 'lucide:pin-off' : 'lucide:pin',
                run: () => togglePin(note),
            },
            { key: 'move', label: text.notes.move, icon: 'lucide:folder-input', run: () => startMove(note) },
        ];
        // 移入私密笔记本，或者（在私密笔记本里）移出到普通区。实例没有私密笔记本时没有这一项
        if (zoneMove.available.value) {
            actions.push({
                key: 'zone',
                label: zoneMove.label,
                icon: zoneMove.direction === 'in' ? 'lucide:lock-keyhole' : 'lucide:lock-keyhole-open',
                run: () => zoneMove.requestNote(note.id, note.title || text.notes.untitled),
            });
        }
        actions.push({
            key: 'remove',
            label: text.notes.remove,
            icon: 'lucide:trash-2',
            danger: true,
            run: () => remove(note),
        });
        return actions;
    }

    return {
        text,
        heading,
        /** 正在看搜索结果 */
        searching,
        items,
        subfolders,
        openFolder: (folder: Folder) => nav.openFolder(folder.id),
        loading,
        hasMore,
        empty,
        emptyText,
        searchPlaceholder: space.text.searchPlaceholder,
        /** 标题里搜到的已经列出来了，正文还在搜 */
        searchingBody: computed(() =>
            searching.value && loading.value && items.value.length > 0 ? space.text.searchingBody : undefined,
        ),
        searchInput,
        focusSearchRequest,
        submitSearch,
        clearSearch,
        activeId: nav.noteId,
        open: (note: Note) => nav.openNote(note.id),
        loadMore: () => store.loadMore().catch((error: unknown) => notify.error(describeCommonError(error))),
        create,
        /** 新建时可以选的类型。直接点「新建」是设置里的默认类型 */
        createOptions: [
            { key: 'rich', label: text.notes.createRich, icon: 'lucide:file-text' },
            { key: 'markdown', label: text.notes.createMarkdown, icon: 'lucide:file-code' },
        ] as const satisfies readonly { key: NoteFormat; label: string; icon: string }[],
        togglePin,
        remove,
        noteActions,
        moveDialog,
        startMove,
        submitMove,
        folderTree: computed(() => folders.tree),
        /** 移动笔记可以选的位置，平铺开（移动端没有树形的选择） */
        moveTargets: computed(() => flattenTree(folders.tree, text.notes.moveToRoot)),
        titleOf: (note: Note) => note.title || text.notes.untitled,
        /** 断网时新建、还没上传的那几篇，列表上标出来。别的是 null */
        unsentLabelOf: (note: Note): string | null => {
            const reason = store.isUnsent(note.id) ? store.unsentReason(note.id) : null;
            return reason ? text.notes.unsent[reason] : null;
        },
        excerptOf: (note: Note) => note.excerpt || text.notes.emptyExcerpt,
        timeOf: (note: Note) => formatListTime(note.updated_at),
    };
}
