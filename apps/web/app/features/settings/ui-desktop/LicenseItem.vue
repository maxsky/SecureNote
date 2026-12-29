<!-- 开源许可里的一个包：标题是包名，点开看许可全文。放在 n-collapse 里用 -->
<script setup lang="ts">
import type { LicenseRow } from '../core/third-party-licenses';
import CollapseTitle from './CollapseTitle.vue';

defineProps<{ row: LicenseRow }>();
</script>

<template>
    <n-collapse-item :name="row.name" data-testid="third-party-license">
        <template #header="{ collapsed }">
            <CollapseTitle :title="row.name" :collapsed="collapsed" />
        </template>
        <n-flex vertical>
            <!-- 纯文本：NCode 不带语言时按文本放进去，不解析 HTML -->
            <n-code v-for="(item, index) in row.texts" :key="index" :code="item" word-wrap />
        </n-flex>
    </n-collapse-item>
</template>
