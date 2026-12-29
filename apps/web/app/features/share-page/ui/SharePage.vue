<!--
    访客看到的分享页（docs/12-sharing.md 第 7 节）。
    只有这一套，桌面和手机共用；不使用 Naive UI 和 Vant，所以这里的布局和样式是手写的。
    访客不需要登录，这个页面也不读取主人的会话。
-->
<script setup lang="ts">
import '@securenote/editor/style.css';
import { ref } from 'vue';
import { useSharePage } from '../core/useSharePage';
import ShareOutline from './ShareOutline.vue';

const content = ref<HTMLElement | null>(null);
const {
    text,
    isDark,
    phase,
    title,
    updatedText,
    expiresText,
    newerSchema,
    failureText,
    canRetry,
    password,
    passwordError,
    submitting,
    submitPassword,
    retry,
    sourceUrl,
    outline,
    activeHeading,
    jumpToHeading,
    outlineOpen,
    wideOutline,
} = useSharePage(content);
</script>

<template>
    <main class="share" :class="{ 'share-dark': isDark }" data-testid="share-page" :data-phase="phase">
        <div v-if="phase === 'loading'" class="share-center" role="status" aria-live="polite">
            <p class="share-muted">{{ text.loading }}</p>
        </div>

        <form
            v-else-if="phase === 'password'"
            class="share-center share-card"
            data-testid="share-password-form"
            @submit.prevent="submitPassword"
        >
            <h1 class="share-heading">{{ text.password.title }}</h1>
            <p class="share-muted">{{ text.password.hint }}</p>
            <input
                v-model="password"
                class="share-input"
                type="password"
                autocomplete="off"
                autofocus
                :placeholder="text.password.placeholder"
                :aria-label="text.password.placeholder"
                :disabled="submitting"
                data-testid="share-password"
            />
            <p v-if="passwordError" class="share-error" role="alert" data-testid="share-password-error">
                {{ passwordError }}
            </p>
            <button
                class="share-button"
                type="submit"
                :disabled="submitting || password === ''"
                data-testid="share-password-submit"
            >
                {{ submitting ? text.password.submitting : text.password.submit }}
            </button>
            <p v-if="expiresText" class="share-muted share-small">{{ expiresText }}</p>
        </form>

        <div v-else-if="phase === 'failed' && failureText" class="share-center share-card" role="alert">
            <h1 class="share-heading" data-testid="share-failure">{{ failureText.title }}</h1>
            <p class="share-muted">{{ failureText.detail }}</p>
            <button v-if="canRetry" class="share-button" type="button" data-testid="share-retry" @click="retry">
                {{ text.retry }}
            </button>
        </div>

        <!-- 有标题时加目录（D49）：宽屏在正文右边一栏，窄屏是右下角的按钮 -->
        <div
            v-else
            class="share-body"
            :class="{ 'share-body-outline': wideOutline && outlineOpen && outline.length > 0 }"
        >
            <article class="share-article">
                <header class="share-header">
                    <h1 class="share-title" data-testid="share-title">{{ title }}</h1>
                    <p class="share-muted share-small" data-testid="share-meta">
                        <span>{{ text.readonly }}</span>
                        <span>{{ updatedText }}</span>
                        <span>{{ expiresText }}</span>
                    </p>
                    <p v-if="newerSchema" class="share-notice" role="status">{{ text.newerSchema }}</p>
                </header>
                <div ref="content" class="share-content" data-testid="share-content"></div>
            </article>
            <ShareOutline
                v-if="outline.length > 0"
                v-model:open="outlineOpen"
                :items="outline"
                :active-id="activeHeading"
                :wide="wideOutline"
                @select="jumpToHeading"
            />
        </div>

        <!-- 每个状态下都显示：AGPL 要求让通过网络使用的人（包括访客）能拿到源代码 -->
        <footer class="share-footer share-muted share-small" data-testid="share-footer">
            {{ text.poweredBy }}
            <template v-if="sourceUrl">
                ·
                <a :href="sourceUrl" target="_blank" rel="noopener noreferrer" data-testid="share-source">
                    {{ text.source }}
                </a>
            </template>
        </footer>
    </main>
</template>

