// 笔记主界面上的快捷键：立即保存、新建笔记、搜索（docs/14-web-client.md 第 4.1 节）。
// 普通区和私密笔记本共用：保存的是当前空间里打开着的笔记。锁屏时不响应（页面藏起来了，但还挂着）。
import { useEventListener } from '@vueuse/core';
import { matchesShortcut } from '../../../utils/helper/shortcut';
import { useScreenLockStore } from '../../lock/core/screen-lock.store';
import { libraryShortcut, recordingShortcut, SHORTCUTS } from '../../shell/core/shortcuts';
import { useLibrarySpace } from './space';

export function useLibraryShortcuts(): void {
    const space = useLibrarySpace();
    const screenLock = useScreenLockStore();
    useEventListener(window, 'keydown', (event: KeyboardEvent) => {
        if (screenLock.locked || recordingShortcut.value) return;
        if (matchesShortcut(event, SHORTCUTS.save)) {
            // 也挡住浏览器的「另存网页」
            event.preventDefault();
            void space.openNotes.flushAll();
        } else if (matchesShortcut(event, SHORTCUTS.newNote)) {
            event.preventDefault();
            void libraryShortcut.trigger('newNote');
        } else if (matchesShortcut(event, SHORTCUTS.search)) {
            event.preventDefault();
            void libraryShortcut.trigger('search');
        }
    });
}
