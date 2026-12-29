<!--
    设置分区里的说明文字：灰色小字，和 inset 的卡片左右对齐。用的是 Vant 分组标题自己的样式（不是一个卡片）。
    lines 是分条的说明（numbered 时前面加上序号）；只有一段时放在默认插槽里。
-->
<script setup lang="ts">
defineProps<{ lines?: readonly string[]; numbered?: boolean }>();
</script>

<template>
    <div class="van-cell-group__title van-cell-group__title--inset" style="line-height: 1.6">
        <template v-if="lines">
            <p v-for="(line, index) in lines" :key="line" style="margin: 0 0 4px">
                {{ numbered ? `${index + 1}. ${line}` : line }}
            </p>
        </template>
        <slot />
    </div>
</template>
