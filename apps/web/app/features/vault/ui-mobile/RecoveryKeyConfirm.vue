<!-- 移动端的抄写确认：要求照着保存的那一份，输入恢复密钥里随机挑出的几组。 -->
<script setup lang="ts">
import { VAULT_TEXT } from '../core/texts';

const props = defineProps<{
    /** 要输入的是第几组（从 0 开始） */
    picks: number[];
    /** 各组的输入，顺序与 picks 相同 */
    inputs: string[];
    /** 哪几组没对上 */
    wrong: boolean[];
    disabled?: boolean;
}>();
const emit = defineEmits<{ 'update:inputs': [value: string[]]; submit: [] }>();

const text = VAULT_TEXT.recovery;

function update(at: number, value: string): void {
    emit(
        'update:inputs',
        props.inputs.map((item, index) => (index === at ? value : item)),
    );
}
</script>

<template>
    <van-cell-group inset>
        <van-field
            v-for="(group, at) in picks"
            :key="group"
            :model-value="inputs[at]"
            :label="text.group(group + 1)"
            :disabled="disabled"
            :maxlength="16"
            :placeholder="text.groupPlaceholder"
            :error-message="wrong[at] ? text.groupWrong : undefined"
            :name="`recovery-group-${group + 1}`"
            autocomplete="off"
            autocapitalize="characters"
            :spellcheck="false"
            data-testid="recovery-confirm-input"
            :data-group="group"
            @update:model-value="(value: string) => update(at, value)"
            @keydown.enter.prevent="emit('submit')"
        />
    </van-cell-group>
</template>
