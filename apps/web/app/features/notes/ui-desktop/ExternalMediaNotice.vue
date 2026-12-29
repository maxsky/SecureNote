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
    <n-alert v-if="pending > 0" type="info" :bordered="false" :show-icon="false" data-testid="external-media-notice">
        <n-flex justify="space-between" align="center">
            {{ canLoad ? text.externalMedia(pending) : text.externalMediaBlocked(pending) }}
            <n-button v-if="canLoad" text type="primary" data-testid="external-media-load" @click="emit('load')">
                {{ text.loadExternalMedia }}
            </n-button>
        </n-flex>
    </n-alert>
</template>
