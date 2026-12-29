<!--
    卡片里只有一段说明的一行：灰色小字。van-cell 只在有标题时才显示 label，所以说明放在标题的位置、用 label 的样式。
-->
<script setup lang="ts">
defineProps<{ text?: string }>();
</script>

<template>
    <van-cell>
        <template #title>
            <span style="color: var(--van-cell-label-color); font-size: var(--van-cell-label-font-size)">
                {{ text }}<slot />
            </span>
        </template>
    </van-cell>
</template>
