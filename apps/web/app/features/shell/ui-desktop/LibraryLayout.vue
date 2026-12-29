<!--
    桌面的三栏主界面：左栏文件夹、中栏笔记列表、右栏编辑器（docs/14-web-client.md 第 4.1 节）。
    普通区和私密笔记本共用：里面的三栏用的是哪个空间，由用到它的页面指定（notes/core/space.ts）。
    左栏的上下各留了一个位置，页面可以放自己的东西（私密笔记本的标识和上锁按钮、去私密笔记本的入口）。
    专注编辑（D49，notes/core/focus-mode.ts）时只留编辑器：顶栏、左栏、笔记列表藏起来但不卸载，退出后原样回来。
-->
<script setup lang="ts">
import { useLocalStorage } from '@vueuse/core';
import { useAppColorMode } from '../core/color-mode';
import { DESIGN_TOKENS } from '../core/theme';
import { computed, defineAsyncComponent } from 'vue';
import FolderPane from '../../folders/ui-desktop/FolderPane.vue';
import { focusMode } from '../../notes/core/focus-mode';
import { LIBRARY_TEXT as libraryText } from '../../notes/core/texts';
import { useLibraryRoot } from '../../notes/core/useLibraryRoot';
import { useLibraryShortcuts } from '../../notes/core/useLibraryShortcuts';
import NoteEditorPane from '../../notes/ui-desktop/NoteEditorPane.vue';
import NoteListPane from '../../notes/ui-desktop/NoteListPane.vue';

// 移动的对话框很少用到，而它带着「再次验证」的那一套：第一次用到时才下载
const ZoneMoveDialog = defineAsyncComponent(() => import('../../notes/ui-desktop/ZoneMoveDialog.vue'));

withDefaults(defineProps<{ testId?: string }>(), { testId: 'home-page' });

const {
    text,
    deviceName,
    expiresAt,
    loggingOut,
    logout,
    setupTokenReminder,
    dismissSetupTokenReminder,
    writeProtection,
    lockScreen,
    lockHint,
    openShortcutHelp,
    helpHint,
    ready,
    noteId,
    openTrash,
    openSettings,
    appTitle,
    nav,
    recentSelected,
    openRecent,
    zoneMoveOpened,
} = useLibraryRoot();
useLibraryShortcuts();
const foldersSelected = computed(() => !nav.recent.value && nav.searchKeyword.value === null);
// 左栏折起来时只剩一列图标：最新、文件夹（点了展开），以及页面放进来的入口。折没折记在这台设备上
const siderCollapsed = useLocalStorage('securenote-sider-collapsed', false);

const { isDark } = useAppColorMode();
/**
 * 两栏之间的拖动条：Naive UI 默认用边框色，深色下比别处的分隔线亮得多，3px 宽又显得粗。
 * 改成和分隔线同色（宽度不变，好拖），鼠标移上去才是主色
 */
const splitTheme = computed(() => ({
    resizableTriggerColor: isDark.value ? 'rgba(255, 255, 255, 0.09)' : 'rgb(239, 239, 245)',
}));
</script>

