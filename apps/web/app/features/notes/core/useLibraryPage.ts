// 主界面的视图模型：进入时加载当前空间的文件夹树，并开始同步笔记的元数据。
import { onMounted, ref } from 'vue';
import { useNotify } from '../../shell/core/notify';
import { describeCommonError } from '../../shell/core/texts';
import { useLibrarySpace } from './space';
import { useLibraryNav } from './useLibraryNav';
import { useSyncPoll } from './useSyncPoll';

export function useLibraryPage() {
    const folders = useLibrarySpace().useFolders();
    const notify = useNotify();
    const sync = useSyncPoll();
    const nav = useLibraryNav();
    const ready = ref(folders.loaded);

    onMounted(async () => {
        // 笔记的元数据：本地有缓存时立刻就能显示，不等服务端。所以不在这里等它
        sync.start().catch((error: unknown) => notify.error(describeCommonError(error)));
        try {
            if (!folders.loaded) await folders.load();
        } catch (error) {
            notify.error(describeCommonError(error));
        } finally {
            ready.value = true;
        }
    });

    return {
        ready,
        noteId: nav.noteId,
        pollNow: sync.pollNow,
        openTrash: nav.openTrash,
        openSettings: nav.openSettings,
    };
}