<style scoped>
.share {
    --share-bg: #ffffff;
    --share-text: #1f2328;
    --share-muted: #656d76;
    --share-border: #d0d7de;
    --share-surface: #f6f8fa;
    --share-accent: #2563eb;
    --share-danger: #c62828;

    /* 纵向排列、至少占满一屏：内容短的时候页脚贴在视口底部，长的时候跟在正文后面 */
    display: flex;
    flex-direction: column;
    min-height: 100vh;
    min-height: 100dvh;
    box-sizing: border-box;
    padding: 24px 16px max(16px, env(safe-area-inset-bottom));
    color: var(--share-text);
    background: var(--share-bg);
    font:
        15px/1.6 system-ui,
        -apple-system,
        'Segoe UI',
        'PingFang SC',
        'Microsoft YaHei',
        sans-serif;
}

.share-dark {
    --share-bg: #0d1117;
    --share-text: #e6edf3;
    --share-muted: #9198a1;
    --share-border: #3d444d;
    --share-surface: #1c2128;
    --share-accent: #6ea8fe;
    --share-danger: #ff7b72;
}

/* 纵向排列里，左右的 auto 外边距会让子元素缩到内容宽度：宽度先撑满，再由各自的 max-width 和外边距居中 */
.share > * {
    width: 100%;
    box-sizing: border-box;
}

/* 写成 .share > .share-footer：它同时带着 share-muted，那条规则的 margin: 0 写在后面，同样的优先级会把这里的 auto 盖掉 */
.share > .share-footer {
    max-width: 780px;
    margin: auto auto 0;
    padding-top: 48px;
    text-align: center;
}

.share-footer a {
    color: inherit;
}

.share-center {
    max-width: 360px;
    margin: 18vh auto 0;
    text-align: center;
}

.share-card {
    display: grid;
    gap: 12px;
    padding: 24px;
    border: 1px solid var(--share-border);
    border-radius: 10px;
    background: var(--share-surface);
}

.share-heading {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
}

.share-muted {
    margin: 0;
    color: var(--share-muted);
}

.share-small {
    font-size: 13px;
}

.share-error {
    margin: 0;
    color: var(--share-danger);
}

.share-input {
    box-sizing: border-box;
    width: 100%;
    padding: 9px 12px;
    border: 1px solid var(--share-border);
    border-radius: 6px;
    color: inherit;
    background: var(--share-bg);
    font: inherit;
}

.share-input:focus-visible,
.share-button:focus-visible {
    outline: 2px solid var(--share-accent);
    outline-offset: 2px;
}

.share-button {
    padding: 9px 16px;
    border: 0;
    border-radius: 6px;
    color: #ffffff;
    background: var(--share-accent);
    font: inherit;
    cursor: pointer;
}

.share-dark .share-button {
    color: #0d1117;
}

.share-button:disabled {
    opacity: 0.55;
    cursor: default;
}

.share-article {
    max-width: 780px;
    margin: 0 auto;
}

/* 目录在右边一栏时：正文和目录作为一组居中 */
.share-body-outline {
    display: grid;
    grid-template-columns: minmax(0, 780px) 240px;
    justify-content: center;
    column-gap: 40px;
}

.share-body-outline > .share-article {
    width: 100%;
    margin: 0;
}

.share-header {
    padding-bottom: 16px;
    margin-bottom: 8px;
    border-bottom: 1px solid var(--share-border);
}

.share-title {
    margin: 0 0 8px;
    font-size: 26px;
    font-weight: 650;
    line-height: 1.3;
    overflow-wrap: anywhere;
}

.share-header .share-small {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
}

.share-notice {
    margin: 12px 0 0;
    padding: 8px 12px;
    border: 1px solid var(--share-border);
    border-radius: 6px;
    background: var(--share-surface);
    font-size: 13px;
}

/* 正文由只读渲染器画，颜色由它自己的主题管；这里只去掉它两侧的留白，让正文和标题对齐 */
.share-content {
    --sn-content-padding: 0px;
}
</style>

<style>
/*
 * 分享页不经过两套界面的根组件（去掉 body 外边距的是它们），这里自己去掉：
 * 不然页面四周有一圈 8 像素的浏览器默认白边，深色下很显眼。别的页面本来就没有外边距，这一条对它们没有影响
 */
body {
    margin: 0;
}
</style>
