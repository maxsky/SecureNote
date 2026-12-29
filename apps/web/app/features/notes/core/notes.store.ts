// 笔记的状态：全部笔记的元数据都在本地（内存里一份，由 note-sync.ts 与服务端保持一致），
// 当前列表是从里面筛出来、排好序的（docs/14-web-client.md 第 5.1 节）。
//
// 一个空间一份（见 space.ts）：普通区的是 useNotesStore，私密笔记本的在 features/vault/core 里用同一个工厂创建。
// 两份的区别只有数据源（NotesGateway）和文件夹的状态，这里的逻辑完全相同。
import type { Note, NoteList } from '@securenote/api-contract';
import { defineStore } from 'pinia';
import { computed, ref, shallowRef, triggerRef, watch } from 'vue';
import { type FoldersStore, useFoldersStore } from '../../folders/core/folders.store';
import { newMutationId, uuidv7 } from '../../../utils/helper/id';
import { usePreferencesStore } from '../../settings/core/preferences.store';
import { isAlive, listNotes, mergeSearchResults, searchLocal } from './note-list';
import { noteComparator } from './sorting';
import { indexedDbDrafts, indexedDbUnsent } from './drafts';
import { type NoteListTarget, type NotesGateway, notesGateway } from './notes.gateway';
import {
    type NoteFormat,
    PendingNotes,
    type PendingNotesDeps,
    type PendingStatus,
    type UnsentReason,
} from './pending-notes';

/** 列表一次多显示多少篇。全部笔记都在内存里，这只是为了不一次画出几千行 */
const PAGE_SIZE = 50;

export { EMPTY_RICH_DOC, type NoteFormat } from './pending-notes';

const sameTarget = (a: NoteListTarget, b: NoteListTarget): boolean => {
    if (a.kind === 'folder' && b.kind === 'folder') return a.folderId === b.folderId;
    if (a.kind === 'search' && b.kind === 'search') return a.keyword === b.keyword;
    return a.kind === b.kind;
};

export interface NotesStoreDeps {
    /** 这个空间的数据源 */
    gateway: Pick<NotesGateway, 'searchBody' | 'create' | 'patch' | 'trash' | 'saveContent'>;
    /** 断网时新建、写了东西的笔记留在哪里。不给：这个空间不留（私密笔记本） */
    keep?: PendingNotesDeps['keep'];
    /** 这个空间的文件夹 */
    useFolders(): Pick<FoldersStore, 'byId'>;
}

