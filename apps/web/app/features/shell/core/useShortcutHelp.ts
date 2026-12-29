// 快捷键帮助的视图模型：顶栏的按钮和快捷键都会打开它。
import { computed, ref } from 'vue';
import { formatShortcut } from '../../../utils/helper/shortcut';
import { usePreferencesStore } from '../../settings/core/preferences.store';
import { SHORTCUT_TEXT, shortcutGroups, showShortcutHelp } from './shortcuts';

export function useShortcutHelp() {
    const show = ref(false);
    const preferences = usePreferencesStore();
    showShortcutHelp.on(() => {
        show.value = true;
    });
    const groups = computed(() =>
        shortcutGroups(preferences.preferences.lock_shortcut).map((group) => ({
            ...group,
            rows: group.rows.map((row) => ({ ...row, caps: formatShortcut(row.keys) })),
        })),
    );
    return { title: SHORTCUT_TEXT.title, show, groups, close: () => (show.value = false) };
}
