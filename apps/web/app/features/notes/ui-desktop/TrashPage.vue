<!-- 桌面的回收站页：直接被删除的文件夹和笔记，可以恢复或彻底删除。 -->
<script setup lang="ts">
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
    back,
    noteTitle,
    deletedLabel,
} = useTrashPage();
</script>

<template>
    <n-layout position="absolute" data-testid="trash-page">
        <n-layout-header bordered style="height: 56px">
            <n-flex align="center" justify="space-between" style="height: 100%; padding: 0 16px">
                <n-flex align="center">
                    <n-button quaternary size="small" data-testid="trash-back" @click="back">
                        <template #icon>
                            <Icon name="lucide:arrow-left" />
                        </template>
                        {{ text.back }}
                    </n-button>
                    <n-text strong data-testid="trash-title">{{ title }}</n-text>
                </n-flex>
                <n-flex align="center">
                    <n-text v-if="emptied !== null" depth="3" data-testid="trash-emptying">
                        {{ text.emptying(emptied) }}
                    </n-text>
                    <n-button
                        v-if="folders.length > 0 || notes.length > 0"
                        size="small"
                        type="error"
                        ghost
                        :loading="emptied !== null"
                        :disabled="busyId !== null && emptied === null"
                        data-testid="trash-empty-all"
                        @click="emptyTrash"
                    >
                        <template #icon>
                            <Icon name="lucide:trash-2" />
                        </template>
                        {{ text.emptyAll }}
                    </n-button>
                </n-flex>
            </n-flex>
        </n-layout-header>
        <n-layout position="absolute" style="top: 56px" :native-scrollbar="false" content-style="padding: 24px">
            <n-flex vertical size="large" style="max-width: 760px; margin: 0 auto">
                <n-text v-if="retentionDays !== null" depth="3">{{ text.hint(retentionDays) }}</n-text>
                <n-spin :show="loading && !loaded">
                    <n-empty
                        v-if="loaded && folders.length === 0 && notes.length === 0"
                        :description="text.empty"
                        style="padding: 48px 0"
                        data-testid="trash-empty"
                    >
                        <template #icon>
                            <Icon name="lucide:trash-2" />
                        </template>
                    </n-empty>
                    <n-flex v-else vertical size="large">
                        <n-card v-if="folders.length > 0" size="small" :title="text.folders">
                            <n-list :show-divider="false">
                                <n-list-item v-for="folder in folders" :key="folder.id" data-testid="trash-folder">
                                    <template #prefix>
                                        <Icon :name="FOLDER_ICON" size="20" style="display: block" />
                                    </template>
                                    <n-thing :title="folder.name" :description="deletedLabel(folder)" />
                                    <template #suffix>
                                        <n-flex :wrap="false">
                                            <n-button
                                                size="small"
                                                :loading="busyId === folder.id"
                                                :disabled="busyId !== null && busyId !== folder.id"
                                                data-testid="trash-restore"
                                                @click="restore('folder', folder.id)"
                                            >
                                                {{ text.restore }}
                                            </n-button>
                                            <n-button
                                                size="small"
                                                type="error"
                                                ghost
                                                :disabled="busyId !== null"
                                                data-testid="trash-purge"
                                                @click="purge('folder', folder.id, folder.name)"
                                            >
                                                {{ text.purge }}
                                            </n-button>
                                        </n-flex>
                                    </template>
                                </n-list-item>
                            </n-list>
                        </n-card>
                        <n-card v-if="notes.length > 0" size="small" :title="text.notes">
                            <n-list :show-divider="false">
                                <n-list-item v-for="note in notes" :key="note.id" data-testid="trash-note">
                                    <template #prefix>
                                        <Icon :name="noteIcon(note)" size="20" style="display: block" />
                                    </template>
                                    <n-thing :title="noteTitle(note)" :description="deletedLabel(note)" />
                                    <template #suffix>
                                        <n-flex :wrap="false">
                                            <n-button
                                                size="small"
                                                :loading="busyId === note.id"
                                                :disabled="busyId !== null && busyId !== note.id"
                                                data-testid="trash-restore"
                                                @click="restore('note', note.id)"
                                            >
                                                {{ text.restore }}
                                            </n-button>
                                            <n-button
                                                size="small"
                                                type="error"
                                                ghost
                                                :disabled="busyId !== null"
                                                data-testid="trash-purge"
                                                @click="purge('note', note.id, noteTitle(note))"
                                            >
                                                {{ text.purge }}
                                            </n-button>
                                        </n-flex>
                                    </template>
                                </n-list-item>
                            </n-list>
                            <n-flex v-if="hasMore()" justify="center" style="padding-top: 8px">
                                <n-button text :loading="loading" @click="loadMore">{{ text.loadMore }}</n-button>
                            </n-flex>
                        </n-card>
                    </n-flex>
                </n-spin>
            </n-flex>
        </n-layout>
    </n-layout>
</template>