/** 创建一个空间的笔记状态。storeId 在整个应用里不能重复。 */
export function defineNotesStore(storeId: string, deps: NotesStoreDeps) {
    return defineStore(storeId, () => {
        const { gateway } = deps;
        const folders = deps.useFolders();

        /** 全部笔记的元数据，含回收站里的。就地修改之后要 triggerRef */
        const all = shallowRef(new Map<string, Note>());
        /** 本地的元数据可以拿来显示了（缓存已载入，或者已经从服务端拉完） */
        const ready = ref(false);
        const target = ref<NoteListTarget>({ kind: 'folder', folderId: null });
        /** 当前列表显示多少篇 */
        const visible = ref(PAGE_SIZE);

        /**
         * 搜索结果里的笔记，按搜索那一刻的顺序。之后笔记被编辑时留在原来的位置，不因为编辑时间变了而跳动；
         * 进了回收站的拿掉。新的笔记不会加进来：它的正文命不命中，只有服务端知道。
         */
        const searchIds = shallowRef<string[]>([]);
        /** 服务端的正文搜索还有下一页时的游标 */
        const searchCursor = ref<string | null>(null);
        /** 正在向服务端搜索正文 */
        const loading = ref(false);
        /** 每搜一次加 1：慢的旧请求回来时发现号码对不上，就把结果丢掉 */
        let generation = 0;
        /** 搜索的时候本地的元数据还没载入，等它好了要再搜一次 */
        let searchedTooEarly = false;

        const isFolderAlive = (folderId: string): boolean => folders.byId.has(folderId);
        // 笔记怎么排由设置里的偏好决定（「最新」和搜索结果除外：固定是最近编辑的在前，不看置顶）
        const preferences = usePreferencesStore();
        const compare = computed(() => noteComparator(preferences.preferences.note_sort));

        const matched = computed<Note[]>(() => {
            const current = target.value;
            if (current.kind !== 'search') {
                // 断网时新建、还没上传的也在列表里（搜索里没有：它们的正文不在服务端）
                const unsent = watched(() => pending.listed());
                const notes = unsent.length ? [...all.value.values(), ...unsent] : all.value.values();
                return listNotes(notes, current, isFolderAlive, compare.value);
            }
            const out: Note[] = [];
            for (const id of searchIds.value) {
                const note = all.value.get(id);
                if (note && isAlive(note, isFolderAlive)) out.push(note);
            }
            return out;
        });
        const items = computed(() => matched.value.slice(0, visible.value));
        const hasMore = computed(() => matched.value.length > visible.value || searchCursor.value !== null);

        // ---------------------------------------------------------------- 本地的元数据

        /** 放进一篇笔记的最新元数据。比本地还旧的（慢的请求带回来的）不要。 */
        function put(note: Note): boolean {
            const known = all.value.get(note.id);
            if (known && known.change_seq > note.change_seq) return false;
            all.value.set(note.id, note);
            return true;
        }

        function apply(note: Note): void {
            if (put(note)) triggerRef(all);
        }

        /** 笔记被物理删除了。 */
        function remove(id: string): void {
            if (all.value.delete(id)) triggerRef(all);
        }

        /** 合并一批来自同步的变化。 */
        function applyChanges(notes: readonly Note[], removedIds: readonly string[]): void {
            let changed = false;
            for (const note of notes) changed = put(note) || changed;
            for (const id of removedIds) changed = all.value.delete(id) || changed;
            if (changed) triggerRef(all);
        }

        /** 用一份完整的元数据替换本地的（来自缓存，或者清空）。 */
        function replaceAll(notes: readonly Note[]): void {
            all.value = new Map(notes.map((note) => [note.id, note]));
        }

        function setReady(value: boolean): void {
            ready.value = value;
        }

        /** 回到刚创建时的样子：什么都没有，列表的范围是最外层。私密笔记本上锁时用。 */
        function reset(): void {
            generation += 1;
            searchedTooEarly = false;
            pending.reset();
            all.value = new Map();
            ready.value = false;
            target.value = { kind: 'folder', folderId: null };
            visible.value = PAGE_SIZE;
            searchIds.value = [];
            searchCursor.value = null;
            loading.value = false;
        }

        // ---------------------------------------------------------------- 当前的列表

        /** 切换到一个范围。搜索时本地的结果立刻就有，正文里的要等服务端。 */
        async function open(next: NoteListTarget): Promise<void> {
            if (sameTarget(target.value, next)) return;
            target.value = next;
            visible.value = PAGE_SIZE;
            generation += 1;
            searchIds.value = [];
            searchCursor.value = null;
            loading.value = false;
            if (next.kind === 'search') await search();
        }

        function mergeRemoteHits(page: NoteList): void {
            // 服务端搜到的笔记本地可能还没有（刚在别的设备上新建的）：先放进来
            applyChanges(page.items, []);
            const current = searchIds.value.flatMap((id) => all.value.get(id) ?? []);
            searchIds.value = mergeSearchResults(current, page.items, (id) => all.value.get(id), isFolderAlive).map(
                (note) => note.id,
            );
            searchCursor.value = page.next_cursor;
        }

        /** 搜索：标题和摘要在本地搜，正文交给服务端，两边的结果合在一起。 */
        async function search(): Promise<void> {
            const current = target.value;
            if (current.kind !== 'search') return;
            const mine = ++generation;
            searchedTooEarly = !ready.value;
            searchIds.value = searchLocal(all.value.values(), current.keyword, isFolderAlive).map((note) => note.id);
            searchCursor.value = null;
            loading.value = true;
            try {
                const page = await gateway.searchBody(current.keyword, null, PAGE_SIZE);
                if (mine === generation) mergeRemoteHits(page);
            } finally {
                if (mine === generation) loading.value = false;
            }
        }

        // 打开页面时直接进了搜索的地址：那时本地的元数据还没载入，等它好了再搜一次
        watch(ready, (now) => {
            if (now && searchedTooEarly) void search().catch(() => undefined);
        });

        /** 多显示一些。本地的都显示完了，而服务端的正文搜索还有下一页时，取下一页。 */
        async function loadMore(): Promise<void> {
            if (matched.value.length > visible.value) {
                visible.value += PAGE_SIZE;
                return;
            }
            const current = target.value;
            if (current.kind !== 'search' || searchCursor.value === null || loading.value) return;
            const mine = generation;
            loading.value = true;
            try {
                const page = await gateway.searchBody(current.keyword, searchCursor.value, PAGE_SIZE);
                if (mine !== generation) return;
                mergeRemoteHits(page);
                visible.value += PAGE_SIZE;
            } finally {
                if (mine === generation) loading.value = false;
            }
        }

        // ---------------------------------------------------------------- 写入

        // ---------------------------------------------------------------- 新建、还没在服务端建好的

        /** 每有变化加 1：下面几个读它，换成响应式的 */
        const pendingVersion = ref(0);
        const pending = new PendingNotes({
            gateway,
            keep: deps.keep ?? null,
            newMutationId,
            newId: uuidv7,
            now: () => Date.now(),
            created: (note) => apply(note),
            changed: () => {
                pendingVersion.value += 1;
            },
        });
        const watched = <T>(read: () => T): T => {
            void pendingVersion.value;
            return read();
        };

        /**
         * 准备一篇空笔记，放在指定的文件夹里（null 表示最外层）。这时还不发请求：
         * 标题或正文第一次有输入时才在服务端建，什么都没写就离开就不留下（pending-notes.ts）
         */
        const prepare = (format: NoteFormat, schemaVersion: number, folderId: string | null): Note =>
            pending.prepare(format, schemaVersion, folderId);
        /** 还没在服务端建好的那一篇。不是时为 null */
        const prepared = (id: string): Note | null => watched(() => pending.get(id));
        const pendingStatus = (id: string): PendingStatus | null => watched(() => pending.status(id));
        const unsentReason = (id: string): UnsentReason | null => watched(() => pending.reason(id));
        /** 断网时新建、留在这台设备上还没上传的（列表上要标出来） */
        const isUnsent = (id: string): boolean => watched(() => pending.status(id) === 'unsent');

        async function patch(
            id: string,
            fields: { title?: string; folder_id?: string | null; pinned?: boolean; updated_at?: number },
        ): Promise<{ note: Note; adjusted: boolean }> {
            const result = await gateway.patch(id, { mutation_id: newMutationId(), ...fields });
            apply(result.note);
            return result;
        }

        /** 移入回收站。笔记还留在本地的元数据里，只是不再出现在列表中。 */
        async function trash(id: string): Promise<void> {
            apply(await gateway.trash(id));
        }

        /** 本地的元数据里的一篇笔记（含回收站里的）。没有就是不存在，或者元数据还没有同步下来 */
        const find = (id: string): Note | undefined => all.value.get(id);

        return {
            target,
            items,
            hasMore,
            loading,
            ready,
            find,
            open,
            loadMore,
            apply,
            remove,
            applyChanges,
            replaceAll,
            setReady,
            reset,
            prepare,
            prepared,
            pendingStatus,
            unsentReason,
            isUnsent,
            keepsUnsent: pending.keepsUnsent,
            materialize: (id: string) => pending.materialize(id),
            editPending: (id: string, fields: Parameters<PendingNotes['edit']>[1]) => pending.edit(id, fields),
            discard: (id: string) => pending.discard(id),
            setOpen: (id: string, open: boolean) => pending.setOpen(id, open),
            settleUpload: (id: string) => pending.settle(id),
            /** 读回上次留在本机的、补传。进入主界面和每次探测之后调用 */
            uploadUnsent: () => pending.upload(),
            patch,
            trash,
        };
    });
}

/** 普通区的那一份。 */
export const useNotesStore = defineNotesStore('notes', {
    gateway: notesGateway,
    useFolders: () => useFoldersStore(),
    keep: { records: indexedDbUnsent, drafts: indexedDbDrafts },
});

export type NotesStore = ReturnType<typeof useNotesStore>;
