<!--
    「本篇有 N 个外部媒体未加载 · 全部加载」（编辑页和全屏阅读共用）。外部媒体是「点击后加载」的才有没加载的；
    设成「不加载」时只说明，不给「全部加载」：编辑器、只读渲染器在这种策略下不会放行。没有没加载的时候不显示。
-->
<script setup lang="ts">
import { LIBRARY_TEXT } from '../core/texts';

defineProps<{
    /** 还没加载的外部媒体有几个 */
    pending: number;
    /** 按设置可以加载（不是「不加载」） */
    canLoad: boolean;
}>();
const emit = defineEmits<{ load: [] }>();

const text = LIBRARY_TEXT.editor;
</script>

<template>
    <van-notice-bar
        v-if="pending > 0"
        color="var(--van-primary-color)"
        background="var(--van-primary-background, var(--van-background))"
        :scrollable="false"
        data-testid="external-media-notice"
    >
        {{ canLoad ? text.externalMedia(pending) : text.externalMediaBlocked(pending) }}
        <template v-if="canLoad" #right-icon>
            <van-button size="mini" type="primary" plain data-testid="external-media-load" @click="emit('load')">
                {{ text.loadExternalMedia }}
            </van-button>
        </template>
    </van-notice-bar>
</template>
