<!-- 移动端开源许可里的一个包：标题是包名，点开看许可全文。放在 van-collapse 里用。
     全文比标题往左一层，缩进多了也不挤。 -->
<script setup lang="ts">
import type { LicenseRow } from '../core/third-party-licenses';

defineProps<{ row: LicenseRow }>();
</script>

<template>
    <van-collapse-item
        :title="row.name"
        :name="row.name"
        style="--van-collapse-item-content-padding: var(--van-padding-sm) var(--van-padding-md) var(--van-padding-sm) 0"
        data-testid="third-party-license"
    >
        <pre
            v-for="(item, index) in row.texts"
            :key="index"
            style="margin: 0 0 12px; font-size: 12px; white-space: pre-wrap; word-break: break-word"
            >{{ item }}</pre>
    </van-collapse-item>
</template>
