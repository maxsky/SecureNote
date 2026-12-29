// 文件夹树的状态。数据直接来自服务端，这里只是内存里的一份，刷新页面后重新加载
// （docs/14-web-client.md 第 5.1 节）。里面只有还在树上的文件夹：进了回收站的，连同它下面的，都不在这里。
//
// 一个空间一份（见 notes/core/space.ts）：普通区的是 useFoldersStore，
// 私密笔记本的在 features/vault/core 里用同一个工厂创建，区别只有数据源。
import type { Folder } from '@securenote/api-contract';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { newMutationId, uuidv7 } from '../../../utils/helper/id';
import { folderComparator } from '../../notes/core/sorting';
import { usePreferencesStore } from '../../settings/core/preferences.store';
import { buildTree, sortKeyAtEnd } from './folder-tree';
import { type FoldersGateway, foldersGateway } from './folders.gateway';

/** 创建一个空间的文件夹状态。storeId 在整个应用里不能重复。 */
export function defineFoldersStore(storeId: string, gateway: FoldersGateway) {
    return defineStore(storeId, () => {
        const folders = ref<Folder[]>([]);
        const loaded = ref(false);

        // 同级的文件夹怎么排由设置里的偏好决定
        const preferences = usePreferencesStore();
        const compare = computed(() => folderComparator(preferences.preferences.folder_sort));
        const tree = computed(() => buildTree(folders.value, compare.value));

        /** 某个文件夹下面的直接子文件夹，按偏好排好。parentId 为 null 表示最外层 */
        const childrenOf = (parentId: string | null): Folder[] =>
            folders.value.filter((folder) => folder.parent_id === parentId).sort(compare.value);
        const byId = computed(() => new Map(folders.value.map((folder) => [folder.id, folder])));

        async function load(): Promise<void> {
            folders.value = await gateway.list();
            loaded.value = true;
        }

        /** 回到刚创建时的样子：什么都没有。私密笔记本上锁时用。 */
        function reset(): void {
            folders.value = [];
            loaded.value = false;
        }

        /** 去掉一个文件夹和它下面的全部文件夹。 */
        function withoutSubtree(id: string): Folder[] {
            const gone = new Set([id]);
            // 一层一层往下找，直到没有新的
            for (let changed = true; changed;) {
                changed = false;
                for (const folder of folders.value) {
                    if (folder.parent_id !== null && gone.has(folder.parent_id) && !gone.has(folder.id)) {
                        gone.add(folder.id);
                        changed = true;
                    }
                }
            }
            return folders.value.filter((folder) => !gone.has(folder.id));
        }

        /** 放进一个文件夹的最新状态。已经在回收站里的，连同它下面的文件夹一起从树上拿掉。 */
        function upsert(folder: Folder): void {
            if (folder.deleted_at !== null) {
                if (byId.value.has(folder.id)) folders.value = withoutSubtree(folder.id);
                return;
            }
            folders.value = [...folders.value.filter((item) => item.id !== folder.id), folder];
        }

        /** 文件夹被物理删除了。 */
        function remove(id: string): void {
            if (byId.value.has(id)) folders.value = withoutSubtree(id);
        }

        /** 新建文件夹，排在同级的最后。返回服务端确认后的文件夹。 */
        async function create(name: string, parentId: string | null): Promise<Folder> {
            const result = await gateway.put(uuidv7(), {
                mutation_id: newMutationId(),
                name,
                parent_id: parentId,
                sort_key: sortKeyAtEnd(folders.value, parentId),
            });
            upsert(result.folder);
            return result.folder;
        }

        async function rename(id: string, name: string): Promise<Folder> {
            const result = await gateway.put(id, { mutation_id: newMutationId(), name });
            upsert(result.folder);
            return result.folder;
        }

        /** 移动到另一个上级下面，或者在同级里调整位置。返回值里的 adjusted 表示服务端把它改放到了根下。 */
        async function move(
            id: string,
            parentId: string | null,
            sortKey: string,
        ): Promise<{ folder: Folder; adjusted: boolean }> {
            const result = await gateway.put(id, {
                mutation_id: newMutationId(),
                parent_id: parentId,
                sort_key: sortKey,
            });
            upsert(result.folder);
            return result;
        }

        /** 移入回收站。它下面的文件夹随之不可见，一并从树上拿掉。 */
        async function trash(id: string): Promise<void> {
            await gateway.trash(id);
            folders.value = withoutSubtree(id);
        }

        return { folders, loaded, tree, byId, childrenOf, load, reset, upsert, remove, create, rename, move, trash };
    });
}

/** 普通区的那一份。 */
export const useFoldersStore = defineFoldersStore('folders', foldersGateway);

export type FoldersStore = ReturnType<typeof useFoldersStore>;
