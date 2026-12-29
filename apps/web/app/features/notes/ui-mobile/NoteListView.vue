<!--
    移动端的列表这一屏（docs/14-web-client.md 第 4.2 节），四种地址共用：
    - 首页：「最新」的入口（私密笔记本没有），最外层的文件夹，下面是没放进文件夹的笔记；
    - 最新：所有文件夹里的笔记，最近编辑的在前；
    - 某个文件夹：它的子文件夹，下面是它里面的笔记；
    - 搜索：搜索框和搜索结果。
    搜索从前三种的导航栏进去，光标直接在搜索框里；旁边的「取消」回到进来之前的那一屏。在哪里点都搜全部文件夹。
    导航栏左边的「返回」在文件夹里有；首页的上一级由空间决定（私密笔记本的首页回到笔记首页）。
    导航栏下面可以放页面自己的东西（banner 插槽，私密笔记本的标识和上锁按钮）；
    首页导航栏的左边也可以（home-left 插槽，笔记首页放私密笔记本的入口）。
    条目右边的「更多」弹出动作面板，菜单项和桌面的右键菜单是同一份；笔记左滑可以直接删除。
-->
<script setup lang="ts">
import IconButton from '../../shell/ui-mobile/IconButton.vue';
import type { Folder, Note } from '@securenote/api-contract';
import type { SearchInstance } from 'vant';
import { computed, nextTick, onActivated, reactive, ref, useTemplateRef } from 'vue';
import FolderNameDialog from '../../folders/ui-mobile/FolderNameDialog.vue';
import FolderPicker from '../../folders/ui-mobile/FolderPicker.vue';
import { useFolderPane } from '../../folders/core/useFolderPane';
import { useAppTitle } from '../../shell/core/app-title';
import type { MenuAction } from '../../shell/core/menu';
import { SHELL_TEXT } from '../../shell/core/texts';
import MenuSheet from '../../shell/ui-mobile/MenuSheet.vue';
import WriteProtectionNotice from '../../shell/ui-mobile/WriteProtectionNotice.vue';
import { FOLDER_ICON, noteIcon } from '../core/item-icon';
import { useLibraryNav } from '../core/useLibraryNav';
import { useNoteListPane } from '../core/useNoteListPane';
import { useLibrarySpace } from '../core/space';
import { holdKeyboard } from '../../../utils/helper/keyboard';

const props = defineProps<{
    /** 首页「更多」里除了新建之外的几项（回收站、锁屏、登出），由外面的页面给出 */
    homeActions: readonly MenuAction[];
    /** 首页导航栏上的 data-testid */
    testId?: string;
}>();

// 固定的导航栏下面有一块占位，高度是 Vant 在导航栏挂上之后的 300 毫秒内、以及窗口大小变化时量的。
// 打开笔记时这一屏留着但不在页面上（LibraryLayout 的 KeepAlive），这时候量到的是 0：
// 刚进来就点开一篇笔记、或者编辑时窗口大小变了，回来之后顶栏就盖住了它下面的内容（私密笔记本的上锁按钮）。
// 每次回到这一屏都让导航栏重新挂一次，重新量
const navBarKey = ref(0);
onActivated(() => {
    navBarKey.value++;
});

const {
    text,
    heading,
    items,
    subfolders,
    openFolder,
    hasMore,
    empty,
    emptyText,
    searching,
    searchPlaceholder,
    searchingBody,
    searchInput,
    submitSearch,
    clearSearch,
    open,
    loadMore,
    create,
    noteActions,
    moveDialog: noteMove,
    submitMove: submitNoteMove,
    moveTargets: noteMoveTargets,
    titleOf,
    unsentLabelOf,
    excerptOf,
    timeOf,
    remove,
} = useNoteListPane({ clearSearchTo: 'search' });
const {
    dialog: nameDialog,
    dialogTitle,
    startCreate,
    submitName,
    folderActions,
    moveDialog: folderMove,
    submitMove: submitFolderMove,
    moveTargets: folderMoveTargets,
} = useFolderPane();
const nav = useLibraryNav();
const appTitle = useAppTitle();
const space = useLibrarySpace();
/** 首页导航栏上的标题：普通区是实例的标题，私密笔记本是「私密笔记本」 */
const homeTitle = computed(() => space.text.homeTitle ?? appTitle.value);

