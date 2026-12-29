// 使用偏好：新建笔记的默认类型、外部媒体的加载策略、文件夹和笔记的排序方式、笔记本的标题、编辑区的底部留白、
// 时间按本地还是 UTC 显示。
// 存在服务端，所有设备共用。
import type { Preferences, PreferencesPatch } from '@securenote/api-contract';
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { api, unwrap } from '../../shell/core/api';
import { currentLocale, rememberLocale, switchLocale } from '../../../utils/helper/locale';
import { setTimeDisplay } from '../../../utils/helper/time';

/** 还没有从服务端读到时用的值，与服务端的默认值相同。 */
export const DEFAULT_PREFERENCES: Preferences = {
    default_note_format: 'rich',
    external_media_normal: 'click',
    external_media_vault: 'click',
    folder_sort: 'name_asc',
    note_sort: 'updated_desc',
    auto_lock: 'off',
    web_session_idle: '1d',
    language: currentLocale,
    time_display: 'local',
    app_title: 'SecureNote',
    lock_shortcut: 'Mod+Shift+L',
    editor_end_space_enabled: true,
    editor_end_space: 50,
};

export const usePreferencesStore = defineStore('preferences', () => {
    const preferences = ref<Preferences>({ ...DEFAULT_PREFERENCES });
    /** 已经从服务端读到了（之前用的是默认值）。闲置自动锁屏要等它：读到之前不知道闲置多久锁 */
    const loaded = ref(false);
    let loading: Promise<void> | null = null;

    /** 读取一次，之后的调用直接返回。读取失败时保持默认值，下次再试。 */
    function ensureLoaded(): Promise<void> {
        loading ??= unwrap(api.GET('/api/v1/preferences')).then(
            (value) => {
                preferences.value = value;
                loaded.value = true;
                followLanguage(value.language);
                setTimeDisplay(value.time_display ?? 'local');
            },
            () => {
                loading = null;
            },
        );
        return loading;
    }

    async function update(patch: PreferencesPatch): Promise<void> {
        preferences.value = await unwrap(api.PATCH('/api/v1/preferences', { body: patch }));
        if (patch.language) followLanguage(preferences.value.language);
        setTimeDisplay(preferences.value.time_display ?? 'local');
    }

    /**
     * 语言以服务器上的偏好为准（docs/14-web-client.md 第 9 节）：记到本机，登录之前的页面下次也用它；
     * 和这次页面用的不一样（刚在设置里改了，或者在别的设备上改过）就重新载入一次
     */
    function followLanguage(language: Preferences['language']): void {
        rememberLocale(language);
        if (language !== currentLocale) switchLocale(language);
    }

    return { preferences, loaded, ensureLoaded, update };
});
