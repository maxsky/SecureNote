<!-- 新建文件夹和改名的输入框。状态来自 core/useFolderPane.ts 的 dialog，提交之后关不关由视图模型决定。 -->
<script setup lang="ts">
import { LIBRARY_TEXT } from '../../notes/core/texts';

defineProps<{
    dialog: { show: boolean; value: string; error: string | null; submitting: boolean };
    title: string;
}>();
const emit = defineEmits<{ submit: []; cancel: []; 'update:value': [value: string] }>();

const text = LIBRARY_TEXT;

/** 确定：交给视图模型，它成功之后自己关掉；取消直接关 */
function beforeClose(action: string): boolean {
    if (action === 'confirm') {
        emit('submit');
        return false;
    }
    emit('cancel');
    return true;
}
</script>

<template>
    <van-dialog
        :show="dialog.show"
        :title="title"
        show-cancel-button
        :confirm-button-text="text.confirm"
        :cancel-button-text="text.cancel"
        :confirm-button-disabled="dialog.submitting"
        :before-close="beforeClose"
        data-testid="folder-name-dialog"
    >
        <van-cell-group inset style="margin: 16px 0">
            <van-field
                :model-value="dialog.value"
                name="folder-name"
                autocomplete="off"
                autofocus
                :placeholder="text.folders.namePlaceholder"
                :error-message="dialog.error ?? undefined"
                data-testid="folder-name"
                @update:model-value="(value: string) => emit('update:value', value)"
                @keydown.enter.prevent="emit('submit')"
            />
        </van-cell-group>
    </van-dialog>
</template>
