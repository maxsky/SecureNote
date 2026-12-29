// 编辑区的底部留白（2026-12-12 定的，docs/14-web-client.md 第 4.1 节）：写到最后时，最后一行可以往上滚，
// 不必贴着底边，也不用为此多打几个空行。默认开，留可见高度的 50%；可以在 10% 到 90% 之间按 10% 调，
// 也可以关掉，关掉就和原来一样，到最后一行就滚不动了。
// 存在服务端的偏好里（editor_end_space_enabled、editor_end_space），所有设备共用。
// 编辑器那边怎么用这个比例见 packages/editor/src/styles/editor.css 的 --sn-end-space。
import { computed } from 'vue';
import { usePreferencesStore } from '../../settings/core/preferences.store';

export const END_SPACE_DEFAULT = 50;
export const END_SPACE_MIN = 10;
export const END_SPACE_MAX = 90;
export const END_SPACE_STEP = 10;

/** 收成允许的值：10 的倍数，10 到 90 之间。没有、认不出来的用默认值 */
export function normalizeEndSpace(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) return END_SPACE_DEFAULT;
    const stepped = Math.round(value / END_SPACE_STEP) * END_SPACE_STEP;
    return Math.min(END_SPACE_MAX, Math.max(END_SPACE_MIN, stepped));
}

/** 编辑页按它留白，设置页显示它。 */
export function useEndSpace() {
    const store = usePreferencesStore();
    void store.ensureLoaded();

    const enabled = computed(() => store.preferences.editor_end_space_enabled ?? true);
    const percent = computed(() => normalizeEndSpace(store.preferences.editor_end_space));

    /**
     * 放在编辑器外面那一层的样式。container-type 让留白按这一层的可见高度算（富文本在这一层里滚动；
     * Markdown 的两栏自己是容器，有没有它都一样）。关掉时不设比例，编辑器只留普通的内边距
     */
    const hostStyle = computed((): Record<string, string> => {
        const style: Record<string, string> = {};
        if (enabled.value) {
            style.containerType = 'size';
            style['--sn-end-space'] = String(percent.value / 100);
        }
        return style;
    });

    return { enabled, percent, hostStyle };
}
