// 主界面当前看的是哪里：选中的文件夹。打开一篇笔记时列表保持在原来的文件夹上。
// 一个空间一份：普通区和私密笔记本各自记着自己看到了哪里（见 space.ts）。
import { defineStore } from 'pinia';
import { ref } from 'vue';

export function defineLibraryStore(storeId: string) {
    return defineStore(storeId, () => {
        /** 选中的文件夹。null 是最外层（「我的文件夹」），或者正在看「最新」 */
        const folderId = ref<string | null>(null);
        /** 正在看「最新」。默认不是：刚打开网页时不把最近写的亮出来 */
        const recent = ref(false);
        /** 正在看的搜索结果的关键词。打开其中一篇笔记时保持不变；回到文件夹或首页时清掉 */
        const searchKeyword = ref<string | null>(null);

        function reset(): void {
            folderId.value = null;
            recent.value = false;
            searchKeyword.value = null;
        }

        return { folderId, recent, searchKeyword, reset };
    });
}

/** 普通区的那一份。 */
export const useLibraryStore = defineLibraryStore('library');

export type LibraryStore = ReturnType<typeof useLibraryStore>;
