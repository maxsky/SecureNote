<!-- 检测到开发者工具开着时盖住页面，关掉后自动恢复。 -->
<script setup lang="ts">
import { devtoolsDetector, devtoolsOpen } from '../core/devtools-guard';
import { SHELL_TEXT as text } from '../core/texts';
</script>

<template>
    <van-dialog
        :show="devtoolsOpen"
        :title="text.devtools.title"
        :message="text.devtools.message"
        :show-confirm-button="false"
        :data-detector="devtoolsDetector"
        data-testid="devtools-blocker"
    />
</template>
