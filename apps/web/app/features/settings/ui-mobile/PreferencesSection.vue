<!--
    移动端 设置 · 偏好：标题、外观、界面类型、编辑区底部留白、新建笔记的默认类型、外部媒体、锁屏、排序，最后是调试模式。
    外观和界面类型只对这台设备，调试模式只对这次登录。锁屏的快捷键只有桌面能录入（手机上没有键盘快捷键）。
-->
<script setup lang="ts">
import { SETTINGS_TEXT } from '../core/texts';
import { usePreferencesSection } from '../core/useSettingsSections';
import ChoiceCell from './ChoiceCell.vue';
import PaneNote from './PaneNote.vue';
import SettingsPane from './SettingsPane.vue';
import type { TimeDisplay } from '@securenote/api-contract';
import type { Locale } from '../../../utils/helper/locale';

const {
    text,
    preferences,
    debugEnabled,
    debugBusy,
    setDebugMode,
    autoLockOptions,
    setAutoLock,
    webSessionIdleOptions,
    setWebSessionIdle,
    titleInput,
    titleChanged,
    titleMax,
    saveTitle,
    folderSortOptions,
    noteSortOptions,
    setFolderSort,
    setNoteSort,
    setNoteFormat,
    setExternalMedia,
    showVaultMedia,
    setExternalMediaVault,
    languageOptions,
    setLanguage,
    timeDisplayOptions,
    setTimeDisplay,
    colorMode,
    uiMode,
    uiModeChanged,
    setUiMode,
    reload,
    endSpaceEnabled,
    setEndSpaceEnabled,
    endSpacePercent,
    setEndSpacePercent,
    endSpaceRange,
} = usePreferencesSection();

const colorOptions = [
    { value: 'auto', label: text.colorAuto },
    { value: 'light', label: text.colorLight },
    { value: 'dark', label: text.colorDark },
];
const uiOptions = [
    { value: 'auto', label: text.uiAuto },
    { value: 'desktop', label: text.uiDesktop },
    { value: 'mobile', label: text.uiMobile },
];
const formatOptions = [
    { value: 'rich', label: text.rich },
    { value: 'markdown', label: text.markdown },
];
const mediaOptions = [
    { value: 'click', label: text.click },
    { value: 'always', label: text.always },
    { value: 'never', label: text.never },
];
/** 安全加载只有普通笔记有 */
const normalMediaOptions = [mediaOptions[0]!, { value: 'proxy', label: text.proxy }, ...mediaOptions.slice(1)];
</script>

