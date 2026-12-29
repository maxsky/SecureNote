<!-- 桌面的笔记列表栏：当前文件夹里的笔记或搜索结果。新建按钮直接点是默认类型，下拉可以选另一种。 -->
<script setup lang="ts">
import type { Note } from '@securenote/api-contract';
import { computed, useTemplateRef, watch } from 'vue';
import { useContextMenu } from '../../../utils/helper/context-menu';
import { runMenuAction } from '../../shell/core/menu';
import { menuIcon, toDropdownOptions } from '../../shell/ui-desktop/menu-options';
import { FOLDER_ICON, noteIcon } from '../core/item-icon';
import { useNoteListPane } from '../core/useNoteListPane';

const {
    text,
    heading,
    items,
    subfolders,
    openFolder,
    loading,
    hasMore,
    empty,
    emptyText,
    searchPlaceholder,
    searchingBody,
    searchInput,
    focusSearchRequest,
    submitSearch,
    clearSearch,
    activeId,
    open,
    loadMore,
    create,
    createOptions: createChoices,
    noteActions,
    moveDialog,
    submitMove,
    folderTree,
    titleOf,
    unsentLabelOf,
    excerptOf,
    timeOf,
} = useNoteListPane();

const searchBox = useTemplateRef<{ focus(): void; select(): void }>('searchBox');
watch(focusSearchRequest, () => {
    searchBox.value?.focus();
    searchBox.value?.select();
});

const createOptions = createChoices.map((choice) => ({ ...choice, icon: menuIcon(choice.icon) }));

// 右键菜单：菜单项在视图模型里，移动端的动作面板用同一份
const { menu, open: openMenu, onClickoutside: onMenuClickoutside, close: closeMenu } = useContextMenu<Note>();
const menuActions = computed(() => (menu.target ? noteActions(menu.target) : []));
const menuOptions = computed(() => toDropdownOptions(menuActions.value));

function onMenuSelect(key: string): void {
    const actions = menuActions.value;
    closeMenu();
    runMenuAction(actions, key);
}

function onMoveConfirm(): boolean {
    void submitMove();
    return false;
}
</script>

