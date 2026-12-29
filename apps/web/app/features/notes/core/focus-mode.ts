// 专注编辑（D49，只有桌面）：收起顶栏、文件夹栏和笔记列表，编辑区占满窗口，照常编辑。
//
// 只是界面的状态，不记住：刷新后是普通布局。编辑栏里的按钮开关它，主界面的布局（LibraryLayout）读它。
// 再点按钮、按 Esc（别的对话框、菜单没开着时）、关掉笔记、离开主界面时退出。
import { onBeforeUnmount, readonly, type Ref, ref, watch } from 'vue';
import { onLeavingEscape } from './escape';

const active = ref(false);

/** 专注编辑开着。主界面的布局读它 */
export const focusMode: Readonly<Ref<boolean>> = readonly(active);

export interface FocusModeDeps {
    /** 打开着的笔记。没有笔记（编辑栏空着）时退出 */
    noteId: Readonly<Ref<string | null>>;
    /** 对话框、菜单开着：这时的 Esc 是关它们的 */
    overlayOpen: () => boolean;
    /** 盖在上面的东西开着（全屏阅读、锁屏）：这时的 Esc 不归专注编辑 */
    covered: () => boolean;
}

/** 编辑栏调用：开关专注编辑、处理 Esc。编辑栏卸载时（离开主界面）退出 */
export function useFocusMode(deps: FocusModeDeps) {
    watch(deps.noteId, (id) => {
        if (id === null) active.value = false;
    });
    onLeavingEscape(deps.overlayOpen, () => {
        if (!active.value || deps.covered()) return false;
        active.value = false;
        return true;
    });
    onBeforeUnmount(() => {
        active.value = false;
    });
    return {
        active: focusMode,
        toggle: () => {
            active.value = !active.value;
        },
    };
}
