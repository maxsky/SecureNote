<!-- 移动端的回收站：直接被删除的文件夹和笔记，可以恢复或彻底删除。 -->
<script setup lang="ts">
import { SHELL_TEXT } from '../../shell/core/texts';
import { useLibraryNav } from '../core/useLibraryNav';
import { FOLDER_ICON, noteIcon } from '../core/item-icon';
import { useTrashPage } from '../core/useTrashPage';

const {
    text,
    title,
    folders,
    notes,
    loading,
    loaded,
    busyId,
    retentionDays,
    hasMore,
    loadMore,
    restore,
    purge,
    emptyTrash,
    emptied,
    noteTitle,
    deletedLabel,
} = useTrashPage();
const nav = useLibraryNav();
</script>

<template>
    <van-nav-bar
        fixed
        placeholder
        safe-area-inset-top
        data-testid="trash-page"
        @click-left="nav.up"
        @click-right="emptyTrash"
    >
        <template #left>
            <van-space :size="2" style="color: var(--van-nav-bar-text-color)">
                <Icon name="lucide:chevron-left" size="20" data-testid="trash-back" />
                {{ SHELL_TEXT.mobile.back }}
            </van-space>
        </template>
        <template #title>
            <span data-testid="trash-title">{{ title }}</span>
        </template>
        <template v-if="folders.length > 0 || notes.length > 0" #right>
            <van-loading v-if="emptied !== null" size="16" />
            <span v-else style="color: var(--van-danger-color)" data-testid="trash-empty-all">{{ text.emptyAll }}</span>
        </template>
    </van-nav-bar>
    <van-notice-bar
        v-if="emptied !== null"
        :scrollable="false"
        :text="text.emptying(emptied)"
        data-testid="trash-emptying"
    />
    <van-cell-group v-else-if="retentionDays !== null" :border="false">
        <van-cell :title="text.hint(retentionDays)" title-style="color: var(--van-text-color-2)" />
    </van-cell-group>
    <van-loading v-if="loading && !loaded" vertical style="padding: 48px 0" />
    <van-empty
        v-else-if="loaded && folders.length === 0 && notes.length === 0"
        :description="text.empty"
        :image-size="64"
        data-testid="trash-empty"
    >
        <template #image>
            <Icon name="lucide:trash-2" size="64" style="color: var(--van-text-color-3)" />
        </template>
    </van-empty>
    <template v-else>
        <van-cell-group v-if="folders.length > 0" :title="text.folders">
            <van-cell
                v-for="folder in folders"
                :key="folder.id"
                :title="folder.name"
                :label="deletedLabel(folder)"
                data-testid="trash-folder"
            >
                <template #icon>
                    <Icon :name="FOLDER_ICON" size="20" style="margin-right: 8px; align-self: center" />
                </template>
                <template #value>
                    <van-space>
                        <van-button
                            size="small"
                            :loading="busyId === folder.id"
                            :disabled="busyId !== null && busyId !== folder.id"
                            data-testid="trash-restore"
                            @click="restore('folder', folder.id)"
                        >
                            {{ text.restore }}
                        </van-button>
                        <van-button
                            size="small"
                            type="danger"
                            plain
                            :disabled="busyId !== null"
                            data-testid="trash-purge"
                            @click="purge('folder', folder.id, folder.name)"
                        >
                            {{ text.purge }}
                        </van-button>
                    </van-space>
                </template>
            </van-cell>
        </van-cell-group>
        <van-cell-group v-if="notes.length > 0" :title="text.notes">
            <van-cell
                v-for="note in notes"
                :key="note.id"
                :title="noteTitle(note)"
                :label="deletedLabel(note)"
                data-testid="trash-note"
            >
                <template #icon>
                    <Icon :name="noteIcon(note)" size="20" style="margin-right: 8px; align-self: center" />
                </template>
                <template #value>
                    <van-space>
                        <van-button
                            size="small"
                            :loading="busyId === note.id"
                            :disabled="busyId !== null && busyId !== note.id"
                            data-testid="trash-restore"
                            @click="restore('note', note.id)"
                        >
                            {{ text.restore }}
                        </van-button>
                        <van-button
                            size="small"
                            type="danger"
                            plain
                            :disabled="busyId !== null"
                            data-testid="trash-purge"
                            @click="purge('note', note.id, noteTitle(note))"
                        >
                            {{ text.purge }}
                        </van-button>
                    </van-space>
                </template>
            </van-cell>
            <van-cell v-if="hasMore()" :title="text.loadMore" clickable center @click="loadMore">
                <template v-if="loading" #right-icon>
                    <van-loading size="16" />
                </template>
            </van-cell>
        </van-cell-group>
    </template>
</template>