<template>
    <!-- 顶栏固定高度，下面的三栏占满余下的空间。这是 Naive UI 文档里整页布局的标准写法 -->
    <n-layout position="absolute" :data-testid="testId">
        <n-layout-header v-show="!focusMode" bordered style="height: 56px">
            <n-flex justify="space-between" align="center" style="height: 100%; padding: 0 16px">
                <n-flex align="center" size="small">
                    <!-- 标志：和 App 的启动图标、官网同一个笔尖，主色 -->
                    <Icon name="sn:nib" size="20" :style="{ color: DESIGN_TOKENS.primaryColor }" />
                    <n-text strong data-testid="app-title">{{ appTitle }}</n-text>
                </n-flex>
                <n-flex align="center">
                    <n-tooltip v-if="writeProtection.active.value" :width="320">
                        <template #trigger>
                            <n-tag
                                type="warning"
                                :bordered="false"
                                data-testid="write-protection"
                                :data-reason="writeProtection.reason.value"
                            >
                                <template #icon>
                                    <Icon name="lucide:shield-alert" />
                                </template>
                                {{ writeProtection.label.value }}
                            </n-tag>
                        </template>
                        {{ writeProtection.detail.value }}
                    </n-tooltip>
                    <!-- 到期时间不常看：鼠标移到设备上时才显示 -->
                    <n-tooltip>
                        <template #trigger>
                            <n-tag :bordered="false" data-testid="session-device">
                                <template #icon>
                                    <Icon name="lucide:monitor" />
                                </template>
                                {{ deviceName }}
                            </n-tag>
                        </template>
                        <span data-testid="session-expires">{{ text.session.expiresAt }}：{{ expiresAt }}</span>
                    </n-tooltip>
                    <n-tooltip>
                        <template #trigger>
                            <n-button quaternary size="small" data-testid="open-shortcuts" @click="openShortcutHelp">
                                <template #icon>
                                    <Icon name="lucide:circle-help" />
                                </template>
                            </n-button>
                        </template>
                        {{ helpHint }}
                    </n-tooltip>
                    <n-tooltip>
                        <template #trigger>
                            <n-button quaternary size="small" data-testid="lock-now" @click="lockScreen">
                                <template #icon>
                                    <Icon name="lucide:lock" />
                                </template>
                            </n-button>
                        </template>
                        {{ lockHint }}
                    </n-tooltip>
                    <n-button quaternary size="small" data-testid="open-trash" @click="openTrash">
                        <template #icon>
                            <Icon name="lucide:trash-2" />
                        </template>
                        {{ libraryText.trash }}
                    </n-button>
                    <n-button quaternary size="small" data-testid="open-settings" @click="openSettings()">
                        <template #icon>
                            <Icon name="lucide:settings" />
                        </template>
                        {{ libraryText.settings }}
                    </n-button>
                    <n-button size="small" :loading="loggingOut" data-testid="logout" @click="logout">
                        <template #icon>
                            <Icon name="lucide:log-out" />
                        </template>
                        {{ text.session.logout }}
                    </n-button>
                </n-flex>
            </n-flex>
        </n-layout-header>
        <n-layout has-sider position="absolute" :style="{ top: focusMode ? '0' : '56px' }">
            <n-layout-sider
                v-show="!focusMode"
                bordered
                show-trigger="arrow-circle"
                collapse-mode="width"
                :collapsed-width="56"
                :width="240"
                :collapsed="siderCollapsed"
                :native-scrollbar="false"
                :data-collapsed="siderCollapsed"
                data-testid="pane-folders"
                @collapse="siderCollapsed = true"
                @expand="siderCollapsed = false"
            >
                <template v-if="siderCollapsed">
                    <slot name="sider-top" :collapsed="true" />
                    <n-flex vertical align="center" :size="4" style="padding: 12px 0">
                        <n-tooltip v-if="openRecent" placement="right">
                            <template #trigger>
                                <n-button
                                    quaternary
                                    :type="recentSelected ? 'primary' : 'default'"
                                    data-testid="sider-recent"
                                    @click="openRecent"
                                >
                                    <template #icon>
                                        <Icon name="item:recent" />
                                    </template>
                                </n-button>
                            </template>
                            {{ libraryText.recent }}
                        </n-tooltip>
                        <n-tooltip placement="right">
                            <template #trigger>
                                <n-button
                                    quaternary
                                    :type="foldersSelected ? 'primary' : 'default'"
                                    data-testid="sider-folders"
                                    @click="siderCollapsed = false"
                                >
                                    <template #icon>
                                        <Icon name="item:folder" />
                                    </template>
                                </n-button>
                            </template>
                            {{ text.sider.folders }}
                        </n-tooltip>
                    </n-flex>
                    <slot name="sider-bottom" :collapsed="true" />
                </template>
                <template v-else>
                    <slot name="sider-top" :collapsed="false" />
                    <FolderPane v-if="ready" />
                    <slot name="sider-bottom" :collapsed="false" />
                </template>
            </n-layout-sider>
            <n-layout-content>
                <!-- 专注编辑时笔记列表藏起来，拖动条也不要：编辑栏占满整个宽度 -->
                <n-split
                    direction="horizontal"
                    :default-size="0.35"
                    :min="0.2"
                    :max="0.6"
                    :disabled="focusMode"
                    :pane1-style="focusMode ? { display: 'none' } : undefined"
                    :theme-overrides="splitTheme"
                    :data-focus="focusMode"
                >
                    <template #1>
                        <NoteListPane v-if="ready" />
                    </template>
                    <template #2>
                        <NoteEditorPane :note-id="ready ? noteId : null" />
                    </template>
                </n-split>
            </n-layout-content>
        </n-layout>
        <ZoneMoveDialog v-if="zoneMoveOpened" />
        <n-modal
            :show="setupTokenReminder"
            preset="dialog"
            type="warning"
            :title="text.setupTokenReminder.title"
            :content="text.setupTokenReminder.message"
            :positive-text="text.setupTokenReminder.confirm"
            :mask-closable="false"
            data-testid="setup-token-reminder"
            @positive-click="dismissSetupTokenReminder"
            @close="dismissSetupTokenReminder"
        />
    </n-layout>
</template>
