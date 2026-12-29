// 回收站页的视图模型：列出、恢复、彻底删除（docs/08-data-model.md 第 10 节）。
import type { Folder, Note } from '@securenote/api-contract';
import { onMounted, ref } from 'vue';
import { useConfirm } from '../../shell/core/confirm';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { formatListTime } from '../../../utils/helper/time';
import { api, unwrap } from '../../shell/core/api';
import { describeChangeError } from './change-error';
import { useLibrarySpace } from './space';
import { LIBRARY_TEXT } from './texts';
import { useLibraryNav } from './useLibraryNav';

const PAGE_SIZE = 50;
/** 一个文件夹里的内容太多时要分几次才能删完。这是最多请求的次数，防止意外的死循环 */
const MAX_PURGE_ROUNDS = 200;
/** 清空回收站时最多重新读几次列表 */
const MAX_EMPTY_ROUNDS = 1000;
/** 清空回收站期间 busyId 的值：所有按钮暂时不可用 */
const EMPTYING = '*';

export function useTrashPage() {
    const text = LIBRARY_TEXT.trashPage;
    const notify = useNotify();
    const confirm = useConfirm();
    const nav = useLibraryNav();
    const space = useLibrarySpace();
    const gateway = space.gateway;
    const foldersStore = space.useFolders();

    const folders = ref<Folder[]>([]);
    const notes = ref<Note[]>([]);
    const nextCursor = ref<string | null>(null);
    const loading = ref(false);
    const loaded = ref(false);
    /** 正在处理的条目的 id：它的按钮显示加载中，其余的按钮暂时不可用 */
    const busyId = ref<string | null>(null);
    /** 回收站保留多少天。读不到时不显示那句说明 */
    const retentionDays = ref<number | null>(null);

    async function load(): Promise<void> {
        loading.value = true;
        try {
            const page = await gateway.listTrash(null, PAGE_SIZE);
            folders.value = page.folders;
            notes.value = page.notes;
            nextCursor.value = page.next_cursor;
            loaded.value = true;
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            loading.value = false;
        }
    }

    async function loadMore(): Promise<void> {
        if (loading.value || nextCursor.value === null) return;
        loading.value = true;
        try {
            const page = await gateway.listTrash(nextCursor.value, PAGE_SIZE);
            notes.value = [...notes.value, ...page.notes];
            nextCursor.value = page.next_cursor;
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            loading.value = false;
        }
    }

    /** 回收站变了之后，主界面的文件夹树和笔记列表也要跟着更新。 */
    // 恢复或彻底删除之后：文件夹树重新读取，笔记的变化交给同步去拉
    const refreshLibrary = () => Promise.all([foldersStore.load(), space.sync.engine().poll()]).catch(() => undefined);

    async function restore(type: 'folder' | 'note', id: string): Promise<void> {
        if (busyId.value) return;
        busyId.value = id;
        try {
            const result = await gateway.restore(type, id);
            notify.success(result.adjusted ? text.restoredToRoot : text.restored);
            // 恢复一个文件夹之后，里面单独删过的条目会重新出现在回收站里，所以整个重新读一遍
            await load();
            await refreshLibrary();
        } catch (error) {
            notify.error(describeChangeError(space, error));
        } finally {
            busyId.value = null;
        }
    }

    async function purge(type: 'folder' | 'note', id: string, label: string): Promise<void> {
        if (busyId.value) return;
        const agreed = await confirm({
            title: text.purgeTitle,
            message: type === 'folder' ? text.purgeFolder(label) : text.purgeNote(label),
            confirmText: text.purge,
            danger: true,
        });
        if (!agreed) return;
        busyId.value = id;
        try {
            // 文件夹里的内容很多时，一次请求删不完，服务端会说还有，接着请求
            for (let round = 0; round < MAX_PURGE_ROUNDS; round++) {
                const result = await gateway.purge(type, id);
                if (!result.has_more) break;
            }
            notify.success(text.purged);
            await load();
        } catch (error) {
            notify.error(describeChangeError(space, error));
            await load();
        } finally {
            busyId.value = null;
        }
    }

    /** 彻底删除一项，文件夹里的内容多时接着请求。 */
    async function purgeOne(type: 'folder' | 'note', id: string): Promise<void> {
        for (let round = 0; round < MAX_PURGE_ROUNDS; round++) {
            const result = await gateway.purge(type, id);
            if (!result.has_more) return;
        }
    }

    /** 已删除的数量，界面上显示进度。没在清空时为 null */
    const emptied = ref<number | null>(null);

    /**
     * 清空回收站：一页一页地读，逐项彻底删除，直到读出来是空的。
     * 普通区和私密笔记本走的是同一个接口（各自空间的数据源），所以两边都能用。
     */
    async function emptyTrash(): Promise<void> {
        if (busyId.value) return;
        const agreed = await confirm({
            title: text.emptyTitle,
            message: text.emptyMessage,
            confirmText: text.emptyAll,
            danger: true,
        });
        if (!agreed) return;
        busyId.value = EMPTYING;
        emptied.value = 0;
        try {
            for (let round = 0; round < MAX_EMPTY_ROUNDS; round++) {
                const page = await gateway.listTrash(null, PAGE_SIZE);
                const items = [
                    ...page.folders.map((folder) => ({ type: 'folder' as const, id: folder.id })),
                    ...page.notes.map((note) => ({ type: 'note' as const, id: note.id })),
                ];
                if (items.length === 0) {
                    notify.success(text.emptied);
                    return;
                }
                let progressed = false;
                let failure: unknown = null;
                for (const item of items) {
                    try {
                        await purgeOne(item.type, item.id);
                        progressed = true;
                        emptied.value += 1;
                    } catch (error) {
                        // 文件夹先删掉时，里面单独删过的笔记可能随之没了：下一轮重新读列表就知道
                        failure = error;
                    }
                }
                // 这一轮一项都没删掉：再读也是一样，停下来说明
                if (!progressed) {
                    notify.error(failure ? describeChangeError(space, failure) : text.emptyStuck);
                    return;
                }
            }
            notify.error(text.emptyStuck);
        } catch (error) {
            notify.error(describeChangeError(space, error));
        } finally {
            busyId.value = null;
            emptied.value = null;
            await load();
            await refreshLibrary();
        }
    }

    onMounted(() => {
        void load();
        unwrap(api.GET('/api/v1/instance/settings')).then(
            (settings) => {
                retentionDays.value = settings.limits.trash_retention_days;
            },
            () => undefined,
        );
    });

    return {
        text,
        title: space.text.trashTitle,
        folders,
        notes,
        loading,
        loaded,
        busyId,
        retentionDays,
        hasMore: () => nextCursor.value !== null,
        loadMore,
        restore,
        purge,
        emptyTrash,
        emptied,
        back: () => nav.openFolder(nav.folderId.value),
        noteTitle: (note: Note) => note.title || LIBRARY_TEXT.notes.untitled,
        deletedLabel: (item: { deleted_at: number | null }) =>
            item.deleted_at === null ? '' : text.deletedAt(formatListTime(item.deleted_at)),
    };
}