const level = computed(() => nav.level.value ?? 'home');

const searchBox = useTemplateRef<SearchInstance>('searchBox');
/** 点了导航栏上的搜索：进到搜索页，光标放进搜索框。从结果里的笔记返回时不走这里，键盘不弹出来 */
async function startSearch(): Promise<void> {
    const releaseKeyboard = holdKeyboard();
    try {
        await nav.openSearch('');
        await nextTick();
        searchBox.value?.focus();
    } finally {
        releaseKeyboard();
    }
}

// ---------------------------------------------------------------- 动作面板：同一时间只有一个

const sheet = reactive<{ show: boolean; title: string; actions: MenuAction[] }>({
    show: false,
    title: '',
    actions: [],
});

function openSheet(title: string, actions: MenuAction[]): void {
    Object.assign(sheet, { show: true, title, actions });
}

const createActions = (): MenuAction[] => [
    { key: 'rich', label: text.notes.createRichNote, icon: 'lucide:file-text', run: () => create('rich') },
    {
        key: 'markdown',
        label: text.notes.createMarkdownNote,
        icon: 'lucide:file-code',
        run: () => create('markdown'),
    },
];

/** 导航栏上的「更多」：首页是新建和几个入口，文件夹里是新建和这个文件夹自己的操作 */
function openPageActions(): void {
    const id = nav.folderId.value;
    if (level.value === 'folder' && id !== null) {
        // 上移下移是在上一级的列表里调顺序用的，在文件夹自己这一屏里没有意义
        const own = folderActions(id, { reorder: true }).filter(
            (action) => action.key !== 'up' && action.key !== 'down',
        );
        openSheet(heading.value, [...createActions(), ...own]);
        return;
    }
    if (level.value === 'recent') return openSheet(heading.value, createActions());
    openSheet('', [
        ...createActions(),
        { key: 'folder', label: text.folders.create, icon: 'lucide:folder-plus', run: () => startCreate(null) },
        ...props.homeActions,
    ]);
}

const openFolderActions = (folder: Folder) => openSheet(folder.name, folderActions(folder.id, { reorder: true }));
const openNoteActions = (note: Note) => openSheet(titleOf(note), noteActions(note));

// ---------------------------------------------------------------- 列表滚到底时多显示一些

// 本地的元数据是一次性给出的，多显示一些不经过 store 的 loading，所以这里自己记
const listLoading = ref(false);
async function onLoad(): Promise<void> {
    try {
        await loadMore();
    } finally {
        listLoading.value = false;
    }
}

function onNoteMove(folderId: string | null): void {
    noteMove.folderId = folderId;
    void submitNoteMove();
}
</script>

