<!-- 设置 · 偏好：依次是标题、外观、界面类型、编辑区底部留白、新建笔记的默认类型、外部媒体、锁屏、排序，最后是调试模式。外观和界面类型只对这台设备，调试模式只对这次登录。 -->
<script setup lang="ts">
import SettingsPane from './SettingsPane.vue';
import { SETTINGS_TEXT } from '../core/texts';
import { usePreferencesSection } from '../core/useSettingsSections';

const reloadText = SETTINGS_TEXT.reload;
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
    lockShortcutLabel,
    recordingShortcut,
    shortcutError,
    startRecording,
    stopRecording,
    resetLockShortcut,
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
const saveText = SETTINGS_TEXT.save;
</script>

<template>
    <SettingsPane test-id="settings-preferences">
        <n-text depth="3">{{ text.syncedHint }}</n-text>
        <n-form label-placement="top">
            <n-form-item :label="text.language" :feedback="text.languageHint">
                <n-radio-group :value="preferences.language" data-testid="pref-language" @update:value="setLanguage">
                    <n-radio-button v-for="option in languageOptions" :key="option.value" :value="option.value">
                        {{ option.label }}
                    </n-radio-button>
                </n-radio-group>
            </n-form-item>
            <n-form-item :label="text.timeDisplay" :feedback="text.timeDisplayHint">
                <n-radio-group
                    :value="preferences.time_display ?? 'local'"
                    data-testid="pref-time-display"
                    @update:value="setTimeDisplay"
                >
                    <n-radio-button v-for="option in timeDisplayOptions" :key="option.value" :value="option.value">
                        {{ option.label }}
                    </n-radio-button>
                </n-radio-group>
            </n-form-item>
            <n-form-item :label="text.appTitle" :feedback="text.appTitleHint">
                <n-input-group style="max-width: 420px">
                    <n-input
                        v-model:value="titleInput"
                        :maxlength="titleMax"
                        :placeholder="text.appTitlePlaceholder"
                        data-testid="pref-app-title"
                        @keydown.enter.prevent="saveTitle"
                    />
                    <n-button
                        type="primary"
                        :disabled="!titleChanged"
                        data-testid="pref-app-title-save"
                        @click="saveTitle"
                    >
                        {{ saveText }}
                    </n-button>
                </n-input-group>
            </n-form-item>
            <n-form-item :label="text.colorMode" :feedback="text.localOnly">
                <n-radio-group v-model:value="colorMode" data-testid="pref-color-mode">
                    <n-radio-button value="auto">{{ text.colorAuto }}</n-radio-button>
                    <n-radio-button value="light">{{ text.colorLight }}</n-radio-button>
                    <n-radio-button value="dark">{{ text.colorDark }}</n-radio-button>
                </n-radio-group>
            </n-form-item>
            <n-form-item :label="text.uiMode" :feedback="text.uiModeHint">
                <n-flex align="center">
                    <n-radio-group :value="uiMode" data-testid="pref-ui-mode" @update:value="setUiMode">
                        <n-radio-button value="auto">{{ text.uiAuto }}</n-radio-button>
                        <n-radio-button value="desktop">{{ text.uiDesktop }}</n-radio-button>
                        <n-radio-button value="mobile">{{ text.uiMobile }}</n-radio-button>
                    </n-radio-group>
                    <n-button v-if="uiModeChanged" size="small" type="primary" @click="reload">
                        {{ reloadText }}
                    </n-button>
                </n-flex>
            </n-form-item>
            <n-form-item :label="text.endSpace" :feedback="text.endSpaceHint">
                <n-flex align="center">
                    <n-switch
                        :value="endSpaceEnabled"
                        data-testid="pref-end-space"
                        @update:value="setEndSpaceEnabled"
                    />
                    <n-input-number
                        :value="endSpacePercent"
                        :disabled="!endSpaceEnabled"
                        :min="endSpaceRange.min"
                        :max="endSpaceRange.max"
                        :step="endSpaceRange.step"
                        :update-value-on-input="false"
                        style="width: 120px"
                        data-testid="pref-end-space-percent"
                        @update:value="setEndSpacePercent"
                    >
                        <template #suffix>%</template>
                    </n-input-number>
                </n-flex>
            </n-form-item>
            <n-form-item :label="text.noteFormat" :feedback="text.noteFormatHint">
                <n-radio-group
                    :value="preferences.default_note_format"
                    data-testid="pref-note-format"
                    @update:value="setNoteFormat"
                >
                    <n-radio-button value="rich">{{ text.rich }}</n-radio-button>
                    <n-radio-button value="markdown">{{ text.markdown }}</n-radio-button>
                </n-radio-group>
            </n-form-item>
            <n-form-item
                :label="text.externalMedia"
                :feedback="
                    preferences.external_media_normal === 'proxy' ? text.externalMediaProxyHint : text.externalMediaHint
                "
            >
                <n-radio-group
                    :value="preferences.external_media_normal"
                    data-testid="pref-external-media"
                    @update:value="setExternalMedia"
                >
                    <n-radio-button value="click">{{ text.click }}</n-radio-button>
                    <n-radio-button value="proxy">{{ text.proxy }}</n-radio-button>
                    <n-radio-button value="always">{{ text.always }}</n-radio-button>
                    <n-radio-button value="never">{{ text.never }}</n-radio-button>
                </n-radio-group>
            </n-form-item>
            <n-form-item v-if="showVaultMedia" :label="text.externalMediaVault" :feedback="text.externalMediaVaultHint">
                <n-radio-group
                    :value="preferences.external_media_vault"
                    data-testid="pref-external-media-vault"
                    @update:value="setExternalMediaVault"
                >
                    <n-radio-button value="click">{{ text.click }}</n-radio-button>
                    <n-radio-button value="always">{{ text.always }}</n-radio-button>
                    <n-radio-button value="never">{{ text.never }}</n-radio-button>
                </n-radio-group>
            </n-form-item>
            <n-form-item :label="text.autoLock" :feedback="text.autoLockHint">
                <n-select
                    :value="preferences.auto_lock"
                    :options="autoLockOptions"
                    style="max-width: 280px"
                    data-testid="pref-auto-lock"
                    @update:value="setAutoLock"
                />
            </n-form-item>
            <n-form-item :label="text.webSessionIdle" :feedback="text.webSessionIdleHint">
                <n-select
                    :value="preferences.web_session_idle"
                    :options="webSessionIdleOptions"
                    style="max-width: 280px"
                    data-testid="pref-web-session-idle"
                    @update:value="setWebSessionIdle"
                />
            </n-form-item>
            <n-form-item
                :label="text.lockShortcut"
                :validation-status="shortcutError ? 'error' : undefined"
                :feedback="shortcutError ?? text.lockShortcutHint"
            >
                <n-input-group style="max-width: 420px">
                    <n-input
                        :value="recordingShortcut ? text.lockShortcutRecording : lockShortcutLabel"
                        readonly
                        data-testid="pref-lock-shortcut"
                    />
                    <n-button
                        :type="recordingShortcut ? 'warning' : 'default'"
                        data-testid="pref-lock-shortcut-record"
                        @click="recordingShortcut ? stopRecording() : startRecording()"
                    >
                        {{ recordingShortcut ? text.lockShortcutRecording : text.lockShortcutRecord }}
                    </n-button>
                    <n-button data-testid="pref-lock-shortcut-reset" @click="resetLockShortcut">
                        {{ text.lockShortcutReset }}
                    </n-button>
                </n-input-group>
            </n-form-item>
            <n-form-item :label="text.folderSort" :feedback="text.folderSortHint">
                <n-select
                    :value="preferences.folder_sort"
                    :options="folderSortOptions"
                    style="max-width: 280px"
                    data-testid="pref-folder-sort"
                    @update:value="setFolderSort"
                />
            </n-form-item>
            <n-form-item :label="text.noteSort" :feedback="text.noteSortHint">
                <n-select
                    :value="preferences.note_sort"
                    :options="noteSortOptions"
                    style="max-width: 280px"
                    data-testid="pref-note-sort"
                    @update:value="setNoteSort"
                />
            </n-form-item>
            <n-form-item :label="text.debugMode" :feedback="text.debugModeHint">
                <n-switch
                    :value="debugEnabled"
                    :loading="debugBusy"
                    data-testid="pref-debug-mode"
                    @update:value="setDebugMode"
                />
            </n-form-item>
        </n-form>
    </SettingsPane>
</template>
