<!--
    打开页面时出错的界面：多半是网络中断，页面的脚本没下载下来（Nuxt 自动刷新过一次，仍然失败）。
    打进入口脚本里，不用另外下载；这时两套界面库可能都没有，所以和启动占位一样只用最朴素的元素和样式。
    入口脚本自己没下载下来时走不到这里，见 build/boot-failure.ts。
-->
<script setup lang="ts">
import { useAppColorMode } from './features/shell/core/color-mode';
import { SHELL_TEXT } from './features/shell/core/texts';

const text = SHELL_TEXT.loadFailed;
const { isDark } = useAppColorMode();
const reload = () => window.location.reload();
</script>

<template>
    <main class="load-failed" :class="{ dark: isDark }" role="alert" data-testid="load-failed">
        <h1>{{ text.title }}</h1>
        <p>{{ text.message }}</p>
        <button type="button" @click="reload">{{ SHELL_TEXT.retry }}</button>
    </main>
</template>

<style scoped>
.load-failed {
    position: fixed;
    inset: 0;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 12px;
    padding: 24px;
    font:
        14px/1.5 system-ui,
        -apple-system,
        'Segoe UI',
        'PingFang SC',
        'Microsoft YaHei',
        sans-serif;
    text-align: center;
    color: #6b7280;
    background: #fff;
}
.load-failed h1 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: #1f2329;
}
.load-failed p {
    margin: 0;
}
.load-failed button {
    min-width: 96px;
    margin-top: 8px;
    padding: 8px 20px;
    border: 0;
    border-radius: 6px;
    font: inherit;
    color: #fff;
    background: #2f6fed;
    cursor: pointer;
}
.load-failed button:focus-visible {
    outline: 2px solid #2f6fed;
    outline-offset: 2px;
}
.load-failed.dark {
    color: #9ca3af;
    background: #18181c;
}
.load-failed.dark h1 {
    color: #f3f4f6;
}
</style>
