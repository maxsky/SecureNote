<!--
    折叠项的标题，放在 n-collapse-item 的 header 插槽里：能用 Tab 选中，按 Enter 或空格展开、收起
    （Naive UI 的折叠项只能用鼠标点）。按键转成一次点击，由折叠项自己处理。
-->
<script setup lang="ts">
defineProps<{ title: string; collapsed: boolean }>();

function press(event: KeyboardEvent) {
    (event.currentTarget as HTMLElement).click();
}
</script>

<template>
    <span
        role="button"
        tabindex="0"
        :aria-expanded="!collapsed"
        @keydown.enter.prevent="press"
        @keydown.space.prevent="press"
        >{{ title }}</span
    >
</template>
