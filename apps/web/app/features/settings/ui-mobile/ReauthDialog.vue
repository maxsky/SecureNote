<!-- 移动端的再次验证对话框：敏感操作被服务端要求再次验证时弹出，输入主密码，或者改用 Passkey。状态来自 core/useReauth.ts。 -->
<script setup lang="ts">
import type { ReauthDialogState } from '../core/reauth';
import { SETTINGS_TEXT } from '../core/texts';

defineProps<{ dialog: ReauthDialogState }>();
const emit = defineEmits<{ submit: []; cancel: []; 'update:password': [value: string] }>();

const text = SETTINGS_TEXT.reauth;

/** 确定：验证通过之后由视图模型关掉，这里一律先不关 */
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
        :title="text.title"
        show-cancel-button
        :confirm-button-text="text.confirm"
        :cancel-button-text="text.cancel"
        :confirm-button-disabled="dialog.submitting"
        :before-close="beforeClose"
        data-testid="reauth-dialog"
    >
        <!-- 对话框里放了自己的内容时，Vant 不再显示 message，说明的文字要自己放（用它自己的样式） -->
        <div class="van-dialog__message van-dialog__message--has-title">{{ text.message }}</div>
        <van-cell-group inset style="margin: 0 0 16px">
            <van-field
                :model-value="dialog.password"
                type="password"
                name="reauth-password"
                autocomplete="current-password"
                autofocus
                :placeholder="text.placeholder"
                :error-message="dialog.error ?? undefined"
                data-testid="reauth-password"
                @update:model-value="(value: string) => emit('update:password', value)"
                @keydown.enter.prevent="emit('submit')"
            />
        </van-cell-group>
        <van-row v-if="dialog.alternative" justify="center" style="padding-bottom: 16px">
            <van-button
                size="small"
                round
                :disabled="dialog.submitting"
                data-testid="reauth-passkey"
                @click="dialog.alternative.run()"
            >
                <template #icon>
                    <Icon name="lucide:key-round" />
                </template>
                {{ dialog.alternative.label }}
            </van-button>
        </van-row>
    </van-dialog>
</template>
