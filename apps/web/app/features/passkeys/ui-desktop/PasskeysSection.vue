<!-- 设置 · 安全 · Passkey：列出已登记的 Passkey，可以添加、改名、删除。 -->
<script setup lang="ts">
import SettingsPane from '../../settings/ui-desktop/SettingsPane.vue';
import { usePasskeysSection } from '../core/usePasskeysSection';

const {
    text,
    supported,
    passkeys,
    loading,
    busyId,
    dialog,
    nameError,
    nameMax,
    describe,
    openAdd,
    openRename,
    closeDialog,
    submitDialog,
    remove,
    reload,
} = usePasskeysSection();

function onDialogConfirm(): boolean {
    void submitDialog();
    return false;
}
</script>

<template>
    <SettingsPane :loading="loading && passkeys.length === 0" test-id="settings-passkeys">
        <n-flex vertical :size="24">
            <n-text depth="3">{{ text.intro }}</n-text>
            <n-alert v-if="!supported" type="warning" :bordered="false" data-testid="passkeys-unsupported">
                {{ text.unsupported }}
            </n-alert>
            <n-flex>
                <n-button type="primary" :disabled="!supported" data-testid="passkey-add" @click="openAdd">
                    <template #icon>
                        <Icon name="lucide:plus" />
                    </template>
                    {{ text.add }}
                </n-button>
            </n-flex>
            <n-empty v-if="!loading && passkeys.length === 0" :description="text.empty" data-testid="passkeys-empty" />
            <!-- 带边框：浅色、深色下都是一块有内边距的卡片（不带的话深色下是一块贴着内容的底色） -->
            <n-list v-else bordered :show-divider="true">
                <n-list-item v-for="passkey in passkeys" :key="passkey.id" data-testid="passkey-item">
                    <template #prefix>
                        <Icon name="lucide:key-round" size="20" />
                    </template>
                    <n-thing :description="describe(passkey).times">
                        <template #header>
                            <n-flex align="center" size="small">
                                <span data-testid="passkey-name">{{ passkey.name }}</span>
                                <n-tag
                                    size="small"
                                    :bordered="false"
                                    :type="passkey.has_keyslot ? 'success' : 'default'"
                                    data-testid="passkey-ability"
                                >
                                    {{ describe(passkey).ability }}
                                </n-tag>
                            </n-flex>
                        </template>
                    </n-thing>
                    <template #suffix>
                        <n-flex :wrap="false" size="small">
                            <!-- 别的功能域给每一行加的操作（用于解锁私密笔记本）。做完之后调用 reload 刷新列表 -->
                            <slot name="actions" :passkey="passkey" :reload="reload" />
                            <n-button size="small" data-testid="passkey-rename" @click="openRename(passkey)">
                                {{ text.rename }}
                            </n-button>
                            <n-button
                                size="small"
                                type="error"
                                ghost
                                :loading="busyId === passkey.id"
                                :disabled="busyId !== null && busyId !== passkey.id"
                                data-testid="passkey-remove"
                                @click="remove(passkey)"
                            >
                                {{ text.remove }}
                            </n-button>
                        </n-flex>
                    </template>
                </n-list-item>
            </n-list>
        </n-flex>
        <n-modal
            :show="dialog.show"
            preset="dialog"
            :title="dialog.id === null ? text.addTitle : text.renameTitle"
            :positive-text="dialog.id === null ? text.confirmAdd : text.save"
            :negative-text="text.cancel"
            :loading="dialog.submitting"
            :mask-closable="false"
            :on-positive-click="onDialogConfirm"
            data-testid="passkey-dialog"
            @negative-click="closeDialog"
            @close="closeDialog"
        >
            <n-flex vertical>
                <n-text v-if="dialog.id === null">{{ text.addMessage }}</n-text>
                <n-form-item
                    :show-label="false"
                    :validation-status="nameError ? 'error' : undefined"
                    :feedback="nameError ?? undefined"
                >
                    <n-input
                        v-model:value="dialog.name"
                        autofocus
                        :maxlength="nameMax"
                        :placeholder="text.namePlaceholder"
                        data-testid="passkey-name-input"
                        @keydown.enter.prevent="submitDialog"
                    />
                </n-form-item>
            </n-flex>
        </n-modal>
    </SettingsPane>
</template>