<template>
    <SettingsPane test-id="settings-preferences">
        <PaneNote>{{ text.syncedHint }}</PaneNote>
        <van-cell-group inset>
            <ChoiceCell
                :title="text.language"
                :label="text.languageHint"
                :options="languageOptions"
                :value="preferences.language"
                test-id="pref-language"
                @update="setLanguage($event as Locale)"
            />
            <ChoiceCell
                :title="text.timeDisplay"
                :label="text.timeDisplayHint"
                :options="timeDisplayOptions"
                :value="preferences.time_display ?? 'local'"
                test-id="pref-time-display"
                @update="setTimeDisplay($event as TimeDisplay)"
            />
            <!-- center：右边带按钮时行变高，标签和输入的文字要垂直居中才在一条线上 -->
            <van-field
                v-model="titleInput"
                center
                :label="text.appTitle"
                :maxlength="titleMax"
                :placeholder="text.appTitlePlaceholder"
                name="app-title"
                autocomplete="off"
                enterkeyhint="done"
                data-testid="pref-app-title"
                @keydown.enter.prevent="saveTitle"
            >
                <template #button>
                    <van-button
                        size="small"
                        type="primary"
                        :disabled="!titleChanged"
                        data-testid="pref-app-title-save"
                        @click="saveTitle"
                    >
                        {{ SETTINGS_TEXT.save }}
                    </van-button>
                </template>
            </van-field>
        </van-cell-group>
        <PaneNote>{{ text.appTitleHint }}</PaneNote>

        <van-cell-group inset>
            <ChoiceCell
                :title="text.colorMode"
                :label="text.localOnly"
                :options="colorOptions"
                :value="colorMode"
                test-id="pref-color-mode"
                @update="colorMode = $event as typeof colorMode"
            />
            <ChoiceCell
                :title="text.uiMode"
                :label="text.uiModeHint"
                :options="uiOptions"
                :value="uiMode"
                test-id="pref-ui-mode"
                @update="setUiMode($event as typeof uiMode)"
            />
            <van-cell v-if="uiModeChanged" center>
                <template #title>
                    <van-button size="small" type="primary" block @click="reload">{{
                        SETTINGS_TEXT.reload
                    }}</van-button>
                </template>
            </van-cell>
        </van-cell-group>

        <van-cell-group inset style="margin-top: 12px">
            <van-cell :title="text.endSpace" :label="text.endSpaceHint" center>
                <template #right-icon>
                    <van-switch
                        :model-value="endSpaceEnabled"
                        style="margin-left: 12px; flex: none"
                        data-testid="pref-end-space"
                        @update:model-value="setEndSpaceEnabled"
                    />
                </template>
            </van-cell>
            <van-cell v-if="endSpaceEnabled" :title="text.endSpacePercent" center>
                <template #right-icon>
                    <van-stepper
                        :model-value="endSpacePercent"
                        :min="endSpaceRange.min"
                        :max="endSpaceRange.max"
                        :step="endSpaceRange.step"
                        integer
                        data-testid="pref-end-space-percent"
                        @update:model-value="setEndSpacePercent($event as number)"
                    />
                </template>
            </van-cell>
        </van-cell-group>

        <van-cell-group inset style="margin-top: 12px">
            <ChoiceCell
                :title="text.noteFormat"
                :label="text.noteFormatHint"
                :options="formatOptions"
                :value="preferences.default_note_format"
                test-id="pref-note-format"
                @update="setNoteFormat($event as 'rich' | 'markdown')"
            />
            <ChoiceCell
                :title="text.externalMedia"
                :label="
                    preferences.external_media_normal === 'proxy' ? text.externalMediaProxyHint : text.externalMediaHint
                "
                :options="normalMediaOptions"
                :value="preferences.external_media_normal"
                test-id="pref-external-media"
                @update="setExternalMedia($event as 'always' | 'click' | 'proxy' | 'never')"
            />
            <ChoiceCell
                v-if="showVaultMedia"
                :title="text.externalMediaVault"
                :label="text.externalMediaVaultHint"
                :options="mediaOptions"
                :value="preferences.external_media_vault"
                test-id="pref-external-media-vault"
                @update="setExternalMediaVault($event as 'always' | 'click' | 'never')"
            />
            <ChoiceCell
                :title="text.autoLock"
                :label="text.autoLockHint"
                :options="autoLockOptions"
                :value="preferences.auto_lock"
                test-id="pref-auto-lock"
                @update="setAutoLock($event as typeof preferences.auto_lock)"
            />
            <ChoiceCell
                :title="text.webSessionIdle"
                :label="text.webSessionIdleHint"
                :options="webSessionIdleOptions"
                :value="preferences.web_session_idle"
                test-id="pref-web-session-idle"
                @update="setWebSessionIdle($event as typeof preferences.web_session_idle)"
            />
            <ChoiceCell
                :title="text.folderSort"
                :label="text.folderSortHint"
                :options="folderSortOptions"
                :value="preferences.folder_sort"
                test-id="pref-folder-sort"
                @update="setFolderSort($event as typeof preferences.folder_sort)"
            />
            <ChoiceCell
                :title="text.noteSort"
                :label="text.noteSortHint"
                :options="noteSortOptions"
                :value="preferences.note_sort"
                test-id="pref-note-sort"
                @update="setNoteSort($event as typeof preferences.note_sort)"
            />
        </van-cell-group>

        <van-cell-group inset style="margin-top: 12px">
            <van-cell :title="text.debugMode" :label="text.debugModeHint" center>
                <template #right-icon>
                    <van-switch
                        :model-value="debugEnabled"
                        :loading="debugBusy"
                        style="margin-left: 12px; flex: none"
                        data-testid="pref-debug-mode"
                        @update:model-value="setDebugMode"
                    />
                </template>
            </van-cell>
        </van-cell-group>
    </SettingsPane>
</template>