<template>
    <van-sticky v-if="level === 'search'">
        <van-search
            ref="searchBox"
            v-model="searchInput"
            class="note-search"
            :placeholder="searchPlaceholder"
            :maxlength="100"
            name="note-search"
            autocomplete="off"
            data-testid="note-search"
            show-action
            @search="submitSearch"
            @clear="clearSearch"
        >
            <template #left-icon>
                <Icon name="lucide:search" />
            </template>
            <template #action>
                <span data-testid="search-cancel" @click="nav.up">{{ SHELL_TEXT.mobile.cancel }}</span>
            </template>
        </van-search>
    </van-sticky>
    <van-nav-bar
        v-else
        :key="navBarKey"
        fixed
        placeholder
        safe-area-inset-top
        class="list-nav"
        :data-testid="level === 'home' ? testId : undefined"
        @click-left="nav.up"
    >
        <!-- 导航栏两边的插槽不带颜色，用 Vant 导航栏自己的颜色，深色模式下才跟着变 -->
        <template v-if="nav.hasParent.value" #left>
            <van-space :size="2" style="color: var(--van-nav-bar-text-color)">
                <Icon name="lucide:chevron-left" size="20" data-testid="nav-back" />
                {{ SHELL_TEXT.mobile.back }}
            </van-space>
        </template>
        <template v-else-if="level === 'home' && $slots['home-left']" #left>
            <slot name="home-left" />
        </template>
        <template #title>
            <span v-if="level === 'folder' || level === 'recent'" data-testid="note-list-heading">{{ heading }}</span>
            <span v-else :data-testid="space.text.homeTitle === null ? 'app-title' : 'home-title'">{{
                homeTitle
            }}</span>
        </template>
        <template #right>
            <van-space :size="16" style="color: var(--van-nav-bar-icon-color)">
                <IconButton
                    icon="lucide:search"
                    :size="20"
                    :label="text.search.title"
                    data-testid="list-search"
                    @click="startSearch"
                />
                <IconButton
                    icon="lucide:square-pen"
                    :size="20"
                    :label="text.notes.create"
                    data-testid="note-create"
                    @click="create()"
                />
                <IconButton
                    icon="lucide:ellipsis"
                    :size="20"
                    :label="text.notes.more"
                    data-testid="list-actions"
                    @click="openPageActions"
                />
            </van-space>
        </template>
    </van-nav-bar>
    <WriteProtectionNotice />
    <slot name="banner" />

    <van-cell-group v-if="level === 'home' && nav.openRecent">
        <van-cell :title="text.recent" is-link clickable data-testid="recent-notes" @click="nav.openRecent">
            <template #icon>
                <Icon name="item:recent" size="20" style="margin-right: 8px; align-self: center" />
            </template>
        </van-cell>
    </van-cell-group>

    <!-- 文件夹始终排在笔记前面 -->
    <van-cell-group v-if="level === 'home' || subfolders.length > 0" :title="text.folders.title">
        <van-cell
            v-for="folder in subfolders"
            :key="folder.id"
            :title="folder.name"
            clickable
            data-testid="folder-node"
            :data-folder-id="folder.id"
            @click="openFolder(folder)"
        >
            <template #icon>
                <Icon :name="FOLDER_ICON" size="20" style="margin-right: 8px; align-self: center" />
            </template>
            <template #right-icon>
                <IconButton
                    icon="lucide:ellipsis"
                    :size="18"
                    :label="text.notes.more"
                    style="align-self: center"
                    data-testid="item-actions"
                    @click.stop="openFolderActions(folder)"
                />
            </template>
        </van-cell>
        <van-cell
            v-if="level === 'home'"
            :title="text.folders.create"
            clickable
            title-style="color: var(--van-primary-color)"
            data-testid="folder-create"
            @click="startCreate(null)"
        >
            <template #icon>
                <Icon
                    name="lucide:folder-plus"
                    size="18"
                    style="margin-right: 8px; align-self: center; color: var(--van-primary-color)"
                />
            </template>
        </van-cell>
    </van-cell-group>

    <van-empty
        v-if="level === 'search' && !searching"
        :description="text.search.hint"
        :image-size="64"
        data-testid="search-hint"
    >
        <template #image>
            <Icon name="lucide:search" size="64" style="color: var(--van-text-color-3)" />
        </template>
    </van-empty>
    <!-- 首页、文件夹里只有子文件夹、没有笔记时，不再列一个空的「笔记」 -->
    <van-cell-group v-else-if="items.length > 0 || empty || level === 'search'">
        <!-- 文件夹和「最新」的标题在导航栏上，首页的是笔记本的名字，这里只写「笔记」 -->
        <template #title>
            <span v-if="level === 'search'" data-testid="note-list-heading">{{ heading }}</span>
            <span v-else>{{ text.notes.title }}</span>
        </template>
        <van-loading v-if="searchingBody" size="14" style="padding: 12px 16px" data-testid="note-searching">
            {{ searchingBody }}
        </van-loading>
        <van-empty v-if="empty" :description="emptyText" :image-size="64" data-testid="note-list-empty">
            <template #image>
                <Icon name="lucide:files" size="64" style="color: var(--van-text-color-3)" />
            </template>
        </van-empty>
        <van-list v-else v-model:loading="listLoading" :finished="!hasMore" @load="onLoad">
            <van-swipe-cell v-for="note in items" :key="note.id" data-testid="note-item" :data-note-id="note.id">
                <van-cell clickable @click="open(note)">
                    <template #title>
                        <span class="note-title">
                            <Icon :name="noteIcon(note)" size="20" />
                            <van-text-ellipsis :content="titleOf(note)" />
                        </span>
                    </template>
                    <template #label>
                        <van-text-ellipsis :rows="2" :content="excerptOf(note)" />
                        <van-space :size="8" style="margin-top: 4px">
                            <Icon v-if="note.pinned" name="lucide:pin" data-testid="note-pinned" />
                            <span>{{ timeOf(note) }}</span>
                            <van-tag v-if="note.format === 'markdown'" plain>{{ text.notes.markdown }}</van-tag>
                            <van-tag v-if="unsentLabelOf(note)" type="warning" plain data-testid="note-unsent">
                                {{ unsentLabelOf(note) }}
                            </van-tag>
                        </van-space>
                    </template>
                    <template #right-icon>
                        <IconButton
                            icon="lucide:ellipsis"
                            :size="18"
                            :label="text.notes.more"
                            style="align-self: center; margin-left: 8px"
                            data-testid="item-actions"
                            @click.stop="openNoteActions(note)"
                        />
                    </template>
                </van-cell>
                <!-- 左移 1px：屏幕的像素比不是整数时（例如 2.625），按钮的左边会从条目右边漏出一条红线 -->
                <template #right>
                    <van-button
                        square
                        type="danger"
                        :text="text.notes.remove"
                        style="height: 100%; margin-left: 1px"
                        data-testid="note-swipe-remove"
                        @click="remove(note)"
                    />
                </template>
            </van-swipe-cell>
        </van-list>
    </van-cell-group>

    <MenuSheet v-model:show="sheet.show" :title="sheet.title" :actions="sheet.actions" />
    <FolderNameDialog
        :dialog="nameDialog"
        :title="dialogTitle"
        @update:value="nameDialog.value = $event"
        @submit="submitName"
        @cancel="nameDialog.show = false"
    />
    <FolderPicker
        v-model:show="noteMove.show"
        :title="text.notes.moveTitle"
        :targets="noteMoveTargets"
        :initial="noteMove.folderId"
        :submitting="noteMove.submitting"
        data-testid="note-move-dialog"
        @confirm="onNoteMove"
    />
    <FolderPicker
        v-model:show="folderMove.show"
        :title="text.folders.moveTitle"
        :targets="folderMoveTargets"
        :submitting="folderMove.submitting"
        data-testid="folder-move-dialog"
        @confirm="submitFolderMove"
    />
</template>

<style scoped>
.note-title {
    display: flex;
    align-items: center;
    gap: 8px;
}

.note-title > :first-child {
    flex: none;
}

.note-title > :last-child {
    flex: 1;
    min-width: 0;
}

/* 「取消」右边的留白和搜索框左边的一样 */
.note-search {
    --van-search-action-padding: 0 var(--van-padding-sm);
}

/*
 * 标题在导航栏里居中，两边的返回和按钮叠在它上面。Vant 只限了 60% 宽，窄屏（320 宽）上会碰到右边的按钮：
 * 两边各让出右边按钮占的宽度（导航栏的留白，加上三个 20 像素的图标和它们之间 16 像素的间距）再空 2 像素，放不下就省略。
 * 间距是 16 时，320 宽上默认的标题 SecureNote 正好放得下。
 * 左边的返回（图标加两个字）比右边三个按钮（搜索、新建、更多）窄，按右边算就够了
 */
.list-nav :deep(.van-nav-bar__title) {
    max-width: min(60%, calc(100% - 2 * (var(--van-padding-md) + 92px + 2px)));
}
</style>
