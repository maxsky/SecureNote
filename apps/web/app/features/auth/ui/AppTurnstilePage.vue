<!--
    App 登录用的人机验证小页面（docs/15-mobile-client.md 第 3 节），桌面和手机共用这一个。
    只放 Turnstile 的小部件；页面的标题、取消按钮、出错的提示都在 App 那边。
    不用 Naive UI 和 Vant，样式是手写的。
-->
<script setup lang="ts">
import { useAppTurnstilePage } from '../core/useAppTurnstilePage';

const { dark, inApp, text, container, failed } = useAppTurnstilePage();
</script>

<template>
    <main class="app-turnstile" :class="{ 'app-turnstile-dark': dark }" data-testid="app-turnstile">
        <p v-if="!inApp" class="app-turnstile-note" data-testid="app-turnstile-not-in-app">{{ text.notInApp }}</p>
        <p v-else-if="failed" class="app-turnstile-note" role="alert" data-testid="app-turnstile-failed">
            {{ text.failed }}
        </p>
        <div v-else ref="container" data-testid="app-turnstile-widget" />
    </main>
</template>

<style scoped>
.app-turnstile {
    /* 铺满 WebView。body 有默认的外边距，用 min-height: 100vh 会多出一截、出现滚动条 */
    position: fixed;
    inset: 0;
    overflow: auto;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: #ffffff;
    color: #1d2129;
    font:
        15px/1.5 -apple-system,
        'PingFang SC',
        system-ui,
        sans-serif;
}

.app-turnstile-dark {
    background: #1c1c1e;
    color: #e5e6eb;
}

.app-turnstile-note {
    max-width: 320px;
    margin: 0;
    text-align: center;
}
</style>
