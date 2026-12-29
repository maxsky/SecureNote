<!--
    把菜单项（core/menu.ts）画成底部的动作面板。桌面画成右键菜单的是同一份数据。
    动作面板里不放图标：Vant 的面板只认它自己的图标字体，这里统一用 @nuxt/icon，面板就只写文字。
-->
<script setup lang="ts">
import { computed } from 'vue';
import { CONFIRM_DEFAULTS } from '../core/confirm';
import { type MenuAction, runMenuAction } from '../core/menu';

const props = defineProps<{ actions: readonly MenuAction[]; title?: string }>();
const show = defineModel<boolean>('show', { required: true });

const sheetActions = computed(() =>
    props.actions.map((action) => ({
        name: action.label,
        key: action.key,
        color: action.danger ? 'var(--van-danger-color)' : undefined,
    })),
);

function onSelect(action: { key: string }): void {
    // 先关面板再执行：执行里可能紧接着弹出确认框或另一个面板
    show.value = false;
    runMenuAction(props.actions, action.key);
}
</script>

<template>
    <van-action-sheet
        v-model:show="show"
        :title="title"
        :actions="sheetActions"
        :cancel-text="CONFIRM_DEFAULTS.cancelText"
        safe-area-inset-bottom
        @select="onSelect"
    />
</template>
