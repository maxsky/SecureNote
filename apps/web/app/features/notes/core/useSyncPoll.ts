// 把当前空间的元数据同步接到界面上：进入主界面时开始，页面可见时按服务端建议的间隔探测，回到前台时立刻探测一次。
//
// 同步引擎一个空间只有一个（见 library-sync.ts）：从主界面去回收站、设置页再回来，不用重新载入本地缓存。
import { useDocumentVisibility, useEventListener, useIntervalFn } from '@vueuse/core';
import { computed, onMounted, watch } from 'vue';
import { useScreenLockStore } from '../../lock/core/screen-lock.store';
import { useInstanceStore } from '../../shell/core/instance.store';
import { useNotify } from '../../shell/core/notify';
import { newMutationId } from '../../../utils/helper/id';
import { indexedDbUnsent } from './drafts';
import { keptUnsaved, saveKeptDrafts } from './kept-unsaved';
import { normalSpace } from './normal-space';
import type { NoteSync } from './note-sync';
import { useLibrarySpace } from './space';
import { LIBRARY_TEXT } from './texts';
import { useLibraryNav } from './useLibraryNav';

/** 普通区的同步引擎。给不在某个空间的界面之内、又明确要动普通区的代码用（例如从备份恢复之后）。 */
export const noteSync = (): NoteSync => normalSpace.sync.engine();

/** 登出或会话失效时：清掉本地存的普通区笔记元数据。 */
export const clearNoteCache = (): Promise<void> => noteSync().reset();

export function useSyncPoll() {
    const instance = useInstanceStore();
    const visibility = useDocumentVisibility();
    const space = useLibrarySpace();
    const sync = space.sync.engine();
    const notes = space.useNotes();
    const screenLock = useScreenLockStore();

    const notify = useNotify();
    const nav = useLibraryNav();

    /**
     * 上次会话自己失效时留在这台设备上的（kept-unsaved.ts）：重新登录后存上，存完说一声。
     * 断网时新建的先补传，再按草稿当时的版本存别的草稿；编辑页上开着的那篇交给编辑页。
     * 连不上、暂停写入时没做完，下次探测之后接着做
     */
    async function resumeKept(): Promise<void> {
        let done = false;
        try {
            const uploaded = await notes.uploadUnsent();
            const unsent = new Set(await indexedDbUnsent.keys().catch(() => []));
            const drafts = await saveKeptDrafts({
                gateway: space.gateway,
                drafts: space.drafts,
                skip: (id) => unsent.has(id) || id === nav.noteId.value,
                newMutationId,
            });
            const saved = uploaded + drafts.saved;
            if (saved > 0) notify.success(LIBRARY_TEXT.kept.saved(saved));
            if (drafts.conflicted > 0) notify.info(LIBRARY_TEXT.kept.conflicted(drafts.conflicted));
            if (saved > 0) void sync.poll();
            // 都处理完了才算完：还有没上传的新笔记、没存完的草稿时，下次接着做
            done = !drafts.interrupted && unsent.size === 0;
        } finally {
            // 没做完的从现在重新算 7 天，不沿用上次失效的时间（kept-unsaved.ts 的 afterRound）
            keptUnsaved.afterRound(done);
        }
    }
    let resuming: Promise<void> | null = null;

    /**
     * 断网时新建、留在本机的笔记（pending-notes.ts）：第一次时读回来，之后每次探测完补传一次。
     * 补传本身不提示，传不上的下次再试；私密笔记本不留，这里什么都不做。
     * 上次会话失效时留下了东西的，换成上面的 resumeKept
     */
    const upload = (): void => {
        if (space.features.offlineWrites && keptUnsaved.since() !== null) {
            resuming ??= resumeKept()
                .catch(() => undefined)
                .finally(() => {
                    resuming = null;
                });
            return;
        }
        void notes.uploadUnsent().catch(() => undefined);
    };
    const poll = async (): Promise<void> => {
        await sync.poll();
        upload();
    };

    const intervalMs = computed(() => (instance.meta?.client_hints.sync_poll_interval_sec ?? 60) * 1000);
    const { pause, resume } = useIntervalFn(() => void poll(), intervalMs, { immediate: false });
    // 锁着屏时服务端一律拒绝，探了也是白探，还会让页面在解锁之后重新载入。正在锁屏（页面可见、先盖着）时同样不探：
    // 离开很久回来时锁屏和探测赶在一起，探测会得到 423。标签页在后台盖着的不算，那时还没锁
    const locking = computed(() => screenLock.locked || (screenLock.covered && visibility.value === 'visible'));
    // 网络恢复时不等下一次探测
    useEventListener(window, 'online', () => {
        if (!locking.value) void poll();
    });

    // 页面可见、没有锁屏时才探测
    const running = computed(() => visibility.value === 'visible' && !locking.value);
    onMounted(() => {
        if (running.value) resume();
    });
    watch(running, (now) => {
        if (now) {
            void poll();
            resume();
        } else {
            pause();
        }
    });

    return {
        /**
         * 进入主界面时调用。第一次：载入本地缓存并拉取变化，本地什么都没有又拉取失败时抛出原因。
         * 之后（从别的页面回来）：探测一次。
         */
        start: async (): Promise<void> => {
            try {
                await (sync.started ? sync.poll() : sync.start());
            } finally {
                // 断网时打开页面也要把留在本机的读回来、显示在列表里
                upload();
            }
        },
        /** 自己写入之后调用，让别处的变化尽快显示 */
        pollNow: () => poll(),
    };
}
