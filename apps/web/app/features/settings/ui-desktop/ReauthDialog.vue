<!-- 再次验证的对话框：敏感操作被服务端要求再次验证时弹出，输入主密码，或者改用 Passkey。状态来自 core/useReauth.ts。 -->
<script setup lang="ts">
import type { ReauthDialogState } from '../core/reauth';
import { SETTINGS_TEXT } from '../core/texts';

defineProps<{ dialog: ReauthDialogState }>();
const emit = defineEmits<{ submit: []; cancel: []; 'update:password': [value: string] }>();

const text = SETTINGS_TEXT.reauth;

/** 对话框的确定按钮：验证通过之后由视图模型关掉，这里一律先不关 */
function onConfirm(): boolean {
    emit('submit');
    return false;
}
</script>

<template>
    <n-modal
        :show="dialog.show"
        preset="dialog"
        type="warning"
        :title="text.title"
        :positive-text="text.confirm"
        :negative-text="text.cancel"
        :loading="dialog.submitting"
        :mask-closable="false"
        :on-positive-click="onConfirm"
        data-testid="reauth-dialog"
        @negative-click="emit('cancel')"
        @close="emit('cancel')"
    >
        <n-flex vertical>
            <n-text>{{ text.message }}</n-text>
            <n-form-item
                :show-label="false"
                :validation-status="dialog.error ? 'error' : undefined"
                :feedback="dialog.error ?? undefined"
            >
                <n-input
                    :value="dialog.password"
                    type="password"
                    show-password-on="click"
                    autofocus
                    :placeholder="text.placeholder"
                    :input-props="{ autocomplete: 'current-password', name: 'reauth-password' }"
                    data-testid="reauth-password"
                    @update:value="(value: string) => emit('update:password', value)"
                    @keydown.enter.prevent="emit('submit')"
                />
            </n-form-item>
            <n-button
                v-if="dialog.alternative"
                :disabled="dialog.submitting"
                data-testid="reauth-passkey"
                @click="dialog.alternative.run()"
            >
                <template #icon>
                    <Icon name="lucide:key-round" />
                </template>
                {{ dialog.alternative.label }}
            </n-button>
        </n-flex>
    </n-modal>
</template>
