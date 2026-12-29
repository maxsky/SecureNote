<!--
    移动端统一的提示条（桌面是 n-alert），设置分区、认领和登录页、私密笔记本都用它：Vant 没有这种组件，用不滚动、可换行的通知栏，
    左右留出和 inset 卡片一样的边距、圆角，看起来是一张卡片。颜色按色调。
-->
<script setup lang="ts">
import { computed } from 'vue';
import type { Tone } from '../core/tone';
import { toneColor } from './tone';

const props = defineProps<{ tone: Tone; title?: string }>();

const ICONS: Record<Tone, string> = {
    default: 'lucide:info',
    info: 'lucide:info',
    success: 'lucide:circle-check',
    warning: 'lucide:triangle-alert',
    error: 'lucide:circle-alert',
};
const color = computed(() => toneColor(props.tone));
</script>

<template>
    <van-notice-bar
        wrapable
        :scrollable="false"
        :color="color"
        background="var(--van-background-2)"
        style="margin: 12px 16px 0; border-radius: var(--van-radius-lg); line-height: 1.6; padding: 10px 16px"
    >
        <template #left-icon>
            <Icon :name="ICONS[tone]" size="16" style="margin-right: 8px; flex: none" />
        </template>
        <strong v-if="title" style="display: block">{{ title }}</strong>
        <span style="color: var(--van-text-color)"><slot /></span>
    </van-notice-bar>
</template>
