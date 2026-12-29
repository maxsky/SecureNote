<!--
    移动端只有一个图标的按钮（导航栏上的「新建」「更多」、首页的私密笔记本入口等）。
    用原生的 button：读屏读得出 label，键盘能选中，选中时有焦点框。图标本身对读屏隐藏，名字只在按钮上。
    颜色、大小跟着放它的地方（导航栏两边的插槽不带颜色，按钮用 currentColor）。
-->
<script setup lang="ts">
defineProps<{
    /** 图标名（@nuxt/icon，比如 lucide:shield） */
    icon: string;
    /** 读屏读的名字，也是悬停的提示 */
    label: string;
    /** 图标的大小，默认 20 */
    size?: number | string;
}>();
</script>

<template>
    <button type="button" class="sn-icon-button" :aria-label="label" :title="label">
        <Icon :name="icon" :size="size ?? 20" aria-hidden="true" />
    </button>
</template>

<style scoped>
.sn-icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    margin: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    line-height: 1;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
}

.sn-icon-button:focus-visible {
    outline: 2px solid var(--van-primary-color);
    outline-offset: 2px;
    border-radius: 4px;
}
</style>
