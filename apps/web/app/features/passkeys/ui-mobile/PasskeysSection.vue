<!--
    移动端 设置 · 安全 · Passkey：列出已登记的 Passkey，可以添加、改名、删除。
    每一行的按钮放在说明下面（一行里放不下）。「用于解锁私密笔记本」由私密笔记本的功能域插进来（#actions）。
-->
<script setup lang="ts">
import PaneAlert from '../../shell/ui-mobile/PaneAlert.vue';
import PaneNote from '../../settings/ui-mobile/PaneNote.vue';
import SettingsPane from '../../settings/ui-mobile/SettingsPane.vue';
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

/** 对话框：确定由视图模型做完之后关掉，这里一律先不关 */
function beforeClose(action: string): boolean {
    if (action === 'confirm') {
        void submitDialog();
        return false;
    }
    closeDialog();
    return true;
}
</script>

<template>
    <SettingsPane :loading="loading && passkeys.length === 0" test-id="settings-passkeys">
        <PaneNote>{{ text.intro }}</PaneNote>
        <PaneAlert v-if="!supported" tone="warning" data-testid="passkeys-unsupported">{{
            text.unsupported
        }}</PaneAlert>
        <van-empty
            v-if="!loading && passkeys.length === 0"
            :description="text.empty"
            :image-size="64"
            data-testid="passkeys-empty"
        >
            <template #image>
                <Icon name="lucide:key-round" size="64" style="color: var(--van-text-color-3)" />
            </template>
        </van-empty>
        <van-cell-group v-else inset>
            <van-cell v-for="passkey in passkeys" :key="passkey.id" data-testid="passkey-item">
                <template #icon>
                    <Icon name="lucide:key-round" size="20" style="margin-right: 12px; margin-top: 2px" />
                </template>
                <template #title>
                    <van-space :size="6" wrap>
                        <span data-testid="passkey-name">{{ passkey.name }}</span>
                        <van-tag :type="passkey.has_keyslot ? 'success' : 'default'" data-testid="passkey-ability">
                            {{ describe(passkey).ability }}
                        </van-tag>
                    </van-space>
                </template>
                <template #label>
                    {{ describe(passkey).times }}
                    <van-space :size="8" wrap style="margin-top: 8px">
                        <!-- 别的功能域给每一行加的操作（用于解锁私密笔记本）。做完之后调用 reload 刷新列表 -->
                        <slot name="actions" :passkey="passkey" :reload="reload" />
                        <van-button size="small" data-testid="passkey-rename" @click="openRename(passkey)">
                            {{ text.rename }}
                        </van-button>
                        <van-button
                            size="small"
                            type="danger"
                            plain
                            :loading="busyId === passkey.id"
                            :disabled="busyId !== null && busyId !== passkey.id"
                            data-testid="passkey-remove"
                            @click="remove(passkey)"
                        >
                            {{ text.remove }}
                        </van-button>
                    </van-space>
                </template>
            </van-cell>
        </van-cell-group>
        <van-row justify="center" style="margin-top: 16px">
            <van-col span="22">
                <van-button
                    round
                    block
                    type="primary"
                    :disabled="!supported"
                    data-testid="passkey-add"
                    @click="openAdd"
                >
                    <template #icon><Icon name="lucide:plus" /></template>
                    {{ text.add }}
                </van-button>
            </van-col>
        </van-row>

        <van-dialog
            :show="dialog.show"
            :title="dialog.id === null ? text.addTitle : text.renameTitle"
            show-cancel-button
            :confirm-button-text="dialog.id === null ? text.confirmAdd : text.save"
            :cancel-button-text="text.cancel"
            :confirm-button-disabled="dialog.submitting"
            :before-close="beforeClose"
            data-testid="passkey-dialog"
        >
            <!-- 对话框里放了自己的内容时，Vant 不再显示 message，说明的文字要自己放（用它自己的样式） -->
            <div v-if="dialog.id === null" class="van-dialog__message van-dialog__message--has-title">
                {{ text.addMessage }}
            </div>
            <van-cell-group inset style="margin: 16px 0">
                <van-field
                    v-model="dialog.name"
                    :maxlength="nameMax"
                    :placeholder="text.namePlaceholder"
                    :error-message="nameError ?? undefined"
                    name="passkey-name"
                    autocomplete="off"
                    autofocus
                    data-testid="passkey-name-input"
                    @keydown.enter.prevent="submitDialog"
                />
            </van-cell-group>
        </van-dialog>
    </SettingsPane>
</template>
