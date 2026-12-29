<!--
    设置里「几个选项选一个」的一行（桌面是单选按钮组或下拉）：右边显示当前的选项，点了从底部弹出全部选项。
    测试标识在这一行上，弹出的面板里点选项的文字。
-->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { CONFIRM_DEFAULTS } from '../../shell/core/confirm';

const props = defineProps<{
    title: string;
    /** 标题下面的说明 */
    label?: string;
    options: readonly { value: string; label: string }[];
    value: string;
    testId: string;
}>();
const emit = defineEmits<{ update: [value: string] }>();

const open = ref(false);
const current = computed(() => props.options.find((option) => option.value === props.value)?.label ?? '');
const actions = computed(() =>
    props.options.map((option) => ({
        name: option.label,
        value: option.value,
        color: option.value === props.value ? 'var(--van-primary-color)' : undefined,
    })),
);

function onSelect(action: { value: string }): void {
    open.value = false;
    if (action.value !== props.value) emit('update', action.value);
}
</script>

<template>
    <!-- 说明在标题那一栏里：给它三分之二的宽度，右边的当前选项都很短 -->
    <van-cell
        :title="title"
        :label="label"
        :value="current"
        title-style="flex: 2"
        is-link
        :data-testid="testId"
        @click="open = true"
    />
    <van-action-sheet
        v-model:show="open"
        :title="title"
        :actions="actions"
        :cancel-text="CONFIRM_DEFAULTS.cancelText"
        safe-area-inset-bottom
        @select="onSelect"
    />
</template>
