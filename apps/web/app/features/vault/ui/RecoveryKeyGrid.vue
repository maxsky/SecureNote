<!--
    恢复密钥的格子，桌面和移动共用（不用界面库）：排法和样式表在 vault/core/recovery-key-layout.ts。
    首选 3 列，放不下时退回 2 列，由 CSS 容器查询按容器的宽度和字号判断。
    这一组的框由各自的界面在 group 插槽里画（Naive UI 的 code、Vant 的 tag），序号的颜色也由它们给。
    界面库的布局组件（n-grid、van-row）的断点是像素，跟不上字号，所以这里自己排。
-->
<script setup lang="ts">
import { useStyleTag } from '@vueuse/core';
import { computed } from 'vue';
import {
    RECOVERY_KEY_CLASS,
    RECOVERY_KEY_NUMBER_COLOR,
    type RecoveryKeyCell,
    recoveryKeyGridCss,
} from '../core/recovery-key-layout';

const props = defineProps<{
    cells: RecoveryKeyCell[];
    /** 序号的颜色（各自界面库的次要文字色） */
    numberColor: string;
}>();

defineSlots<{
    /** 这一组的框：要带上 RECOVERY_KEY_GROUP_STYLE 和 data-testid="recovery-group" */
    group(props: { cell: RecoveryKeyCell }): unknown;
}>();

// 样式表只有一份，几处同时显示时共用同一个 style 元素
useStyleTag(recoveryKeyGridCss(), { id: 'sn-recovery-key-grid' });

const css = RECOVERY_KEY_CLASS;
const rootStyle = computed(() => ({ [RECOVERY_KEY_NUMBER_COLOR]: props.numberColor }));
</script>

<template>
    <div :class="css.root" :style="rootStyle" data-testid="recovery-key">
        <div :class="css.grid">
            <div v-for="cell in cells" :key="cell.no" :class="css.cell">
                <!-- 序号只是排版的辅助：读屏照旧只念各组，选中复制时也不带上 -->
                <span :class="css.number" aria-hidden="true" data-testid="recovery-no">{{ cell.no }}</span>
                <slot name="group" :cell="cell" />
            </div>
        </div>
    </div>
</template>
