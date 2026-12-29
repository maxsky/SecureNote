<!--
    设置里填一个整数的一行（桌面是 n-input-number）：右边是没有加减按钮的步进器，离开输入框时收回到范围以内。
    清空之后离开输入框，恢复成清空之前的值（步进器自己会把空的变成最小值，这里不让它这么做）。
    buttons 为真时带加减按钮（范围小的，例如备份的周期和份数）。
-->
<script setup lang="ts">
import { ref, watch } from 'vue';

defineProps<{
    title: string;
    label?: string;
    min: number;
    max: number;
    testId: string;
    buttons?: boolean;
    disabled?: boolean;
}>();
const value = defineModel<number | null | undefined>({ required: true });

/** 输入框里此刻的内容：可以是空的；只有不空时才写回去 */
const display = ref<string | number>(value.value ?? '');
watch(value, (next) => (display.value = next ?? ''));

function onUpdate(next: string | number): void {
    display.value = next;
    if (next !== '') value.value = Number(next);
}

/** 清空了就离开：回到原来的值 */
function onBlur(): void {
    if (display.value === '') display.value = value.value ?? '';
}
</script>

<template>
    <van-cell :title="title" :label="label" center>
        <template #right-icon>
            <van-stepper
                :model-value="display"
                :min="min"
                :max="max"
                integer
                allow-empty
                :show-plus="buttons ?? false"
                :show-minus="buttons ?? false"
                :input-width="buttons ? '48px' : '96px'"
                :disabled="disabled"
                :data-testid="testId"
                style="margin-left: 12px"
                @update:model-value="onUpdate"
                @blur="onBlur"
            />
        </template>
    </van-cell>
</template>