<template>
    <!-- 上下排列：标题、搜索框，下面的列表占满余下的高度并自己滚动 -->
    <n-flex vertical :size="0" :wrap="false" style="height: 100%" data-testid="pane-notes">
        <n-flex vertical :size="12" style="padding: 12px 16px">
            <n-flex justify="space-between" align="center" :wrap="false">
                <n-ellipsis style="max-width: 100%">
                    <n-text strong data-testid="note-list-heading">{{ heading }}</n-text>
                </n-ellipsis>
                <n-button-group size="small">
                    <n-button type="primary" data-testid="note-create" @click="create()">
                        <template #icon>
                            <Icon name="lucide:plus" />
                        </template>
                        {{ text.notes.create }}
                    </n-button>
                    <n-dropdown trigger="click" :options="createOptions" @select="create">
                        <n-button type="primary" data-testid="note-create-menu">
                            <template #icon>
                                <Icon name="lucide:chevron-down" />
                            </template>
                        </n-button>
                    </n-dropdown>
                </n-button-group>
            </n-flex>
            <n-input
                ref="searchBox"
                v-model:value="searchInput"
                size="small"
                clearable
                :maxlength="100"
                :placeholder="searchPlaceholder"
                :input-props="{ name: 'note-search', autocomplete: 'off' }"
                data-testid="note-search"
                @keydown.enter.prevent="submitSearch"
                @clear="clearSearch"
            >
                <template #prefix>
                    <Icon name="lucide:search" />
                </template>
            </n-input>
        </n-flex>
        <n-divider style="margin: 0" />
        <n-scrollbar style="flex: 1; min-height: 0">
            <n-flex
                v-if="searchingBody"
                align="center"
                size="small"
                style="padding: 8px 16px 0"
                data-testid="note-searching"
            >
                <n-spin :size="12" />
                <n-text depth="3" style="font-size: 12px">{{ searchingBody }}</n-text>
            </n-flex>
            <n-spin :show="loading && items.length === 0">
                <n-empty v-if="empty" :description="emptyText" style="padding: 48px 16px" data-testid="note-list-empty">
                    <template #icon>
                        <Icon name="lucide:files" />
                    </template>
                </n-empty>
                <!-- 列表两侧各留 8px、条目左右内边距 8px：文字和上面的搜索框对齐在 16px，选中和悬停的底色是两边留空的圆角块 -->
                <n-list v-else hoverable clickable :show-divider="false" style="padding: 4px 8px">
                    <!-- 文件夹始终排在笔记前面 -->
                    <n-list-item
                        v-for="folder in subfolders"
                        :key="folder.id"
                        style="padding: 10px 8px"
                        data-testid="subfolder-item"
                        :data-folder-id="folder.id"
                        @click="openFolder(folder)"
                    >
                        <!-- 和下面的笔记用同一个组件：标题的字号、字重一样 -->
                        <n-thing>
                            <template #header>
                                <n-flex align="center" :size="8" :wrap="false">
                                    <Icon :name="FOLDER_ICON" size="20" style="flex: none" />
                                    <n-ellipsis style="max-width: 100%">{{ folder.name }}</n-ellipsis>
                                </n-flex>
                            </template>
                        </n-thing>
                    </n-list-item>
                    <n-list-item
                        v-for="note in items"
                        :key="note.id"
                        :style="{
                            padding: '10px 8px',
                            background: note.id === activeId ? 'var(--n-color-hover)' : undefined,
                        }"
                        data-testid="note-item"
                        :data-note-id="note.id"
                        @click="open(note)"
                        @contextmenu="openMenu($event, note)"
                    >
                        <n-thing content-style="margin-top: 4px">
                            <template #header>
                                <n-flex align="center" :size="8" :wrap="false">
                                    <Icon :name="noteIcon(note)" size="20" style="flex: none" />
                                    <n-ellipsis style="max-width: 100%">{{ titleOf(note) }}</n-ellipsis>
                                </n-flex>
                            </template>
                            <template v-if="note.pinned" #header-extra>
                                <Icon name="lucide:pin" data-testid="note-pinned" />
                            </template>
                            <n-ellipsis :line-clamp="2" :tooltip="false">
                                <n-text depth="3">{{ excerptOf(note) }}</n-text>
                            </n-ellipsis>
                            <template #footer>
                                <n-flex size="small" align="center">
                                    <n-text depth="3" style="font-size: 12px">{{ timeOf(note) }}</n-text>
                                    <n-tag v-if="note.format === 'markdown'" size="tiny" :bordered="false">
                                        {{ text.notes.markdown }}
                                    </n-tag>
                                    <n-tag
                                        v-if="unsentLabelOf(note)"
                                        size="tiny"
                                        :bordered="false"
                                        type="warning"
                                        data-testid="note-unsent"
                                    >
                                        {{ unsentLabelOf(note) }}
                                    </n-tag>
                                </n-flex>
                            </template>
                        </n-thing>
                    </n-list-item>
                </n-list>
                <n-flex v-if="hasMore" justify="center" style="padding: 8px 0 16px">
                    <n-button text :loading="loading" data-testid="note-load-more" @click="loadMore">
                        {{ text.notes.loadMore }}
                    </n-button>
                </n-flex>
            </n-spin>
        </n-scrollbar>
        <n-dropdown
            trigger="manual"
            placement="bottom-start"
            :show="menu.show"
            :x="menu.x"
            :y="menu.y"
            :options="menuOptions"
            @select="onMenuSelect"
            @clickoutside="onMenuClickoutside"
        />
        <n-modal
            v-model:show="moveDialog.show"
            preset="dialog"
            :title="text.notes.moveTitle"
            :positive-text="text.confirm"
            :negative-text="text.cancel"
            :loading="moveDialog.submitting"
            :on-positive-click="onMoveConfirm"
            data-testid="note-move-dialog"
        >
            <n-tree-select
                v-model:value="moveDialog.folderId"
                :options="folderTree"
                clearable
                default-expand-all
                :placeholder="text.notes.moveToRoot"
                data-testid="note-move-target"
            />
        </n-modal>
    </n-flex>
</template>
