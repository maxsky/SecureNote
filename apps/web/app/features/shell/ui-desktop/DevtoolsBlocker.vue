<!-- 检测到开发者工具开着时盖住页面，关掉后自动恢复。 -->
<script setup lang="ts">
import { devtoolsDetector, devtoolsOpen } from '../core/devtools-guard';
import { SHELL_TEXT as text } from '../core/texts';
</script>

<template>
    <n-modal
        :show="devtoolsOpen"
        preset="dialog"
        type="warning"
        :title="text.devtools.title"
        :content="text.devtools.message"
        :closable="false"
        :mask-closable="false"
        :close-on-esc="false"
        :data-detector="devtoolsDetector"
        data-testid="devtools-blocker"
    />
</template>
